# Navratna Jewellers - Deployment Guide

## 📋 Overview
This is the complete deployment guide for Navratna Jewellers Management System.

---

## 🎯 What You Have Built

### Module 1: Supplier Jewellery Entry & Ledger
A complete jewellery business management system with:

1. **Supplier Master** - Add and manage suppliers/karigars
2. **Jewellery Entry** - Log received jewellery with automatic calculations
3. **Settlement System** - Track payments (Fine Metal, Rate Cut, Money)
4. **Ledger View** - View all entries and supplier balances

---

## 🏗️ Current Technology Stack (Local/Testing)

- **Frontend**: React 19 with Tailwind CSS
- **Backend**: FastAPI (Python)
- **Database**: MongoDB
- **Image Storage**: Local file system (`/app/backend/uploads`)

---

## 🚀 Deployment to cPanel (Production)

### Step 1: Database Setup

1. **Login to cPanel**
2. **Go to MySQL Databases**
3. **Create New Database**: `navratna_jewellers`
4. **Create Database User** with password
5. **Assign User to Database** (All Privileges)
6. **Import SQL Schema**:
   - Go to phpMyAdmin
   - Select your database
   - Click "Import"
   - Upload `/app/sql_export/database_schema.sql`

### Step 2: Backend Conversion (FastAPI to PHP/Node.js)

**Option A: Use Node.js (Recommended if cPanel supports)**
- Convert FastAPI routes to Express.js
- Use MySQL connector instead of MongoDB

**Option B: Use PHP**
- Convert FastAPI routes to PHP endpoints
- Use PDO/MySQLi for database connections

### Step 3: Frontend Build

```bash
# On your local machine
cd /app/frontend
yarn build

# This creates /app/frontend/build folder
# Upload this entire folder to cPanel public_html
```

### Step 4: Image Upload Folder

1. Create `uploads` folder in your cPanel root
2. Set permissions to 755
3. Update backend code to save images to this folder

### Step 5: Environment Configuration

Update your `.env` on cPanel with:
```
DB_HOST=localhost
DB_NAME=navratna_jewellers
DB_USER=your_db_user
DB_PASS=your_db_password
```

---

## 📊 Database Schema Reference

### Tables Created:
1. **suppliers** - Stores supplier information
2. **jewellery_entries** - Main entry records
3. **jewellery_items** - Individual jewellery items per entry
4. **settlements** - Payment records

---

## 🧪 Testing Checklist

Before going live, test:

- ✅ Add new supplier
- ✅ Create jewellery entry with multiple items
- ✅ Upload voucher image (mandatory)
- ✅ Check auto-calculation of Fine Payable
- ✅ Record settlement (all 3 types)
- ✅ View ledger summary
- ✅ Check supplier-specific ledger details
- ✅ Delete entries

---

## 📝 Sample Test Data

### Entry 1 (Ketan - Mangalsutra)
- Supplier: Ketan
- Purity: 92
- Gross: 12g, Net: 10g
- Wastage: 6%
- **Fine Payable: 9.8g** (999 eqv)
- Extra Charges: ₹2,900

### Entry 2 (Milan - Bangles)
- Supplier: Milan
- Purity: 92
- Net: 21.72g
- Wastage: 5.5%
- **Fine Payable: 21.177g** (999 eqv)
- Extra Charges: ₹0

### Entry 3 (Sonu - Chain)
- Supplier: Sonu
- Purity: 84
- Net: 15g
- Wastage: 7%
- **Fine Payable: 13.65g** (999 eqv)
- Extra Charges: ₹1,200

---

## 💡 Settlement Examples

### Example 1: Fine Metal Payment
- Supplier owes: 21g fine + ₹1,900
- You pay: 10g fine metal
- **New balance: 11g fine + ₹1,900**

### Example 2: Rate Cut
- Supplier owes: 21g fine + ₹1,900
- You pay: 5g @ ₹11,150/g = ₹55,750
- **New balance: 21g fine + ₹57,650**

### Example 3: Cash Payment
- Supplier owes: 6g fine + ₹57,650
- You pay: ₹50,000 cash
- **New balance: 6g fine + ₹7,650**

---

## 🎨 UI Features

✨ **Elegant Gold Theme** - Suitable for jewellery business
✨ **Large Buttons** - Father-friendly interface
✨ **Card-Based Design** - Clean and modern
✨ **Status Indicators**:
  - 🔴 Red = Pending
  - 🟢 Green = Settled
  - 🟡 Yellow = Dispute

✨ **Responsive Design** - Works on mobile, tablet, desktop

---

## 📱 User Workflow

1. **Start**: Add suppliers in Supplier Master
2. **Receive Jewellery**: Create entry with items
3. **Track**: View ledger to see pending amounts
4. **Settle**: Record payments as you make them
5. **Monitor**: Check supplier-specific details anytime

---

## 🔐 Future Enhancements (Module 2+)

- User Authentication (Staff login)
- Customer Management
- Sales Tracking
- Inventory Management
- Reports & Analytics
- SMS/Email Notifications

---

## ⚙️ Technical Notes

### Formula Used:
```
Fine Payable (999 eqv) = Net Weight × (Purity + Wastage) ÷ 100
```

### Settlement Logic:
- **Fine Metal**: Direct subtraction from fine payable
- **Rate Cut**: Converts fine metal to cash at specified rate
- **Money**: Direct subtraction from cash payable

---

## 📞 Support

For any issues or questions:
- Check backend logs for errors
- Verify database connections
- Ensure image upload permissions are correct
- Test API endpoints individually

---

## 🎉 Congratulations!

Your Module 1 is complete and tested locally. Once deployed to cPanel, you'll have a professional jewellery management system ready for use!

**Next Steps:**
1. Test thoroughly with real data
2. Train staff on the system
3. Deploy to production
4. Plan Module 2 features
