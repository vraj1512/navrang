---
task: Implement panic mode IT raid protection button
slug: 20260319-150000_panic-mode-it-raid-protection
effort: advanced
phase: complete
progress: 32/32
mode: interactive
started: 2026-03-19T15:00:00+05:30
updated: 2026-03-19T15:05:00+05:30
---

## Context

Vraj (owner, Navrang Jewellers) needs a panic button for IT/GST officer raids. When an official
walks into the shop, Vraj must be able to one-tap hide all sensitive financial modules and show
only GST-compliant records. No data is deleted — just hidden. Only Vraj can re-enable normal mode
via a secret PIN. The feature must be invisible to the inspector (no obvious "panic mode" label).

### Modules to HIDE in panic mode
- /cash-flow (undeclared cash flows)
- /customer-debits (informal credit)
- /customer-installments (informal EMI)
- /advance-money (informal advances)
- /gst-queue (pending/draft invoices)
- /trash (deleted records)
- /data-management (DANGER ZONE)
- /purge (DANGER ZONE)
- /analytics/hub-dashboard (full business analytics)
- /admin/hub-dashboard (admin metrics)
- /system/hub-dashboard (system internals)
- /users (staff management)
- /payment-reminders (informal reminders)
- /reports (detailed financial reports)
- /export-center (bulk data export)
- /updates (changelog)
- /parcel-delivery (operational details)
- /r2-images (cloud file manager)
- /notifications (notification history)
- /master-ledger-analytics (full ledger)
- /jewellery-card (stock cards)

### Modules to SHOW in panic mode (GST-safe)
- / (simplified dashboard)
- /invoices (official GST invoices)
- /gold-rates (public rates)
- /supplier-master (supplier records)
- /jewellery-entry (official stock receipts)
- /ledger (supplier account)
- /settlement (supplier payments)
- /supplier-returns (supplier returns)
- /inventory (stock inventory)
- /customers (basic customer list)
- /orders (order tracking)
- /home (basic home hub)

### Risks
- Accidental activation during normal operation
- Forget PIN after activating — locked out of modules
- Inspector notices "Inspection Mode" banner and gets suspicious
- Must work on mobile PWA (no keyboard shortcuts available)

## Criteria

- [ ] ISC-1: PanicContext.js created in frontend/src/contexts/
- [ ] ISC-2: PanicContext exports `usePanic` hook and `PanicProvider` component
- [ ] ISC-3: `panicMode` boolean state initialized from sessionStorage
- [ ] ISC-4: `activatePanic()` sets panicMode=true in sessionStorage
- [ ] ISC-5: `deactivatePanic(code)` verifies against PANIC_EXIT_CODE env var or default
- [ ] ISC-6: `deactivatePanic` returns false if wrong code, true if correct
- [ ] ISC-7: `PANIC_BLOCKED_ROUTES` array defined — all 21 sensitive routes listed
- [ ] ISC-8: App.js wraps AuthProvider with PanicProvider
- [ ] ISC-9: PanicBanner.js component created in frontend/src/components/
- [ ] ISC-10: PanicBanner shows only when panicMode is true
- [ ] ISC-11: PanicBanner displays neutral text "Inspection Mode" (not "Panic Mode")
- [ ] ISC-12: PanicBanner has "Exit" button that opens PIN entry dialog
- [ ] ISC-13: PIN entry dialog has 4-char input + submit button
- [ ] ISC-14: Wrong PIN shows error message, does NOT disable panic mode
- [ ] ISC-15: Correct PIN dismisses banner and restores all modules
- [ ] ISC-16: PanicBanner mounted globally in App.js (visible on all pages)
- [ ] ISC-17: ProtectedRoute checks panicMode and `panicBlocked` prop
- [ ] ISC-18: Blocked routes redirect to /invoices when panic mode is active
- [ ] ISC-19: App.js passes `panicBlocked={true}` to ProtectedRoute for all blocked routes
- [ ] ISC-20: Dashboard shows "INSPECTION MODE" panic button for admin only
- [ ] ISC-21: Panic button is visually prominent (red, shield icon, clear label)
- [ ] ISC-22: Panic button tap shows one-tap confirm dialog (prevent accidents)
- [ ] ISC-23: After activation, dashboard only shows GST-safe module tiles
- [ ] ISC-24: Dashboard module tiles check panicMode and hide sensitive categories
- [ ] ISC-25: Panic mode persists across page navigation (sessionStorage)
- [ ] ISC-26: Panic mode cleared when browser tab closes (sessionStorage auto-clear)
- [ ] ISC-27: Keyboard shortcut Ctrl+Shift+P activates panic (desktop only)
- [ ] ISC-28: Updates.js entry added for this feature
- [ ] ISC-29: CLAUDE.md updated marking Panic Mode as complete
- [ ] ISC-A1: Real data is NEVER deleted or modified when panic mode activates
- [ ] ISC-A2: "Panic Mode" words never appear visibly in the UI (must say "Inspection Mode")
- [ ] ISC-A3: Panic button NOT visible to staff or karigar — admin only

## Decisions

## Verification
