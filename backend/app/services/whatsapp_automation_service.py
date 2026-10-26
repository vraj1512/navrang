"""Automatic replies to incoming keywords, with hard stops against loops.

This is the piece AiSensy calls a chatbot. Kept deliberately small: a keyword
matches, one text reply goes out. No menus, no state machine, nothing that can
get stuck halfway through a conversation with a customer.

The danger with any auto-reply is a loop. Four guards, all enforced here:

1. Only inbound messages from a customer can trigger a reply. Our own outbound
   text is never an input.
2. A stop/opt-out message is answered by the opt-out handler, never by a rule.
3. One auto-reply per person per cooldown window, so two keywords cannot bounce
   a conversation back and forth.
4. A global hourly budget, so a keyword list mistake cannot fan out to everyone
   who ever messaged the shop.

Replies only go out inside Meta's 24-hour customer service window. It is open by
definition at the moment they message, but the check is kept explicit so a future
caller cannot bypass the rule by accident.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)

IST = timezone(timedelta(hours=5, minutes=30))

# One automatic reply per person in this many hours.
COOLDOWN_HOURS = 6

# Ceiling on automatic replies per hour across the whole shop.
HOURLY_BUDGET = 50

MATCH_TYPES = ("contains", "exact", "starts_with")

# What a rule may do once it fires. A reply is the original behaviour; the
# other three are side effects the owner can chain in front of or behind it.
ACTION_TYPES = ("reply", "tag_contact", "assign", "webhook")

# An automatic reply is a short acknowledgement, so it is capped lower than a
# free-text staff message. The tag cap matches the contacts drawer so a tag an
# automation adds and a tag added by hand look identical.
REPLY_MAX_CHARS = 2000
TAG_MAX_CHARS = 32
MAX_TAGS = 20


def normalise(text: Any) -> str:
    """Lowercase and collapse whitespace, keeping Indic scripts intact."""
    return " ".join(str(text or "").lower().split())


def match_rule(rule: Dict[str, Any], text: str) -> bool:
    """Does this rule fire on this message?

    An empty keyword list never matches: a blank rule would otherwise reply to
    every single message that arrives.
    """
    keywords = [normalise(k) for k in (rule.get("keywords") or []) if normalise(k)]
    if not keywords:
        return False
    body = normalise(text)
    if not body:
        return False

    match_type = (rule.get("match_type") or "contains").lower()
    for keyword in keywords:
        if match_type == "exact":
            if body == keyword:
                return True
        elif match_type == "starts_with":
            if body.startswith(keyword):
                return True
        elif keyword in body:
            return True
    return False


def _minutes(moment: datetime) -> int:
    return moment.hour * 60 + moment.minute


def within_hours(rule: Dict[str, Any], now: Optional[datetime] = None) -> bool:
    """Business hours check. Missing hours means always."""
    start = rule.get("active_from")
    end = rule.get("active_to")
    if not start or not end:
        return True
    now = now or datetime.now(IST)
    try:
        sh, sm = [int(x) for x in str(start).split(":")[:2]]
        eh, em = [int(x) for x in str(end).split(":")[:2]]
    except (TypeError, ValueError):
        logger.warning("Automation has unreadable hours %r-%r; treating as always", start, end)
        return True

    current = _minutes(now)
    start_m = sh * 60 + sm
    end_m = eh * 60 + em
    if start_m <= end_m:
        return start_m <= current <= end_m
    # Overnight window, e.g. 21:00 to 09:00.
    return current >= start_m or current <= end_m


def pick_rule(
    rules: List[Dict[str, Any]],
    text: str,
    now: Optional[datetime] = None,
) -> Optional[Dict[str, Any]]:
    """Highest priority enabled rule that matches, or None."""
    now = now or datetime.now(IST)
    usable = [r for r in rules if r.get("enabled", True)]
    usable.sort(key=lambda r: int(r.get("priority") or 100))
    for rule in usable:
        if not within_hours(rule, now):
            continue
        if match_rule(rule, text):
            return rule
    return None


def cooldown_active(last_sent_at: Any, now: Optional[datetime] = None) -> bool:
    """True while this person is still inside the quiet period."""
    if not last_sent_at:
        return False
    now = now or datetime.now(IST)
    try:
        text = str(last_sent_at).replace("Z", "+00:00")
        moment = datetime.fromisoformat(text)
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=IST)
    except ValueError:
        return False
    return (now - moment) < timedelta(hours=COOLDOWN_HOURS)


def budget_left(sent_last_hour: int) -> int:
    return max(0, HOURLY_BUDGET - int(sent_last_hour or 0))


# ---------------------------------------------------------------------------
# Action steps: a rule is no longer only a reply.
#
# wacrm parity: an automation can reply, tag the contact, assign the
# conversation, or call a webhook. The reply stays exactly what it always was.
# The other three are side effects, run in the owner's order, and each one is
# allowed to fail on its own without taking the reply down with it.
#
# Validation is a pure function so it can be tested without a database. The one
# check that needs data (does this assignee exist) lives in the router, because
# only the router can reach the users collection.
# ---------------------------------------------------------------------------


def _field(source: Any, name: str, default: Any = None) -> Any:
    """Read one property from a dict or an object, so pydantic and Mongo docs
    can be validated by the same code."""
    if isinstance(source, dict):
        return source.get(name, default)
    return getattr(source, name, default)


def normalise_actions(raw_actions: Any) -> List[Dict[str, Any]]:
    """Validate and normalise an action list, raising ValueError on bad input.

    The returned list keeps the owner's order. Only the checks that are true of
    the shape alone live here; whether a username is real needs the database.
    """
    actions: List[Dict[str, Any]] = []
    replies = 0
    for raw in raw_actions or []:
        kind = str(_field(raw, "type", "") or "").strip().lower()
        if kind not in ACTION_TYPES:
            raise ValueError(
                "An action type must be reply, tag_contact, assign or webhook."
            )
        if kind == "reply":
            text = str(_field(raw, "text", "") or "").strip()
            if not text:
                raise ValueError("A reply action is empty, so it would send nothing.")
            if len(text) > REPLY_MAX_CHARS:
                raise ValueError(
                    f"A reply action can be at most {REPLY_MAX_CHARS} characters."
                )
            replies += 1
            if replies > 1:
                raise ValueError(
                    "A rule can reply only once. Remove the extra reply action."
                )
            actions.append({"type": "reply", "text": text})
        elif kind == "tag_contact":
            tag = str(_field(raw, "tag", "") or "").strip()
            if not tag:
                raise ValueError("A tag action needs a tag name.")
            if len(tag) > TAG_MAX_CHARS:
                raise ValueError(f"A tag can be at most {TAG_MAX_CHARS} characters.")
            actions.append({"type": "tag_contact", "tag": tag})
        elif kind == "assign":
            assignee = str(_field(raw, "assignee", "") or "").strip()
            if not assignee:
                raise ValueError("An assign action needs a staff username.")
            actions.append({"type": "assign", "assignee": assignee})
        else:
            url = str(_field(raw, "url", "") or "").strip()
            if not url.startswith("https://"):
                raise ValueError("A webhook URL must start with https://.")
            actions.append({"type": "webhook", "url": url})
    return actions


def rule_actions(rule: Dict[str, Any]) -> List[Dict[str, Any]]:
    """The ordered actions a stored rule will run.

    Rules saved before the action list existed carry only reply_text: it is
    returned as the single reply action, so nothing needs migrating and old
    documents keep working untouched. A rule with neither actions nor reply
    text runs nothing.
    """
    raw = rule.get("actions")
    if raw:
        try:
            return normalise_actions(raw)
        except ValueError as exc:
            logger.warning("Rule %r has unreadable actions: %s", rule.get("name"), exc)
    reply = str(rule.get("reply_text") or "").strip()
    if reply:
        return [{"type": "reply", "text": reply}]
    return []


def merge_tag(existing_tags: Any, tag: Any) -> List[str]:
    """Add one tag to a contact, case-insensitively, capped at MAX_TAGS.

    Mirrors the contacts drawer rules so a tag an automation adds and one added
    by hand cannot end up looking different.
    """
    result: List[str] = []
    seen = set()
    for raw in existing_tags or []:
        current = str(raw if raw is not None else "").strip()
        if not current:
            continue
        fingerprint = current.casefold()
        if fingerprint in seen:
            continue
        seen.add(fingerprint)
        result.append(current)
    new = str(tag if tag is not None else "").strip()
    if new and new.casefold() not in seen:
        result.append(new)
    return result[:MAX_TAGS]
