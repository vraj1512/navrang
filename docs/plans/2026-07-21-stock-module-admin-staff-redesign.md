# Stock module: one-minute plan

## Example

`VIVEK` adds a 22K necklace weighing `18.420 g`.

The system creates tag `14027` once, sends it to TH240R, and waits for printing.

VIVEK attaches the printed label and scans it with UTouch2. The system checks EPC and TID. If both match, the necklace is ready for stock counting and billing.

## What VIVEK can do

- Add and search stock.
- Print the first label.
- Attach and scan the label.
- Move stock between Showroom and Vault.
- Mark items Reserved or On approval.
- Count stock using UTouch2.
- Fix normal mistakes before RFID verification.

## What only VRJA can do

- Delete stock.
- Import old stock in bulk.
- See sensitive cost and profit.
- Correct protected details after RFID verification.
- Approve a reprint when a label may already exist.
- Mark stock Melted.
- Close a stock count that has missing items.
- See the full change history.

## Main screens

1. **Stock list:** Search by tag, HUID, item name or shelf. Shows what is ready, needs printing, needs attachment or has a problem.
2. **Add stock:** Enter item, weight, charges, HUID, supplier and location. Net weight calculates automatically.
3. **Item details:** Shows jewellery status, location, printer status, RFID status and the next action.
4. **Printer:** Shows waiting, printing, printed, failed or uncertain jobs.
5. **Stock count:** Shows expected, found, missing and unexpected items.
6. **Admin tools:** Bulk import, deletion, corrections and history for VRJA.

These screens will work on phone and computer using the existing Navrang cream, gold and wine design.

## Safety rules

- Double-tapping Create still makes only one tag.
- A lost internet response does not create a duplicate.
- A failed print can be retried safely.
- An uncertain print never reprints automatically. VRJA checks the printer first.
- Scanning tag `14028` while item `14027` is open is rejected.
- Scanning multiple nearby tags is rejected.
- VIVEK cannot bypass VRJA-only actions by opening another screen or link.
- RFID information cannot be typed or changed manually during normal work.

## Build order

1. Confirm VIVEK's permissions.
2. Design phone and computer screens in OpenDesign.
3. Build stock list, add, edit and item details.
4. Connect printer, UTouch2 and stock-count flows.
5. Add VRJA-only import, deletion and history.
6. Test one real necklace from entry to printing, scanning, counting and billing.
7. Start bulk entry only after the real test passes.

## Questions for VRJA

1. Can VIVEK add new stock and print its first label?
2. Can VIVEK see buying cost and profit, or only normal stock information?
3. After RFID verification, must VRJA approve weight or charge corrections?
4. Must VRJA approve every uncertain printer reprint?
5. Should all stock deletion remain VRJA-only?
6. If stock counting has missing items, must VRJA close the count?

## Recommended answers

1. Yes.
2. VIVEK sees normal working information. VRJA sees cost and profit.
3. Yes, VRJA approves protected corrections.
4. Yes, VRJA approves uncertain reprints.
5. Yes, deletion stays VRJA-only.
6. Yes, VRJA closes counts with missing items.
