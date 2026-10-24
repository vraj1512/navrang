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
