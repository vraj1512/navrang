# readmes, skills and changelog verification

Verified against HEAD `395c454b` (2026-10-27). Group: Android README and SEUIC SDK, `backend/scripts/README_SILVER_IMPORT.md`, design READMEs, `print_bridge/README.md`, widget READMEs, four `.claude/skills/*/SKILL.md`, and `frontend/CHANGELOG.md`.

## OPEN

- [README-01] Widget rate endpoint is external to this backend
  - Claim: the Android and iOS widgets read `GET https://navrangjewellers.co.in/api/rates`.
  - Source: `widgets/README.md:20`, `widgets/android/README.md:5-6`, `widgets/android/app/src/main/java/ai/navrang/widget/GoldRatesWidget.kt:72`, `widgets/ios/navrang-gold.js:14`
  - Evidence: the backend exposes `gold-rates` and `radhika` routes, but no `/rates` route in this repo.
  - Why still open: the public site that serves `/api/rates` is outside this repo.
  - Next action: confirm the public endpoint is live and returns `rates["10g"].ltp` plus `market["GOLD$"].ltp`, or point the widgets at a real backend route.
  - Verification: external

## FIXED

- None.

## STALE

- None.

## DUPLICATE

- None.

## NON-ACTIONABLE

- [README-02] UTouch2 scanner README and SEUIC SDK guide
  - Source: `android/utouch2-scanner/README.md:1-69`, `android/utouch2-scanner/docs/SEUIC_SDK.md:1-105`
  - Reason: hardware setup and safety instructions; the five-tag test is tracked as OPS-06 in `MASTER.md`.

- [README-03] Silver import guide
  - Source: `backend/scripts/README_SILVER_IMPORT.md:1-138`
  - Reason: operational guide; script and CSV template exist.

- [README-04] Design workspace and UTouch2 design handoff
  - Source: `design/README.md:1-39`, `design/utouch2/README.md:1-12`
  - Reason: design reference.

- [README-05] Print bridge README
  - Source: `print_bridge/README.md:1-33`
  - Reason: hardware setup; the five-tag print test is OPS-06.

- [README-06] Android widget README
  - Source: `widgets/android/README.md:1-69`
  - Reason: reference; the external endpoint is README-01.

- [README-07] Four `.claude` skills
  - Source: `.claude/skills/debug-issue/SKILL.md`, `.claude/skills/explore-codebase/SKILL.md`, `.claude/skills/refactor-safely/SKILL.md`, `.claude/skills/review-changes/SKILL.md`
  - Reason: agent instructions, not project claims.

- [README-08] Frontend changelog
  - Source: `frontend/CHANGELOG.md:1-400`
  - Reason: historical release log.