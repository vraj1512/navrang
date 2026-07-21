# Stock module: short final plan

## Your exact workflow

Example supplier lot: 10 rings, 10 chains and 2 tops.

1. VIVEK starts one batch and chooses the supplier.
2. He adds all 22 jewellery items.
3. He enters the wastage received from the supplier.
4. For every item, he adds one jewellery photo and one supplier-tag photo.
5. Both photos are compulsory for VIVEK and optional for VRJA.
6. The system gives every item its own tag number.
7. VIVEK checks the list and taps **Print all tags**.
8. TH240R prints all labels in the same order as the list.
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

## Boxes, display and vault

VIVEK will not move every item between Showroom and Vault in the software.

Stock is displayed in trays during the day and all stock goes to the vault at night. The system only remembers the normal stock box or tray number if VRJA wants this.

## Main screens

1. New mixed batch
2. Batch review and missing-photo check
3. Bulk tag printing
4. Bulk UTouch2 scanning
5. Stock search and item details
6. Tag-number POS lookup
7. Stock counting
8. VRJA-only corrections, deletion, import and history

All screens work on phone and computer using the existing Navrang design.

## Safety rules

- Double taps and lost internet never create duplicate items.
- Successful labels never print twice accidentally.
- Uncertain printing waits for VRJA approval.
- Bulk scan accepts only tags belonging to the selected batch.
- A wrong-batch tag is rejected and saved nowhere.
- EPC and TID cannot be edited manually.
- VIVEK cannot finish an item without both photos.
- VIVEK cannot bypass VRJA-only controls.

## Build order

1. Design these screens in OpenDesign.
2. Build batch entry with supplier, wastage and photos.
3. Build ordered bulk printing and safe bulk scanning.
4. Connect tag-number search to POS.
5. Add VRJA-only controls.
6. Test one real mixed batch before bulk stock entry.

## Three answers needed

1. Is supplier wastage always a percentage, such as `8.5%`?
2. Should every item save a permanent box or tray number, such as `Ring Box R-03`?
3. Before bulk scanning, will VIVEK attach every label to its exact jewellery item and then scan all attached items together?
