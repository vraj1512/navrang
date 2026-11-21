# Zaveri Bazaar Retailer App — Reverse Engineering Findings

Analyzed: `in.co.zaveribazaar.retailer` v2.8.1 (code 96), pulled from the Vivo phone, Nov 21 2026.
Method: REA (ADB device + APK evidence), jadx (Java shell), Dart AOT string-pool analysis (`libapp.so`), live UI walkthrough on the phone.

---

## 1. What the app is

**Zaveri Bazaar is a B2B jewellery marketplace.** It connects:

- **Retailers** (jewellers like Navrang) — the user of this app ("Retailer Firm")
- **Wholesalers / suppliers** (the "Dealers", "Wholesalers", "suppliers" shown throughout) — who post live product designs, run fresh-stock alerts, and accept orders

The retailer app is where Navrang as a shop **sources jewellery to fulfil make-to-order business**: browse wholesaler catalogs, post urgent requirements (RFQ), chat, and create purchase orders. There is **no consumer (B2C) storefront in this app** — it is the supplier-procurement side.

App registered to: **Navrang jewellers** (WhatsApp `9429576022`, Junagadh, Gujarat 362001, firm type "Retailer Firm").

## 2. Tech stack (VERIFIED from APK)

| Layer | Technology |
|---|---|
| UI framework | **Flutter** (Dart AOT, engine build `d947dcd6…`, Dart snapshot `97ff04a7…`) |
| Project name | `sonaar_retailer` (`package:sonaar_retailer/...`) |
| HTTP | **Dio** + interceptors (`dio_provider.dart`, `api_error_interceptor`, `api_call_logger`, `dio_cache_service`) |
| Realtime chat | **Socket.IO** client at `http://139.59.43.192:11551` (plus `/socket.io`), used for chat + live events |
| Auth headers | `x-token`, `x-refresh-token` (custom, not Bearer) + `device_id`, FCM token |
| Push | Firebase Cloud Messaging (`com.google.android.c2dm`), badge libs |
| Local storage | `sqflite` (SQLite; e.g. `CREATE TABLE notifications(...)`), `flutter_secure_storage` (token), shared prefs |
| State | Bloc pattern (`features/*/bloc`, `*_event/state/repository`), services layer (`services/*_service.dart`) |
| Misc plugins | `in_appwebview`, `syncfusion` (grids/charts), `image_picker`/`ucrop`, contact picker, `app_links` (deeplinks `zaveribazaar.co.in/applink/?id=`), whatsapp links, pdf/view, video (youtube_player), `awesome_notifications` |
| Analytics | Firebase Analytics, custom track endpoints (`/post_track/insert`, `/product_track/insert`, `/search_track/insert`) |
| Min/target SDK | minSdk 24, targetSdk 36 (Android 16) |

## 3. Backend surface (VERIFIED — 214 endpoint paths in Dart pool)

- **API base**: `https://api.zaveribazaar.co.in/api/` (+ `https://api.zaveribazaar.co.in` for some)
- **AI image search**: `https://chat-ai-py.zaveribazaar.co.in/api/v1/elasticsearch/search-documents` and `https://api.zaveribazaar.co.in/api/chat-ai/{start, search-product-by-product-id}`
- **Firebase RTDB**: `https://zaveri-bazaar-ae390.firebaseio.com` (config/FCM)
- **Web**: `https://zaveribazaar.retailer.in/r/wholesaler-firms/`, `https://zaveribazaar.co.in`

### Endpoint inventory by domain

**Auth / user**
`/login`, `/users/login-v2`, `/m/send-otp`, `/users/verify-otp`, `/m/new-quick-register`, `/m/get-city`, `/m/user-log-by-id`, `/users/me`, `/users/me-v2`, `/users/me/password`, `/users/fcm_token_update`, `/users/get_user_new_token`, `/users_channel`, `/users_channel/insert|delete`, `/user-contacts/sync`, `/user-contacts/get_contacts_detail_new2`

**Home feed (personalised segments)**
`/home/fresh-stock-alerts`, `/home/jewellery-concepts`, `/home/new-from-explored`, `/home/recommended-for-you`, `/home/relevant-suppliers-home`, `/home/similar-products`, `/home/suppliers-near-you`, `/home/wholesalers-of-state`

**Products / catalog**
`/products`, `/products/categorywise`, `/products/cities`, `/products/fresh-stock`, `/products/product_subcategory_list`, `/products/recommended`, `/products/supplier-stock-updates`, `/products/tags`, `/products/weight-range`, `/products/wholesellerwisecategory/`, `/live_stock_product`, `/live_stock_product/info`, `/live_stock_product/get_view_status`, `/stock-updates/track`, `/similar`, `/jewellery_type/list`, `/jewellery_category_type/list`, `/jewellery_category_type/filter_by_type`, `/diamond_quality`, `/categories`, `/subcategory`(page-level), `/brands/`, `/brands/product`, `/brands/short_list`, `/brand_authorised_distributor`, `/brand_distributorship`, `/brands/wholesellerwisecategory`, `/certificate`, `/coin_master`, `/gram`, `/machinery_allied`, `/machinery_allied/info`, `/machinery_category_type`, `/machinery_type`

**Dealers / wholesalers**
`/dealer_profile/index_group_by_firm`, `/dealer_recommended`, `/dealer_type/list`, `/retailer_dealer`, `/retailer_dealer/insert`, `/wholesaler_following/request_following`, `/wholesaler_following/accept`, `/wholesaler_following/ignore`, `/association_follow/insert|delete`

**Posts / feed**
`/new_posts`, `/new_posts/`, `/new_posts/explore_list`, `/new_posts/list-by-wholesaler`, `/association_post`, `/association_post/info`, `/association_post/like`, `/association_post/delete_like`, `/association_post_tag`, `/premium_posts/short_list`, `/premium_products/short_list`, `/video`, `/advertisement`

**Requirements (RFQ)**
`/requirement`, `/requirement/insert|update|delete`, `/requirement/requirement_search`, `/requirement_retailer/insert|update|delete|info`, `/requirement_retailer_suggestion`, `/requirement_retailern`, `/requirement_retailer/status_update`

**Orders (purchase from suppliers)**
`/create_order`, `/create_order/insert`, `/create_order/update`, `/create_order/delete`, `/create_order/order_search`, `/create_order/order_item_add`, `/create_order/order_item_update`, `/create_order/order_item_delete`, `/create_order/order_item_image_delete`, `/create_order/reminder_change`

**Cart**
`/user_cart/insert`, `/user_cart/user_cart_count`

**Retailer firm / own storefront**
`/retailer_firm/insert|update|delete|info`, `/retailer_firm/create_new_retailer_firm_user`, `/retailer_collection/insert|delete|info`, `/retailer_collection/retailer_collection_product_add|remove`, `/retailer_stock/insert|update`, `/retailer_stock/last_stock_item_id`, `/retailer_stock/total_stock`, `/retailer_stock/total_sold_stock`

**Schemes / vouchers (deposit schemes, Navrang-style chit schemes)**
`/schememaster/index|info|insert|update|delete`, `/dipositeschememaster/index|info|insert|update|delete`, `/voucher_master/user_voucher_list`, `/voucher_issue_master/claim_voucher|info|insert`, `/partysmaster/index|info|insert|update`, `/paymentschedule/index|info|change-status`

**Payments / wallet / billing**
`/payment_mode`, `/payment_mode/insert`, `/payment_confirmation/info`, `/transaction/index|insert|update|delete`(and `/transactions`), `/withdrawal_request/insert`, `/billing/index|insert|update|delete`, `/wallet` (page), `/payment_mode_detail`

**Chat**
`/chat`, `/chat/user_list`, `/users_channel/insert|delete`, `/new_chat` (page)

**Misc business**
`/mumbai_visit/insert|delete`, `/exhibition/show_exhibition`, `/exhibition/show_exhibition_exhibitor_list`, `/exhibition/exhibition_visitor_info`, `/exhibition_requirement/insert`, `/exhibition_requirement/exhibition_requirement_invite`, `/proposal`, `/proposal/proposal_interested_retailer`, `/repairing/insert|update|delete`, `/label_manager/insert|delete`, `/primary_label`, `/follows`, `/channels`, `/channels/info`, `/bookmark/`, `/cities/states`, `/status`, `/stock_group`, `/stock-updates/track`, `/main`, `/user_interest`, `/user_interest/info`, `/notifications/digest-opened?user_id=`

## 4. Data model (VERIFIED field names from Dart pool)

**Core product/listing**
`product_id`, `product_name`, `category_id`, `jewellery_type_id`, `dealer_id`, `firm_id`, `user_id`, `post_id`, `metal` (GOLD/SILVER/PLATINUM/DIAMOND), `purity` ("Melting": 22K etc.), `gross_weight`, `net_weight`, `diamond_quality`, `diamond_weight`, `price`, `amount`, `total`, `image_url`, `video_url`, `video`, `description`, `created_at`, `updated_at`, `brand`

**Order**
`create_order_id`, `order_item_id`, `order_item`, `order_book`, `delivery_date`, `advance`, `balance_amount`, `payment_mode_id`, `payment_mode_detail`

**Requirement**
`requirement_id`, `requirement_type` (Single Piece / Bulk Purchase), `requirement_of`, `quantity`, `melting`, `reference photo`, `create_urgent_requirement`, `send_requirement`

**Live stock / fresh stock**
`live_stock`, `live_stock_id`, `live_stock_count`, `live_stock_product`, `total_live_stock_count`, `premium_digest`, `Stock Update`

**Auth/storage**
`token`, `refresh_token`, `x-token`, `x-refresh-token`, `device_id`, `user_id`, `fcm_token_update`

## 5. Observed flows (live on the phone, logged in as Navrang)

### 5.1 Home (`pages/main_page.dart`, 4 tabs: Home · Feed · Product · Profile)
- Header: search bar, notifications bell, drawer ("Open navigation menu")
- **Quick Actions**: What's New · All Products · Urgent Requirement · Find Dealers
- Region strip: "Wholesalers of Gujarat" with counts (94 dealers / 6K designs / 59 …)
- Segments (each backed by a `/home/*` endpoint): Recommended For You, Fresh Stock Alerts ("**Fresh Live Stock**"), Jewellery Concepts, New From Explored, Relevant Suppliers, Suppliers Near You, Wholesalers Of State, Similar Products
- Cards: **Search by Image** ("Upload a photo to find similar jewellery from our suppliers"), **Planning a Mumbai Visit?** (wholesaler meetup registration)

### 5.2 Product catalog (Product tab → `pages/product_view.dart`)
1. Metal tabs: **GOLD · SILVER · PLATINUM · DIAMOND**
2. Category grid: Necklace, Mangalsutra, Bangles, Kada, Bracelet, Chains (scroll for more)
3. Product grid, **grouped by wholesaler firm**, each card shows: product image, firm name, **Melting** (purity, e.g. 22K), **Weight** (g)
4. Filters: Jewellery Type · Sub Category · Weight
5. **Product detail** (`pages/product_view.dart`): fullscreen image, category + sub-category, post date, seller firm row, Melting, Weight, **WhatsApp + Call buttons** to the wholesaler, bottom action bar (order/share)

Key: the catalog is essentially **designs posted by wholesalers with melting + weight**, i.e. the raw material for **make-to-order** fulfilment.

### 5.3 Post a Requirement (RFQ) — Home → Urgent Requirement
Stepper form (`pages/requirement/Requirement_create.dart`):
1. **What do you need?** → Single Piece (one item) | Bulk Purchase (multiple quantity)
2. **Jewellery Type** → GOLD / SILVER / PLATINUM / DIAMOND
3. **Reference Photo (optional)** — "Helps suppliers understand your need better"
4. **Describe your requirement** — "More detail = better supplier matches"

Posted via `/requirement/insert` (+ `/requirement_retailer/insert`), suggestions via `/requirement_retailer_suggestion`.

### 5.4 Profile (Navrang jewellers)
- WhatsApp number `9429576022`, Office name, Address (Junagadh, Gujarat 362001), Year of establishment, **Collection: Retailer Firm**
- Edit profile, Update Interest (melting/purity preferences: "Select the melting / purity you prefer for each jewellery type… helps us show you the most relevant suppliers")
- Firm tools backed by endpoints: **Collection** (`/retailer_collection/*`), **Stock** (`/retailer_stock/*`), **Orders** (`/create_order/*`), **Schemes** (`/schememaster/*`, `/dipositeschememaster/*`), **Wallet** (`/transaction/*`, `/withdrawal_request/*`), **Billing** (`/billing/*`), **Repairs** (`/repairing/*`), **Parties** (`/partysmaster/*`)

## 6. Business model interpretation (INFERRED)

- Wholesalers pay Zaveri Bazaar to reach retailers (premium posts/products, distributor requests, brand pages, ads `/advertisement`).
- Retailers get: free catalog browse, RFQs, chat, order book, live-stock alerts — and are routed to **WhatsApp/call/offline** for the actual deal (marketplace communication, no in-app payment for purchases observed; wallet exists for other balances such as voucher/scheme claims).
- Navrang's role: **retailer**. The data Navrang sees = wholesalers' product designs (image, metal, purity/melting, weight, category) + wholesaler firm profiles (location, contacts, following).

## 7. Files / artifacts produced

| Artifact | Contents |
|---|---|
| `pulled/in.co.zaveribazaar.retailer/` | Full APK set (base + splits), sha256 recorded |
| `apk-x/libapp.strings.txt` | Full Dart AOT string pool (~46k lines) |
| `apk-x/endpoints.txt` | 214 endpoint paths |
| `sonaar_files.txt` | 359 internal Dart source paths (features/services/pages/models) |
| `all_pkg_files.txt` | Package URIs for all Flutter packages |
| `dart_aot.json` | REA Dart AOT section/string-pool evidence |
| `jadx-out/` | Java/Kotlin shell decompilation (Flutter plugin layer) |
| `screens/` | Captures: home, product tab, product list, product detail, RFQ form, profile |