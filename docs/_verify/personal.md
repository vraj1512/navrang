# personal md verification

Verified against HEAD `395c454b` (2026-10-27). Group: `personal md/` (12 files, not 11).

## OPEN

- [PERSONAL-01] Personal identifiers committed and pushed to GitHub
  - Claim: Personal phone numbers, date/time of birth, and devices are recorded in the knowledge base.
  - Source: `personal md/About_Vraj_Anandpara.md:255-257`, `personal md/About_Vraj_Anandpara.md:337-339`, `personal md/Health_Lifestyle_Goals.md:6-8`, `personal md/Vedic_Astrology_Profile.md:7-9`
  - Evidence: all 12 files are tracked (`git ls-files "personal md"` = 12) and were committed as `b5e95663` / `462b62c2`; origin is `https://github.com/vraj1512/navrang.git`. Anonymous `GET https://api.github.com/repos/vraj1512/navrang` returns 404, which means private or non-existent, so public exposure is unconfirmed.
  - Why still open: repository visibility cannot be established from the checkout, and even in a private repo the numbers now live in permanent git history.
  - Next action: confirm the GitHub repo is private (or make it private), then move these numbers out of the repo and purge `personal md/` from history with `git filter-repo` if any exposure window existed.
  - Verification: external

- [PERSONAL-02] White-label launch window (Apr-Aug 2026) has passed with no tenancy code
  - Claim: Karat ERP white-label launch is scheduled April-August 2026 with first external customers.
  - Source: `personal md/SaaS_Projects.md:18`, `personal md/SaaS_Projects.md:68-70`, `personal md/About_Vraj_Anandpara.md:144-145`
  - Evidence: `rg -in "tenant|organization_id" backend/app` returns no matches; there is no branch/organisation model (`rg -in "branch" backend/app` only finds the challan type "Branch Transfer" at `backend/app/models/challan.py:27`). Current HEAD is 2026-10-27, past the stated window.
  - Why still open: the launch was never started in code and no revised date or kill decision is recorded anywhere in the repo.
  - Next action: decide whether to build tenant isolation now or re-date/drop the white-label plan, and record the decision in `personal md/SaaS_Projects.md`.
  - Verification: repo (decision itself is external)

- [PERSONAL-03] "In production at nj.zexus.co" is not verifiable from the repo
  - Claim: Karat ERP is live at Navrang Jewellers on `nj.zexus.co` with continuous production use.
  - Source: `personal md/Navrang_Jewellers.md:109-113`, `personal md/About_Vraj_Anandpara.md:143-146`, `personal md/Entrepreneurial_Journey.md:72-77`
  - Evidence: `CLAUDE.md:12-13` asserts `https://nj.zexus.co/VERSION` = `1943d20` and `https://api.nj.zexus.co/health` = ok, but a doc is not proof and no test covers deployment.
  - Why still open: live deployment state lives outside the repo.
  - Next action: curl `https://nj.zexus.co/VERSION` and `https://api.nj.zexus.co/health` and compare against HEAD `395c454b`; record the result.
  - Verification: external

- [PERSONAL-04] "First paying client by March 20, 2026" is an expired, unmeasured goal
  - Claim: Emerald Horizons LLC target is one paying client, $1,500-$5,000, by 20 March 2026.
  - Source: `personal md/CLIENT_ACQUISITION_MASTERPLAN.md:3`, `personal md/START_HERE.md:109-135`, `personal md/LEADS_TRACKER.md:10-21`
  - Evidence: `personal md/LEADS_TRACKER.md` is still an empty template (all pipeline counts 0, no Won/Lost rows) while HEAD is 2026-10-27.
  - Why still open: revenue and client state are live business data, and the tracker was never filled in.
  - Next action: either close the 30-day plan as missed/superseded or re-date it, and populate the tracker with actual outcomes.
  - Verification: external

## FIXED

None.

## STALE

- [PERSONAL-05] Deployment stack is not Render + MongoDB Atlas
  - Claim: Tech stack is "Render (FE+BE), MongoDB Atlas, Cloudflare R2".
  - Source: `personal md/SaaS_Projects.md:20`, `personal md/About_Vraj_Anandpara.md:146`, `personal md/Navrang_Jewellers.md:119-122`
  - What is true now: deployment is a VPS running Docker Compose, with a local `mongodb` service (`docker-compose.yml:12`) and `deploy.sh:13-30` documenting `~/navrang` on the host and the compose project `navrang`; there is no `render.yaml` anywhere and no `onrender.com` reference in the tree. Only the Cloudflare R2 part still holds (`backend/app/config/__init__.py:79-84`).

- [PERSONAL-06] Customer portal is listed as "in development" but shipped
  - Claim: "Customer portal (installment tracking)" is a feature in development.
  - Source: `personal md/SaaS_Projects.md:35`, `personal md/Navrang_Jewellers.md:165`
  - What is true now: a public order-tracking portal shipped in commit `1bad152a` (2025-12-28), exposed at `frontend/src/App.js:184` and served by `backend/app/routers/customer_portal.py:31` (`track_order` at `:98`, `get_order_details_secure` at `:159`). It covers order tracking only; no installment view exists (`rg -n "install" backend/app/routers/customer_portal.py` returns nothing), so the installment part is still genuinely absent.

## DUPLICATE

- [PERSONAL-07] Emerald Horizons pricing tables repeated verbatim across four files
  - Duplicate of: [PERSONAL-21]
  - Source: `personal md/START_HERE.md:56-73`, `personal md/CLIENT_ACQUISITION_MASTERPLAN.md:28-49`, `personal md/SaaS_Projects.md:200-223`, `personal md/About_Vraj_Anandpara.md:172-177`

- [PERSONAL-08] Karat ERP profile repeated three times
  - Duplicate of: [PERSONAL-16]
  - Source: `personal md/About_Vraj_Anandpara.md:137-153`, `personal md/SaaS_Projects.md:7-70`, `personal md/Navrang_Jewellers.md:109-124`

- [PERSONAL-09] 30-day sprint plan repeated in three files
  - Duplicate of: [PERSONAL-04]
  - Source: `personal md/START_HERE.md:109-135`, `personal md/CLIENT_ACQUISITION_MASTERPLAN.md:150-214`, `personal md/WEEK1_CONTENT_CALENDAR.md:1-300`

- [PERSONAL-10] Device list repeated
  - Duplicate of: [PERSONAL-01]
  - Source: `personal md/About_Vraj_Anandpara.md:249-261`, `personal md/Health_Lifestyle_Goals.md:5-11`

- [PERSONAL-11] Multiple-intelligence scores repeated
  - Duplicate of: [PERSONAL-23]
  - Source: `personal md/Skills_and_Intelligence.md:9-76`, `personal md/Vedic_Astrology_Profile.md:241-253`

## NON-ACTIONABLE

- [PERSONAL-12] About_Vraj_Anandpara profile
  - Source: `personal md/About_Vraj_Anandpara.md:1-357`
  - Reason: personal | background

- [PERSONAL-13] Entrepreneurial_Journey timeline
  - Source: `personal md/Entrepreneurial_Journey.md:1-215`
  - Reason: personal | background

- [PERSONAL-14] Health, lifestyle and marriage goals
  - Source: `personal md/Health_Lifestyle_Goals.md:1-146`
  - Reason: personal

- [PERSONAL-15] LEADS_TRACKER empty template
  - Source: `personal md/LEADS_TRACKER.md:25-190`
  - Reason: personal

- [PERSONAL-16] Navrang Jewellers business profile and product range
  - Source: `personal md/Navrang_Jewellers.md:1-188`
  - Reason: background

- [PERSONAL-17] START_HERE master index and daily routine
  - Source: `personal md/START_HERE.md:1-216`
  - Reason: README | personal

- [PERSONAL-18] Twitter growth strategy
  - Source: `personal md/Twitter_Strategy_2026.md:1-273`
  - Reason: personal | background

- [PERSONAL-19] Vedic astrology profile and remedies
  - Source: `personal md/Vedic_Astrology_Profile.md:1-319`
  - Reason: personal

- [PERSONAL-20] Week 1 content calendar drafts
  - Source: `personal md/WEEK1_CONTENT_CALENDAR.md:1-397`
  - Reason: personal

- [PERSONAL-21] Client acquisition strategy and outreach scripts
  - Source: `personal md/CLIENT_ACQUISITION_MASTERPLAN.md:1-478`
  - Reason: personal | background (the only dated goal is tracked as [PERSONAL-04])

- [PERSONAL-22] Five micro SaaS ideas in validation
  - Source: `personal md/SaaS_Projects.md:74-192`
  - Reason: background — no owner, date, or acceptance criterion is stated for any idea

- [PERSONAL-23] Skills and intelligence inventory
  - Source: `personal md/Skills_and_Intelligence.md:1-183`
  - Reason: personal | background
