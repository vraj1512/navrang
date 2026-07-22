# Stock module: short final plan

## Your exact workflow

Example supplier lot: 10 rings, 10 chains and 2 tops.

1. VIVEK starts one batch and chooses the supplier.
2. He adds all 22 jewellery items.
3. He chooses the supplier touch and enters wastage.
4. For every item, he adds one jewellery photo and one supplier-tag photo.
5. Both photos are compulsory for VIVEK and optional for VRJA.
6. The system gives every item its own tag number.
7. VIVEK checks the list and taps **Print all tags**.
8. TH340R prints all labels in the same order as the list.
9. VIVEK attaches every label to its matching jewellery item.
10. He scans the complete attached batch together using UTouch2.
11. The system checks every EPC and TID.
12. Correct items become ready for stock counting and POS.

Example scan result:

- Expected: 22
- Found: 21
- Missing: tag `14027`
- Wrong: 0

VIVEK finds and rescans only `14027`. The other 21 stay completed.

## Supplier touch and wastage

- Reuse the existing Jewellery Entry rules.
- Supplier purity `92` means approximately `22K / 916`.
- Supplier purity `84` means approximately `20K / 833`.
- After VIVEK chooses the supplier and purity, the supplier's saved wastage fills automatically.
- Wastage can be `4`, `4.5` or another supplier value. VIVEK can correct it for one item when needed.
- Fine payable uses the same calculation as Jewellery Entry: net weight multiplied by purity plus wastage, then ghat is added.

Example: `10 g` net at purity `92` with wastage `4` gives `9.600 g` fine payable before ghat.

## VIVEK can

- Add one item or a mixed batch.
- Choose supplier and enter wastage.
- Add both required photos.
- Search by tag, HUID, item, supplier or stock box.
- Bulk-print selected tags.
- Bulk-scan selected tags.
- Type or scan tag `14027` in POS to load that exact jewellery item.
- Reserve items, put them On approval and count stock.

## Only VRJA can

- Delete stock or bulk-import old stock.
- See sensitive cost and profit reports.
- Correct protected details after RFID verification.
- Approve uncertain reprints when a label may already exist.
- Mark stock Melted.
- Close a stock count with missing items.
- See the full change history.

## Name trays and boxes by scanning

After all labels are attached, VIVEK can use UTouch2 to name where items are kept.

Example:

1. VIVEK puts the first group of ladies rings in one display tray.
2. On UTouch2, he taps **Name tray or box**.
3. He enters `Display Tray 1`.
4. He scans the tray.
5. The gun finds 23 rings and shows the list.
6. VIVEK confirms it.
7. All 23 items now show location `Display Tray 1`.

The same works for `Ladies Ring Box 1`, `Chain Box 2` or any other named box.

If an item is later scanned into another box, its current box name changes. The system remembers the old change in history.

VIVEK can search tag `14027` and immediately see which tray or box contains it. Items without a tray or box appear under **Location not assigned**.

We will not record the normal daily movement from display to vault and back. The saved name tells staff which physical tray or stock box the item belongs to.

## Main screens

1. New mixed batch
2. Batch review and missing-photo check
3. Bulk tag printing
4. Bulk UTouch2 scanning
5. Name tray or box by bulk scan
6. Stock search and item details
7. Tag-number POS lookup
8. Stock counting
9. VRJA-only corrections, deletion, import and history

All screens work on phone and computer using the existing Navrang design.

## Safety rules

- Double taps and lost internet never create duplicate items.
- Successful labels never print twice accidentally.
- Uncertain printing waits for VRJA approval.
- Bulk scan accepts only tags belonging to the selected batch.
- A wrong-batch tag is rejected and saved nowhere.
- Tray or box naming changes only the scanned items after VIVEK confirms the list.
- One item has only one current tray or box name.
- EPC and TID cannot be edited manually.
- VIVEK cannot finish an item without both photos.
- VIVEK cannot bypass VRJA-only controls.

## Build order

1. Design these screens in OpenDesign.
2. Build batch entry with supplier, wastage and photos.
3. Build ordered bulk printing and safe bulk scanning.
4. Build bulk tray and box naming on UTouch2.
5. Connect tag-number search to POS.
6. Add VRJA-only controls.
7. Test one real mixed batch before bulk stock entry.

## One answer needed

Before bulk verification, will VIVEK attach every label to its exact jewellery item and then scan all attached items together?
