# RFID System — Build Session Record

> **Purpose:** Full record of the RFID hardware decision + build plan, saved into the repo so it
> syncs across machines (iMac ↔ home MacBook) via git. On the MacBook, `git pull` then tell Claude
> Code: **"Read Plans/RFID_BUILD_SESSION.md and let's build the RFID system."**

Session date: 2026-07-15 | Owner: Vraj Anandpara | Shop: Navrang Jewellers, Junagadh

---

## 1. HARDWARE ORDERED (final decisions — locked)

| Item | Model | Price (all-in GST) | Vendor | Status |
|---|---|---|---|---|
| RFID Printer | TSC TH240R (203 DPI, LCD, USB+RS232+Ethernet+USB Host, UHF RFID) | ₹96,250 | Logix Infotech | **PAID** — sealed unit arriving |
| Handheld reader | SEUIC AutoID UTouch2 | ₹51,330 (₹43,500+18%) | SRK Innovations / Radical Global | Paying now |
| RFID tags | 2,000 pcs, 100×36mm jewellery labels, EPC Gen2 | ₹13,570 (₹5.75/pc) | SRK / Radical | Paying now |
| Freight | — | ₹531 | SRK / Radical | Paying now |
| **TOTAL ALL-IN** | | **₹1,64,181** | | |

**Note:** SRK Innovations and Radical Global are the **same company** (spec sheet reads "Radical Global (SRK INNOVATIONS)"). Nagpur-based. GSTIN 27BRIPK3539G1ZN.

---

## 2. WHY THESE CHOICES (so we don't re-litigate)

- **TH240R over TSC T820:** T820 minimum media width is 20mm — cannot physically fit narrow jewellery tags. TH240R min 15mm (10mm with narrow adaptor). TH240R also newer (2023), touchscreen, cheaper. T820 was on an earlier Radical PI — REMOVED / not bought.
- **TH240R over Zebra ZD621R (Tagway package):** ZD621R min width 15mm, can't fit 13mm tags either, cost ₹1.39L, proprietary T12 tags (Alien Higgs 10, lock-in), no public API. Tagway package = ₹2.5L+ with lock-in. **Rejected.** Tagway = Dubai company (Sunny Dey). Politely declined.
- **UTouch2 over Zebra RFD40:** RFD40 is a *sled* — needs a separate ₹40K+ Zebra host phone. UTouch2 is standalone (screen + RFID in one), better battery (11,700mAh), IP67, 2m drop. Standalone wins.
- **100×36mm tags, not 60×13mm:** The 60×13mm needs a 5,000pc MOQ (made-to-order, untested risk = ₹28,750). 100×36mm is in stock at ₹5.75. Used as **hang tags** (string loop) they work for ALL items including rings — no narrow adaptor needed. Narrow adaptor (OP-TH240-0001, ~₹2,500) only needed later IF we move to 60×13mm stick-on tags after testing.

---

## 3. TAG SPECS (what we're encoding)

- Size: 100×36mm label, 80mm liner width, 40mm pitch
- Chip: EPC Class1 Gen2 / ISO18000-6C, NXP UCODE U9 (SRK) — 96-bit EPC
- Frequency: 865–868 MHz (India band)
- **EPC encoding scheme:** `format(tag_number, '024X')` — tag_number zero-padded to 24 hex chars = 96-bit EPC. e.g. tag 14001 → `0000000000000000000036B1`. Reversible: EPC hex → int → tag_number.

---

## 4. READER (UTouch2) — INTEGRATION FACTS

- Android 11 device, standalone. SDK is in `~/Downloads/AUTOID9U+UTouch.zip` (also `(1).zip`).
- SDK contents: `uhf.jar` (SEUIC UHF API), demo source (`com.seuic.uhfdemo`), Android manuals.
- Key API: `com.seuic.uhf.UHFService` — `getInstance()`, `setPower()`, `setRegion(String)`, `getRegion()`, inventory read returns `List<EPC>`.
- **India frequency:** spec sheet default is FCC (902–928 MHz). Demo hardcodes `setRegion("FCC")`. **Must call `setRegion(...)` for India at app startup.** Try "ETSI" then "EU" — use whichever returns true. CONFIRM exact string with SRK. Dealer says device sold 1000+ in India (authorized Zebra+SEUIC partner) so India operation is fine.
- Build the Android app in Android Studio (spec sheet confirms Android Studio support).

---

## 5. CODEBASE STATE (what's already done)

**DONE (committed):**
- Billing bug fixed — `backend/app/routers/billing.py` lines 749, 1646, 2072: was querying stock by non-existent `barcode` field, now uses `{"id": str(item["barcode"])}`. Stock items were never getting marked sold — now fixed.
- RFID fields added to `backend/app/models/stock.py`: `rfid_epc`, `rfid_tid`, `rfid_encoded_at` on both `StockItem` (lines ~112-114) and `StockItemUpdate` (lines ~205-207).

**Reference (existing, works):**
- `GET /api/stock/{tag_number}/zpl` — ZPL label generator for old Zebra ZD220 (81×12mm, Code128). Reference pattern for the new TSPL endpoint.
- Old `Print Tag.app` (Automator) — was for Online Munim + ZD220, fetches .prn and `lp -d ... -o raw`. Reference for the new print bridge architecture.
- Stock module frontend: `frontend/src/pages/StockList.js`, `StockEntry.js` — tag numbers 14000+, print label buttons.

---

## 6. BUILD PLAN (start here at home) — ~9 working days

**P0 — Backend RFID logic (~3 days, no hardware needed):**
1. `GET /api/stock/{tag_number}/tspl` — TSPL2 label + RFID write command (`RFID "EPC","WRITE",...` encoding tag_number as 96-bit EPC). Mirror the existing ZPL endpoint layout for 100×36mm.
2. `POST /api/stock/rfid/scan` — accepts list of EPC hex from UTouch2, decodes → tag_number → returns matched stock items (present/missing/unexpected).
3. `PATCH /api/stock/{tag_number}/rfid` — saves `rfid_epc` + `rfid_tid` back after a verified encode.
4. Add `stock_items` indexes for `rfid_epc`, `rfid_tid`.

**P1 — iMac print bridge (~1.5 days, first real print):**
- Python service on shop iMac. Listens for print jobs (poll backend or WebSocket via existing Redis). Sends raw TSPL to TH240R over shop WiFi TCP port 9100 (or `lp -d TSC_TH240R -o raw`).
- Printer needs fixed IP (router DHCP reservation via MAC on sticker).

**P2 — Frontend print button (~1 day):**
- "Print RFID Tag" button on StockList + StockEntry. Calls print job → bridge → printer.

**P3 — Android app for UTouch2 (~3–4 days, needs device on desk):**
- Uses uhf.jar. On startup `setRegion` India. Trigger = inventory read. POSTs EPCs to `/api/stock/rfid/scan`. Shows results on device screen.

**P4 — Inventory screen (~1.5 days):**
- Dashboard: scanned vs expected. Present / missing / unexpected. "Last seen" per item.

---

## 7. CRITICAL SAFETY RULE (non-negotiable)

**Silent encode failure** — printer can report success while the chip is blank. That item then vanishes from all scans silently. Expect 4–10 bad tags per 200.

**Mandatory verify step built from day one:** Print tag → immediately scan with UTouch2 → only mark item as tagged in DB if scanner reads back the correct EPC. Failed tags auto-flagged for reprint. NOT optional.

**Day-one test before any real tagging:** Print 5 tags, scan each, confirm chip matches label. If any fail, fix the TSPL RFID command syntax before tagging a single real item.

---

## 8. WHAT VRAJ DOES BEFORE BUILD

1. Pay SRK for UTouch2 + 2,000 tags. Get tracking.
2. Reserve fixed IP for TH240R on shop router (MAC on sticker under printer). Note the IP.
3. Confirm TH240R is on shop WiFi.
4. When UTouch2 arrives — first task is the 5-tag encode test. Don't let staff use it before that.

---

## 9. 5-YEAR COST (no surprises)

- Upfront all-in: ₹1,64,181
- Year 1 running: ~₹4,693 (tags + ribbon, warranty covers repairs)
- Years 2–5: ~₹9,693/yr (tags + ribbon + ~₹5K maintenance)
- 5-year total: ~₹2,07,646
- Savings from faster counts + fewer billing errors: ~₹42,000/yr

---

## RESUME COMMAND (say this on the MacBook after `git pull`)

> "Read Plans/RFID_BUILD_SESSION.md — let's build the RFID system, start with the backend TSPL endpoint (P0)."
