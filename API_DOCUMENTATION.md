# Navratna Jewellers - API Documentation

## Base URL
```
http://your-domain.com/api
```

---

## 📍 API Endpoints

### 1. Suppliers

#### Get All Suppliers
```http
GET /api/suppliers
```

**Response:**
```json
[
  {
    "id": "uuid",
    "name": "Ketan",
    "contact": "9876543210",
    "created_at": "2025-10-01T20:03:42.345595+00:00"
  }
]
```

#### Create Supplier
```http
POST /api/suppliers
Content-Type: application/json

{
  "name": "Ketan",
  "contact": "9876543210"
}
```

#### Update Supplier
```http
PUT /api/suppliers/{supplier_id}
Content-Type: application/json

{
  "name": "Ketan Updated",
  "contact": "9876543210"
}
```

#### Delete Supplier
```http
DELETE /api/suppliers/{supplier_id}
```

---

### 2. File Upload

#### Upload Image
```http
POST /api/upload
Content-Type: multipart/form-data

file: [binary data]
```

**Response:**
```json
{
  "filename": "unique-filename.jpg",
  "url": "/uploads/unique-filename.jpg"
}
```

---

### 3. Jewellery Entries

#### Create Entry
```http
POST /api/jewellery-entries
Content-Type: application/json

{
  "items": [
    {
      "supplier_id": "uuid",
      "supplier_name": "Ketan",
      "purity": 92,
      "gross_weight": 12.0,
      "net_weight": 10.0,
      "wastage_percent": 6.0,
      "fine_payable": 9.8,
      "extra_charges": 2900,
      "jewellery_image": "filename.jpg"
    }
  ],
  "voucher_image": "voucher-filename.jpg",
  "notes": "Sample notes",
  "status": "pending"
}
```

#### Get All Entries
```http
GET /api/jewellery-entries
```

**Response:**
```json
[
  {
    "id": "uuid",
    "entry_date": "2025-10-01T20:03:42.345595+00:00",
    "items": [...],
    "voucher_image": "filename.jpg",
    "notes": "Sample notes",
    "status": "pending",
    "created_at": "2025-10-01T20:03:42.345595+00:00"
  }
]
```

#### Get Single Entry
```http
GET /api/jewellery-entries/{entry_id}
```

#### Update Entry
```http
PUT /api/jewellery-entries/{entry_id}
Content-Type: application/json

{
  "items": [...],
  "voucher_image": "filename.jpg",
  "notes": "Updated notes",
  "status": "settled"
}
```

#### Delete Entry
```http
DELETE /api/jewellery-entries/{entry_id}
```

---

### 4. Settlements

#### Create Settlement
```http
POST /api/settlements
Content-Type: application/json

{
  "supplier_id": "uuid",
  "supplier_name": "Ketan",
  "settlement_type": "fine_metal",
  "amount": 10.0,
  "rate_per_gram": 11150.0,
  "notes": "Payment notes"
}
```

**Settlement Types:**
- `fine_metal` - Paying in fine metal (999 eqv)
- `rate_cut` - Converting fine metal to cash at rate
- `money` - Paying in cash

#### Get All Settlements
```http
GET /api/settlements
```

#### Get Supplier Settlements
```http
GET /api/settlements/supplier/{supplier_id}
```

---

### 5. Ledger

#### Get Complete Ledger
```http
GET /api/ledger
```

**Response:**
```json
[
  {
    "supplier_id": "uuid",
    "supplier_name": "Ketan",
    "total_fine_pending": 9.8,
    "total_cash_pending": 2900.0
  }
]
```

#### Get Supplier-Specific Ledger
```http
GET /api/ledger/supplier/{supplier_id}
```

**Response:**
```json
{
  "supplier": {
    "id": "uuid",
    "name": "Ketan",
    "contact": "9876543210",
    "created_at": "..."
  },
  "total_fine_pending": 9.8,
  "total_cash_pending": 2900.0,
  "entries": [
    {
      "entry_id": "uuid",
      "entry_date": "2025-10-01T...",
      "fine_payable": 9.8,
      "extra_charges": 2900
    }
  ],
  "settlements": [
    {
      "date": "2025-10-01T...",
      "type": "Fine Metal Payment",
      "amount": "5g",
      "notes": "Partial payment"
    }
  ]
}
```

---

## 🔢 Calculations

### Fine Payable Formula
```
Fine Payable (999 eqv) = Net Weight × (Purity + Wastage) ÷ 100
```

**Example:**
- Net Weight: 10g
- Purity: 92
- Wastage: 6%
- **Fine Payable: 10 × (92 + 6) ÷ 100 = 9.8g**

### Settlement Impact

#### Fine Metal Payment
```
New Fine Balance = Current Fine - Amount Paid
```

#### Rate Cut
```
Cash Equivalent = Amount (grams) × Rate Per Gram
New Cash Balance = Current Cash + Cash Equivalent
```

#### Money Payment
```
New Cash Balance = Current Cash - Amount Paid
```

---

## 📝 Status Values

### Jewellery Entry Status
- `pending` - Not yet settled
- `settled` - Fully paid
- `dispute` - Under dispute

---

## 🎨 UI Color Codes

- **Pending**: Red background (#FEE2E2)
- **Settled**: Green background (#D1FAE5)
- **Dispute**: Yellow background (#FEF3C7)

---

## 🔐 Error Handling

All endpoints return standard HTTP status codes:

- `200` - Success
- `201` - Created
- `400` - Bad Request (validation error)
- `404` - Not Found
- `500` - Server Error

**Error Response Format:**
```json
{
  "detail": "Error message here"
}
```

---

## 📊 Data Types

- **Weights**: Decimal (3 decimal places) in grams
- **Purity**: Integer (92, 84, 76, 70)
- **Money**: Decimal (2 decimal places) in ₹
- **Wastage**: Decimal (1 decimal place) as percentage
- **IDs**: UUID v4 strings

---

## 🚀 Testing Examples

### cURL Examples

**Create Supplier:**
```bash
curl -X POST http://your-domain.com/api/suppliers \
  -H "Content-Type: application/json" \
  -d '{"name":"Ketan","contact":"9876543210"}'
```

**Get Ledger:**
```bash
curl -X GET http://your-domain.com/api/ledger
```

**Upload Image:**
```bash
curl -X POST http://your-domain.com/api/upload \
  -F "file=@/path/to/image.jpg"
```

---

## 📱 Frontend Integration

All API calls from React frontend use:
```javascript
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
```

Example:
```javascript
// Get suppliers
const response = await axios.get(`${API}/suppliers`);

// Create entry
await axios.post(`${API}/jewellery-entries`, entryData);
```

---

## 🔄 Data Flow

1. **Add Supplier** → Supplier Master
2. **Create Entry** → Jewellery Entry Form
3. **Upload Images** → Store in /uploads
4. **Calculate Fine** → Auto-computed
5. **View Ledger** → Shows all balances
6. **Record Settlement** → Updates balances
7. **View Details** → Supplier-specific ledger

---

## 💾 Database Collections/Tables

### MongoDB (Current)
- `suppliers`
- `jewellery_entries`
- `settlements`

### MySQL (Production)
- `suppliers`
- `jewellery_entries`
- `jewellery_items` (normalized)
- `settlements`

---

This API is RESTful and follows standard conventions for easy integration and maintenance.
