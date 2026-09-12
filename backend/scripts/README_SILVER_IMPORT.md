# Silver Items Import Guide

## Overview
This guide explains how to import silver item **master data** (item name, melting, touch, labour/kg) into the KARAT ERP system.

**Note:** This imports the item catalog/master data only. Weights and actual stock will be added when you receive physical inventory.

## Files
- `import_silver_items.py` - Import script
- `silver_items_template.csv` - Template with your current items from vouchers

## CSV Format

```csv
item_name,category,touch,melting,labour_per_kg
JO 70 PAYAL,PAYAL,70,60,0
JAIN 6T PAYAL,PAYAL,70,60,0
```

### Required Fields
- `item_name` - Product name (e.g., "JO 70 PAYAL")
- `category` - Product category (e.g., "PAYAL", "BANGDI", "KADA")
- `touch` - Touch percentage (e.g., 70, 71, 80, 82)
- `melting` - Melting percentage (e.g., 60, 65, 70, 80)

### Optional Fields
- `labour_per_kg` - Labour charges per kilogram (default: 0)

## Encoding System

The system automatically generates an encoded code for each item:

**Melting → Letter:**
- 60 → A
- 65 → B
- 70 → C
- 75 → D
- 80 → E
- 85 → F
- 90 → G
- 95 → H
- 100 → I

**Format:** `{letter}{touch}`

**Examples:**
- Melting 60, Touch 70 → `A70`
- Melting 65, Touch 71 → `B71`
- Melting 80, Touch 82 → `E82`

This code is printed on the tag instead of purity, so customers can't decode it.

## Usage

### 1. Prepare CSV File
Edit `silver_items_template.csv` with your actual data:
- Add/remove rows as needed
- Update melting and touch values from your vouchers
- Add labour_per_kg if applicable

### 2. Test Import (Dry Run)
```bash
cd /Users/vrajanandpara/documents/github/navrang/backend/scripts
python import_silver_items.py silver_items_template.csv --dry-run
```

This will:
- Validate all rows
- Show preview of items
- NOT make any database changes

### 3. Actual Import
```bash
python import_silver_items.py silver_items_template.csv
```

This will:
- Ask for confirmation
- Import all valid items into `silver_item_master` collection
- Generate encoded codes automatically
- Update existing items if they already exist (matched by item_name + category)

### 4. Verify Import
The imported data will be used when adding new silver stock items.

## Staff Workflow

### Adding New Silver Stock (After Import)
1. Go to Stock Entry page
2. Select "Silver" as metal
3. Start typing item name - system will suggest from master data
4. Select item - melting and touch auto-fill
5. Enter weight and other details
6. System auto-generates encoded code
7. Print tag - shows encoded code instead of purity

### Using the Calculator
1. Go to Stock Entry page
2. Scroll to "Silver Tag Code Calculator"
3. **To Encode:**
   - Enter Melting (e.g., 60)
   - Enter Touch (e.g., 70)
   - Click "Generate Code"
   - Copy the code (e.g., A70)
4. **To Decode:**
   - Enter Code (e.g., A70)
   - Click "Decode"
   - See Melting (60%) and Touch (70%)

## Tag Format

**Gold Tags (unchanged):**
```
22K916 14001
```

**Silver Tags (new):**
```
A70 11001
```

Where:
- `A70` = Melting 60%, Touch 70%
- `11001` = Tag number

## Troubleshooting

### Error: "Invalid number format"
- Check that touch and melting are valid numbers
- Remove any % symbols or extra characters

### Error: "Missing required field"
- Check that all required columns are present in CSV
- Check for typos in column names

## Support

For issues or questions, contact the development team.
