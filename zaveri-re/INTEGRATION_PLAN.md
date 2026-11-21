# Navrang × Zaveri Bazaar — Integration & App Plan

Goal (from the owner): use the Zaveri Bazaar marketplace data so Navrang can show wholesaler designs to its own customers as **make-to-order products**, take orders from customers, and order the stock from the supplier, in a new **Kotlin app for Android + iOS**, launched on the app stores. Both sides: **customer app + admin app**.

This plan maps the reverse-engineered Zaveri Bazaar surface (see `FINDINGS.md`) onto the Navrang ERP data model (FastAPI + MongoDB; see `backend/app/models/{order,stock,supplier,customer,gold_purchase}.py`).

---

## 1. What we learned in one paragraph

Zaveri Bazaar's retailer app (`in.co.zaveribazaar.retailer`, Flutter/Dart) is a **B2B marketplace**: Navrang (a *Retailer Firm*) browses wholesaler-posted jewellery designs (image, metal, purity/"melting", weight, category), posts urgent requirements (RFQ with photo + description), follows dealers, chats, and orders. The catalog is exactly the raw material for **make-to-order**: a design + purity + weight is what Navrang's customers order and what Navrang procures from the wholesaler. Navrang is already logged into the app as **Navrang jewellers** (WhatsApp 9429576022, Junagadh).

## 2. Target architecture (data strictly separated)

**Hard rule: Zaveri Bazaar data never shares storage, collections, or IDs with Navrang's production data.** One isolated mirror database, one service account, one read-only API prefix. Navrang's production DB keeps only *references* (never copies) to ZB records, and only at the moment a customer order is converted.

```
┌─────────────────────┐      ┌──────────────────────────────┐
│ CUSTOMER APP (new)  │      │ ADMIN APP / ERP (extended)   │
│ Kotlin MP, Android+ │      │ Navrang ERP + new modules    │
│ iOS · browse MTO    │      │  - curated MTO gallery       │
│ gallery · order ·   │      │  - supplier PO queue         │
│ track · pay advance │      └──────────────┬───────────────┘
└──────────┬──────────┘                     │ REST
           │ REST            ┌──────────────▼────────────────┐
┌──────────▼────────────────▼┐ │  NAVRANG PRODUCTION DB      │
│  NAVRANG PRODUCTION API    │ │  orders, stock, customers,  │
│  (FastAPI, MongoDB)        │ │  suppliers, prices          │
└────────────────────────────┘ │  NO zb fields inside these  │
                              └──────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  ZB MIRROR (isolated, own MongoDB database `navrang_zb_mirror`)
│  - zb_catalog_items, zb_suppliers, zb_orders, zb_api_log    │
│  - writable ONLY by the zb-sync service account             │
│  - readable ONLY via /api/zb/* (read-only routes)           │
└──────────────┬──────────────────────────────────────────────┘
               │ ZB API (https://api.zaveribazaar.co.in/api/…)
               │ auth held server-side, never in apps
┌──────────────▼──────────────────────────────────────────────┐
│  ZAVERI BAZAAR (wholesaler catalog, RFQ, order APIs)        │
└─────────────────────────────────────────────────────────────┘
```

Boundary rules:
1. **Separate database** — `navrang_zb_mirror` is never the same Mongo database as Navrang production (`navratna_production`).
2. **Separate service identity** — only the backend `zb_client` holds ZB tokens; no mobile app ever calls ZB or receives a ZB token.
3. **Separate API prefix** — all mirror access via `/api/zb/*`, read-only for apps, write requires the sync worker role.
4. **Reference-only crossing** — production docs may hold a link `zb_sourcing = {mirror_item_id, zb_order_ref}` but never embed ZB payloads. When goods are received, staff create a **normal Navrang StockItem** (with `migration_source = {'type': 'zb_po', 'zb_order_ref': …}` for traceability) — the ZB copy stays in the mirror.
5. **Deletion safety** — wiping the mirror (or ZB access loss) leaves production untouched.

Key decision: **one integration "service account"**. The Navrang backend holds the ZB login (OTP-verified phone 9429576022) and performs all reads/writes as the Navrang firm. The customer/admin apps never need ZB credentials and can never touch the mirror except through curated `/api/zb/*` views.

## 3. Data mapping: Zaveri Bazaar → ZB mirror (not Navrang's collections)

### Why we map, not merge
- The mirror keeps the **wholesalers' view of the world** verbatim (their product_ids, prices, quality).
- Navrang's production keeps **Navrang's view**: its own orders, prices, customers, stock.
- The customer sees a **curated MTO gallery** = production-side references to mirror items (admin approves designs for the storefront; no raw ZB records ever appear).

### New mirror-only collection: `zb_catalog_items` (lives in `navrang_zb_mirror`)

| ZB field (VERIFIED) | Navrang field/collection | Notes |
|---|---|---|
| `product_id`, `post_id` | `zb_product_id` (unique idx) | source-of-truth id for sync + PO |
| `product_name`, `description` | `name`, `description` + `description_english` | |
| `category_id`, `jewellery_type_id` | `category`, `subcategory` (upper-normalized like StockItem) | "Necklace / Plain Gold Jewellery" |
| `metal` (GOLD/SILVER/PLATINUM/DIAMOND) | `metal` enum | Product tab filter |
| `purity` / "Melting" (22K…) | `purity` (reuse `normalize_purity`) | exact ERP normalize function |
| `gross_weight`, `net_weight` | `design_weight_grams` (range "5-5") | make-to-order uses estimate |
| `diamond_quality`, `diamond_weight` | `stones` sub-doc | optional |
| `image_url`, `video_url` | `design_images[]` (download to R2), `video_url` | OrderItem already has `design_images` |
| `dealer_id`, `firm_id`, firm name | `supplier_zb_id`, `supplier_name` (**not** 1:1 with ERP `Supplier`) | see 3.2 |
| `price` / `amount`, `brand` | `price_range`, `brand` | displayed, not billed |
| `created_at`, `updated_at` | `zb_ingested_at`, `last_synced_at` | cron sync |

### 3.1 Make-to-order product (customer view)
A customer-facing "MTO design" is a **production-side record** (`mto_designs`) that *references* one mirror catalog item: `{mirror_item_id, navrang_price_overlay, enabled, sort_order}`. It is created by the admin app when approving a design; it never copies the ZB payload into production collections.

Navrang's own pricing overlay (Navrang-side only, never written into the mirror):
`mto_price = gold_rate(day, purity) × making_billable_weight + making_charge(dealer) + stone_charges` — reuse ERP `calculate_order_totals` (Decimal, `money_utils.py`). Show **Estimated Price**, "6–8 weeks delivery" style promise, and *Design only / With stones* options.

### 3.2 Suppliers: keep ZB firms in the mirror, create a production Supplier only on first purchase
- ZB wholesaler profiles (firm name, contact, WhatsApp, city, specialities, making_charge) live **only in the mirror** (`zb_suppliers`), verbatim from ZB.
- The first time Navrang actually buys from one, create a **normal production `Supplier`** (exhibition/manual flow already exists) tagged `source = "zaveri_bazaar"` + optional `zb_firm_id` reference for traceability.
- ZB-only suppliers are therefore invisible to production bookkeeping until real money moves — zero mixing before that point.

Order flow intent: **customer order → ERP Order → per-item procurement from ZB supplier** (either via ZB API `/create_order/*` or WhatsApp/call handoff — the dealer's WhatsApp number stays in the mirror, never in production).

## 4. ZB API surface to call (VERIFIED endpoints)

- **Catalog read**: `/products`, `/products/categorywise`, `/products/wholesellerwisecategory/`, `/products/fresh-stock`, `/products/tags`, `/products/weight-range`, `/live_stock_product`, `/live_stock_product/info`, `/new_posts/list-by-wholesaler`, `/dealer_profile/index_group_by_firm`
- **RFQ (urgent requirement)**: `/requirement/insert`, `/requirement/update`, `/requirement/delete`, `/requirement_retailer_suggestion`, `/requirement_retailer/status_update`
- **Order (PO to supplier)**: `/create_order/insert`, `/create_order/order_item_add`, `/create_order/update`, `/create_order/order_search`, `/create_order/reminder_change`
- **Auth**: `/m/send-otp`, `/users/verify-otp`, `/users/login-v2`, `/users/me-v2` — header `x-token` + `x-refresh-token`
- **Base**: `https://api.zaveribazaar.co.in/api/` (HTTPS; add TLS pinning bypass NOT needed — no pinning observed)

> Caveat (UNKNOWN): request/response JSON shapes beyond field names need one runtime capture (mitmproxy or a logged-in scripted call) before writing the sync adapter. Recommend a 1-day spike: run the app under mitmproxy on the Vivo phone, record `/products/categorywise` + `/create_order/insert` payloads, and freeze them as OpenAPI test fixtures.

## 5. New backend modules (Navrang FastAPI)

1. `app/services/zb_client.py` — server-side ZB client: login (OTP), token refresh, catalog pull, RFQ post, PO create. All calls logged to the mirror (`zb_api_log`).
2. `app/services/zb_catalog_sync.py` — scheduled job: pull `/products/*` + `/live_stock_product/*`, upsert into **mirror-only** `zb_catalog_items`, mark stale, download images to a separate R2 prefix `zb-mirror/` (never Navrang's image paths).
3. `app/routers/zb_catalog.py` — read-only API over the mirror for the admin app: filters metal/category/purity/weight, search; customer storefront reads only the curated `mto_designs`, never the mirror directly.
4. `app/routers/mto_orders.py` — customer "order this design": creates a normal ERP `Order` with an ItemType = CUSTOM/SOURCED item (description, purity, design weight from the approved MTO design; `design_images` referenced by URL, not copied). The only ZB fingerprint on the production doc is a link `zb_sourcing_ref = mirror_item_id`; all supply-side detail (wholesale price, PO status) stays in mirror `zb_orders` keyed by that reference.
5. `app/routers/supplier_orders.py` — admin side: review procurement queue → one-click open ZB order (API or WhatsApp deep link `https://wa.me/91<dealer>` with prefilled text from ZB's own string `"I got your number from Zaveri bazaar app. I am interested in your product…"`).
6. Audit trail + dry-run rules per ERP convention (state how many docs changed; never silent mass-write).

## 6. The new apps (Kotlin, Android + iOS)

**Recommendation: Kotlin Multiplatform (KMP)** — shared business logic/UI in Compose Multiplatform, single codebase on Android + iOS, satisfying the "Kotlin app for Android and for iOS" requirement.

### Customer app (B2C storefront)
- Browse MTO designs: metal tabs (GOLD/SILVER/PLATINUM/DIAMOND), category filters, purity filter, weight range, image grid — mirrors ZB UX but for Navrang's customers
- Design detail: fullscreen images, estimated price calculator (purity + weight + making), "Order this design", WhatsApp enquiry
- Cart → checkout: customer details (name/phone/address — maps to ERP `Order` customer fields), advance payment (UPI/Razorpay; ERP tracks `total_paid`/`balance_remaining`)
- Order tracking: statuses reuse ERP `OrderStatus` (BOOKED → PRODUCTION → READY → DELIVERED), push via FCM
- Auth: OTP login (reuse ERP user model)

### Admin app (staff side)
- Make-to-order design management: approve/hide designs, set Navrang price overlay, freshness
- Order pipeline: today's new orders, karigar assignment **or** supplier sourcing decision
- Supplier procurement queue: ZB catalog search, quick PO create, WhatsApp handoff, track zb_order_ref → received
- Stock + POS glance (StockItem by tag), supplier GST purchase logging (`SupplierPurchase`)

### Shared KMP modules
`core` (networking, auth, database) → `catalog` → `orders` → `sourcing`; iOS via Compose Multiplatform; Android push = FCM, iOS = APNs.

## 7. App store launch checklist

- [ ] Apple Developer Program ($99/yr) + Android Play Console ($25 one-time) accounts
- [ ] App names: e.g. "Navrang Jewellers" (Android/iOS); unique bundle IDs `in.co.navrangjewellers.*`
- [ ] Privacy policy + Terms hosted (needed by both stores); data collected: name, phone, address, order history
- [ ] Compliance: GST invoice generation in-app (Portals/OCEAN GST via API), BIS hallmarking references, return/exchange policy
- [ ] Icon, screenshots (6.7" + 6.1"), feature graphic, store description (EN + GU + HI)
- [ ] Play: internal testing → closed testing (20 testers, 14 days) → production
- [ ] iOS: TestFlight (90 days) → App Review; demo account email; IDFA declaration "None"
- [ ] KYC/merchant: Razorpay/UPI for customer advances; bank details verified
- [ ] Beta with 10 real customers first; measure order completion before full launch

## 8. Phased delivery

| Phase | Scope | Est. |
|---|---|---|
| P0 | mitmproxy capture of ZB API payloads + frozen fixtures | 1–2 days |
| P1 | Navrang backend: ZB mirror DB (`navrang_zb_mirror`) + sync job + read API | 1 week |
| P2 | MTO order flow in ERP (`sourcing` field, supplier PO queue) | 1 week |
| P3 | KMP customer app MVP (browse → order → track) + admin app (orders + PO) | 2–3 weeks |
| P4 | Payments (advance), notifications, store submission | 1 week |

## 9. Risks / open questions (for owner)

1. **ZB ToS**: does Zaveri Bazaar allow bulk catalog export/API automation for retailers? (Their app has no public API docs observed.) Legal check before building the auto-sync.
2. **Pricing**: ZB catalog shows designs, not rates; final price quoted per deal (WhatsApp/call). The app must show "estimate" until supplier quote is confirmed — replicate as a quote stage.
3. **Breach risk**: keep ZB tokens server-side; never ship them in the mobile app.
4. **Inventory truth**: MTO items have no Navrang stock until received; mark clearly in customer UI.
5. **Customer app backend**: reuse the existing Navrang REST API (auth/users exist) — new app talks only to Navrang, never directly to ZB.