# 🚨 PRODUCTION HEALTH CHECK - BACKEND ISSUES FOUND

**Date:** 2025-11-07
**Status:** CRITICAL BACKEND BUGS BLOCKING DATA MANAGEMENT
**App:** Live production jewelry business management app

---

## 🔴 **CRITICAL BACKEND BUG: `/api/customer-debits` Endpoint Crashes**

### **Issue:**
Backend endpoint `/api/customer-debits` returns **500 Internal Server Error** when called WITHOUT `customer_id` parameter.

### **Console Errors:**
```
GET https://api.nj.zexus.co/api/customer-debits?page=1&page_size=20
Status: 500 (Internal Server Error)
CORS Error: No 'Access-Control-Allow-Origin' header is present
```

### **What Works:**
```python
# With customer_id parameter - WORKS ✅
GET /api/customer-debits?customer_id=21f80648-a29e-42ce-86cb-f8b9f1f7b98f
```

### **What Fails:**
```python
# Without customer_id parameter - CRASHES ❌
GET /api/customer-debits?page=1&page_size=20
```

### **Backend Code (server.py):**
```python
@api_router.get("/customer-debits")
async def get_customer_debits(
    page: int = 1,
    page_size: int = 50,
    customer_id: Optional[str] = None,  # ← Optional, should work without it!
    status: Optional[str] = None,
    _: dict = Depends(get_current_user)
):
    """Get customer debits with pagination and optional filters"""

    query = {}
    if customer_id:
        query["customer_id"] = customer_id  # ← Works when this is set
    if status:
        query["status"] = status

    result = await paginate_results(
        collection=db.customer_debits,
        query=query,  # ← Crashes when query = {} (empty)
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )
    # ...
```

### **Root Cause (Hypothesis):**
The backend code CRASHES when:
1. `customer_id` is None (not provided)
2. `query = {}` (empty dict)
3. Tries to fetch ALL customer debits from database
4. Something in the data processing loop fails

**Likely culprit:** Lines after `paginate_results` that loop through debits and assume certain fields exist.

### **Impact:**
- ❌ Cannot view ALL pending bills in Data Management page
- ✅ CAN view pending bills for specific customer in Customer Installments page
- ❌ Admin cannot review all debits to delete test entries

### **Frontend Workaround Applied:**
Removed "Pending Bills" from Data Management page collections list.

---

## 🔴 **MISSING BACKEND ENDPOINTS:**

### **1. No "Get All Installment Plans" Endpoint:**

**Needed:**
```python
GET /api/installment-plans?page=1&page_size=20
```

**What exists instead:**
```python
GET /api/customers/{customer_id}/installment-plans  # Only per-customer
```

**Impact:**
- Cannot list ALL installment plans globally
- Cannot review/delete plans in Data Management

### **2. No "Get All Installment Payments" Endpoint:**

**Needed:**
```python
GET /api/installment-payments?page=1&page_size=20
```

**What exists instead:**
```python
GET /api/installment-plans/{plan_id}/payments  # Only per-plan
```

**Impact:**
- Cannot list ALL payments globally
- Cannot review/delete payments in Data Management

---

## ✅ **WORKING BACKEND ENDPOINTS:**

| Endpoint | Status | Notes |
|----------|--------|-------|
| `GET /api/customers` | ✅ Working | Paginated, can get all |
| `GET /api/suppliers` | ✅ Working | Paginated, can get all |
| `GET /api/jewellery-entries` | ✅ Working | Paginated, can get all |
| `GET /api/settlements` | ✅ Working | Paginated, can get all |
| `GET /api/users` | ✅ Working | Paginated, can get all |
| `GET /api/customer-debits` | ❌ **BROKEN** | 500 error when no customer_id |
| `GET /api/installment-plans` | ❌ **MISSING** | Only per-customer endpoint exists |
| `GET /api/installment-payments` | ❌ **MISSING** | Only per-plan endpoint exists |

---

## 🔧 **REQUIRED BACKEND FIXES:**

### **Fix 1: Fix `/api/customer-debits` Endpoint**

**Problem:** Crashes when `customer_id` is not provided

**Solution:** Debug the backend code after `paginate_results` call. Likely issues:
1. Loop assumes `customer_id` exists in every debit
2. Missing null checks for debit fields
3. Date comparison failing on null/missing dates

**Test:**
```bash
curl -X GET "https://api.nj.zexus.co/api/customer-debits?page=1&page_size=20" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

Expected: Should return paginated list of ALL customer debits, not crash.

### **Fix 2 (Optional): Add Global Installment Plan Endpoint**

**If you want to list ALL plans in Data Management:**

```python
@api_router.get("/installment-plans")
async def get_all_installment_plans(
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(get_current_user)
):
    """Get all installment plans with pagination"""
    result = await paginate_results(
        collection=db.installment_plans,
        query={},
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )
    return result
```

### **Fix 3 (Optional): Add Global Installment Payments Endpoint**

**If you want to list ALL payments in Data Management:**

```python
@api_router.get("/installment-payments")
async def get_all_installment_payments(
    page: int = 1,
    page_size: int = 50,
    _: dict = Depends(get_current_user)
):
    """Get all installment payments with pagination"""
    result = await paginate_results(
        collection=db.installment_payments,
        query={},
        page=page,
        page_size=page_size,
        sort_by="created_at",
        sort_order=-1
    )
    return result
```

---

## 📋 **DATA MANAGEMENT PAGE - CURRENT STATUS:**

### **Collections Available (Working):**
- ✅ Customers
- ✅ Suppliers
- ✅ Jewellery Inventory
- ✅ Settlements
- ✅ Users

### **Collections Removed (Backend Broken/Missing):**
- ❌ Pending Bills (backend crashes)
- ❌ Installment Plans (no global endpoint)
- ❌ Installment Payments (no global endpoint)

### **Workaround for Missing Collections:**

**To Delete Pending Bills:**
1. Go to **Customer Installments** page
2. Select the customer
3. View their pending bills
4. Delete from there

**To Delete Installment Plans:**
1. Go to **Customer Installments** page
2. Select the customer
3. View their plans
4. Click "View Details" → Delete payments
5. Delete plan

**To Delete Installment Payments:**
1. Go to **Customer Installments** page
2. Select the customer
3. Select the plan
4. View payment history
5. Delete individual payments

---

## 🎯 **PRIORITY:**

**HIGH PRIORITY:**
- Fix `/api/customer-debits` endpoint (currently CRASHES production)
- This is blocking admin from reviewing all pending bills

**LOW PRIORITY:**
- Add global installment-plans endpoint (nice to have)
- Add global installment-payments endpoint (nice to have)

**Workarounds exist for low priority items - they can be managed through Customer Installments page.**

---

## 🔍 **HOW TO DEBUG BACKEND:**

### **Step 1: Check Backend Logs**

When someone clicks "Pending Bills" in Data Management, backend logs should show:

```
GET /api/customer-debits?page=1&page_size=20
[Error stack trace here]
```

Look for:
- Python exceptions
- Database query errors
- Null pointer errors
- Date parsing errors

### **Step 2: Test Endpoint Directly**

```bash
# Test with customer_id (should work)
curl -X GET "https://api.nj.zexus.co/api/customer-debits?customer_id=21f80648-a29e-42ce-86cb-f8b9f1f7b98f" \
  -H "Authorization: Bearer YOUR_TOKEN"

# Test without customer_id (should fail with 500)
curl -X GET "https://api.nj.zexus.co/api/customer-debits?page=1&page_size=20" \
  -H "Authorization: Bearer YOUR_TOKEN"
```

### **Step 3: Common Issues to Check**

1. **Loop through debits assumes fields exist:**
   ```python
   for debit in debits:
       if debit["status"] == "pending" and debit.get("due_date"):  # ← Check for null!
           # Date comparison
   ```

2. **Customer lookup fails:**
   ```python
   for debit in debits:
       customer = await db.customers.find_one({"id": debit["customer_id"]})  # ← What if None?
       debit["customer_name"] = customer["name"]  # ← CRASH if customer is None
   ```

3. **Missing CORS headers when error occurs:**
   - FastAPI might not add CORS headers to 500 error responses
   - Check CORS middleware configuration

---

## ✅ **FRONTEND STATUS:**

All frontend code is correct and production-ready:
- ✅ Pending bills display works (when backend doesn't crash)
- ✅ Data Management page works for all working endpoints
- ✅ Proper error handling for failed requests
- ✅ Settlements display GM vs ₹ correctly
- ✅ Follow-up date tracking works
- ✅ Notifications system works

**The issue is 100% on the backend side.**

---

## 📞 **NEXT STEPS:**

1. **Backend Developer:**
   - Debug `/api/customer-debits` endpoint
   - Fix the crash when customer_id is not provided
   - Add null checks in data processing
   - Test with empty query `{}`

2. **Frontend (Already Done):**
   - Removed "Pending Bills" from Data Management until backend is fixed
   - All workarounds in place
   - Production app is stable

3. **Testing After Fix:**
   - Test `/api/customer-debits` without customer_id
   - Should return all debits (paginated)
   - Should NOT crash with 500 error
   - Then re-enable "Pending Bills" in Data Management

---

**Summary:** Backend `/api/customer-debits` endpoint is broken. Frontend workaround applied. Backend developer needs to fix the crash.
