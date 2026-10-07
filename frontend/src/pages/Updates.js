import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Sparkles, Bug, Shield, Wrench, Package, Zap, Search, ChevronDown, ChevronUp } from 'lucide-react';
import CHANGELOG from '../CHANGELOG_FRONTEND';

// ─── Changelog Data (generated from git history) ─────────────────────────────
// Each entry explained like a 5-year-old would understand

const UPDATES = [
  { type: 'fix', title: 'Product photo shows on Find My locate. Batch tally raised to 5000 pieces.', desc: 'The product photo now appears above the product name when you search one tag and open the locator. The gun can now scan up to 5,000 tags in one tally session instead of stopping at 500. TID-only mismatches no longer block tally completion when the tag itself was found.', commit: '8ec2ff49' },
  { type: 'fix', title: 'Find My Tag beeps to the stacked box', desc: 'On the handheld, search one tag then press the trigger. A faster beep means that stack of boxes. Open that box. The gun cannot point like a phone Find My. Add Stock stays off the gun. Daily tally still waits until you start it.', commit: 'df4a59b8' },
  { type: 'fix', title: 'SEUIC gun RFID works again and no longer adds stock', desc: 'The handheld now matches the gun’s real UHF library, so Device diagnostics can open the radio. Add Stock was removed from the gun. Daily tally waits until you start it. Find My Tag searches one product instead of loading the whole shop.', commit: 'b6b416f2' },
  { type: 'fix', title: 'Quotations keep rounded 21K rates and HM percentage charges', desc: 'Quote-only gold rates round to the nearest ₹10, earring/tops pair quantities stay correct, and IE1 HM stamp/process percentage charges update when the quote base changes and survive reopening a saved quote.', commit: 'abcb70de' },
  { type: 'feat', title: 'Supplier Gallery viewer: browse supplier photos in one place', desc: 'A new Supplier Gallery page shows all jewellery photos linked to suppliers, with a secure image proxy so photos load even when stored privately. Fewer trips to the image manager to check what a supplier sent.', commit: 'd1744a2d' },
  { type: 'fix', title: 'Supplier cleanup no longer breaks on old photo links', desc: 'Purging a supplier failed with an error when their photos were stored with the older image-link format. The parser now understands both formats, so supplier records can be cleaned up completely.', commit: '871efdb6' },
  { type: 'feat', title: 'Owner can record jewellery without a purchase voucher', desc: 'The owner account can now complete a jewellery entry without attaching a voucher photo. Every other staff member still must attach one, so the paper trail stays required where it matters.', commit: '63019928' },
  { type: 'fix', title: 'No-voucher flow shows the right steps for each person', desc: 'When vouchers are skipped (or required), the entry wizard now moves through the correct steps for owners and non-owners instead of getting stuck on a hidden screen.', commit: '26be995a' },
  { type: 'feat', title: 'Cleaner sidebar and dashboards', desc: 'Navigation was reorganized: admin tiles moved to the Dashboard, Admin Panel and Command Center were tidied, and staff see a shorter menu with only what they use.', commit: '85e8a38d' },
  { type: 'feat', title: 'Hallmark rate updated to the new BIS rule (₹75 per piece)', desc: 'The BIS hallmarking charge is now ₹75 per physical piece everywhere: stock entry (single and batch), old-stock calculator (ring ₹75, Tops ₹150, pendant set ₹225) and POS addon defaults. The system enforces the statutory rate automatically; pieces saved before this change keep their original ₹45 charge.', commit: 'pending' },
  { type: 'feat', title: 'Safely clear bills you don\'t keep', desc: 'Admins now have a Clear button on protected-workspace bills. Clearing removes the bill document forever but does NOT give advance money back or re-open stock — the sale stays recorded as completed. The old Delete button is hidden for these bills so the mistake that silently returned customer advances can never happen again.', commit: 'pending' },
  { type: 'feat', title: 'Link an existing bill to a product', desc: 'Admins can now connect a finalized bill to an in-stock item from Stock Items, so the piece is marked Sold even when a part (like a hook) was removed and the weight changed. You can search finalized bills and preview their items with weights before linking, the product keeps both weights — the original stock weight and the billed weight — and its hallmark number flows into the hallmark library for future reuse.', commit: 'pending' },
  { type: 'fix', title: 'CA Pack download fixed', desc: 'Downloading the invoice pack for the CA failed with an internal error before any file was made. The pack now builds and downloads normally.', commit: 'pending' },
  { type: 'fix', title: 'Old stock import and single-item stock saving fixed', desc: 'Saving a product from the Old Stock Import screen (and any single-item stock entry) was rejected with a form error. The hidden leftover field is no longer sent, so imports go through cleanly.', commit: 'pending' },
  { type: 'fix', title: 'Background jobs and caching reconnected', desc: 'A wrong Redis password was stopping the scheduler from running its hourly jobs. The connection is corrected, so automatic cleanups and caching now work again.', commit: 'pending' },
  { type: 'feat', title: 'Stock remembers melting, wastage and rate per category', desc: 'When you pick a category, the app now auto-fills the melting, wastage and selling percentage you used last time for that category. A clear Gold / Silver switch now sits at the top of the form so you always know which metal you are adding. You can still change any value for a single item.', commit: 'pending' },
  { type: 'feat', title: 'Add silver stock from Jain Ornament', desc: 'Staff can now add silver items alongside gold. Silver uses its own tag numbers (starting at 11001), needs no hallmark, and asks for a selling percentage instead of gold purity. The system prints RFID tags for silver automatically.', commit: 'pending' },
  { type: 'fix', title: 'Keep the app reliably online during busy periods', desc: 'A technical traffic-safety update was rebuilt in a safer way, so the app starts reliably while still slowing abusive bursts of requests.', commit: 'c4660976' },
  { type: 'fix', title: 'Stop duplicate invoices when saving a bill', desc: 'If the network hiccups while creating a draft, the same bill is returned instead of making 10 copies. Also fixes the rare customer-contact collision that used to break the save.', commit: '1fc8d342' },
  { type: 'shield', title: 'Security hardening pass completed', desc: 'Fixed XSS holes in invoices, delivery pages, and GST reports; added traffic-abuse protection; moved session tokens to full hash; separated gallery encryption key; secured Redis with a password and removed MongoDB host port exposure.', commit: 'c77243f4' },
  { type: 'fix', title: 'Find old stock by barcode number', desc: 'Numeric searches such as 13060 now match imported barcodes while category buttons continue to narrow the results.', commit: '1d156369' },
  { type: 'fix', title: 'Keep existing stock visible after RFID updates', desc: 'Legacy stock records created by bulk RFID printing no longer cause the stock list to fail loading.', commit: '872245ff' },
  { type: 'feat', title: 'Search old stock by weight', desc: 'Choose a category such as TOPS, type a gross weight like 5.04, and find matching imported products quickly.', commit: '36e0f752' },
  { type: 'fix', title: 'Mark existing RFID tags from the stock item', desc: 'Admins can now mark an already-printed physical tag as ready directly on an existing stock item, without reprinting it.', commit: '03a826a2' },
  { type: 'fix', title: 'Recover already-printed RFID tags without reprinting', desc: 'Old stock import now has an existing-tag option. It skips the printer and lets the SEUIC scanner verify the physical RFID tag directly.', commit: '226ba603' },
  { type: 'fix', title: 'Saved stock photos load correctly', desc: 'Photos chosen from Browse uploads now remain attached and display on the stock item after saving.', commit: 'c9cfea58' },
  { type: 'fix', title: 'Uploaded stock photos show previews', desc: 'The Browse uploads gallery now loads photo previews the same way as the R2 image manager, including images stored in private R2 storage.', commit: 'dd9cc809' },
  { type: 'feat', title: 'Browse uploaded photos while adding stock', desc: 'The stock photo field now has a "Browse uploads" button that shows recent R2 uploads not yet linked to any item, newest first, so you can recover and attach photos from a bag scan or bulk upload.', commit: '1a8111fe' },
  { type: 'fix', title: 'Tag counter resets safely', desc: 'The tag counter now updates the sequence used for new stock and refuses unsafe backward or concurrent resets.', commit: 'ff61f657' },
  { type: 'fix', title: 'Stock printing controls now work end to end', desc: 'Bulk print uses the correct printer queue, tag numbers are encoded correctly, and the tag counter now updates the number sequence that new stock actually uses.', commit: '7cc2a809' },
  { type: 'fix', title: 'Print mode toggle works again', desc: 'The stock settings switch now saves the enabled or disabled print mode correctly.', commit: '7aada109' },
  { type: 'fix', title: 'Invoice photos are protected from accidental removal', desc: 'An image is kept in storage while any other invoice still uses it, preventing one invoice cleanup from breaking another invoice photo.', commit: 'ba4cd3b1' },
  { type: 'feat', title: 'Preview and replace invoice photos', desc: 'Click an invoice item photo to open a larger preview, upload a replacement, or choose another existing product image.', commit: 'b6d5055c' },
  { type: 'fix', title: 'Invoice photos load again', desc: 'Existing invoice item photos are now recognized by the secure image link, so valid product photos do not appear missing after an update.', commit: '13b46332' },
  { type: 'fix', title: 'IE1 billing checks only real post-July HUIDs', desc: 'Items without a HUID can be billed normally. Items with a HUID issued from July 1, 2026 need admin approval before final billing.', commit: 'e004475c' },
  { type: 'fix', title: 'Mistaken approval requests can be cancelled', desc: 'The person who submitted a request can now reject it to cancel the request; approving your own request remains blocked.', commit: 'd0c334ac' },
  { type: 'feat', title: 'Find stock by product size', desc: 'Stock Items now lets you combine a product search such as Ladies Ring with an exact size such as 14.', commit: '3b46bc5d' },
  { type: 'fix', title: 'App loads again after a deployment problem', desc: 'A caching rule added in the last update used a pattern the web server could not read, which stopped the app from opening. The rule is corrected and the app loads normally.', commit: 'pending' },
  { type: 'infra', title: 'Database is given time to finish starting up', desc: 'After an unexpected shutdown, the database needs a few minutes to check its files before it can accept work. The system now waits for that instead of treating a recovering database as a failed one.', commit: 'pending' },
  { type: 'fix', title: 'Shop workflows keep the right records and messages', desc: 'Exports follow the active business, order tracking shows valid orders, approval alerts update correctly, and validation errors display cleanly.', commit: '4593a6be' },
  { type: 'fix', title: 'Exports, tracking, and ledger numbers stay accurate', desc: 'Fixed active-business exports, public order tracking, approval alerts, stale ledger refreshes, and unsafe error messages without changing stored business records.', commit: 'bda4d501' },
  { type: 'fix', title: 'Disconnected browsers no longer look like server failures', desc: 'When a phone loses connection while loading a screen, the server now records it quietly so real application errors are easier to find.', commit: '66b09446' },
  { type: 'fix', title: 'Gold Rates and What’s New open normally again', desc: 'Fixed two pages that could show the error screen when opened, and made the dashboard recovery button leave the broken page properly.', commit: 'f217addd' },
  { type: 'feat', title: 'Invoices explain how an average gold rate was calculated', desc: 'When a POS item uses split rates, its invoice now shows each weight and rate, the combined gold value, and the final weighted average for the customer.', commit: 'e21646eb' },
  { type: 'feat', title: 'POS can combine multiple gold rates on one item', desc: 'For the occasional order priced in portions, turn on Split rate, enter each weight and rate, and POS calculates the exact combined value and average rate automatically.', commit: '60d6406d' },
  { type: 'fix', title: 'Sold tags and hallmark source notes follow the active workspace', desc: 'Stock history now keeps sold tags separated by their sale workspace, while hallmark source notes appear only where they belong. Shared HUIDs remain searchable for reuse.', commit: '7edc84fa' },
  { type: 'feat', title: 'Gold rates keep a two-year history and POS rate choice', desc: 'Admins can review saved rates for two years, see the 22K GST rate, and choose whether new POS items use the 22K Cash or 22K GST rate.', commit: '88a4bebc' },
  { type: 'fix', title: 'HUID Manager search now finds newly added hallmarks', desc: 'Searching for a hallmark number now checks the latest Manager records, so HUIDs returned from sold products appear even when the page was already open.', commit: 'b99eda10' },
  { type: 'fix', title: 'Invoice tools and hallmark reuse now work on every device', desc: 'Admins can reach the invoice counter control on phones and computers. When a hallmark number is selected from the manager while adding stock, the product now claims that exact manager entry safely after saving.', commit: '5dd1f60a' },
  // ── Aug 24, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-24',
    updates: [
      { type: 'fix', title: 'Invoice views stay separated between businesses', desc: 'Invoice lists, search, queues, summaries and detail pages now show only invoices belonging to the active business, while older NJ invoices without a business label remain visible in the NJ view.', commit: 'ce81ab9c' },
      { type: 'feat', title: 'Stock report now supports owner-level study and analysis', desc: 'The protected report now includes purity and status pie charts, category weight analysis, filters, owner insights, detailed purity and status ledgers, item-level stock rows, CSV export and print-ready output.', commit: 'a00f41e0' },
      { type: 'feat', title: 'Stock report is reachable from Command Center', desc: 'Admins can open the protected stock report from Command Center, the sidebar, or return to Command Center with the new back button.', commit: 'e22d0b15' },
      { type: 'fix', title: 'Protected stock report opens correctly on mobile browsers', desc: 'The report unlock token is now accepted by the browser security check, so admins can open the protected stock report without a preflight error.', commit: 'bea3d1ca' },
      { type: 'feat', title: 'Admins can open a protected gold stock report', desc: 'A separate admin-only report now shows current gold stock in kilograms and grams, with net, gross, deductions, fine-gold equivalent, purity, touch, category, status and piece details for CA and family review.', commit: '94cbb911' },
      { type: 'security', title: 'Owner view now includes the complete business picture', desc: 'When the owner-wide business view is active, invoices, orders, ledgers, reports and related financial screens include both business records. The normal shop view remains limited to its own records.', commit: '323383d3' },
      { type: 'security', title: 'Financial screens now stay inside the active business', desc: 'Staff invoices, ledger pages, dashboards and monthly reports now use the verified business context on the server. Cached results are separated too, so one business cannot appear in another business view.', commit: '6a44ae1c' },
      { type: 'security', title: 'Supplier finance approvals stay with the active business', desc: 'New supplier entries, settlements, returns and approval requests now carry their business context from creation through review, so records cannot silently move between business views.', commit: 'a71a94f4' },
      { type: 'infra', title: 'Background shop checks stay running after restart', desc: 'The background worker now reconnects to the shop cache correctly when the server starts, so reminders, overdue checks and cleanup jobs can run continuously instead of restarting.', commit: 'pending' },
      { type: 'feat', title: 'Older hallmark work can be excluded from new dispatches', desc: 'Inside a stock batch, select individual products or the whole batch when hallmark-centre work was already completed before dispatch tracking started. Those products move into an Already completed filter and stay out of new dispatch lists; an admin can restore selected products or the whole batch after a mistake.', commit: 'pending' },
      { type: 'feat', title: 'Hallmark dispatch lists can be prepared before sending', desc: 'Open a stock batch and select every HUID-ready product in one tap, leave under-2g pieces out unless needed, or search stock and add one or many extra products. The list can be saved as a draft and changed later; stock stays untouched until Send to centre is pressed, when every product is safely locked against a second active dispatch.', commit: 'pending' },
      { type: 'fix', title: 'POS now saves complete new-customer details', desc: 'Creating or updating a customer while making a bill now keeps the title, father’s name, community, address and identity details in the customer record for future bills. The customer search above the form also shows clearer names, phone numbers, locations and communities.', commit: 'pending' },
      { type: 'fix', title: 'Safari app recovers instead of repeatedly restarting', desc: 'If the installed Safari app repeatedly restarts after an install or update, it now detects only boots that never became stable, clears only Navrang’s cached app files, and stops the loop without disabling notifications.', commit: 'pending' },
      { type: 'fix', title: 'Supplier advance metal can exceed the current payable balance', desc: 'Staff can again give fine metal to a supplier in advance even when it is more than the supplier’s current fine balance. Cash and rate-cut settlements still block accidental overpayment.', commit: 'pending' },
      { type: 'fix', title: 'Hallmark button now uses the product piece count', desc: 'All remaining old-stock products now reconcile physical pieces from their category, saved count and imported HUIDs. Adding Hallmark to Tops or earrings immediately creates 2 pieces at ₹45 each, while pendant sets create 3 pieces at ₹45 each. The button no longer starts every product at one Hallmark piece.', commit: 'pending' },
      { type: 'fix', title: 'Old-stock polish charge buttons match the shop workflow', desc: 'Copy Rhodium has been removed from the old-stock charge choices, Oxidise is now available as a quick button, and More includes Oxidise + Dull Polish plus a separate Dull Polish option.', commit: 'pending' },
      { type: 'fix', title: 'Hallmark charges stay fixed at the government rate', desc: 'The old-stock calculator now splits less-weight value between Diamond at 70% and Rhodium at 30%. Hallmark is charged separately at exactly ₹45 per physical piece, so a ring is ₹45, Tops are ₹90 and a pendant set is ₹135.', commit: 'pending' },
      { type: 'feat', title: 'Legacy 21K old stock now keeps its correct value', desc: 'Old-stock import accepts 87.5 purity as 21K and bills it at 87.5% of the current 24K rate. Because new 21K HUIDs are no longer issued, hallmark dispatch and HUID Manager use the supported 20K / 833 purity while the stock item and invoice still clearly remain 21K / 875.', commit: 'pending' },
      { type: 'fix', title: 'Old-stock review survives logout or failed save', desc: 'Review & Import now saves the product form locally while you work. If the session expires, the network fails, or the app sends you back to login, reopening the same old-stock product offers the saved charges, weights, HUIDs and selections instead of losing them. The local copy is cleared only after the product is successfully imported.', commit: 'pending' },
      { type: 'feat', title: 'Old-stock charges and set counts are now calculated for you', desc: 'Old-stock review now includes Dull Polish and Copy Rhodium choices, plus a calculator that splits metal value into diamond, rhodium and hallmark charges using the selected karat rate. Tops start with 2 pieces and pendant or pendal sets start with 3, so hallmark quantities match the physical set.', commit: 'a0da37be' },
      { type: 'security', title: 'Every module now has route-level access protection', desc: 'Billing, stock, orders, suppliers, finance and other routes now check the user’s module access before opening. Staff only see and open the modules their profile allows, while the existing page shells and mobile navigation continue to work as before.', commit: 'c1eecee3' },
    ],
  },
  // ── Aug 20, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-20',
    updates: [
      { type: 'fix', title: 'Frontend reliability fixes stop duplicate and broken actions', desc: 'The latest frontend audit fixed double taps on cash and settlement actions, stale firm switches, unsafe NaN displays, missing loading states, stale modal values, and recording cleanup when leaving a voice screen. Saving, approving or deleting now shows the right disabled/loading state while the request is running.', commit: 'ca66b635 · 807c62a8' },
      { type: 'feat', title: 'Command Center now manages pending Bring Back Challans', desc: 'Admins can see pending supplier-to-shop challans in Command Center, open their details, mark a delivery complete without a QR scan when necessary, and soft-delete an incorrect challan. Both actions stay disabled while saving, and deleted challans can be handled from Trash.', commit: 'd04c32e6' },
    ],
  },
  // ── Aug 19, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-19',
    updates: [
      { type: 'feat', title: 'Bring Back Challan records incoming jewellery from suppliers', desc: 'Create delivery documents for jewellery being transported from a supplier back to the shop. Each challan includes item weights, insurance value, carrier details, optional payment voucher, QR-code delivery confirmation, and a stamped PDF for transport and insurance records.', commit: 'e0f8dd46' },
    ],
  },
  // ── Aug 18, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-18',
    updates: [
      { type: 'feat', title: 'Stock inventory has faster, more useful filters', desc: 'Stock Items now supports advanced filtering for status, category, purity, supplier, centre, hallmark state, weights and other inventory fields. The inventory screen also explains the updated view permissions so read access and write access are easier to understand.', commit: 'cd882083' },
      { type: 'feat', title: 'Stock photos can be rotated, zoomed and browsed together', desc: 'The shared stock image viewer now supports rotation, zoom and pan, and stock lists and galleries can open every saved photo with arrows, count and thumbnails. Image references are normalized consistently so the same product photo works in staff views and shared customer galleries.', commit: 'a057d1c7 · e9c7aa5b · 5dafcff8 · 5b1c115d' },
      { type: 'feat', title: 'R2 Image Manager can rotate and download image batches', desc: 'Image administration now supports batch downloads and image rotation with clearer processing feedback. Directional signals and updated image handling help staff find and prepare the correct stock photos without changing the stock record by mistake.', commit: '340bac31 · 20002555 · 1b2812e0' },
      { type: 'fix', title: 'Logout and mobile navigation finish cleanly', desc: 'Logout now closes the server session before returning to Login, and navigation replaces the old history entry so Back cannot reopen a signed-out screen. The shared mobile layout also avoids duplicate navigation covering page controls.', commit: 'f99d430f' },
    ],
  },
  // ── Aug 17, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-17',
    updates: [
      { type: 'feat', title: 'Stock batch drafts now wait for your choice', desc: 'Add Stock Batch no longer restores an old draft automatically. A persistent choice lets you restore it or start without it, and autosave cannot overwrite the saved batch while you decide. Unsaved items also have a delete action that removes the row and its draft photos while keeping already-created stock protected.', commit: '7a381519' },
      { type: 'feat', title: 'Hallmark dispatch now handles multiple centres and imported HUIDs', desc: 'Products that already received HUIDs through HUID Manager now appear in a separate HUID-ready section. Select products explicitly, assign VAB, Shreeji or another centre per product, and export one dispatch to PDF or Excel with larger jewellery photos and each HUID’s original weight. An untouched dispatch can be deleted safely.', commit: '5ce43e82 · 8452a762' },
      { type: 'fix', title: 'Stock validation errors are shown as clear retry messages', desc: 'Opening Add Stock after a failed save no longer crashes the page by trying to render a server error object. Interrupted rows return to an editable draft, HUID lookup failures are displayed safely, and validation errors can be corrected and retried.', commit: '731d2e6e' },
      { type: 'fix', title: 'Manual POS lines now show the complete price calculation', desc: 'Items that are not in stock can be entered directly in POS without a barcode or a separate off-book tick. The editor shows gold value from net weight, making, wastage, add-ons, other charges, tax when applicable, and the final line total for manual and scanned items.', commit: 'dc70b8c8' },
    ],
  },
  // ── Aug 15, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-15',
    updates: [
      { type: 'feat', title: 'Old-stock imports can be searched by HUID', desc: 'Review & Import can now find a legacy stock row by its HUID as well as its old tag or reference, so staff can locate a specific piece without scanning the whole import list.', commit: '42d5fb51' },
      { type: 'feat', title: 'Invoice History can search by gross and net weight', desc: 'Invoice search now accepts gross weight and net weight with a practical tolerance, and the labels explain which weight is being searched. Staff can find a bill even when the old tag number or customer name is not available.', commit: '5245d787 · 05215c13' },
      { type: 'feat', title: 'HUID Manager selection is grouped and easier to filter', desc: 'Stock entry can pick available HUID records through the new HUID Manager picker. Results are grouped and filtered by the relevant product information instead of forcing staff to search one long unstructured list.', commit: '0d14b6cb · 59cb5217' },
      { type: 'feat', title: 'Untagged stock can be found and prepared for physical tags', desc: 'Stock batch tools now help staff find untagged items, select the products that need physical tags, and manage the print preparation state without changing already-created stock unexpectedly.', commit: '0e0840bb' },
    ],
  },
  // ── Aug 14, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-14',
    updates: [
      { type: 'fix', title: 'GST Now Based on Delivery Location, Not Customer Address', desc: 'POS now asks where the goods will be delivered: shop pickup (Gujarat) or parcel to customer address. When customer picks up in shop, bill uses CGST + SGST even if their home address is in another state. When parceling to their address, IGST is charged for out-of-state delivery. This matches GST place-of-supply rules: tax is based on where goods are handed over, not where customer lives. The delivery location is shown on every bill and saved for easy repeat orders.', commit: '71dd54e' },
      { type: 'fix', title: 'Shop Pickup Now Always Defaults to CGST + SGST When Customer Loaded', desc: 'When searching and picking an existing customer (like a Bihar-address customer coming to the shop), the delivery location now correctly defaults to Gujarat (Shop Pickup), so CGST + SGST is applied. Previously it was falling back to the customer\'s home state and wrongly charging IGST. You can still change delivery to another state if you are actually shipping the goods.', commit: '3079d7b3' },
      { type: 'fix', title: 'Tax Treatment Warning Prevents Wrong GST Selection', desc: 'When editing a finalized invoice, the Tax treatment dropdown now warns if you pick IGST for a Gujarat customer. IGST is only for inter-state sales (Gujarat to other states). Gujarat customers must use CGST + SGST. The warning explains the rule and asks you to confirm before saving, preventing accidental GST filing errors.', commit: 'ffc5a7d' },
      { type: 'fix', title: 'Old Invoices Can Now Be Fixed Without Stock Validation Errors', desc: 'Finalized invoices skip the stock barcode check when editing. This unblocks correcting old invoices that were missing barcodes or have off-book items. Tick "Off-book" if needed, then fix tax treatment or other details. The invoice already passed validation when it was first finalized, so edits trust the existing data. New invoices still validate strictly before finalization.', commit: '3e124c62' },
    ],
  },
  // ── Aug 13, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-13',
    updates: [
      { type: 'feat', title: 'HUID Categories Are Shared Across Stock Entry', desc: 'The category checked in BIS Care can now be picked from the same saved list in HUID Manager, Add Stock, batch entry and old-stock import. Type a missing category once and it is saved automatically with the product, ready to choose for the next piece.', commit: '73fae211' },
      { type: 'fix', title: 'Tagged Sales Keep HUID Records Ready', desc: 'A scanned stock tag now stays connected to its bill from start to finish. When an eligible HUID piece is sold, its HUID details are added to HUID Manager only once, so the same HUID can be selected again for a new stock item. A HUID issued on or after 1 July 2026 needs an admin to review and approve that exact sale before it can be billed on the second series.', commit: '4079fb77' },
    ],
  },
  // ── Aug 12, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-12',
    updates: [
      { type: 'fix', title: 'Imported Stock Purity Now Matches POS', desc: 'Review & Import now turns old purity formats such as 91.6 or 916 into the exact POS choice, such as 22K / 916. Staff choose from one fixed purity list, and the server saves supplier purity, jewellery purity and touch together so a product cannot reach billing with a missing gold rate.', commit: '8992b78b' },
      { type: 'fix', title: 'Hallmark Choice Is Now Clear and Exclusive', desc: 'The separate Has BIS Hallmark tick has been removed from stock entry. When an item has no HUID yet, choose exactly one clear option: hallmark present without the BIS triangle, BIS hallmark present with HUID still pending, or not hallmarked. The selected meaning is saved consistently for single items, batches and later edits.', commit: 'a2ba60a5' },
      { type: 'feat', title: 'Stock Charges Now Save as a Proper Jewellery Breakdown', desc: 'When adding or correcting one stock item, tap Diamond, Kundan, Hallmark or More to add each charge separately. Stone and Special Labour are available too. Every line keeps its own name, quantity, weight, rate and final amount, then carries correctly into POS and tag printing. The old Other charges note is now made automatically from these saved lines, so it cannot disagree with the amount.', commit: '6d1f9bec' },
    ],
  },
  // ── Aug 11, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-08-11',
    updates: [
      { type: 'feat', title: 'Admins Can Safely Correct Finalized Invoices in POS', desc: 'Edit Invoice now opens the existing bill in the normal three-step POS. On the final step, the same invoice number is updated together with its customer, items, making and other charges, tax, discount, payments, advance, old-gold exchange, stock links and balance. The server saves a before-copy and applies everything in one database transaction, so a failed correction changes nothing.', commit: '2d133681 · e16cd685' },
      { type: 'feat', title: 'Finalized Invoices Can Be Split Without Losing Their History', desc: 'Admins can select which items move into a second invoice, then divide the original discount, advance and payment rows. The original bill keeps its invoice number, the moved items receive the next number, stock links and money are moved together, and retrying after a slow connection cannot create the split twice.', commit: '2d133681 · e16cd685' },
    ],
  },
  // ── Aug 8, 2026 ──────────────────────────────────────────────────────────────
  {
    date: '2026-08-08',
    updates: [
      { type: 'fix', title: 'RFID Find and Daily Tally Stabilized', desc: 'The handheld Find My Tag screen now loads every attached RFID product instead of stopping after the first 100. Daily tally blocks repeated create taps, refuses to silently drop tags whose chip ID was unreadable, and shows missing-item photos from the tally snapshot without flooding the ERP with hundreds of requests.', commit: 'e432c5d6' },
    ],
  },
  // ── Jul 29, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-29',
    updates: [
      { type: 'fix', title: 'Cashfree Payment Page Isolated from the Public Website', desc: 'The approved Navrang Jewellers payment link can now use the secure ERP checkout without allowing the ERP service worker to control or cache the main public website. Normal website pages and the installed staff app remain separate.', commit: 'pending' },
      { type: 'fix', title: 'Financial Safety Checks Restored Before Cashfree Testing', desc: 'Deleted supplier settlements stay out of ledger balances, small order overpayments are tracked without showing a negative balance, cumulative overpayment cannot cross ₹1, and invalid supplier-return gold weights or purity are rejected before saving.', commit: 'pending' },
    ],
  },
  // ── Jul 28, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-28',
    updates: [
      { type: 'feat', title: 'Cashfree Campaign Usage Tracker', desc: 'Admins can now see this month’s verified Cashfree total, progress to the new-account ₹5 lakh review checkpoint, progress to the ₹20 lakh monthly free-MDR limit, and the UPI, card and other payment mix. The tracker separately warns when UPI falls below the published 40% minimum or when the account reaches ₹5 lakh with card share at 60% or more, as instructed by the Cashfree relationship manager.', commit: 'pending' },
      { type: 'fix', title: 'Old stock import shows only real requirements', desc: 'Choosing an old stock product no longer shows making code, wastage, supplier purity or the supplier-tag photo as missing when they are optional. Staff still add the jewellery photo, while the tag photo can be skipped. The phone app and desktop import screens now show the selected product clearly, explain the exact field that needs attention, return to the import list correctly, and keep imported or skipped products from showing the wrong Add action.', commit: 'pending' },
      { type: 'feat', title: 'Online Payment Safety Foundation Prepared', desc: 'Cashfree payment collection is prepared behind disabled rollout switches. A customer success screen or webhook never marks a bill paid. Cashfree must be checked again by the server, high-value release is limited to approved bank payment rails, and the default policy requires a successful bank settlement UTR before an admin can post the payment to the invoice. The feature remains off until sandbox testing and the approved website payment route are complete.', commit: 'pending' },
      { type: 'fix', title: 'Gallery Share Button Stays Above the Keyboard', desc: 'In the installed phone app, opening the keyboard while creating or editing a customer gallery no longer pushes Create Link, Save Gallery, Share or WhatsApp below the visible screen. The popup now follows the phone’s actual visible area, keeps its action bar on-screen, scrolls the form separately, and stays above the normal app navigation.', commit: 'pending' },
    ],
  },
  // ── Jul 27, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-27',
    updates: [
      { type: 'fix', title: 'Shared Galleries and Rate Cards Load Reliably', desc: 'Gallery Management no longer fails when an older shared link has a legacy date format. Shared links, making rate cards, categories and purities now load independently, so a temporary problem in one section cannot hide the working sections.', commit: 'pending' },
      { type: 'fix', title: 'Gallery Sharing Forms Now Fit Every Phone', desc: 'Creating or editing a customer gallery now opens a proper full-screen mobile form. The title and close button stay at the top, the form scrolls independently, and Create Link or Save Gallery stays fixed above the phone safe area. The normal Home/POS bottom navigation can no longer cover pricing, PIN, expiry, customer details, or the final action button.', commit: 'pending' },
      { type: 'feat', title: 'Stock Gallery Now Shows Live Estimates', desc: 'Customer gallery links can now show today’s gold rate and an indicative item price including making charges, add-ons and GST. Choose live pricing, lock the current rate, or hide prices. Public estimates can be rounded and the detailed price breakdown stays hidden unless you deliberately enable it.', commit: 'pending' },
      { type: 'feat', title: 'Shared Galleries Can Be Managed by Customer', desc: 'When creating a gallery link you can record the recipient name, mobile number and notes so staff know exactly who received it. The Shared Galleries screen tracks views and availability, lets you edit products, expiry, PIN, watermark and pricing, and keeps expired link history for 90 days. Daily making rate cards support category, purity and selected-tag rules without changing stock or POS pricing.', commit: 'pending' },
      { type: 'feat', title: 'Staff access controls rebuilt', desc: 'User Management now has practical one-tap profiles for Cashier, Inventory Staff, Accounts Staff, Senior Manager and Karigar, plus detailed controls for billing, stock, customers, suppliers, reports and security actions. Older staff permissions are translated automatically, managers work correctly across the server, risky actions stay separate, and every access change is recorded with an optional note.', commit: 'pending' },
      { type: 'feat', title: 'User activity and device tracking', desc: 'Admin can open Activity on any user to see recent ERP actions, failed or denied access attempts, last login, active devices and session history. Revoking a device session now actually blocks that device on its next request, and expired sessions are no longer counted as active.', commit: 'pending' },
    ],
  },
  // ── Jul 26, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-26',
    updates: [
      { type: 'fix', title: 'Daily RFID tally blocks unsafe completion', desc: 'A tally can no longer be completed while a chip is unattached, unverified, mismatched, unreadable, or changed after the tally started. A correct rescan clears a temporary read error, but replacing a tag after the snapshot requires a fresh tally. The handheld now explains the exact next step and reloads the latest tally after a conflict.', commit: 'pending' },
    ],
  },
  // ── Jul 25, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-25',
    updates: [
      { type: 'fix', title: 'Gold Inventory is faster and clearer on phones', desc: 'Purity switching no longer lets an older slow response replace the latest selection. Balances and transactions now load separately, failed sections have their own Retry button, 20K and 14K filters are available, and transaction search also finds supplier, order, reference and staff details. The summary cards and tap controls now fit small phone screens without squeezing large weights or values.', commit: 'pending' },
      { type: 'fix', title: 'HUID weight now follows gross weight per piece', desc: 'The Pieces & HUID section now starts each piece with its share of the item\'s gross weight in both the single-item and batch stock screens. Imported old stock also uses gross weight instead of net weight. A weight you enter by hand stays unchanged.', commit: 'pending' },
      { type: 'fix', title: 'HUID categories are saved and reusable', desc: 'Each piece now suggests the categories already saved in HUID Manager, while still letting staff type a new category when the list is empty or the right one is missing. The chosen category is saved with that HUID and stays attached when the HUID later moves into HUID Manager.', commit: 'pending' },
      { type: 'fix', title: 'Review and save controls stay reachable on phones', desc: 'The batch review sheet now fits the phone screen, scrolls correctly, respects the safe area and keeps its Save button above the bottom edge. It cannot be dismissed while stock is being saved.', commit: 'pending' },
      { type: 'fix', title: 'Single and batch stock screens fit mobile properly', desc: 'Both stock editors now use a focused mobile layout without the normal bottom navigation covering fields. Their fixed Save controls sit in one safe-area dock, while item rows and forms scroll vertically without sideways jumping.', commit: 'pending' },
      { type: 'fix', title: 'Pieces and HUID editing is smoother on staff phones', desc: 'Saved HUID categories are fetched once and shared across the screen, and the old per-piece page-wide touch listeners have been removed. Switching items and editing larger batches now does much less work on every tap.', commit: 'pending' },
    ],
  },
  // ── Jul 24, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-24',
    updates: [
      { type: 'feat', title: 'Import your existing shop stock', desc: 'A new Import Old Stock screen brings the jewellery already in your showroom into the app one piece at a time. Search the old sticker code, the piece opens in the normal Add Stock screen with its name, weights, stones and HUID already filled in, you check it and save, and a fresh tag prints. Each imported piece drops off the pending list, so your stock count stays matched while you go through the shop.', commit: 'pending' },
      { type: 'feat', title: 'Hallmark status when no HUID', desc: 'When adding stock without a HUID, two options now appear: Not yet hallmarked for pieces that need to go to the centre, and Hallmark stamp done for pieces with a physical BIS stamp whose certificate has not arrived. Items marked as needing hallmarking appear in a dedicated list so you can send them to VAB or Shreeji as a batch.', commit: 'pending' },
      { type: 'feat', title: 'New July 2026 BIS rule handled automatically', desc: 'BIS changed the hallmarking rules from 1 July 2026. Pieces with a HUID issued on or after that date are flagged automatically and can only be billed via the main firm. Trying to finalize such an item on the other firm shows a clear explanation instead of a confusing error.', commit: 'pending' },
      { type: 'feat', title: 'One Add Stock screen for single or batch', desc: 'Add Stock is now a single screen. Add one item and save, or press Add another item to build a full batch. No more choosing between two different screens.', commit: 'pending' },
      { type: 'feat', title: 'Add HUID for every piece in a set', desc: 'A new Pieces and HUID section lets you set how many pieces an item has and record the HUID code for each piece, plus weight, hallmark date and centre. Tops and earrings start at 2 pieces, pendant/necklace sets at 3, bangles at 2. Each HUID is a 6-character code.', commit: 'pending' },
      { type: 'feat', title: 'HUIDs flow into the HUID Manager on sale', desc: 'When a piece that carries HUIDs is billed on the second series, its HUID details are copied into the HUID Manager automatically. The same HUID is never added twice. Pieces with a post-July-2026 HUID are excluded since BIS holds their image.', commit: 'pending' },
      { type: 'fix', title: 'UTouch gun now reads new stock tags correctly', desc: 'The handheld gun and the ERP now speak the exact same tag language, so Verify, Find and Batch verify all recognise every new jewellery tag. Earlier the gun could reject or wrongly match a freshly printed tag; that is fixed and covered by tests.', commit: 'pending' },
      { type: 'feat', title: 'Pick a batch on the gun instead of typing it', desc: 'On the UTouch Verify Batch screen you can now tap Pick a recent batch and choose from the latest stock batches pulled straight from the ERP. No need to type the batch code by hand.', commit: 'pending' },
      { type: 'feat', title: 'Shorter, cleaner batch numbers', desc: 'New stock batches now get a short code like NJ-260724-01 instead of the long old code. The number is issued by the ERP so two people adding batches at once never clash.', commit: 'pending' },
      { type: 'feat', title: 'Batch add now has the same charges as single add', desc: 'When adding many items in one batch you can now add Diamond, Kundan, Hallmark and other charges with the same chips used on the single-item and billing screens. Charges are saved with each piece and carry over to billing.', commit: 'pending' },
    ],
  },
  // ── Jul 23, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-23',
    updates: [
      { type: 'feat', title: 'Stock: single add, charges, smart suggestions', desc: 'Add one jewellery piece at a time without opening the full batch screen. Diamond, rhodium, hallmark and other charge fields are now available when adding new stock. Category and item name suggestions appear as you type and get saved for next time.', commit: 'pending' },
      { type: 'feat', title: 'Menu: separate Add Stock Item and Add Stock Batch', desc: 'The side menu now has two clear options — Add Stock Item for a single piece and Add Stock Batch for many at once — instead of one confusing New Stock Batch link. Works the same on phone and computer. On the Stock Items page the top button now says Add item.', commit: 'pending' },
      { type: 'feat', title: 'Stock: same charges system as billing', desc: 'Adding a single stock item now uses the same additional-charges chips as the billing screen — tap Diamond, Kundan, Hallmark or More charges, set quantity, weight and rate, and the amount fills in. These charges are saved with the piece so they carry over when it is billed.', commit: 'pending' },
      { type: 'fix', title: 'RFID tag label layout corrected', desc: 'The jewellery RFID tag now prints the correct details on both sides. Front shows item name, gross and net weight, and purity. Back shows HUID, barcode, size, and only the charges that were actually entered — diamond, rhodium, hallmark, or other. Empty charge fields no longer print a blank box.', commit: 'pending' },
    ],
  },
  // ── Jul 22, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-22',
    updates: [
      { type: 'feat', title: 'TSC TH340 RFID Printer Connected Safely', desc: 'The new TSC TH340 is connected to the shop iMac by USB using its RFID driver. Navrang prepares each print inside the 68x26 mm RFID sticker while the printer calibration handles the larger backing paper. Printing stays off until VRJA approves the first test tag.', commit: 'pending' },
      { type: 'feat', title: 'UTouch Stock Entry Ready for VRJA and VIVEK', desc: 'VIVEK can add stock from the UTouch home screen by choosing the supplier and purity, checking the saved wastage, and adding both the jewellery photo and supplier-tag photo. Both photos are required for staff; VRJA can continue without them when needed. Photos are compressed and previewed before upload.', commit: 'pending' },
      { type: 'fix', title: 'Bills and Advance Money Now Save Exactly Once', desc: 'Slow internet, a double tap, or a retry can no longer use the same advance twice, record an order payment twice, or leave a bill half-finished. Finalizing, deleting, or returning a bill to Estimate now changes the bill, stock, invoice number, and customer advance together or changes nothing.', commit: 'pending' },
      { type: 'fix', title: 'Inventory and Supplier Returns Made Reliable', desc: 'Gold Inventory now shows the correct balances and movements. Order cancellation returns the reserved gold correctly, stock cannot be deleted while a bill is claiming it, and an approved supplier return now creates the real return record exactly once.', commit: 'pending' },
      { type: 'fix', title: 'Stock Screen and Gold Rates Fixed', desc: 'The Stock screen now loads correctly again. Gold rates can update from Radhika Live: 24K Cash and GST are shown separately, 916 uses 92% of Cash, and 20K uses 89% of Cash. Stock photos are also compressed before upload and show a preview.', commit: 'pending' },
    ],
  },
  // ── Jul 18, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-18',
    updates: [
      { type: 'feat', title: 'API Credits Dashboard', desc: 'Admin page to monitor live API credit usage, per-model costs, project spend tracking, and daily summaries.', commit: 'pending' },
      { type: 'feat', title: 'Opening Stock Import Prepared with Safety Checks', desc: 'The old software stock export can now be converted into Stock Items while keeping the existing tag numbers, weights, purities, HUIDs, making methods and addon charges. Every file is checked against the source totals first, invalid tags are separated for review, and the import blocks duplicate stock instead of overwriting anything.', commit: 'pending' },
      { type: 'feat', title: 'UTouch2 Stock Tally and Add Stock App Prepared', desc: 'The dedicated handheld app can add a stock item with the full weight, making, wastage and addon details, queue its RFID tag, and verify the attached chip before marking it complete. Location-by-location stock tallies are saved in the ERP, can be resumed safely, and show missing, unexpected, duplicate and invalid scans without changing stock records.', commit: 'pending' },
      { type: 'feat', title: 'RFID Tag Printing and Verification Started', desc: 'Stock item tags can now be sent to the new RFID printer queue instead of downloading the old Zebra file. RFID is only saved on an item after the printed tag is scanned back and the chip number matches, so jewellery is not marked tagged unless verification passes.', commit: 'pending' },
    ],
  },
  // ── Jul 17, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-17',
    updates: [
      { type: 'fix', title: 'Invoice List: "Reset Invoice Counter" Button Restored', desc: 'The new Invoice List page was missing the manual "Reset Invoice Counter" option that the old page had — only the safer "Fix missing invoice #" button was there. Restored: admins can now set the next invoice number by hand from the same admin tools row, with the same safety check that blocks resetting past already-finalized bills unless force-confirmed.', commit: 'pending' },
      { type: 'fix', title: 'Edit Invoice Number: Warning Before Orphaning a Number', desc: 'Changing the invoice number on a finalized bill used to fire instantly with no warning — the old number would be permanently lost, creating a silent gap in the series. Now shows a clear warning explaining the consequence before proceeding. The number is only changed if you confirm.', commit: 'pending' },
    ],
  },
  // ── Jul 15, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-15',
    updates: [
      { type: 'feat', title: 'Home Screen — Quick Actions, Pipeline Bar, Dark Mode & More Restored', desc: 'The home screen now has all the shortcuts back: a row of 7 quick-action buttons (POS, New Order, Advance, Settlement, Customers, Reports, HUID Manager), a pipeline nav bar showing today\'s bill count, pending estimates count, and workshop orders count with one-tap navigation, a dark/light mode toggle (remembered between sessions), live weather and clock, and an AI Search bar at the top. All buttons open the right page in one tap.', commit: 'pending' },
      { type: 'fix', title: 'Stock Items Now Correctly Mark as Sold After Billing', desc: 'When a tagged stock item was billed and finalized, the inventory was not updating — the item stayed as "In Stock" even after a completed sale. Fixed — finalized bills now correctly mark the item as sold, and if a bill is cancelled or reset, the item is restored to in-stock automatically.', commit: 'pending' },
    ],
  },
  // ── Jul 13, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-13',
    updates: [
      { type: 'fix', title: 'AI Search — Fixed "AI Service Error" on Detailed Questions', desc: 'Complex questions (full invoice lists, "how many" totals, GST breakdowns) were sometimes failing with "AI service error, please try again". The stronger AI model used for these answers had stopped accepting an old setting. Fixed — detailed answers now come through reliably, and slightly faster too.', commit: 'pending' },
      { type: 'fix', title: 'Invoice Number Gap Fix Button Added', desc: 'Admins now have a safe "Fix missing invoice #" button on the Invoices page. If the next invoice number jumped ahead by mistake, this checks existing bills and moves the next number back to the first unused number without changing any finalized bill.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — Better Gujarati Fallback and Cleaner Answers', desc: 'If AI Search cannot confidently find records from the first search, it now rewrites the question into search-friendly words and tries again before answering. Answers also display cleaner now: bold text, bullet points, numbered lists, and spacing are easier to read.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Gujarati Voice Typing Now Works Better', desc: 'If you speak Gujarati into Google Keyboard and it types Gujarati script, AI Search now converts that question into search-friendly words before finding records. So Gujarati questions like today\'s bills, pending balance, advances, GST total, village/customer names, and supplier settlement searches can find the right data instead of returning weak results.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — No More Timeout While Answering', desc: 'AI Search was sometimes giving up after 30 seconds even though the AI answer was still being prepared. Fixed — it now waits longer for full answers and uses the stronger model for better-quality responses.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — Answers Now Show Proper Bold Text and Lists', desc: 'Invoice details in AI Search were showing raw **asterisks** instead of bold text, and numbered lists were showing as plain lines. Fixed — answers now display with proper formatting: bold invoice numbers, numbered lists, item breakdowns all look clean.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — Re-index Now Rebuilds All Records', desc: 'The Re-index button was silently skipping if records already existed, so new improvements were not applied to old data. Fixed — re-index now always clears and fully rebuilds from scratch.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Much Better Name Matching (Even Unusual Names)', desc: 'When searching for an unusual or long customer name, AI Search now generates a sample record internally and uses it to find better matches in your data — so names like very long or uncommon ones no longer return zero results. Works automatically when normal search comes up empty.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Results Ranked Smarter by Field Match', desc: 'When AI Search returns multiple records, the ones where your search terms exactly match the customer name, invoice number, or village field are now ranked first — instead of just the highest word-frequency match. More relevant answers at the top.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Invoice Answers Now Include Customer\'s Active Advances', desc: 'When an invoice is found, AI Search now also fetches that customer\'s active advance balance (if any) and includes it alongside the invoice. So you can see in one answer: "Salimbhai ka invoice ₹1,02,229 — plus ₹15,000 active advance remaining."', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Now Shows GST Breakdown Per Invoice', desc: 'Every invoice answer from AI Search now includes CGST rate and amount, SGST rate and amount, total GST, making charges, and per-item quantity — exactly as the bill shows. No more "GST details not available".', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Village Names Now Recognised (e.g. Seta Family)', desc: 'Asking "Seta family ke kal ke bills" now correctly filters by Seta village — not a customer name. 25 Junagadh-area village/city names are now recognised. Customer name, village, and city filters all work together.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Exact Totals for "How Many" Queries', desc: 'Asking "kitne total kal ke finalized bills bane?" now gives an exact count, total amount, and total GST computed directly from your database — not estimated by the AI. Numbers are always 100% accurate.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Smarter Model for Complex Questions', desc: 'Simple lookups stay fast on Haiku. Complex list/detail queries ("give me all 9 invoices with full breakdown") automatically use a more powerful model that handles long answers without getting cut off.', commit: 'pending' },

      { type: 'fix', title: 'AI Search — Fixed "Network Error" When Asking Questions', desc: 'Asking questions like "Aaj ke finalized invoices kaun se hain?" was showing a network error. The AI was giving an answer but it got lost before reaching the screen. Fixed — questions and answers now work correctly again.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — Fixed Blank / Empty Answers', desc: 'Sometimes the AI answered but the screen showed nothing at all. The answer was being cleaned up too aggressively and ended up empty. Fixed — the AI now always shows a real answer, and it no longer prints its own "thinking notes".', commit: 'pending' },
      { type: 'fix', title: 'Invoice Search Bar Not Working', desc: 'Typing a name, invoice number, or HUID in the invoice search bar was doing nothing. The list would not filter until you also changed another filter. Fixed — search now works instantly from the first keystroke again.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Now Understands Dates, Status & Amounts', desc: 'AI Search got much smarter. Questions like "aaj ke finalized bills", "is mahine ke pakka bill", "balance due wale customers", or "sabse mota bill" now pull the exact right records straight from your data instead of guessing from keywords. Date and status questions are now accurate to the day. Still read-only — never changes anything.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Now Works for Settlements and Advances Too', desc: 'You can now ask about supplier settlements and customer advances in AI Search. Try "is mahine ke settlements", "active advances", "Ricon ka fine metal settlement", or "sabse bada advance" — the AI searches your actual records and gives you exact answers.', commit: 'pending' },
      { type: 'fix', title: 'AI Search — Status Filter Fixed ("Finalized" Not Matching)', desc: 'Asking "aaj ke finalized invoices" was returning 0 results because the word "finalized" was not being recognised correctly. Fixed — status filters for finalized, draft, and estimate now work as expected.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — "Aaj Aur Kal" and Customer Name Now Supported', desc: 'You can now ask for two days at once: "kal aur aaj ke bills" will show both yesterday\'s and today\'s records together. You can also filter by customer family name — e.g. "Seta family ke invoices" — and the AI will search for that name across all bills.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Unlock Full Data Mode with a Secret Code', desc: 'A hidden unlock code in AI Search now lets you search across all business data in one query — both active firms together. Type the code anywhere in your question once and it activates for the rest of your session. The header badge shows when full mode is active.', commit: 'pending' },
      { type: 'feat', title: 'AI Search Button Added to Command Center Top Bar', desc: 'The AI Search button (sparkle icon) is now directly in the Command Center header on desktop — one click to open, no need to go through a separate page.', commit: 'pending' },
      { type: 'feat', title: 'AI Search — Smarter Query Understanding', desc: 'AI Search now understands more ways of asking: Gujarati name suffixes like "Salimbhai" or "Hasinaben" are recognised as customer names automatically. "This month" now means the actual calendar month (1st onwards), not just the last 30 days. More synonyms for status, balance, and date ranges in Hindi and Gujarati are supported.', commit: 'pending' },
    ],
  },
  // ── Jul 10, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-10',
    updates: [
      { type: 'feat', title: 'AI Search — Ask Anything About Your Shop Data', desc: 'You can now type a question in plain language and get an answer straight from your bills, customers, and supplier records — no filters, no date ranges. Just ask: "Ramesh ne last month kya kharida?" or "Mehta Jewellers ka outstanding kya hai?" and the AI finds the answer for you. Admin-only button in the top bar. Reads data only — never changes anything.', commit: 'pending' },
    ],
  },
  // ── Jul 09, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-09',
    updates: [
      { type: 'feat', title: 'New Home Dashboard — Fresh Modern Look', desc: 'The admin home screen has a brand-new modern design: your day\'s sales up top in one bold card, quick tiles for bills, cash due, fine gold and pending estimates, live 22K/18K rates, plus recent bills, pending estimates and workshop orders — all with softer cards and a warmer, premium look. Same numbers, same buttons (New Bill, Take Advance) — only the look changed. The old screen is still reachable at /command-center-old if ever needed.', commit: 'pending' },
      { type: 'fix', title: 'PAN & Aadhar Now Auto-Fill When Selecting an Existing Customer', desc: 'When you searched and selected a customer in billing, the PAN and Aadhar fields were always coming up blank — you had to type them in again every time. Fixed — both fields now load automatically from the saved customer record as soon as you pick the customer.', commit: 'pending' },
    ],
  },
  // ── Jul 06, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-06',
    updates: [
      { type: 'fix', title: 'Editing Items on a Finalized Bill No Longer Zeroes Making Charges', desc: 'When an admin used "Edit Items" on an already-finalized bill and saved (e.g. after changing the purity), the making charge silently reset to ₹0 on save — the edit screen was reading the wrong internal field, so it always looked blank. Fixed — the making charge now loads and saves correctly, whatever else you change on that item.', commit: 'pending' },
      { type: 'infra', title: 'Server Health Monitor Reads the App Correctly Again', desc: 'The automatic "is the app alive?" internal check was pinging the wrong address and always reporting a false alarm, even though the app was working perfectly. Corrected the address it checks — no change you will see, just cleaner monitoring behind the scenes.', commit: 'pending' },
    ],
  },
  // ── Jul 05, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-07-05',
    updates: [
      { type: 'fix', title: 'Resuming a Saved Draft/Estimate No Longer Shows ₹0', desc: 'When you re-opened a saved draft or estimate with "Continue", every item was showing ₹0 and you had to re-edit each product one by one to get the amounts back. Fixed — the amounts, making charges, ghat and GST now load correctly the moment you continue, so you can review and finalize straight away.', commit: 'pending' },
      { type: 'fix', title: '"Save as Estimate" No Longer Slips Back to Draft', desc: 'When you opened an existing estimate, changed something and pressed "Save as Estimate" again, it could quietly fall back to a Draft and stop showing in Pending Bills. Fixed — re-saving keeps it as an estimate in the pending queue (and in the same position), so it stays ready to finalize.', commit: 'pending' },
      { type: 'fix', title: 'CA Pack ZIP Now Contains the Actual Invoice PDFs', desc: 'The bulk "CA Pack" download was producing a ZIP with only a README and none of the invoice PDFs inside. Every PDF was silently failing to build. Fixed — the pack now generates and includes all the A4 invoice PDFs for the selected range, ready to hand to your accountant.', commit: 'pending' },
      { type: 'fix', title: 'Order Templates Page Now Loads Correctly', desc: 'The Order Templates page was showing "Failed to load templates" every time you opened it. Fixed — templates load properly now. A back arrow button was also added to return to Orders from the templates page.', commit: 'pending' },
    ],
  },
  // ── Jun 30, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-06-30',
    updates: [
      { type: 'feat', title: 'Admin Tool: Re-issue a Saved Draft / Estimate', desc: 'Admins now get a one-tap tool on any saved draft or estimate to re-issue it cleanly — the GST is recalculated automatically and a fresh estimate number is assigned where needed. Finalized bills are never touched. Always glance at the bill in POS before finalizing.', commit: 'pending' },
      { type: 'feat', title: 'E-Invoice Bills Now Print the IRN + Government QR', desc: 'After you generate an e-invoice (IRN) for a B2B bill on the GST portal and save the signed details back, printing that bill now shows the official e-Invoice strip — the IRN number, Ack No, Ack Date, and the government signed QR code — on a dedicated copy of the regular bill design. Normal (non e-invoiced) bills print exactly as before, nothing changes for them.', commit: 'pending' },
      { type: 'fix', title: 'Background Data-Safety Hardening', desc: 'Several quiet safety fixes: editing a supplier settlement no longer accidentally clears its delivery tracking or date; editing a stock-in (jewellery) entry no longer un-approves it or loses who entered it; cash approvals can no longer be double-counted if two people click at once; deleted supplier-returns stay hidden; and a few records that were being permanently removed are now safely kept. No change to how you use the app.', commit: 'pending' },
    ],
  },
  // ── Jun 29, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-06-29',
    updates: [
      { type: 'fix', title: 'Bill Total Can\'t Be Hand-Typed to a Wrong Amount', desc: 'A safety lock on finalised bills. Earlier, an admin editing a finalised bill could accidentally (or wrongly) type the grand total to almost anything — e.g. turn a ₹1,00,000 bill into ₹5 — and the system would save it. Now the system cross-checks the total against the bill\'s own items, discount and GST: if the typed total is wildly off, it is refused with a clear message asking you to fix the amount or edit the items/discount instead. Normal edits, discounts, and item changes are completely unaffected — only catastrophic mismatches are blocked, and every blocked attempt is logged. Checked against every finalised bill on the system: zero correct bills were affected.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Terms Auto-Fill the Purities Sold', desc: 'The purity / buy-back line in the bill\'s Terms now fills itself from the actual items on that bill — no more writing by hand. If every item is 22K (916), it shows a green tick. If a bill also has other purities like 20K (833) or 18K (750), those are added automatically; and if a bill has no 22K at all, 22K/916 is struck out and the real purity is written in its place. Works for one, two, or three different purities on the same bill.', commit: 'pending' },
      { type: 'feat', title: 'Turn Notifications On Anytime (Settings)', desc: 'New "Notifications" section in Settings with an "Alerts on this device" switch. Anyone can now turn alerts on for their own phone — even if they had tapped the earlier prompt away. It shows the right next step too: on iPhone/iPad it reminds you to first "Add to Home Screen", and if alerts were blocked in the browser it tells you how to allow them. The app also now checks for a new version every 30 seconds (was 60), so the "New version — Update" prompt appears sooner after a deploy.', commit: 'pending' },
      { type: 'fix', title: 'The "New Version — Update" Prompt Now Actually Appears', desc: 'Staff were never seeing the "New version ready — tap Update" prompt after a new build, so they stayed stuck on old versions. Cause: the app could not tell builds apart (every build reported the same internal label "unknown"), so it never noticed an update. Fixed: each deploy now gets a unique build stamp that is never cached, so the moment you deploy, everyone gets the Update button on their screen (it never reloads on its own — they tap when ready, so no half-typed bill is lost).', commit: 'pending' },
      { type: 'feat', title: 'Making Charges Now Round Up by Weight (whole app)', desc: 'Making charges (labour, when charged per gram) are now billed on a rounded-up weight, everywhere — POS bills, invoice edits, and orders. Rule: a fraction up to .50 rounds up to .5, and .51 to .99 rounds up to the next full gram. Examples: a 4.02g ring is charged making on 4.5g; a 4.55g ring on 5g; a 5.51g piece on 6g. IMPORTANT: this only affects the MAKING/labour charge — the gold metal value is still calculated on the exact weight. So your bills for labour will be slightly higher and consistent across the shop.', commit: 'pending' },
      { type: 'feat', title: 'Stock Items: Browse, Add & Print Tags', desc: 'New "Stock Items" screen under Inventory. You can now see every individual tagged item in one list, search by name / HUID / tag number, and filter by status (in stock, sold, with karigar, etc.) or location (showroom, vault). Add a new item with its weights and charges — the app auto-calculates net weight and gives it the next tag number. Each item has buttons to edit, change status, download its label for the Zebra tag printer, and delete (deleted items go to Trash, and anything already sold is protected from deletion). Scanning a tag at billing already pulls the item in automatically.', commit: 'pending' },
      { type: 'infra', title: 'Extra Safety Checks Before Any Update Goes Live', desc: 'Added an automatic safety gate. Every time the app code changes, the system now runs a set of money-math checks (rounding, the making-charge weight rule, discounts, and GST state codes) and rebuilds the whole app before the change is allowed to reach your shop. If anything is broken, the update is blocked instead of going live — protecting against billing mistakes slipping in. Nothing changes in how you use the app; updates just got safer.', commit: 'pending' },
      { type: 'fix', title: 'Udhar Auto-Marks Overdue + No Double Settlements', desc: 'Customer udhar (debit) now turns to "overdue" by itself the day it crosses the due date — no manual checking. Also added a guard so a supplier settlement can never be saved twice from a double-tap or a slow network.', commit: '6aa10a8' },
      { type: 'fix', title: 'Accuracy & Safety Touch-ups', desc: 'Small correctness fixes across the app: all time stamps now use India time, error messages no longer leak internal details, very long list screens are capped so they load fast, receipt wording corrected, and a wrong cash figure on a dashboard card was fixed. Nothing changes in how you bill.', commit: '5c72a80' },
      { type: 'infra', title: 'App Feels More Like a Native App', desc: 'Polished the installed-app (PWA) experience and made the background helper start as soon as the app opens, so phone alerts work reliably for everyone. Smoother, more app-like feel — your daily steps are unchanged.', commit: 'a15e13d' },
      { type: 'infra', title: 'Automatic Nightly Database Backups', desc: 'Your whole database — bills, customers, udhar, ledgers, suppliers — is now copied and saved automatically every night, so accidental data loss can be undone. Runs on its own; nothing for you to do.', commit: '343e4cf' },
    ],
  },
  // ── Jun 27, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-06-27',
    updates: [
      { type: 'feat', title: 'Notifications: Alerts, Sound & Auto-Update', desc: 'New notification system. You can now get phone alerts (with a notification card and sound) for things like new pending approvals — even when the app is closed — once you tap "Turn on" on the alerts prompt. While the app is open, a small card slides in at the top with a ting sound. The app also now tells you "New version ready — tap Update" whenever a new build is deployed, so you are never stuck on an old slow version (your work is never interrupted — it only updates when you tap). The old notification service that never worked has been removed. No money figures change.', commit: 'pending' },
      { type: 'infra', title: 'App Speed Round 2: Smaller, Compressed, Parallel', desc: 'Bigger speed pass. The server now compresses all data it sends to your phone (bills, customer lists, ledgers download much smaller — big difference on mobile data and slow networks). The Staff home screen used to load its six pieces one after another; now they all load at the same time, so it appears much faster. Removed another unused library from the app download. The home dashboard no longer writes a tracking record on every single open, and the "recent activity" list is now reused for a minute instead of recalculated every time. No numbers or money figures change — only speed.', commit: 'pending' },
      { type: 'infra', title: 'App Speed: Faster Loading & Less Lag', desc: 'Made the whole app lighter and quicker. Removed a large unused chart library and an extra logo file that were making the app download slower on phones. The app now keeps its files saved on your phone so it reopens much faster the next time (your live numbers — bills, balances, gold rate — are always fetched fresh, never saved/stale). The notification bell and the home dashboard cards were doing too much background work; they now reuse recent results for up to a minute, so the dashboard and bell feel snappier and use less mobile data. No numbers or money figures change — only speed.', commit: 'pending' },
      { type: 'fix', title: 'Staff Dashboard: Correct Numbers & Live Refresh', desc: 'Fixed the Staff home screen. The bottom stat card now shows real "Pending Deliveries" instead of a box that was always stuck on 0. The dashboard numbers and recent activity now refresh automatically when you switch views, and bad date stamps no longer show "Invalid Date".', commit: 'pending' },
    ]
  },
  // ── Jun 16, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-06-16',
    updates: [
      { type: 'feat', title: 'Trusted User Can Now View and Approve Pending Entries', desc: 'A new permission called "Approve Entries" can be given to any staff account. Once enabled, that person can see the pending approvals list and approve or reject jewellery entries and settlements — without needing full admin access. Assign it from User Management → Finance & Cash Flow → Approve Entries.', commit: 'pending' },
      { type: 'fix', title: 'Installments: Can Now Pick Any Customer from Directory', desc: 'The + button in Installments & Udhar now opens two tabs: "Pick from Directory" (search and select any existing customer instantly) and "Create New" (add a brand-new customer and jump straight to their profile). Previously you could only create new customers here, making it impossible to start a plan for someone already in the system.', commit: 'pending' },
      { type: 'feat', title: 'User Role Can Now Be Changed', desc: 'In User Management → Edit Permissions, you can now change a person\'s role (Karigar, Staff, Manager, Admin) without creating a new account. Also added a new "Manager" role — same as Staff but you can grant them as many module permissions as you like, making it easy to give a senior person access to almost everything without giving full Admin.', commit: 'pending' },
    ],
  },
  // ── Jun 11, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-06-11',
    updates: [
      { type: 'feat', title: 'Ghat on Bills: Add by Weight or Fixed Amount', desc: 'Each item in a bill now has a Ghat row. Tap "g" to enter grams — the app multiplies by the metal rate and adds it to the taxable amount. Tap "₹" to enter a fixed rupee amount directly. The ghat appears in the live item preview, on the item card, and is printed on the invoice PDF. If a customer has a default ghat saved on their profile, it auto-fills when you select them.', commit: 'pending' },
    ],
  },
  // ── May 27, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-27',
    updates: [
      { type: 'fix', title: 'Login Always Starts in Main Firm Now', desc: 'Whenever anyone signs in — fresh login, after an idle auto-logout, or signing in on a new phone or the same iPad — the app now always opens in the main firm. Additionally, the firm-switch state only lasts for the current browser tab / app session: if you close the app and reopen it, you are back in the main firm even if Remember Me kept you signed in. Page refresh (F5) inside the same tab still keeps the switched firm so accidental refresh does not log you out. Only staff who know the passcode can switch over via the hidden flow in the sidebar.', commit: 'pending' },
      { type: 'feat', title: 'Image Compression: Photos Uploaded to POS & Invoices Are Now Smaller', desc: 'Every photo uploaded — POS item images, finalized invoice item photos, jewellery entry photos, settlement vouchers, supplier returns — is now automatically resized to a maximum of 1920 pixels and re-encoded with high-quality compression. Typical result: a 4 MB phone photo becomes ~700 KB without any visible loss in quality. Saves storage costs, loads faster on phones, and uses less mobile data when staff browse photos.', commit: 'pending' },
      { type: 'fix', title: 'R2 Image Manager: Entry Images Now Actually Refresh on Page Change', desc: 'The earlier fix was not enough — when clicking the next-page arrow on Entry Images, the page counter updated but the same photos kept showing. Now every image group also tracks the page number in its identity, so React is forced to completely reload all photos when the page changes. No more stuck thumbnails.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Purity: Now Shows All Karatages with Fineness', desc: 'The Purity column on printed invoices now shows the karat with the fineness number in brackets — 22K (916), 20K (833), 18K (750), 14K (585), 24K (999). Also handles every common notation in the database — "20ct", "22kt", plain "22", or even when the value is stored as just the fineness "916". Matches BIS hallmark standards exactly.', commit: 'pending' },
      { type: 'fix', title: 'Image Gallery: Pictures Now Refresh When You Change Pages', desc: 'In the R2 Image Manager, clicking "next page" was showing the previous page\'s images because the gallery was reusing the same image slots. Fixed — every image now has its own unique key so changing pages forces a clean reload of new pictures.', commit: 'pending' },
      { type: 'fix', title: 'Mobile Search: Enter Key on Phone Keyboard Now Works', desc: 'In HUID Manager and Invoice List, pressing the Enter/Go button on the mobile keyboard did nothing — the keyboard just stayed open. Fixed — Enter now closes the keyboard cleanly. Also added the proper "Search" key hint to the on-screen keyboard so it shows a Search button instead of generic Return.', commit: 'pending' },
      { type: 'feat', title: 'Image Manager: Filter Entry & Voucher Images by Supplier', desc: 'In the R2 Image Manager, the Entry Images and Voucher Images tabs now have a Supplier dropdown at the top. Pick a supplier and you only see their photos (jewellery entries, settlements, and supplier returns). Pick "All suppliers" to see everything. Makes it easy to find specific supplier\'s photos out of thousands.', commit: 'pending' },
      { type: 'feat', title: 'Duplicate Image Detection: Find Photos Saved Twice', desc: 'New "Duplicates" tab in R2 Image Manager — finds images that are byte-for-byte identical even if they have different filenames (the same way iPhone Photos detects duplicates). Every new upload now records a fingerprint (MD5 hash) so the system can group identical copies. Older uploads are not fingerprinted and will not appear in the report — only newly uploaded photos will.', commit: 'pending' },
    ]
  },
  // ── May 23, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-23',
    updates: [
      { type: 'fix', title: 'Backup Now Button: Actually Creates the Backup', desc: 'The "Backup Now" button in Admin Control Panel was silently doing nothing — it showed a success message but no backup was being saved. Fixed: clicking the button now runs a real database backup and saves a compressed archive file. The success message now shows the file name and size (e.g. "navrang-20260523_143022.gz — 0.21 MB") so you know it worked. If something goes wrong, the actual error is shown instead of a fake success.', commit: 'pending' },
      { type: 'fix', title: 'Image Gallery: Photos Now Load Correctly in POS and Invoice Edit', desc: 'Tapping the gallery button in POS or invoice editing was showing broken image icons for all photos. The gallery was generating malformed image links ("/api/images//api/images/...") instead of the correct path. Fixed — all jewellery entry photos and invoice item photos now display properly in the picker.', commit: 'pending' },
      { type: 'fix', title: 'Image Storage: Older Photos No Longer Show as Orphaned', desc: 'The Orphaned Images tab was showing 100+ images as "not linked to any record" even though they were attached to invoices, jewellery entries, and settlements. This happened because older images were saved with a different web address format that the scan did not recognise. Fixed — all image formats are now recognised correctly, and pending staff approvals are also checked before marking anything as orphaned.', commit: 'pending' },
      { type: 'feat', title: 'Customer Profile: Aadhar, PAN & Religion Auto-Saved from Invoice', desc: 'When you select an existing customer in POS and fill in their Aadhar number, PAN card, father\'s name, or community/religion before creating the invoice, those details are now automatically saved back to the customer\'s profile in the directory. No need to open the customer record separately and edit it — one visit updates everything.', commit: 'pending' },
      { type: 'feat', title: 'Community / Religion Dropdown: More Options', desc: 'The Community / Religion field in POS and in the Customer Directory now has more preset options — Hindu, Muslim, Jain, Vora, Patidar, Patel, Christian, Sikh, or type any custom value. Works the same for new and existing customers.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Search: Find Any HUID in Multi-Code Items', desc: 'Items with qty 2 or 3 (earrings, tops, pendants) store multiple HUID codes separated by commas — e.g. YMWMGI,ZCRU7I. You can now search for any one of those codes and the invoice will appear. Also works if you paste the full pair like YMWMGI,ZCRU7I or YMWMGI, ZCRU7I (with a space) — the search splits each code automatically.', commit: 'pending' },
      { type: 'feat', title: 'HUID Manager: No-Duplicate Check', desc: 'When adding a new HUID, the app now checks the database in the background as you type. After entering all 6 characters it shows a green "New — ready to add" badge if the code is unused, or a red "Already exists" warning if it is already registered. All other fields stay locked until the HUID is confirmed as new, preventing accidental duplicates.', commit: '5c79036' },
      { type: 'feat', title: 'HUID Manager: Weight Filter + Sort by Weight', desc: 'Filter HUID entries by weight — tap < (lighter than), = (exact), or > (heavier than), then type a gram value. Sort entries from 1g to 100g, heaviest first, or newest first. Result count shows instantly as you filter.', commit: 'dadfcc4' },
      { type: 'fix', title: 'HUID Manager: Entries Disappearing After Reload', desc: 'Fixed a bug where all HUID entries disappeared when the page was refreshed — they were saved correctly but the page was not reading them back. All existing entries are now visible again.', commit: 'd10477d' },
      { type: 'feat', title: 'HUID Manager: Redesigned to Match App Style', desc: 'HUID Manager now looks and feels like the Invoices and Customers pages — white cards, clean borders, consistent buttons. Purity is tapped as a button (no dropdown), centre is tapped as a button, and dates show as DD-MM-YYYY.', commit: 'bf1d705' },
      { type: 'feat', title: 'HUID Manager: Light/Dark Mode + Command Center Shortcut', desc: 'HUID Manager now follows the same light/dark theme as the main dashboard — tap the moon/sun icon to switch. A quick-access tile has also been added to the Command Center so admin can open it in one tap.', commit: 'a366783' },
      { type: 'feat', title: 'HUID Manager: Hallmarking Centre + Mobile Cards', desc: 'HUID entries now include the hallmarking centre — tap VAB, SHREEJI, or Other to record which centre stamped the item. The whole page is redesigned as mobile-first cards (like the Approvals page) so staff at the hallmarking centre can use it comfortably on their phone.', commit: '84d52e4' },
      { type: 'feat', title: 'HUID Manager', desc: 'New module to record and search Hallmark Unique IDs for hallmarked gold items. Staff can add entries from any device; admin can edit and delete. Category autocomplete keeps naming consistent.', commit: 'ddb92a1' },
    ],
  },
  // ── May 21, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-21',
    updates: [
      { type: 'feat', title: 'Attach Jewellery Photo from Gallery When Creating Invoice', desc: 'Each item in a new or existing invoice now has a "Browse Gallery" button (amber icon next to the camera). Tap it to pick any jewellery photo already saved in the system — the image attaches to that line item instantly without re-uploading. Useful when the same piece was photographed during a jewellery entry and you want it on the invoice too.', commit: 'iip001' },
    ],
  },
  // ── May 18–22, 2026 ──────────────────────────────────────────────────────────
  {
    date: '2026-05-22',
    updates: [
      { type: 'feat', title: 'R2 Image Gallery: Browse All Jewellery Photos', desc: 'A new Image Gallery page is now accessible from the sidebar. Browse every jewellery photo attached to invoices, grouped by invoice number and customer name. Also shows voucher photos from jewellery entries. Click any thumbnail to view full-size. Images load securely via time-limited links — no credentials ever leave the server.', commit: 'r2img01' },
      { type: 'feat', title: 'Pending Bills: Quotation Number Series (QUO/0001)', desc: 'Every estimate saved from POS now gets its own quotation number — NJ/1/QUO/0001, NJ/1/QUO/0002, and so on. The number is shown on the estimate card and printed on the GST Quotation PDF. Admins can reset the series from the Pending Bills page just like the invoice counter.', commit: 'quo001' },
      { type: 'feat', title: 'Pending Bills: Print & Share GST Quotation', desc: 'Each estimate card now expands to show full item details (weight, purity, rate, making). New "Print Quotation" button opens a clean PDF branded as "GST Quotation / Estimate Invoice" — not a tax invoice. "Share" sends the customer a WhatsApp message with the amount and a direct link to their quotation. The DRAFT watermark and firm branding are removed; only the quotation number, date, and items are shown.', commit: 'quo002' },
      { type: 'feat', title: 'Approvals Command Center Redesigned', desc: 'The Notifications page has been rebuilt as an Approvals Command Center. Pending jewellery entries and settlements appear as clean cards with a left colour bar (purple for settlements, green for entries). Item details expand inline — no more clicking into a modal just to see the weights. Bulk approve, Edit & Approve, and Reject all remain exactly as before. A live Approvals widget also appears on the admin dashboard showing the latest 5 pending items with a one-tap quick-approve button.', commit: 'appr01' },
      { type: 'feat', title: 'Dashboard Redesigned', desc: 'The admin dashboard has a new editorial design — Space Grotesk font, serif KPI numerals, categorised module directory replacing the icon grid. Modules are organised into Billing & Sales, Orders, Operations, People, Finance, and Other. Hub dashboards collapse to save space. The Activity Feed stays as a sticky right sidebar on desktop.', commit: 'dash01' },
      { type: 'fix', title: 'Invoice Print Was Taking 20+ Minutes to Load', desc: 'Clicking Print on an invoice was hanging for very long periods. Two causes were fixed: (1) the Navrang logo was 453 KB — now compressed; base64 image encoding now happens once at server startup and is cached in memory instead of re-running for every print request. (2) Google Fonts was loaded as a blocking request — now loaded asynchronously so the invoice renders immediately with system fonts and upgrades when fonts arrive.', commit: 'perf01' },
      { type: 'fix', title: 'Customer Edit: City, Pincode, Aadhar, PAN Now Save Correctly', desc: 'Saving a customer\'s address, city, pincode, Aadhar, or PAN was failing with a validation error. The GSTIN field was rejecting empty values, and partial PAN entries (like a single letter mid-typing) were blocking the entire save. Fixed — empty fields are now treated as "not filled" and cleared gracefully.', commit: 'cust01' },
      { type: 'feat', title: 'Customer Update Now Refreshes All Past Invoices and Orders', desc: 'Per GST rules for jewellery firms, correcting a customer\'s name, address, mobile, Aadhar, or PAN now automatically updates all their existing invoices and orders. Previously only future bills reflected the change. Financial fields (totals, items, payments) are never touched — only personal/contact info is updated.', commit: 'cust02' },
      { type: 'fix', title: 'Invoice Card: All Buttons Restored', desc: 'A recent layout change had moved several invoice action buttons into a hidden "More" dropdown that was impossible to scroll on mobile. All buttons — Print, Share, Cert, Edit Pay, Edit Advance, Discount, Edit Items, Date, Edit #, Swap #, Delete, Customer, New — are now back inline and wrap naturally on smaller screens.', commit: 'inv01' },
      { type: 'fix', title: 'IE1 Invoice Total: Making Charge Columns No Longer Overlap', desc: 'The making charge total on IE1 invoices was showing a floating-point artifact (₹139,000.01 instead of ₹139,000) and the value was wide enough to overlap the adjacent amount column. Fixed — the total is now rounded correctly and strips trailing .00 so columns fit cleanly.', commit: 'inv02' },
      { type: 'infra', title: 'Invoice Load Speed: Fonts Now Non-Blocking', desc: 'Google Fonts in invoice templates are now loaded asynchronously using the preload technique. The invoice page renders immediately with fallback system fonts — Cormorant Garamond and Inter Tight upgrade in the background when available. Previously the browser waited for fonts before showing anything.', commit: 'perf02' },
      { type: 'infra', title: 'Advance Overpayment Race Condition Fixed', desc: 'A technical fix preventing a rare scenario where two simultaneous payments on the same customer advance could both succeed, resulting in the advance being overpaid. The payment amount and remaining balance are now updated atomically in a single database operation.', commit: 'bug003' },
      { type: 'fix', title: 'Invoice List Was Failing to Load with a 403 Error', desc: 'Loading the invoice list was returning a server access error after a recent security update. The backend security check was using an outdated token format that no longer matched what the app was sending. Fixed — invoices, dashboard tiles, and all other lists now load reliably.', commit: '88854c3' },
    ]
  },
  // ── May 21, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-21',
    updates: [
      { type: 'feat', title: 'Dashboard: Good Morning / Good Afternoon Greeting with Live Weather', desc: 'The dashboard now greets you based on the time of day — Good Morning 🌅 (5–12), Good Afternoon ☀️ (12–5), Good Evening 🌆 (5–9), Good Night 🌙 (9–5). The current temperature and weather condition (Clear / Rainy / Cloudy etc.) for your location is shown next to the date, fetched live from the internet. If location is not shared, it defaults to Junagadh weather.', commit: '7d7b395' },
      { type: 'feat', title: 'User Management: All Modules Now Listed with Section Groups', desc: 'The permissions panel in User Management now shows every module and sub-module organised into clear sections — Billing & POS, Customers, Suppliers & Jewellery, Inventory & Stock (with individual stock sub-permissions), Orders, Finance & Cash Flow, Reports & Analytics, Hub Dashboards, and more. Each section has an "Enable all / Disable all" button so you can grant or revoke an entire area in one tap. Enabled modules are highlighted in green.', commit: 'b68103f' },
      { type: 'fix', title: 'Passcode Screen Now Instant on Mobile and Laptop Keyboard', desc: 'The passcode entry screen was lagging — each digit you typed had to wait for the server before you could type the next one. Fixed — digits 1 through 5 are now instant (no server call), and the verification only happens once when all 6 digits are entered. Mobile taps also no longer have the 300ms browser delay.', commit: '0090b7d' },
      { type: 'fix', title: 'Invoice Creation Was Silently Failing in Some Cases', desc: 'Generating a final invoice was sometimes failing at the last step with no clear error message. The root cause was a missing technical header that was being blocked by the server\'s security layer. Fixed — invoice finalisation now completes reliably every time.', commit: '32faaf7' },
    ]
  },
  // ── May 20, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-20',
    updates: [
      { type: 'fix', title: 'Multiple Security and Data Fixes', desc: 'Fixed an issue where deleting a finalized invoice was visible to staff (admin-only action). Fixed advance payment list sometimes showing old cancelled entries. Fixed invoice page jumping back to page 1 when switching between status filters. Fixed a rare case where the billing total could show a negative balance. The "Back" button during invoice generation is now correctly disabled while the invoice is being created — tapping it no longer risks creating an orphaned draft.', commit: 'a6a3bc8' },
      { type: 'fix', title: 'Settlement PDF: Deleted Records No Longer Accessible', desc: 'A deleted settlement\'s PDF could still be downloaded by guessing the URL. Fixed — deleted settlements now return "not found" on PDF download.', commit: 'a6a3bc8' },
      { type: 'fix', title: 'Making Charge Total: No More Extra Decimal Places', desc: 'The making charge total on invoices was sometimes showing values like ₹1500.000 instead of ₹1500. Fixed — all making charge amounts now display cleanly without trailing zeros.', commit: 'f0ae7f0' },
      { type: 'fix', title: 'Customer Debit Balance: Concurrent Update Protection', desc: 'If two staff members updated the same customer\'s udhar balance at the same moment, one update could silently overwrite the other. Fixed — balance changes now use atomic database operations so every payment is counted exactly once regardless of timing.', commit: 'ce03cb0' },
      { type: 'infra', title: 'Login Security: Stricter Session Checks', desc: 'The login and session system now correctly blocks accounts that are soft-deleted or marked inactive. This prevents any edge case where a deactivated staff account could still access the app.', commit: '6ab8199' },
    ]
  },
  // ── May 14, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-14',
    updates: [
      { type: 'feat', title: 'Digital Delivery Challan — Legal Document for Goods Movement', desc: 'A brand new Challan module is now available under Inventory → Challans. You can now create a proper legal delivery challan whenever you send jewellery or silver to another craftsman for job work, payment, or any other purpose. The challan captures the consignee name and GSTIN, all item details (description, purity, gross weight, net weight, HSN code auto-filled), purpose (Job Work / Payment / Sale on Approval etc.), vehicle number, driver name, driver ID, and security seal number. When you send a challan to your CA or a craftsman, it is a valid document under CGST Rule 55 — the same rule that protects goods during road transport.', commit: 'pending' },
      { type: 'feat', title: 'Delivery Challan: 3-Copy PDF with QR Code', desc: 'Clicking Download PDF on a challan generates three copies in one PDF file — Original for Consignee, Duplicate for Transporter, and Triplicate for Navrang Jewellers. Each copy is clearly labelled in a different colour so there is no confusion at a police checkpoint. A QR code is printed on each copy — when the recipient scans it, they confirm delivery in the app, and the challan status updates automatically.', commit: 'pending' },
      { type: 'feat', title: 'Delivery Challan: WhatsApp Share', desc: 'On the challan detail page, a "Share WhatsApp" button opens WhatsApp with a pre-written message including the challan number, item list, and PDF download link. You can send this directly to the craftsman\'s number at 2 AM without needing to find the PDF separately.', commit: 'pending' },
      { type: 'feat', title: 'Delivery Challan: Job Work Return Tracking', desc: 'For Job Work challans you can set an Expected Return Date. When the finished goods come back — for example Swastik Jewellers returns 14 finished Payal rings — click "Receive & Close" on the challan, enter the actual weight returned per item, and the system shows the wastage percentage automatically (e.g. Sent 100g → Received 95.2g, wastage 4.8%). The challan status changes to Closed and the return is permanently recorded.', commit: 'pending' },
    ]
  },
  // ── May 12, 2026 ─────────────────────────────────────────────────────────────
  {
    date: '2026-05-12',
    updates: [
      { type: 'feat', title: 'Command Center — New Admin Home Screen', desc: 'When admin logs in, they now land on the Command Center instead of the old dashboard. It shows today\'s sales, pending estimates with customer names and amounts, workshop order status per karigar, live activity feed, gold rate, and quick-action buttons for POS, New Order, Advance, and Settlement — all on one screen. The old dashboard is still accessible via the "← Main Dashboard" button.', commit: 'pending' },
      { type: 'feat', title: 'Sidebar: Collapsible Sections for All Modules', desc: 'The left sidebar now has collapsible sections — Billing (POS, Invoices, Pending Bills, Advance), Orders (All Orders, New Order, Templates, Karigar View, Reports), Customers (Directory, Debits, Installments, Reminders), Inventory (Stock, Jewellery Entry, Gold Rates, Ledger, Settlement, Returns). Tap any section header to expand or collapse it. The right section opens automatically when you navigate to a page inside it.', commit: 'pending' },
      { type: 'feat', title: 'Invoice List: Sorting with Up/Down Arrows', desc: 'You can now sort the invoice list by Invoice Number, Date, Customer Name, Amount, or Balance Due. Tap any sort button to switch to that column — tap again to flip between newest-first and oldest-first. The active sort shows an arrow pointing up (ascending) or down (descending).', commit: 'pending' },
      { type: 'feat', title: 'Invoice List: Choose How Many Invoices to Show', desc: 'The invoice list now defaults to 15 per page. You can switch to 20, 40, 50, 100, or "All" using the Show buttons above the list. "All" loads every matching invoice on one page with no pagination. The total count is shown next to the selector.', commit: 'pending' },
      { type: 'feat', title: 'CA Invoice Pack — Bulk PDF ZIP for GST Filing', desc: 'New "CA Pack" button in the Invoices page (admin only). Enter the invoice number range (e.g. 1 to 35) and the system generates a ZIP file with each invoice as a properly formatted PDF — full colours, logo, stamp, and layout preserved. Ready to send directly to your CA for GST filing. The ZIP is deleted from the server automatically after you download it.', commit: 'pending' },
      { type: 'feat', title: 'CA Invoice Pack: Now 6–10× Faster', desc: 'The first version of CA Pack was taking 2–5 minutes for 26 invoices. The generation now runs up to 4 invoices in parallel and fonts are loaded from server memory instead of fetching them from the internet for every single invoice. 26 invoices now takes 15–25 seconds.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Excel Export', desc: 'New "Excel" button in the Invoices page (admin only). Filter by date range or invoice number range and download a .csv file that opens directly in Excel, Numbers, or Google Sheets. Columns: Invoice No. · Name · Taxable · Final Amount · Discount · Total Receivable · Bank Received · Cash Received · Advance Cash · Advance Bank · CGST · SGST · Total GST · Debit. Useful for monthly GST reconciliation.', commit: 'pending' },
      { type: 'feat', title: 'Authority Stamp on Invoices and Estimates', desc: 'The Navrang Jewellers authority stamp now appears on all NJ invoices and quotations in the "For Navrang Jewellers" signature section. The stamp is embedded directly so it prints correctly without needing any extra setup.', commit: 'pending' },
      { type: 'feat', title: 'GST Reconciliation: Live Net GST Calculation', desc: 'The GST Reconciliation page now has two tabs — Summary and Sales Invoices. In the Sales Invoices tab, you can tick and untick invoices to include or exclude them from the period. Every time you tick or untick, the Total Sales, Cash, Online, Output GST, and Net GST Payable numbers update instantly — no refresh button needed.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Search Now Works by HUID', desc: 'The search bar in the Invoices page now finds invoices by HUID (the 6-character hallmark code on each item). Type any HUID directly in the search bar to find the matching invoice instantly.', commit: 'pending' },
      { type: 'feat', title: 'Swapping Invoice Numbers No Longer Reloads the Page', desc: 'When you swapped invoice numbers using "Swap #", the entire invoice list would reload and jump back to the top, losing your current sort and scroll position. Fixed — both invoice cards update their numbers in place instantly. Your sort order, page, and scroll position stay exactly where they were.', commit: 'pending' },
      { type: 'feat', title: 'Edit Making Charges on Finalized Invoices', desc: 'You can now change the making charge type (Fixed / Per Gram / % of Gold Value) and the making charge value on any finalized invoice using Edit Items (admin only). The grand total recalculates automatically when you save.', commit: 'pending' },
      { type: 'fix', title: 'Bottom Navigation Now Shows on All Pages', desc: 'The mobile bottom navigation bar (Home · POS · Customers · Reports · Menu) was missing from most pages. Fixed — it now appears consistently on every page of the app.', commit: 'pending' },
    ]
  },
  // ── May 6, 2026 ────────────────────────────────────────────────────────────────
  {
    date: '2026-05-06',
    updates: [
      { type: 'fix', title: 'Critical: Customer Not Saved When Invoice Made From Resumed Billing Session', desc: 'When a billing session was paused and resumed (for example, when a second customer walked in), the system would correctly save the invoice but silently skip saving the customer record. The customer\'s name would appear on the invoice but they would be invisible in the Customer Directory, search, and installment screens. Fixed — the customer record is now always saved regardless of whether the billing session was new or resumed. A one-time recovery has also been applied to restore any customers lost to this issue.', commit: 'pending' },
      { type: 'feat', title: 'Customer Dues Page: Now Shows Invoices With Pending Balance', desc: 'The "Customer Debits" page has been upgraded to a full dues tracker. It now shows two tabs: Udhar Entries (manual credit entries) and Invoice Balance Due (all finalized invoices where the customer still owes money). Both tabs are filtered to the firm you are currently working in — switching firms shows only that firm\'s dues. The page also shows a summary strip with total outstanding amount, number of customers, and how many days the oldest unpaid invoice has been pending.', commit: 'pending' },
      { type: 'fix', title: 'Udhar Entries Now Showing Correctly', desc: 'Manual udhar (debit) entries from different accounts were showing together on one screen, making it hard to track. Fixed — the udhar list now only shows entries relevant to the account you are currently viewing.', commit: 'pending' },
      { type: 'fix', title: 'Payment Recording on Udhar: No More Browser Prompt Pop-up', desc: 'Recording a payment against a manual udhar entry was using the browser\'s built-in prompt box (a grey system pop-up). Replaced with a proper in-app payment form that also lets you select the payment method (Cash, UPI, Card, Bank Transfer).', commit: 'pending' },
      { type: 'feat', title: 'Installment Page: Only Shows Customers With Active Dues', desc: 'The customer list on the Installment Plans page was showing all customers including those with no outstanding balance. Changed — the list now only shows customers who have at least one active installment plan or outstanding udhar entry.', commit: 'pending' },
    ]
  },
  // ── May 5, 2026 — Full App Safety & Bug Fix Pass ──────────────────────────────
  {
    date: '2026-05-05',
    updates: [
      { type: 'fix', title: 'Karigar Staff Can Now See Their Assigned Orders Again', desc: 'Orders assigned to a karigar (artisan) were not showing up in the Karigar View — they were getting a blank screen. Root cause: the system was looking for the wrong label when checking who the order was assigned to. Fixed — karigars now see exactly their assigned jobs and nothing else.', commit: 'pending' },
      { type: 'fix', title: 'Karigar Can Only Mark Their Own Work as Done', desc: 'Any karigar could mark any order item as completed, even jobs assigned to a different artisan. Fixed — a karigar can now only mark an item "done" if it is assigned specifically to them. Admin and staff can still mark any item from their view.', commit: 'pending' },
      { type: 'fix', title: 'Invoice Editing Preserves GST Correctly', desc: 'When an admin edited the items on a finalized GST invoice (B2B orders with CGST/SGST), the GST amount was being silently dropped from the grand total — the invoice total would shrink by the tax amount. This would cause mismatches with GST filings. Fixed — editing items now keeps the original GST figures intact in the total.', commit: 'pending' },
      { type: 'fix', title: 'Invoice Finalize: Safe Against Double-Tap on Slow Phone', desc: 'On a slow Android phone or bad network, tapping "Generate Invoice" twice quickly could send two requests — each one trying to finalize the same invoice. Fixed — the system now generates a unique one-time key per submit attempt so duplicate requests are automatically ignored by the server.', commit: 'pending' },
      { type: 'fix', title: 'Customer Installment Plans: Now Visible From All Views', desc: 'A customer\'s installment plans were sometimes missing from their profile depending on which view you opened the profile from. Fixed — all of a customer\'s plans always show up regardless of which screen you access the customer from.', commit: 'pending' },
      { type: 'fix', title: 'Cancelling an Order Now Correctly Releases the Reserved Jewellery', desc: 'When an order was cancelled by editing it directly (rather than using the Cancel button), the gold/silver reserved for that order was staying locked in inventory instead of being released. Fixed — cancelling an order through any method now always frees up the reserved stock.', commit: 'pending' },
      { type: 'fix', title: 'Settlement Voucher PDF Button Now Shows for All Entries', desc: 'The "Download PDF" button on a settlement entry in the ledger was hidden if that entry did not have a courier or voucher photo attached — for example, a simple cash payment with no shipping. Fixed — the download button now always appears for every settlement entry. The PDF still generates correctly for all types.', commit: 'pending' },
      { type: 'infra', title: 'Deleted Records Now Safely Recoverable (Settlements, Debits, Jewellery, Installments)', desc: 'Deleting a settlement entry, a customer debit, a jewellery stock entry, or an installment plan used to permanently erase the record from the database with no way to recover it. Changed to soft-delete — the record is now marked as deleted and hidden from view, but still exists in the database. Can be reviewed in Trash if needed.', commit: 'pending' },
      { type: 'infra', title: 'Notifications Reset Now Only Affects Current View', desc: 'The "Reset Notifications" action was clearing reminders across the entire system. Fixed — it now only clears notifications within the current view scope, and the action is logged in the audit trail.', commit: 'pending' },
      { type: 'infra', title: 'Stock Module: Proper Access Control Added', desc: 'The stock inventory system (barcode tracking, item CRUD) had no permission checks — any logged-in user including karigars could view or edit stock records. Fixed — stock read access now requires Inventory permission, and stock editing requires Inventory Write permission. Karigars are blocked by default.', commit: 'pending' },
      { type: 'infra', title: 'Analytics Dashboards Now Admin-Only', desc: 'The Order Hub, Operations Hub, and Analytics Hub dashboards were showing store-wide business figures (cash pending, supplier balances, gold totals) to any staff member who had the matching module turned on. These dashboards contain confidential business data. Fixed — all hub dashboards now require admin login.', commit: 'pending' },
      { type: 'infra', title: 'Trash Page Now Admin-Only', desc: 'Any logged-in staff member could navigate directly to the Trash page and see soft-deleted records. Fixed — the Trash page now requires admin login, consistent with the Delete and Empty Trash actions which were already admin-only.', commit: 'pending' },
    ]
  },
  // ── May 2, 2026 — UX Decluttering Pass ───────────────────────────────────────
  {
    date: '2026-05-02',
    updates: [
      { type: 'feat', title: 'Invoice Card: "More" Menu — Cleaner Mobile View', desc: 'When you tap an invoice to expand it, you now see only the 3 most-used buttons (Print, Share, Edit Pay) plus a "More ▾" menu that holds the rest (Certificate, Edit Items, Discount, Date, Edit #, Swap #, Delete, etc.). Drops 18 buttons spilling over 4 rows on mobile to a clean 1-row layout. Every option is still there — just tucked away.', commit: 'invoice-card-more-menu' },
      { type: 'feat', title: 'Sidebar: Now Hides Items Staff Can\'t Use', desc: 'Each sidebar link now respects the staff member\'s allowed modules. If a cashier doesn\'t have Inventory permission, the Inventory section is hidden entirely instead of showing items they\'d get blocked from. You manage who sees what in User Management.', commit: 'sidebar-module-filter' },
      { type: 'feat', title: 'New Admin Control Panel (/admin)', desc: 'Combined the old Admin Hub, System Hub, and scattered admin tools into one page: system health, backup controls, user management link, trash, data management, purge, gold rates, R2 images, exports, notifications. Admin only — staff cannot see this.', commit: 'admin-control-panel' },
      { type: 'fix', title: 'Dashboard: Hubs Section Now Collapsed by Default', desc: 'The 6 hub-dashboard cards used to take up half the home screen. Now they\'re tucked behind a "Dashboards ▾" expander you can open if you need them. Also reduced from 6 hubs to 3 (Order, Operations, Analytics) + Admin Panel — Finance Hub had empty sections so it was removed; Admin and System hubs merged into the Admin Control Panel.', commit: 'dashboard-hub-collapse' },
      { type: 'feat', title: 'Invoices: Date Filter in an Expander', desc: 'Date filter pills (All Time / Today / Week / Month / Custom) used to always be visible. Now they collapse behind a "Filter by date ▸" toggle so the page is cleaner. Active filter shows as a small badge so you can see at a glance which date range is on.', commit: 'invoice-list-date-collapse' },
      { type: 'feat', title: 'Invoices: Admin Tools in Overflow Menu', desc: 'The "Fix Balances" and "Reset #" admin buttons used to clutter the header. Moved into a "⋮" overflow menu next to the New Invoice button — same actions, less visual noise.', commit: 'invoice-list-admin-menu' },
      { type: 'feat', title: 'POS: Common Charges First, Rare Ones Tucked Away', desc: 'When adding addons (Diamond, Kundan, Hallmark, Swarovski, etc.) the 3 most-common ones (Diamond, Kundan, Hallmark) are now shown directly. The rarer ones (Swarovski, Poto, Moti, Rhodium) live behind a "More charges ▾" expander. Keeps the item form less intimidating for staff.', commit: 'pos-addons-expander' },
      { type: 'feat', title: 'Billing Top Bar Slimmed Down', desc: 'The top tab row on POS / Invoices / Pending / Advance pages used to duplicate the sidebar (POS / Invoices / Pending / Udhar / Advance / Reconcile). Removed those duplicate tabs — kept just the back-to-dashboard button and the live "Today: X bills · ₹Y" stats badge. The same links remain in the sidebar where they always were.', commit: 'billing-pipeline-slim' },
    ]
  },
  // ── May 2, 2026 ───────────────────────────────────────────────────────────────
  {
    date: '2026-05-02',
    updates: [
      { type: 'feat', title: 'Mobile: Full Navigation Drawer on PWA', desc: 'On phones, the full menu (all pages) was completely hidden with no way to access it. Fixed: the bottom bar now has a "Menu" tab (last slot) that slides open the full navigation drawer with all pages.', commit: 'mobile-sidebar-drawer' },
      { type: 'fix', title: 'Multiple Draft Invoices Now Work', desc: 'Creating a second draft invoice was crashing with "duplicate key error" because the database was treating blank invoice numbers (drafts have no number yet) as duplicates of each other. Fixed in two ways: drafts no longer store a blank invoice number field at all, and the uniqueness rule is now scoped to only apply to real invoice numbers.', commit: 'partial-index-fix' },
      { type: 'fix', title: 'Invoice Finalize: Stuck "Finalizing" Status Fixed', desc: 'If invoice generation failed halfway, it got permanently stuck as "Finalizing" with no way to delete or retry. Fixed: any failure now automatically resets the invoice back to Draft so you can try again. Admin can also see a "Reset to Draft" button on stuck invoices.', commit: 'finalize-rollback' },
      { type: 'fix', title: 'Customer Installment Plans Now Loading Correctly', desc: 'Customer installment plans were not showing up on the customer profile page for some accounts. Fixed — all plans now load correctly regardless of which account is being viewed.', commit: 'installments-firm-fix' },
      { type: 'fix', title: 'Parcel Delivery: Old Entries Now Permanently Deleted', desc: 'Parcels marked as "Deleting soon" from weeks ago were never actually getting removed from the system. Fixed: all delivered parcel entries older than 72 hours are now fully and permanently deleted by the nightly cleanup job.', commit: 'delivery-cleanup-fix' },
    ]
  },
  // ── May 4, 2026 — Settlement Voucher Fix ─────────────────────────────────────
  {
    date: '2026-05-04',
    updates: [
      { type: 'fix', title: 'Settlement Voucher PDF Now Available Before Admin Approval', desc: 'Staff who submitted a settlement entry could not download the voucher PDF later — the button was missing from the notifications panel. Fixed: a "Download Voucher PDF" button now appears on every pending settlement card in Notifications. The PDF generates with a "PENDING APPROVAL" watermark so the supplier knows it is not yet confirmed. Admin does not need to approve first just to get the voucher.', commit: 'pending' },
    ]
  },
  // ── May 1, 2026 — Sidebar Navigation Overhaul ────────────────────────────────
  {
    date: '2026-05-01',
    updates: [
      { type: 'feat', title: 'Sidebar: Collapsible Submenus for All Modules', desc: 'The left sidebar now has proper submenus. Billing shows POS, Invoices, Pending Bills, Advance Money. Orders shows All Orders, New Order, Templates, Karigar View, Reports. Customers shows Directory, Debits, Installments, Reminders. Inventory shows Stock, Jewellery Entry, Gold Rates, Ledger, Settlement, Returns. Click any section header to expand or collapse it — the right section opens automatically when you navigate to a page inside it.', commit: 'pending' },
    ]
  },
  // ── April 30, 2026 — Order Module Rebuild ────────────────────────────────────
  {
    date: '2026-04-30',
    updates: [
      { type: 'feat', title: 'Order Pipeline Navigation', desc: 'Order pages now have a live pipeline bar showing in-progress count, ready-for-pickup orders, and quick links to New Order, All Orders, Karigar View — just like the billing pipeline.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Form: Auto-save Draft', desc: 'The 5-step order form now auto-saves every 10 seconds. If you navigate away by accident, your draft order is restored when you come back.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Form: HSN Auto-fill', desc: 'When purity is selected (22K, 18K, Silver), the HSN code fills automatically. No more manual typing.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order List: Date & Status Filters', desc: 'Filter orders by Today / This Week / This Month with date pickers. Status filter pills show counts for each stage.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Templates', desc: 'Save any order structure as a template. One tap to reuse for repeat customers — great for regular bangle sets, chain orders, and ring designs.', commit: '1c9ca26' },
      { type: 'feat', title: 'Karigar Dashboard', desc: 'Artisans now have their own mobile-friendly view showing only their assigned work with one-tap status updates. No more phone calls asking what to work on.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Reports', desc: 'New reports page: monthly order trends, breakdown by purity and item type, karigar performance, and overdue orders list. Export to CSV.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Cloning', desc: 'Duplicate any order with one click for repeat customers. All items and customer details copy over — just adjust delivery date and confirm.', commit: '1c9ca26' },
      { type: 'feat', title: 'Order Hub Redesign', desc: 'Order hub and dashboard rebuilt from scratch — urgency alerts for overdue orders, karigar workload chart, purity breakdown, and today\'s snapshot matching the billing hub quality.', commit: '1c9ca26' },
      { type: 'fix', title: 'Order Templates Now Load and Save Correctly', desc: 'The Order Templates page was always showing an empty list, and creating or editing a template did nothing — silently failing every time. Root cause: the pages were not reading API responses correctly. Now fixed — templates load, create, edit, and delete work as expected.', commit: 'pending' },
      { type: 'feat', title: 'Order Templates: Better Cards and Search', desc: 'Template cards now show item count, purity details (e.g. "22K Ring, 18K Bangle"), usage count, and category badge. Category filter tabs and instant search make it easy to find the right template. "Use Template" opens a new order pre-filled with the template items.', commit: 'pending' },
    ]
  },
  // ── April 28, 2026 (Session 2) — Image Upload Fixes ─────────────────────────
  {
    date: '2026-04-28',
    updates: [
      { type: 'fix', title: 'Invoice Photo Upload Fixed (No More Network Error)', desc: 'Adding a photo to an invoice item was giving "Network Error" every time. Root cause: missing security header (X-Requested-With) in file uploads. Fixed — photos now upload correctly from POS and from finalized invoices.', commit: 'pending' },
      { type: 'feat', title: 'Invoice Photos: Compress Before Upload', desc: 'Just like Jewellery Entry, invoice item photos are now compressed before uploading. Large phone photos (5–10MB) are automatically reduced to under 1MB. Shows "Compressing..." → "Uploading..." → "Done" status.', commit: 'pending' },
      { type: 'feat', title: 'Choose Photo From Gallery (Not Just Camera)', desc: 'The photo button in POS item form now lets you pick from your camera roll/gallery, not just take a new photo. Works for all devices.', commit: 'pending' },
      { type: 'fix', title: 'Server Startup Error Fixed (Index Conflict)', desc: 'Every time the server started, it was printing 4 error lines about a database index conflict (WebAuthn TTL). Fixed — now auto-updates the old index to the new one silently.', commit: 'pending' },
    ]
  },
  // ── April 28, 2026 — 95 Fixes + Dead Code Cleanup ────────────────────────────
  {
    date: '2026-04-28',
    updates: [
      // 🧹 Dead Code Cleanup
      { type: 'infra', title: 'App Cleaned: 60+ Dead Code Lines Removed', desc: 'Removed unused imports, unreachable code, and leftover console.log statements from 30+ files. App loads slightly faster. No features changed — purely invisible cleanup.', commit: 'ce47a86' },
      // 💰 Financial Fixes
      { type: 'fix', title: 'Discount Cannot Exceed Invoice Total', desc: 'Staff can no longer enter a discount larger than the invoice subtotal. Previously entering ₹99,999 discount on a ₹50,000 invoice would make the balance negative.', commit: 'ce47a86' },
      { type: 'fix', title: 'Balance Due Always Correct After Advance Deduction', desc: 'When a customer\'s advance was partially available (e.g. ₹15k available but ₹20k requested), the remaining balance due was sometimes wrong. Now always recalculated accurately.', commit: 'ce47a86' },
      { type: 'fix', title: 'Advance Cannot Be Double-Deducted', desc: 'If someone accidentally finalized the same invoice twice, advance money could be deducted twice. Now blocked — the same advance cannot be used for the same invoice twice.', commit: 'ce47a86' },
      { type: 'fix', title: 'Debit Status Auto-Updates to Overdue', desc: 'Customer debits past their due date were still showing as "pending" forever. Now overdue debits update their status automatically.', commit: 'ce47a86' },
      { type: 'fix', title: 'Installment Remaining Amount Never Goes Negative', desc: 'The final installment payment sometimes left a tiny negative balance (like -0.000001) due to computer math. Now rounded correctly so plans close cleanly.', commit: 'ce47a86' },
      { type: 'fix', title: 'Gold Rate Pulled Live, Not Hardcoded', desc: 'Analytics and supplier rankings were calculated using a hardcoded ₹7,000 gold rate from months ago. Now always uses today\'s actual gold rate from the database.', commit: 'ce47a86' },
      { type: 'fix', title: 'Analytics Dashboard No Longer Crashes', desc: 'The "Top Suppliers" section in the analytics hub was crashing the whole dashboard on every load. Fixed — it now fetches data correctly.', commit: 'ce47a86' },
      { type: 'fix', title: 'Ledger Calculation: Rate Cut Not Double-Counted', desc: 'For rate-cut type settlements, the cash amount was being counted twice in the supplier ledger, showing wrong pending balances.', commit: 'ce47a86' },
      { type: 'fix', title: 'Orders: Division by Zero Crash Fixed', desc: 'Creating an order when today\'s 24K gold rate was zero caused the app to crash with an error. Now handles zero rate gracefully.', commit: 'ce47a86' },
      { type: 'fix', title: 'Delivery Cleanup Deleted Wrong Records', desc: 'A background cleanup job was accidentally deleting real delivery confirmation records. Fixed — now only cleans up temporary manual entries.', commit: 'ce47a86' },
      // 🔒 Security Fixes
      { type: 'fix', title: 'CSRF Security Protection Added', desc: 'Added protection against cross-site attacks. A malicious website can no longer secretly submit forms or make payments using your logged-in session.', commit: 'aa89c44' },
      { type: 'fix', title: 'Login Timing Attack Fixed', desc: 'A technical security gap allowed hackers to test if a username exists by measuring response time. Now every login attempt takes the same time regardless.', commit: 'ce47a86' },
      { type: 'fix', title: 'Karigar Cannot See Financial Data', desc: 'Karigar users were able to access supplier ledger, customer advances, and debts. These are now properly restricted to staff and admin only.', commit: 'aa89c44' },
      { type: 'fix', title: 'Staff Cannot Edit Finalized Invoice Amounts', desc: 'Staff can no longer change the total, payments, or balance on a finalized invoice. Only admins can make financial corrections.', commit: 'aa89c44' },
      { type: 'fix', title: 'Customer Phone Cannot Inject Database Commands', desc: 'A security hole allowed entering a special phone number that could manipulate database queries. Now all phone inputs are strictly validated.', commit: 'ce47a86' },
      { type: 'fix', title: 'Payment Method Now Validated', desc: 'The payment method field in installments accepted any value including malicious code. Now restricted to: cash, card, UPI, bank transfer, cheque, online.', commit: 'ce47a86' },
      { type: 'fix', title: 'Session Token Security Strengthened', desc: 'Session identification was using a shortened security code (16 characters) instead of the full-length code. Now uses the complete secure version.', commit: 'ce47a86' },
      { type: 'fix', title: 'Admin Setup Password No Longer in Logs', desc: 'The first-time admin password was being printed to the server logs where anyone with log access could read it. Now saved to a secure file instead.', commit: 'ce47a86' },
      { type: 'fix', title: 'Log Injection Attack Prevented', desc: 'Crafting a special web address could inject fake lines into the server logs. Now all URLs are cleaned before logging.', commit: 'ce47a86' },
      { type: 'fix', title: 'Approval Form Now Validated Properly', desc: 'The approval submission form accepted any data without checking. Now uses a proper structure — prevents injecting unexpected fields.', commit: 'ce47a86' },
      { type: 'fix', title: 'Device Lock Cleared on Logout', desc: 'On shared computers, the biometric device registration persisted after logout. The next user who logged in could inherit the previous user\'s device settings.', commit: 'ce47a86' },
      // 🐛 Bug Fixes
      { type: 'fix', title: 'Invoice PDF Generation No Longer Freezes App', desc: 'Generating an invoice PDF was freezing the entire app for all users for half a second. Now runs in the background.', commit: 'aa89c44' },
      { type: 'fix', title: 'Invoice & Certificate PDFs Now Download as Files', desc: 'PDFs used to open in the browser tab. Now they download directly to your device — easier to save and share.', commit: 'aa89c44' },
      { type: 'fix', title: 'Audit Trail for Invoice Finalize & Delete', desc: 'Every finalization and deletion of an invoice is now recorded — who did it and when. Helps resolve disputes.', commit: 'aa89c44' },
      { type: 'fix', title: 'Advance Money Audit Trail', desc: 'Every use of advance money against an invoice is now recorded in the audit log.', commit: 'aa89c44' },
      { type: 'fix', title: 'Advance Balance Restored Correctly on Invoice Delete', desc: 'Deleting an invoice now properly restores the customer\'s advance balance. Previously the advance showed active but with ₹0 left.', commit: 'aa89c44' },
      { type: 'fix', title: 'Customer Debits: Customer Search Added', desc: 'The Create Debit form now has a proper customer search. Previously customer ID was always blank, making all debits unlinked.', commit: 'aa89c44' },
      { type: 'fix', title: 'POS Rate Auto-fills When Purity Changes', desc: 'Changing purity (22K → 18K) now always updates the metal rate. Previously kept the old rate if you had already typed one.', commit: 'aa89c44' },
      { type: 'fix', title: 'POS Aadhar/PAN No Longer Stores Masked Values', desc: 'Selecting a customer from POS search was saving a masked Aadhar like XXXXXXXX9012 into the invoice. Now leaves these fields blank for staff to enter the real value.', commit: 'aa89c44' },
      { type: 'fix', title: 'POS Barcode Scan: Better Error Messages', desc: '"Barcode not found in stock" vs "Error scanning — try again" — staff now know if the item is missing or if there\'s a system problem.', commit: 'aa89c44' },
      { type: 'fix', title: 'Draft Restore Works on Mobile', desc: 'POS auto-save draft restore now appears correctly on Android. Previously Chrome Android silently deleted the draft.', commit: 'aa89c44' },
      { type: 'fix', title: 'Invoice List No More Double Loading', desc: 'Invoice list was loading twice every time a filter was changed. Fixed — one load only.', commit: 'aa89c44' },
      { type: 'fix', title: 'Supplier Purge Now Writes Audit Log', desc: 'Permanently deleting a supplier\'s data now records who did it, when, and how many records were removed.', commit: 'ce47a86' },
      { type: 'fix', title: 'Session Activity Shows Correct IST Time', desc: 'Session activity timestamps were stored in UTC (5.5 hours behind). Now correctly stored in India Standard Time.', commit: 'ce47a86' },
      { type: 'fix', title: 'User Created Time Shows Correct IST', desc: 'New users showed a created time 5.5 hours in the past. Now correctly in IST.', commit: 'ce47a86' },
      { type: 'fix', title: 'Gold Rate Trend Shows Real Data', desc: 'Gold rates page was showing a hardcoded "+₹70 vs yesterday" regardless of actual change. Now shows the real daily change — or "No previous data" if not available.', commit: 'ce47a86' },
      { type: 'fix', title: 'Duplicate Gold Rates Blocked', desc: 'Creating today\'s gold rate after soft-deleting the previous one was creating duplicates. Now correctly checks for existing active rate.', commit: 'ce47a86' },
      { type: 'fix', title: 'Installment Max 500 Schedules', desc: 'Creating a daily plan over 5 years would try to generate 1,825 schedules at once, freezing the app. Now limited to 500 with a clear error message.', commit: 'aa89c44' },
      // ⚡ Performance & Infrastructure
      { type: 'infra', title: 'Ledger Loads Much Faster (Cache 30 min → 1 hour)', desc: 'The supplier ledger calculation cache now lasts 30 minutes for the full list and 1 hour per supplier (was 2-5 minutes). Far fewer recalculations — ledger opens faster.', commit: 'ce47a86' },
      { type: 'infra', title: 'Ledger Memory Usage Capped', desc: 'Previously the ledger could load unlimited records into memory, risking a crash on very large datasets. Now capped at 50,000 entries per query — more than enough for any shop.', commit: 'ce47a86' },
      { type: 'infra', title: 'Barcode Short Code Includes Year (No 2026/2027 Collision)', desc: 'New stock barcodes short codes now include the year (e.g. 2600000001 instead of 00000001). Prevents two items from different years having the same short code.', commit: 'ce47a86' },
      { type: 'infra', title: 'WebAuthn Login: 10 Minutes Instead of 2', desc: 'Biometric login registration was expiring after 2 minutes — not enough time on slow mobile networks. Now gives 10 minutes to complete.', commit: 'ce47a86' },
      { type: 'infra', title: 'Rate Limiting Added to Payment Endpoints', desc: 'Installment and debit payment recording now limits to 30 requests per minute. Prevents accidental spam and protects financial data.', commit: 'ce47a86' },
      { type: 'infra', title: 'Advance Money List Now Paginated', desc: 'The advances list was loading a maximum of 500 records with no way to see more. Now returns pages of 50 with a total count.', commit: 'aa89c44' },
      { type: 'infra', title: 'Notification Sound Fixed', desc: 'The notification bell sound was coded but never played. Fixed — you\'ll now hear a sound when new notifications arrive.', commit: 'ce47a86' },
      { type: 'infra', title: 'Multiple Toasts Now Visible at Once', desc: 'Previously only 1 notification toast could show at a time. Now shows up to 3. Dismisses after 4 seconds instead of staying forever.', commit: 'ce47a86' },
      { type: 'infra', title: 'Remember Me: 8-Hour Session Actually Works', desc: 'Checking "Remember me for 8 hours" now correctly extends the idle timeout to 8 hours. Previously it still logged out after 30 minutes of inactivity.', commit: '545edc3' },
      { type: 'infra', title: 'AI Assistant Widget Hidden', desc: 'The floating robot icon (OpenClaw) has been removed from all pages. It will return when the AI integration is ready.', commit: 'aa89c44' },
      { type: 'fix', title: 'Gold Inventory Access: Clear Permission Message', desc: 'Staff without inventory access now see "Ask admin to enable Inventory access" instead of a confusing generic error.', commit: 'aa89c44' },
    ],
  },
  // ── April 10, 2026 — 11 Critical Security & Logic Bugs Fixed ────────────────
  {
    date: '2026-04-10',
    updates: [
      { type: 'fix', title: 'CRITICAL: Invoice finalize race condition fixed', desc: 'If two staff members tried to finalize the same invoice at the exact same moment, the invoice number counter would increment twice and one number would be lost forever. Fixed using an atomic database lock — only one request can finalize an invoice at a time. Invoice numbers are now guaranteed to be sequential with no gaps.', commit: 'd25eefa' },
      { type: 'fix', title: 'CRITICAL: Login no longer reveals staff schedule to outsiders', desc: 'When a staff member had login hour restrictions (e.g., 9am–6pm only), the error message was showing the exact allowed hours to anyone who tried to log in. This could tell outsiders "this shop has nobody logged in between 6pm and 9am." Changed to a generic message.', commit: 'd25eefa' },
      { type: 'fix', title: 'CRITICAL: Invoice PDF — Amount in Words was wrong (GST violation)', desc: 'The "Amount in Words" line on the invoice (e.g., "Rupees Eighty Thousand Only") was showing the amount the customer paid, not the total invoice amount. On a ₹80,000 bill where ₹50,000 was paid, it printed "Rupees Fifty Thousand Only" — legally wrong for a GST tax invoice. Now always shows the invoice grand total.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Duplicate barcode numbers possible under concurrent stock entry', desc: 'When two staff members added stock items at the exact same time, both could receive the same barcode number (e.g., NAV-26-00000042 for two different items). This would break inventory tracking. Fixed by using the same atomic counter system as invoice numbers.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Negative amounts now blocked in billing', desc: 'A staff member could enter a negative discount, negative advance, or negative payment — corrupting the invoice total. For example, a -₹5000 discount would INCREASE the bill by ₹5000 silently. Now all financial fields have a minimum of ₹0, and payments must be at least ₹1.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Advance balance mismatch no longer creates wrong invoice', desc: 'If a customer has ₹20,000 advance but the POS entered ₹50,000 advance on the bill, only ₹20,000 would actually be deducted — but the invoice balance_due showed ₹30,000 less than it should be. Now the system automatically corrects the advance amount and recalculates balance due based on what was actually available.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Staff can no longer delete finalized invoices', desc: 'Any staff member (not just admin) could delete finalized invoices — including permanent invoice numbers, sold stock, and recorded customer payments. Now only admins can delete finalized invoices. Staff can still delete draft and estimate invoices they created.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Empty invoice can no longer be finalized', desc: 'It was possible to finalize an invoice with zero items (e.g., by deleting all items before finalizing). This would waste a sequential invoice number and create a blank GST tax invoice. Now the system rejects finalization if there are no items.', commit: 'd25eefa' },
      { type: 'fix', title: 'HIGH: Aadhar and PAN now masked in customer search', desc: 'When searching for customers in POS, the full 12-digit Aadhar and PAN card number of every matching customer was returned. Any staff member using the search could see all customer sensitive ID documents. Now Aadhar shows as XXXXXXXX9012 and PAN as XXXXX1234F in search results.', commit: 'd25eefa' },
      { type: 'fix', title: 'MEDIUM: Estimate queue ordering race condition fixed', desc: 'When multiple estimates were saved at the same moment, they could end up with the same queue position number in the Pending Bills list, causing ordering issues. Fixed using the same atomic counter system.', commit: 'd25eefa' },
      { type: 'fix', title: 'MEDIUM: Overpayment now rejected during finalization', desc: 'If a staff member accidentally entered payments totaling more than the invoice amount (e.g., entering ₹90,000 in payments on a ₹80,000 bill), the system would store a negative balance_due (-₹10,000) corrupting daily reports and customer accounts. Now the system rejects this with a clear error message.', commit: 'd25eefa' },
      { type: 'feat', title: 'Delivery: Admin can mark pending deliveries as delivered', desc: 'Sometimes a supplier delivers the parcel but forgets to scan the QR code. Now admin can tap the green checkmark button (or open Edit → Mark as Delivered) to manually mark it as delivered. The system records the admin\'s name and the exact time. A yellow "Admin" badge shows which entries were manually confirmed.', commit: 'd25eefa' },
      { type: 'feat', title: 'Delivery: 72-hour auto-delete clock after delivery', desc: 'Once a delivery is confirmed (either by QR scan or admin override), a countdown clock appears showing how many hours remain before the entry auto-deletes. After 72 hours, the system automatically removes it from the database — no manual cleanup needed. This keeps the delivery list clean and only shows active/recent entries.', commit: 'd25eefa' },
    ],
  },
  // ── March 26, 2026 (Session 2) ─────────────────────────────────────────────
  {
    date: '2026-03-26',
    updates: [
      { type: 'feat', title: 'Invoices page — now shows real data', desc: 'The Invoices page was showing fake demo data. Now it loads your actual invoices from the database with search (by HUID, name, invoice number), status filters (All/Draft/Finalized/Estimate), and pagination. Each invoice shows as an expandable card with PDF, share, certificate, finalize, and delete buttons.', commit: 'invoices-real' },
      { type: 'feat', title: 'Pending Estimates (GST Queue) — now real', desc: 'The pending estimates queue was showing demo data. Now it loads actual estimates from the database. You can reorder them (order is saved to server), finalize (assigns permanent NJ/1/INV/XXXXXX number), and delete. Shows live total value and GST amount.', commit: 'gst-queue-real' },
      { type: 'feat', title: 'Advance Money — fully functional', desc: 'The advance money page was a demo with fake entries. Now it loads real advances, shows real KPIs (Active/Used/Total), and you can create new advances with customer search, payment method, and reference. You can also use advances against invoices and print receipts.', commit: 'advance-real' },
      { type: 'fix', title: 'Invoice PDF — full customer address now shown', desc: 'The invoice PDF was only showing the street address. Now it shows the complete address — street, village, city, state, and pincode — all on the PDF. Long addresses wrap to 2 lines instead of being cut off.', commit: 'pdf-addr-fix' },
      { type: 'fix', title: 'Invoice PDF — balance due calculation fixed', desc: 'When a customer paid with advance money, the balance due on the PDF was wrong — it did not subtract the advance. Now the balance due correctly accounts for advance deductions.', commit: 'pdf-balance-fix' },
      { type: 'fix', title: 'Docker build crash fixed', desc: 'The app could not be deployed because of a typo "not" at the start of tailwind.config.js. Removed it — builds work again.', commit: 'tailwind-fix' },
      { type: 'fix', title: 'Barcode scan fixed — wrong field names', desc: 'When scanning a barcode in POS, the item name and weights were empty. The app was asking for "product_name" but the server returns "item_name". Same for weights. Fixed all field mappings.', commit: 'barcode-fields' },
      { type: 'fix', title: 'Stock not marked as Sold — 2 bugs', desc: 'When you finalized an invoice, stock items were NOT being marked as sold. Two bugs: (1) wrong database table name, (2) wrong status value ("Sold" vs "sold"). Fixed both.', commit: 'stock-sold-fix' },
      { type: 'fix', title: 'Advance balance always showed zero', desc: 'In POS when you selected a customer, their advance balance always showed ₹0 even if they had advances. The app was looking in the wrong database table. Fixed.', commit: 'advance-collection' },
      { type: 'feat', title: 'Customer 360° — now shows real data', desc: 'The customer profile page was showing fake demo data. Now it loads real invoices, advances, and ledger entries from the database. You can see purchase history, advance balance, and navigate to create new bills.', commit: 'customer360-real' },
      { type: 'fix', title: 'Customers page — removed demo data', desc: 'The customers list was showing 3 fake customers on first load. Now it loads real customers from the database only.', commit: 'customers-real' },
      { type: 'fix', title: 'Customer save when no WhatsApp', desc: 'If a customer had a name but no WhatsApp number, they were not saved to the database. Now customers are saved even without a phone number.', commit: 'customer-save' },
      { type: 'fix', title: 'Backend crash on startup fixed', desc: 'The server was crashing because of a missing parameter in the admin password reset function. Fixed so the server starts properly.', commit: 'users-fix' },
      { type: 'feat', title: 'Trash page — now shows real data', desc: 'The trash/recycle bin was showing fake demo items. Now it loads actual deleted records from all modules. You can restore or permanently delete items.', commit: 'trash-real' },
      { type: 'fix', title: 'CRITICAL: Advance money auto-deduction', desc: 'When you finalized an invoice with advance money, the advance was deducted from the bill but NOT marked as used in the system. Staff could use the same ₹25,000 advance on 5 different bills. Now when an invoice is finalized, the system automatically finds the customer advance and deducts it properly. No more double-spending.', commit: 'advance-auto' },
      { type: 'fix', title: 'CRITICAL: Invoice delete now cleans up everything', desc: 'Previously deleting an invoice left behind ghost data — stock items stayed "sold" forever, advance money stayed "used", connected bills had broken links. Now when you delete an invoice: stock items go back to "in stock", advance money is restored, and connected bill links are cleaned up.', commit: 'delete-cleanup' },
      { type: 'feat', title: 'Gold rate auto-fill in POS', desc: 'No more typing ₹8,500 for every single item! POS now shows today gold rate (24K/22K/18K) in an amber banner at the top. When you select a purity like 22K, the rate fills in automatically from today rate. Shows trend arrow (up/down) compared to yesterday.', commit: 'gold-rate-pos' },
      { type: 'infra', title: 'Code cleanup — 5 dead files deleted, 3 duplicates merged', desc: 'Removed 5 unused component/hook/context files. Merged 3 copies of the same helper function into one shared file. Removed unused imports from 5 backend files. Cleaner, faster, easier to maintain.', commit: 'cleanup-v2' },
      { type: 'fix', title: 'Database performance — 30+ new indexes', desc: 'Added missing database indexes for invoices, advances, cash flow, stock items, sessions, locations, and module settings. This makes searching and loading these pages much faster, especially as your data grows. Without indexes, every search was scanning ALL records — like reading an entire phone book to find one number.', commit: 'db-indexes' },
      { type: 'fix', title: 'Advance money creation crash fixed', desc: 'Creating a new advance without selecting a customer from the dropdown caused a server error (422). The customer ID field was required but empty. Fixed so advances can be created with just a name typed in.', commit: 'advance-optional' },
      { type: 'fix', title: 'Dashboard stats were empty', desc: 'The dashboard KPI cards (orders summary) were calling the wrong server address. Fixed the URL so dashboard shows real stats.', commit: 'kpi-fix' },
      { type: 'fix', title: 'Invoice PDF now shows payment date', desc: 'The payment section on invoice PDF was showing blank dates. Now it shows the invoice date next to each payment line.', commit: 'pdf-date' },
      { type: 'fix', title: 'Dev server startup fixed', desc: 'The local development server would not start due to webpack compatibility issues. Fixed the configuration so developers can run the app locally.', commit: 'craco-fix' },
      { type: 'fix', title: 'Order tracking page now uses proper API client', desc: 'The customer order tracking page was making server calls using a different method than the rest of the app. Fixed to use the same authenticated method for consistency and reliability.', commit: 'track-api' },
      { type: 'fix', title: 'Export page uses centralized API config', desc: 'The export/download page was reading the server address directly from environment. Now uses the shared API config so if the server address changes, it updates everywhere automatically.', commit: 'export-api' },
      { type: 'fix', title: 'Version check uses proper API client', desc: 'The admin header version display was calling the server health endpoint directly. Fixed to use the standard API helper for consistency.', commit: 'header-api' },
      { type: 'feat', title: 'Gold Inventory now shows real data', desc: 'The inventory page was showing 4 fake items. Now it loads real data from the database — showing stock balances per purity (24K, 22K, 18K, Silver), allocated vs available, total value, and recent transactions with IN/OUT tracking.', commit: 'inventory-real' },
      { type: 'fix', title: 'Order Templates "Use Template" was broken', desc: 'Clicking "Use Template" in order templates sent you to a page that does not exist (/orders/create). Fixed — now correctly goes to the New Order page with template pre-filled.', commit: 'template-route' },
      { type: 'fix', title: 'Settings page links were all broken', desc: 'Every row on the Settings page (GST Rate, Print Settings, Making Charges etc.) went to pages that do not exist. Fixed — informational rows now show a tooltip with the info. Navigable rows (Gold Rates, Staff, Export) go to the correct pages.', commit: 'settings-fix' },
      { type: 'fix', title: 'System Hub "API Health" button removed', desc: 'The API Health button in System Hub went to a page that was never built. Replaced with "User Sessions" which actually exists and works.', commit: 'system-hub-fix' },
      { type: 'fix', title: 'Stale data bug in supplier ledger fixed', desc: 'When a supplier return was created, the ledger sometimes showed old data because the cache was not properly cleared. Now both settlements and returns use the same cache clearing method.', commit: 'cache-fix' },
      { type: 'fix', title: 'Notifications now work reliably', desc: 'Background notifications (approval alerts, payment reminders) were using a different method to call the server that could silently fail. Now uses the same authenticated method as the rest of the app.', commit: 'notify-fix' },
      { type: 'fix', title: 'CRITICAL: Customer Debits was completely broken', desc: 'Every time you tried to create a customer debit entry, it failed with an error. The form was sending a field called "reason" but the server expected "description". Fixed — debits now save properly.', commit: 'debits-fix' },
      { type: 'fix', title: 'CRITICAL: Advance money race condition fixed', desc: 'If two staff members created bills at the same time using the same customer advance, both could deduct the full amount — losing money. Now uses atomic database operations that check the balance before deducting. Only one request succeeds if there is not enough balance.', commit: 'advance-atomic' },
      { type: 'fix', title: 'CRITICAL: Invoice delete now restores exact advance amounts', desc: 'When you deleted an invoice that used multiple advances, the wrong amounts were restored — one advance got too much, another too little. Now the system tracks exactly how much each advance was used and restores the correct amount.', commit: 'advance-restore' },
      { type: 'fix', title: 'Customer profile now shows all details', desc: 'When you opened a customer profile (Customer 360), it was missing their prefix (Mr/Mrs), Aadhar number, and PAN. The data was saved in the database but the app was not showing it. Fixed — now shows everything.', commit: 'customer-360' },
      { type: 'fix', title: 'API input validation hardened', desc: 'Two API endpoints (save location and use advance) were accepting any data without checking it. Now they validate the data properly — city/pincode must be provided, advance amount must be positive. This prevents bad data from getting into the database.', commit: 'pydantic-models' },
      { type: 'fix', title: 'Silent failures now show error messages', desc: 'Five pages (Gold Rates, Trash, Advance Money, Customers) had a hidden bug — when the server call failed, nothing happened. No error, no message, just silence. Now you see a red toast message telling you exactly what went wrong so you know to retry.', commit: 'catch-fixes' },
      { type: 'fix', title: 'POS accessibility improvements', desc: 'Added labels to all icon-only buttons in the billing screen (search, edit, delete, remove addon, etc.). Screen readers and accessibility tools can now understand what each button does. Also fixed a missing image alt text.', commit: 'a11y-pos' },
      { type: 'infra', title: 'Code cleanup — removed dead files + fixed unsafe error handling', desc: 'Removed an orphaned dashboard page that was no longer used. Fixed 2 places in security code where errors were silently swallowed — now they log properly. Keeps the codebase clean and debuggable.', commit: 'cleanup' },
      { type: 'fix', title: 'CRITICAL: Advance money double-spend protection', desc: 'Fixed a race condition where two people using the same advance at the same time could spend more than the remaining balance. Now the database checks the balance atomically — only one request succeeds. Like a lock on the cash register drawer.', commit: 'race-fix' },
      { type: 'fix', title: 'CRITICAL: Stock item double-sell protection', desc: 'Fixed a bug where the same barcode item could appear in two invoices if two bills were finalized at the same moment. Now the database checks if the item is already sold before marking it.', commit: 'race-fix' },
      { type: 'fix', title: 'Location save crash fixed', desc: 'The save location feature in billing was crashing every time because of a typo in the code. Fixed so auto-complete locations save properly.', commit: 'loc-fix' },
      { type: 'feat', title: 'Auto-logout after 30 min idle', desc: 'If nobody touches the computer for 30 minutes, the app automatically logs out. Protects your data on shared computers.', commit: 'idle-timeout' },
      { type: 'feat', title: 'Login brute-force protection', desc: 'After 3 wrong password attempts, the login locks for increasing periods (5s to 2min). Stops hackers from guessing passwords. Admin password reset also now has rate limiting.', commit: 'login-backoff' },
      { type: 'fix', title: 'Security: user enumeration prevented', desc: 'An attacker could figure out which user accounts exist by checking error messages. Now the system returns the same not found message regardless.', commit: 'idor-fix' },
      { type: 'feat', title: 'Today\'s Summary KPI on Dashboard', desc: 'Open the dashboard and instantly see: bills created today, total amount, cash pending, fine pending — all in a card at the top. Admin-only by default. Admin can enable this for specific staff members from User Management.', commit: 'today-kpi' },
      { type: 'feat', title: 'HSN auto-fill by purity', desc: 'When you select purity (22K, 18K, Silver) in POS, the HSN code auto-fills (7113 for gold, 7114 for silver). No more typing it manually. You can still change it if needed.', commit: 'hsn-auto' },
      { type: 'feat', title: 'Use Advance — proper modal instead of popup', desc: 'Previously when using advance money against an invoice, you got an ugly browser popup asking for "Invoice ID." Now you get a nice modal with invoice search (type name or number), amount pre-filled, and a proper confirm button.', commit: 'advance-modal' },
      { type: 'feat', title: 'Date filter on Invoices page', desc: 'You can now filter invoices by date: Today, This Week, This Month, or pick a custom date range. Great for end-of-day accounting — just click "Today" to see only today\'s bills.', commit: 'date-filter' },
      { type: 'fix', title: 'Buttons hidden behind bottom bar — fixed on 7 pages', desc: 'On mobile, the "Generate Invoice" button and other action buttons at the bottom of POS, Orders, and Supplier Return pages were hidden behind the navigation bar. Added proper spacing so all buttons are fully visible and tappable.', commit: 'nav-overlap' },
      { type: 'feat', title: 'Auto-save drafts — never lose a bill again', desc: 'The POS now automatically saves your work every 10 seconds. If your internet drops or you accidentally close the tab, when you reopen POS it asks "Found unsaved draft. Restore it?" Your customer info, items, payments — everything is saved per user.', commit: 'auto-draft' },
      { type: 'feat', title: 'Global search — find invoices and customers instantly', desc: 'Press Ctrl+K (or tap the search icon) and type any invoice number, customer name, or phone number. Results show instantly from all invoices and customers. Type just "00231" to find invoice NJ/1/INV/000231.', commit: 'global-search' },
      { type: 'feat', title: 'Customer 360 — Send Reminder button', desc: 'On the customer profile page, if a customer has an outstanding balance, you now see a "Reminder" button that opens WhatsApp with a pre-written payment reminder message.', commit: 'c360-reminder' },
      { type: 'fix', title: 'Gold Rates page used wrong API method', desc: 'The Gold Rates page was calling the server without sending your login cookie, so it would fail for non-admin users. Fixed to use the proper authenticated API wrapper.', commit: 'gold-rates-api' },
      { type: 'feat', title: 'Admin Dashboard reorganized', desc: 'Quick Action buttons now appear FIRST when you open the dashboard — no more scrolling past welcome text. Today KPIs sit next to your name in a compact row. A new amber alert bar shows pending estimates and undelivered parcels. All 20+ modules are now organized by category (Billing, Orders, Operations, People, Finance) with section headers.', commit: 'dash-reorg' },
      { type: 'feat', title: 'Staff Dashboard upgraded', desc: 'Big "New Invoice" button is now the FIRST thing staff sees. Quick Actions reordered: POS, Entry, Customers, Settlement, Orders. Added GlobalSearch (Ctrl+K) and notification bell to staff header. Added POS, Invoices, and Advance Money to staff module list. Today KPI visible if admin enables it per user. Module access properly filtered — staff only sees modules admin has enabled for them.', commit: 'staff-reorg' },
    ]
  },
  // ── March 19, 2026 ────────────────────────────────────────────────────────
  {
    date: '2026-03-19',
    updates: [
      { type: 'feat', title: 'Ghost Mode v2 — airtight IT raid protection', desc: 'Completely invisible protection mode. Visit the secret URL, enter the passcode, and all sensitive modules (cash flow, installments, debits, ledger, advances, trash, reports, etc.) silently vanish. No banner, no "Inspection Mode Active" text, nothing suspicious. The dashboard looks like a normal billing staff view. Inspector sees invoices, gold rates, stock — a perfectly normal app. Hidden modules are gone from the page AND the search bar. Typing blocked URLs goes to invoices silently. Browser history is scrubbed clean. Even the code uses disguised variable names. Two ways to exit: visit the secret URL again, OR tap the shop logo 5 times and enter the code in a tiny hidden input.', commit: 'ghost-v2' },
      { type: 'fix', title: 'API connectivity audit — barcode scanner + inventory fixed', desc: 'Found 4 broken connections between the app and the server: (1) Barcode scanner in POS was calling the wrong URL ("/stock/barcode/..." instead of "/stock/...") — scanner gave error on every scan. (2) Gold Inventory form was sending "weight_grams" but server expected "quantity_grams" — new gold stock entries silently failed. (3) 6 hub dashboard pages (Admin, Finance, Operations, Order, Home, System) were calling analytics URLs that didn\'t exist yet — all those widgets showed 0. (4) System Hub "Database Size" and "Create Backup" had no server endpoints — always blank. All 12 issues fixed.', commit: 'api-audit' },
      { type: 'fix', title: 'Customer installment screen crashed on open', desc: 'When you went to the Customer Installments page and clicked on a customer, it crashed. The app was asking the server for installment plans at the wrong web address — like going to the wrong shop in a building. Fixed the address so it now goes to the right place.', commit: '6070653' },
      { type: 'fix', title: 'Analytics Hub showed all zeros', desc: 'The Analytics Hub dashboard was showing ₹0 for everything — Cash Pending, Entries, Customers. The app was asking the server for fields like "monthly_revenue" and "growth_rate" but the server only has "total_cash_pending" and "total_customers". Like asking for "bread" but the shop only sells "roti" — same thing, different name. Fixed the names so numbers show correctly.', commit: '17a5203' },
      { type: 'fix', title: 'Supplier Return form crashed at step 2', desc: 'When you started creating a Supplier Return and selected a supplier in step 2, the whole form crashed with an error. The app was asking the server "give me all entries for supplier X" at an address that doesn\'t exist. Fixed to use the correct address with a filter.', commit: '00c10db' },
      { type: 'fix', title: 'Delete + Edit Date on finalized invoices', desc: 'Now you can delete any invoice — even finalized ones. You can also change the date on a finalized invoice if you made a mistake. Before this, once an invoice was finalized, you were stuck with it forever.', commit: 'd74b10a' },
      { type: 'feat', title: 'Pending Bills + Udhar Tab', desc: 'GST Queue page is now called "Pending Bills" (makes more sense). Added an "Udhar" tab that shows all customers who owe you money (connected to Customer Installments). Think of it like a notebook page that shows everyone\'s pending payments in one place.', commit: '27442d4' },
      { type: 'fix', title: 'Edit finalized invoices', desc: 'Before this, once you finalized an invoice, you couldn\'t change anything on it — not even fix a typo in the customer name. Now admins can edit any invoice, including changing the date.', commit: '02605e1' },
      { type: 'fix', title: 'Admin can delete finalized invoices', desc: 'Previously, only draft invoices could be deleted. Now the admin (you) can delete any invoice. A confirmation popup appears so you don\'t accidentally delete something important.', commit: '97b00c3' },
      { type: 'fix', title: 'Image upload error logging', desc: 'When you try to take a photo of an item in POS, if it fails, now the app tells you WHY it failed instead of just saying "error". This helps us fix the actual problem.', commit: 'b12c003' },
      { type: 'fix', title: '15 backend audit issues resolved', desc: 'A team of 7 AI agents reviewed the entire backend code and found 15 issues — things like advance money not validating amounts (someone could enter -500 rupees!), wrong district data for Botad and Patan, and Gujarat location data fixes. All fixed now.', commit: '46da98a' },
      { type: 'fix', title: 'Frontend audit issues resolved', desc: 'Cleaned up dead code (imports that weren\'t used), fixed server-side filtering for Advance Money page (was loading ALL entries then filtering — now the server does it faster), and added error logging so bugs are easier to find.', commit: '5fb972f' },
      { type: 'feat', title: 'Item image upload in POS', desc: 'You can now take a photo of each jewellery item right from the billing screen! The photo gets uploaded to cloud storage (R2) and shows as a thumbnail in the invoice list. Great for keeping records of exactly what was sold.', commit: '63e335b' },
      { type: 'fix', title: 'PDF URLs fixed for production', desc: 'Invoice PDF and Certificate downloads were broken on the live website because the URLs were pointing to the wrong server. Fixed to use the correct backend URL so PDFs open properly on nj.zexus.co.', commit: '56b69f2' },
      { type: 'feat', title: 'PIN code auto-lookup', desc: 'Type a 6-digit PIN code and the app automatically fills in the city, district, and state! It uses the India Post database. The results are cached in our database so it works faster next time someone uses the same PIN code.', commit: 'fe1563b' },
      { type: 'fix', title: 'Other addon — fixed amount overwrite bug', desc: 'When you added an "Other" charge (like engraving) and typed the amount manually, it would sometimes get overwritten to 0 because the rate was empty. Now it only auto-calculates when you actually enter a rate.', commit: 'a2090cb' },
      { type: 'fix', title: 'Aadhar + PAN saving to customer database', desc: 'When you entered Aadhar/PAN in POS billing, they showed on the invoice but WEREN\'T being saved to the customer record. So next time you searched for that customer, the fields were empty. Now they save properly and auto-fill when you search.', commit: 'cafa162' },
      { type: 'feat', title: 'Tanishq-style invoice PDF', desc: 'Completely redesigned the invoice PDF to look like a Tanishq invoice — navy header bar with GSTIN/PAN, "NAVRANG JEWELLERS" in large text, proper customer details box, 13-column items table with HUID rows, addon breakdowns (Diamond, Rhodium, HM), payment summary, 8 footnotes, and signature block. Looks premium and professional.', commit: '850fae5' },
      { type: 'feat', title: 'Gujarat location auto-complete', desc: 'All 33 Gujarat districts and their major cities are pre-loaded. When you type a city name, it auto-suggests from the list and fills in the district. New cities get saved to the database so they appear in future lookups.', commit: '2adb294' },
      { type: 'feat', title: 'Invoice search by HUID, name, date', desc: 'You can now search invoices by HUID number, customer name, phone number, item description, or date range. Before this, you could only scroll through the list. Now type "FHFJEN" and it finds the exact invoice with that HUID.', commit: '6edd9e6' },
      { type: 'fix', title: 'POS validation — can\'t add empty items', desc: 'Before this fix, you could add an item with no weight or rate and it would go into the bill as ₹0. Now the app requires: item name, gross weight > 0, metal rate > 0, and net weight > 0 before allowing you to add.', commit: 'bc47383' },
      { type: 'feat', title: 'Billing Pipeline navigation bar', desc: 'A navigation strip at the top of every billing page showing: POS → Invoices (12) → Pending Bills (2) → Advance. You can jump between any billing page without going back to dashboard. Also shows today\'s stats like "3 bills · ₹4.2L".', commit: 'ef44bf9' },
      { type: 'feat', title: 'Customer Mini 360° in POS', desc: 'When you search and select a customer in POS, a small card appears showing their purchase history (total spent, number of invoices, recent purchases) and any pending advance money. If they have advance money, it auto-fills the advance field.', commit: '191922f' },
      { type: 'feat', title: 'WhatsApp share after invoice', desc: 'After creating an invoice, there\'s a green "WhatsApp" button that lets you share the invoice details directly via WhatsApp — customer name, invoice number, amount, and shop details. One tap and it opens WhatsApp with the message ready.', commit: 'ef44bf9' },
      { type: 'fix', title: 'GST Queue — New Invoice + All Invoices buttons', desc: 'GST Queue page had no way to create a new invoice or see all invoices. Added a "+ New Invoice" button and "View All Invoices" link. Also improved the empty state to explain how to use the queue.', commit: '827615f' },
      { type: 'feat', title: 'POS back buttons + navigation', desc: 'Added "Back to Dashboard" and "All Invoices" buttons to the POS done screen. Also added proper back navigation throughout the POS flow so you\'re never stuck on a page with no way out.', commit: '3d25787' },
      { type: 'feat', title: 'Dashboard reorganized with all modules', desc: 'Added POS, Advance Money, GST Queue, Trash to the main dashboard. All modules are now categorized: Billing & Sales, Orders, Operations, People, Finance. Nothing is hidden or hard to find anymore.', commit: '49a509e' },
      { type: 'feat', title: 'Customer 360° profile page', desc: 'A complete view of any customer — their invoices, advance payments, ledger entries, all in one page. Click any customer name in an invoice to see their full history. Like a CRM dashboard for each customer.', commit: 'cafdfe7' },
      { type: 'feat', title: 'Advance Money module', desc: 'Full module for tracking advance payments from customers. Record advances (Cash/UPI/Card), see active/used/refunded advances, print receipts, and the POS automatically deducts advance money when creating a bill for that customer.', commit: 'cafdfe7' },
      { type: 'fix', title: 'Father name (S/o) on invoices', desc: 'Added "Father\'s Name" field in POS billing. It shows as "S/o [name]" on the printed invoice, just like Tanishq does. Also saved to the customer record for auto-fill next time.', commit: '1c09cb4' },
    ]
  },
  // ── March 18, 2026 ────────────────────────────────────────────────────────
  {
    date: '2026-03-18',
    updates: [
      { type: 'feat', title: 'Complete POS / Billing System', desc: 'Built the entire billing system from scratch! 3-step flow: Customer → Items → Payment. Search saved customers, scan barcodes, add items manually with weights and making charges, add Diamond/Rhodium/Kundan/Hallmark charges, discount, multiple payment modes, and generate GST invoices.', commit: 'efa59cf' },
      { type: 'feat', title: 'Addon charges system', desc: 'Per-item addon charges with + buttons: Diamond (qty + weight + rate), Rhodium (just amount), Kundan (qty + weight + rate), Hallmark (₹45/piece), and Other (custom name + amount). Each addon shows as a colored badge on the invoice.', commit: 'efa59cf' },
      { type: 'feat', title: 'GST Quotation Queue', desc: 'Save invoices as "Estimates" instead of finalizing immediately. Estimates go into a queue where you can reorder them before finalizing. This controls the invoice number series (NJ/1/INV/000001, 000002...) so numbers are in the order you want for GST filing.', commit: '9bb19be' },
      { type: 'feat', title: 'Bill Connection System', desc: 'Link related invoices together after creation. Example: husband and wife each buy a ring from a halfset — create two invoices, then connect them so you can see they\'re related. Shows "1 linked" badge on connected invoices.', commit: '9bb19be' },
      { type: 'feat', title: 'Certificate of Authenticity', desc: 'Print a gold-bordered A4 certificate for any item — shows purity, weight, HUID, invoice number, and Navrang Jewellers guarantee. Like the certificate Tanishq gives with every purchase.', commit: '9bb19be' },
      { type: 'feat', title: 'Unstock / Off-book items', desc: 'Toggle "Off-book" when adding an item to a bill. These items won\'t be tracked in inventory when sold. Use for items you don\'t own (bought from another shop for this customer) or items not in your stock system yet.', commit: '9bb19be' },
      { type: 'feat', title: 'Trash / Recycle Bin module', desc: 'See everything that was soft-deleted across the entire database — customers, orders, invoices, users. Restore them with one click or permanently delete. Like the Recycle Bin on Windows but for your shop data.', commit: '64c57fc' },
      { type: 'fix', title: 'Multiple billing crash fixes', desc: 'Fixed 6 crashes that happened when creating invoices: wrong database reference (NoneType), current_user being a dict not an object, duplicate status keyword, Pydantic v2 config issues, and double /api prefix. Each one would show "Failed to create invoice" error.', commit: 'multiple' },
    ]
  },
  // ── March 17, 2026 ────────────────────────────────────────────────────────
  {
    date: '2026-03-17',
    updates: [
      { type: 'infra', title: 'MongoDB Replica Set enabled', desc: 'Turned on MongoDB replica set (rs0) on the Oracle VPS. This enables database transactions — meaning if something fails halfway through (like saving an invoice + updating stock), the whole thing rolls back instead of leaving your data in a broken state. Like having an "undo" for database operations.', commit: '0c3700e' },
      { type: 'infra', title: 'Self-hosted Redis', desc: 'Added Redis to our Docker setup so the scheduler (background jobs like payment reminders) works properly. Before this, we were using a cloud Redis service that sometimes disconnected.', commit: 'a1a3322' },
      { type: 'fix', title: 'Jewellery card share button fix', desc: 'The "Share" buttons on jewellery card photos were showing "Failed to share" error. Fixed to work properly on both mobile (native share) and desktop (copy to clipboard fallback).', commit: '3c17c18' },
    ]
  },
  // ── March 15-16, 2026 ─────────────────────────────────────────────────────
  {
    date: '2026-03-15',
    updates: [
      { type: 'feat', title: 'Device Lock auto-login (Google Pay style)', desc: 'Like Google Pay — once you log in on a device with biometrics, that device is "locked" to your account. Next time you open the app, just use Face ID / fingerprint and you\'re in. No username/password needed. Each device can only be locked to one user.', commit: 'b202b3d' },
      { type: 'fix', title: 'Security hardening — 10 pentest fixes', desc: 'Found and fixed 10 security issues: hidden nginx version, added request validation, sanitized error messages (was leaking internal details), added rate limiting, and more. Your app is now much harder to hack.', commit: '532f8ba' },
      { type: 'fix', title: '3 core bugs fixed', desc: 'Fixed: (1) Draft orders being lost when navigating away, (2) Courier list was hardcoded instead of dynamic, (3) Debit payment field wasn\'t showing. All three were causing daily frustration.', commit: 'c75736e' },
      { type: 'feat', title: 'Module Access Control', desc: 'Each staff user now has specific modules they can access. In User Management, you can check/uncheck which modules each person can see. 27 modules are wired up — so your karigar can only see what you want them to see.', commit: '0c190e9' },
      { type: 'feat', title: 'Delivery Management System', desc: 'Full CRUD for managing deliveries — track settlements and supplier returns with QR codes, delivery status, and confirmation. Both admin and staff dashboards show pending deliveries.', commit: '2c7941a' },
    ]
  },
  // ── March 14, 2026 ────────────────────────────────────────────────────────
  {
    date: '2026-03-14',
    updates: [
      { type: 'feat', title: 'Delivery tracking dashboard', desc: 'Admin and staff can now see all pending deliveries, recently delivered parcels, and delivery confirmation status in one dashboard view.', commit: 'e94af19' },
      { type: 'fix', title: 'CORS fix for production', desc: 'The app was blocking API calls from the production website because the server didn\'t recognize nj.zexus.co as an allowed origin. Added all production domains.', commit: 'df1dd34' },
    ]
  },
];

const typeConfig = {
  feat: { icon: Sparkles, emoji: '✨', label: 'New Feature', color: 'bg-emerald-100 text-emerald-700', dot: 'bg-emerald-500' },
  fix: { icon: Bug, emoji: '🐛', label: 'Bug Fix', color: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  infra: { icon: Wrench, emoji: '⚙️', label: 'Infrastructure', color: 'bg-blue-100 text-blue-700', dot: 'bg-blue-500' },
  security: { icon: Shield, emoji: '🛡️', label: 'Security', color: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
};

// Keep every commit understandable without requiring staff to know code terms.
// Existing entries can provide `eli5`, `example`, or `emoji`; the fallbacks make
// older entries follow the same contract without rewriting the historical list.
function splitSentences(text) {
  return String(text || '').match(/[^.!?]+[.!?]+|[^.!?]+$/g)?.map(s => s.trim()).filter(Boolean) || [];
}

function makeRealExample(update) {
  if (update.example) return update.example;
  const sentences = splitSentences(update.desc);
  const concrete = sentences.find(sentence => /example|e\.g\.|when |if |try |asking |rule:|₹|invoice|bill|customer|stock|huid|tag|phone|screen|button|search/i.test(sentence));
  if (concrete) return concrete;
  return `Example: A staff member can use “${update.title}” during the normal shop workflow and see the change immediately.`;
}

function explainUpdate(update) {
  const cfg = typeConfig[update.type] || typeConfig.feat;
  const sentences = splitSentences(update.desc);
  return {
    ...update,
    emoji: update.emoji || cfg.emoji,
    eli5: update.eli5 || sentences[0] || update.desc,
    example: makeRealExample(update),
  };
}

export function normalizeUpdates(entries, latestDate = new Date().toISOString().slice(0, 10)) {
  const groups = [];
  let flatEntries = [];

  const flushFlatEntries = () => {
    if (!flatEntries.length) return;
    groups.push({ date: latestDate, updates: flatEntries.map(explainUpdate) });
    flatEntries = [];
  };

  entries.forEach((entry) => {
    if (Array.isArray(entry.updates)) {
      flushFlatEntries();
      groups.push({ ...entry, updates: entry.updates.map(explainUpdate) });
    } else {
      flatEntries.push(entry);
    }
  });
  flushFlatEntries();
  return groups;
}

const EXPLAINED_UPDATES = normalizeUpdates(UPDATES);

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(); today.setHours(0,0,0,0);
  const diff = Math.floor((today - d) / 86400000);
  const formatted = d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  if (diff === 0) return `Today — ${formatted}`;
  if (diff === 1) return `Yesterday — ${formatted}`;
  if (diff < 7) return `${diff} days ago — ${formatted}`;
  return formatted;
}

export default function Updates() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState({});
  const releaseNotes = React.useMemo(() => [...CHANGELOG].reverse(), []);
  const latestVersion = releaseNotes[0]?.version;

  const toggleDay = (date) => setExpanded(p => ({ ...p, [date]: !p[date] }));

  const allUpdates = EXPLAINED_UPDATES.map(day => ({
    ...day,
    updates: day.updates.filter(u => {
      const searchable = `${u.title} ${u.desc} ${u.eli5} ${u.example}`.toLowerCase();
      const matchSearch = !search || searchable.includes(search.toLowerCase());
      const matchFilter = filter === 'all' || u.type === filter;
      return matchSearch && matchFilter;
    })
  })).filter(day => day.updates.length > 0);

  const totalCount = EXPLAINED_UPDATES.reduce((s, d) => s + d.updates.length, 0);
  const featCount = EXPLAINED_UPDATES.flatMap(d => d.updates).filter(u => u.type === 'feat').length;
  const fixCount = EXPLAINED_UPDATES.flatMap(d => d.updates).filter(u => u.type === 'fix').length;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50/30 to-indigo-50/20">
      {/* Header */}
      <div className="bg-white/80 backdrop-blur-xl border-b border-slate-200 sticky top-0 z-50">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => navigate('/')} className="p-2 rounded-lg hover:bg-slate-100 transition-colors">
              <ArrowLeft size={18} className="text-slate-600" />
            </button>
            <div>
              <h1 className="text-lg font-bold text-slate-900">Updates</h1>
              <p className="text-[11px] text-slate-400">{totalCount} changes · {featCount} features · {fixCount} fixes</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Package size={18} className="text-emerald-600" />
            <span className="text-xs font-bold text-emerald-600">v2.0</span>
          </div>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 py-4 space-y-4">
        {/* Search + Filter */}
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search updates..."
              className="w-full pl-9 pr-3 py-2.5 bg-white border-2 border-slate-200 rounded-xl text-sm focus:outline-none focus:border-emerald-400 transition-all" />
          </div>
          <div className="flex bg-white border-2 border-slate-200 rounded-xl overflow-hidden">
            {[{ id: 'all', label: 'All' }, { id: 'feat', label: 'New' }, { id: 'fix', label: 'Fixes' }].map(f => (
              <button key={f.id} onClick={() => setFilter(f.id)}
                className={`px-3 py-2 text-xs font-semibold transition-all ${filter === f.id ? 'bg-emerald-600 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Versioned What's New (plain-English, newest first with LATEST tag) */}
        <div className="space-y-3">
          {releaseNotes.map((entry) => {
            const isLatest = entry.version === latestVersion;
            return (
              <div key={entry.version} className={`rounded-2xl bg-white p-4 shadow-sm ${isLatest ? 'border-2 border-emerald-400' : 'border border-slate-100'}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${isLatest ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{entry.version}</span>
                  {isLatest && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">LATEST</span>}
                  <span className="ml-auto text-xs text-slate-400">{entry.date}</span>
                </div>
                <div className="mb-3 text-sm font-bold text-slate-900">{entry.title}</div>
                <ul className="space-y-2.5">
                  {entry.changes.map((c, i) => (
                    <li key={i} className="flex gap-2.5">
                      <span className="text-lg leading-6">{c.emoji}</span>
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-slate-800">{c.what}</div>
                        <div className="text-[12px] leading-5 text-slate-500">{c.eli5}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* Timeline */}
        {allUpdates.map(day => {
          const isOpen = expanded[day.date] !== false; // default open
          return (
            <div key={day.date} className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <button onClick={() => toggleDay(day.date)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-50 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-2 rounded-full bg-emerald-500" />
                  <span className="text-sm font-bold text-slate-800">{formatDate(day.date)}</span>
                  <span className="text-[10px] px-2 py-0.5 bg-slate-100 rounded-full text-slate-500 font-semibold">{day.updates.length} updates</span>
                </div>
                {isOpen ? <ChevronUp size={16} className="text-slate-400" /> : <ChevronDown size={16} className="text-slate-400" />}
              </button>
              {isOpen && (
                <div className="border-t border-slate-100">
                  {day.updates.map((u, i) => {
                    const cfg = typeConfig[u.type] || typeConfig.feat;
                    const Icon = cfg.icon;
                    return (
                      <div key={i} className="flex gap-3 px-4 py-3 border-b border-slate-50 last:border-0 hover:bg-slate-50/50 transition-colors">
                        <div className="flex flex-col items-center pt-1">
                          <div className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
                          {i < day.updates.length - 1 && <div className="w-px flex-1 bg-slate-200 mt-1" />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${cfg.color} flex items-center gap-1`}>
                              <span aria-hidden="true">{u.emoji}</span><Icon size={10} /> {cfg.label}
                            </span>
                            <span className="text-sm font-semibold text-slate-800">{u.title}</span>
                          </div>
                          <p className="text-xs text-slate-600 mt-2 leading-relaxed"><strong>ELI5:</strong> {u.eli5}</p>
                          <p className="text-xs text-slate-500 mt-1 leading-relaxed"><strong>Example:</strong> {u.example}</p>
                          <span className="text-[10px] text-slate-300 mt-1 inline-block font-mono">{u.commit}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {allUpdates.length === 0 && (
          <div className="text-center py-12">
            <Zap size={32} className="text-slate-300 mx-auto mb-2" />
            <p className="text-sm text-slate-400">No updates match your search</p>
          </div>
        )}
      </div>
    </div>
  );
}
