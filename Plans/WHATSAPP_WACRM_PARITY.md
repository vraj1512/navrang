# wacrm parity for the ERP WhatsApp module

Source studied: https://github.com/ArnasDon/wacrm (Next.js + Supabase template).
We do NOT port their stack. We implement the same feature contract in
React + FastAPI + MongoDB, inside the existing WhatsApp hub.

## Existing (already live, do not rebuild)

- Inbox: conversations, thread, context, free reply within 24h, template send,
  AI draft, unread counts, search/filters.
- Contacts: derived from invoices (firm-scoped), search, deep link to inbox.
- Campaigns: quota block, CSV paste check, test send, start/stop, saved segments,
  per-recipient parameter mapping.
- Automations: keyword rules with opt-out/cooldown/budget guards.
- Flows: menu chatbots, 15-minute state, shared budget.
- Insights: quota, funnel, 14-day bars, per-template rates, first-reply metric.
- Templates: studio with validation + live preview + duplicate-name guard.
- Festivals: 17 events, gu+en drafts, prefill.

## This phase (four lanes, disjoint files)

### Lane A: inbox depth (assignment, status, notes)
- Files: `backend/app/routers/whatsapp_inbox.py` (extend only),
  `backend/tests/test_whatsapp_inbox_meta.py`,
  `frontend/src/components/WhatsAppConversationPanel.js` (new).
- Mongo:
  - `whatsapp_conversation_meta`: {phone, assigned_to, status, updated_at}
    status in open|pending|closed (default open).
  - `whatsapp_notes`: {id, phone, body, author, created_at}.
- Endpoints (prefix /whatsapp, auth: reads require_billing_view, writes require_admin):
  - GET /whatsapp/inbox/assignees -> [{username, full_name}] from users
  - GET /whatsapp/conversations/{phone}/meta -> meta + notes
  - POST /whatsapp/conversations/{phone}/assign {assignee|null}
  - POST /whatsapp/conversations/{phone}/status {status}
  - POST /whatsapp/conversations/{phone}/notes {body}
  - DELETE /whatsapp/conversations/{phone}/notes/{note_id}
- Phone keys: reuse existing normalization in the same router (`_clean_phone`,
  `phone_variants`, `thread_key` from whatsapp_inbox_service).

### Lane B: contacts depth (tags, custom fields, CSV import, dedupe)
- Files: `backend/app/routers/whatsapp_contacts.py` (extend only),
  `backend/tests/test_whatsapp_contacts_meta.py`,
  `frontend/src/components/WhatsAppContactDrawer.js` (new).
- Mongo: `whatsapp_contact_meta`: {phone, tags[], custom{key:value},
  display_name, updated_at}.
- Endpoints:
  - GET /whatsapp/contacts/tags -> [{tag, count}]
  - GET /whatsapp/contacts/{phone}/meta
  - POST /whatsapp/contacts/{phone}/tags {tags: []} (replace set)
  - POST /whatsapp/contacts/{phone}/custom {key, value} (delete when empty value)
  - POST /whatsapp/contacts/import {rows: [{phone, name?, tags?[]}]}
    -> {imported, merged, skipped, invalid} using phone normalization + dedupe.
- UI drawer: tags chips editor, custom fields editor, "Import CSV" paste box
  with preview counts then import button.

### Lane C: pipelines (deals kanban)
- Files: `backend/app/routers/whatsapp_pipelines.py` (new),
  `backend/app/services/whatsapp_pipelines_service.py` (new),
  `backend/tests/test_whatsapp_pipelines.py`,
  `frontend/src/components/WhatsAppPipelines.js` (new).
- Mongo: `whatsapp_deals`: {id, title, phone, stage, value, notes, created_by,
  created_at, updated_at}. Index on phone.
- Stages: ["New","Contacted","Quoted","Negotiation","Won","Lost"].
- Endpoints (reads billing_view, writes admin):
  - GET /whatsapp/pipelines -> {stages, deals: grouped, totals_by_stage}
  - POST /whatsapp/pipelines/deals
  - PATCH /whatsapp/pipelines/deals/{deal_id}
  - DELETE /whatsapp/pipelines/deals/{deal_id}
- Validation: title required (<=120 chars), value numeric >=0, stage in set,
  phone optional and normalized when given.
- UI: six columns, cards show ₹ value, left/right stage buttons (no drag lib),
  inline add form, per-column totals, total pipeline value header.

### Lane D: dashboard extras
- Files: `backend/app/routers/whatsapp_dashboard.py` (new),
  `backend/tests/test_whatsapp_dashboard.py`,
  `frontend/src/components/WhatsAppDashboardExtras.js` (new).
- Endpoint GET /whatsapp/dashboard/summary ->
  {sent_7d, received_7d, median_first_reply_minutes_7d, open_deals,
   pipeline_value, won_value_30d, recent_activity: [{when, what}] (top 12)}.
- Reads tolerantly: empty/missing collections give zeros, never 500.
  `whatsapp_deals` schema per Lane C.
- UI: stat tiles + activity list.

## Deferred (documented, not in this phase)

- Visual automation builder (branches/waits/webhook steps).
- Public REST API keys + MCP server.
- Notifications center (bell).

## Rules for every lane

- DESIGN.md palette only, no hex literals, no em/en dashes.
- Zero new npm dependencies. lucide-react icons already available.
- Components import `{ get, post, del, getApiErrorMessage } from '../utils/api'`.
- Backend: FastAPI routers; do NOT touch `backend/server.py` (integrator wires).
- Tests with the repo's fake-collection style; `pytest` must stay green.
- No commits, no deploys.

## Phase 2 (running): the deferred modules

### Lane E: automation action steps
Extend automations beyond one keyword reply: ordered actions
reply / tag_contact / assign / webhook. Back-compat: reply_text becomes the
single reply action when actions is empty. At most one reply (no double
sends); webhook is a 5s POST that never blocks or raises. UI gains an
actions editor inside WhatsAppAutomations.js.

### Lane F: alerts / needs attention
GET /whatsapp/alerts returns needs_reply (last message inbound or unread,
not opted out, not closed), opt_outs, failed_24h, quota_low. Component
WhatsAppAlerts.js, wired above Insights.

### Lane G: public REST API with scoped keys
api_keys collection (prefix + sha256 hash, revoked flag, last_used_at).
Admin endpoints under /whatsapp/api-keys; public read-only endpoints under
/api/v1 (ping, conversations, messages) with X-API-Key. Key shown once.
Component WhatsAppApiKeys.js, wired into the Status tab.

### Still out of scope (deliberate)
MCP server: a separate binary for AI-assistant access, no ERP value here.
Report this decision rather than shipping an unused service.
