# Roadmap

This roadmap describes goals and themes for the project. It is not a promise of delivery order or dates. Items are shaped by the current codebase and may change as priorities shift.

## Near-term hardening

### Security and access control

- Keep authorization checks and firm-level data isolation covered by tests on every change.
- Continue strengthening session controls, passkey support, and least-privilege access for sensitive reports and settings.
- Expand abuse protections on public endpoints, including rate limiting and proof-of-work challenges for anonymous lookups.
- Keep private vulnerability reporting and dependency update automation active and responsive.

### Reliability and backups

- Exercise backup and restore procedures regularly, and verify that backup files can be restored before they are needed.
- Make restore and rollback steps part of the deployment runbook and keep them tested.
- Document recovery steps for the current single-host Docker Compose deployment and move toward repeatable, verifiable backups with clear retention.
- Review health checks and startup ordering for database and cache services so a slow start does not trigger destructive recovery behavior.

### Observability

- Build on the existing request IDs and latency metrics with dashboards and alert thresholds for errors and slow routes.
- Improve visibility into scheduled workers and failed background jobs so failures are noticed before users report them.
- Keep error reporting configurable and avoid logging sensitive data.

### Data integrity

- Centralize firm scoping for new models and routes, with regression tests for cross-firm access and edits.
- Continue audit coverage around billing, invoice corrections, returns, advances, and supplier ledgers.
- Make bulk and maintenance scripts dry-run by default, with explicit confirmation and a documented rollback path.

## Product themes

### Billing and inventory

- Improve billing speed and clarity for counter staff, including print layouts and invoice correction workflows.
- Strengthen stock tracking, hallmarking identifiers, and reconciliation between physical stock and system records.
- Improve purchase, return, and advance flows with clearer status and fewer manual corrections.

### Customer experience

- Improve the public customer portal and order tracking experience, including accessibility and mobile layout.
- Refine WhatsApp notifications for order updates, payment reminders, and document delivery.
- Keep gold rate and pricing displays clear about when a rate was last updated.

### Offline and mobile

- Improve offline behavior for the PWA and make recovery from interrupted sessions predictable.
- Continue work on the Android scanner app and native home-screen widgets.
- Reduce friction in printing and tag workflows, including clear failure states and safe reprint behavior.

### Performance and maintainability

- Optimize high-traffic report and billing queries, and expand caching where invalidation is safe.
- Keep the frontend and backend test suites fast enough to run on every change.
- Document architecture and operational knowledge in `docs/` and keep it aligned with the code.
