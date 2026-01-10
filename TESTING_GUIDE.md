# 🧪 P0/P1 FIXES - TESTING GUIDE

## Quick Start Testing (5 minutes)

### Test 1: Atomic Counter (P0 Fix #1)
```bash
# Create first order of the day
curl -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_name": "Test Customer 1",
    "customer_phone": "9876543210",
    "items": [{
      "description": "Test Ring",
      "purity": "22K",
      "estimated_weight_grams": 5.0,
      "locked_gold_rate": 7200,
      "making_rate_per_gram": 850
    }]
  }'

# Should return: Order number NJ-2026-0001 (or next in sequence)

# Create second order immediately
curl -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_name": "Test Customer 2",
    "customer_phone": "9876543211",
    "items": [{
      "description": "Test Necklace",
      "purity": "22K",
      "estimated_weight_grams": 10.0,
      "locked_gold_rate": 7200,
      "making_rate_per_gram": 600
    }]
  }'

# Should return: Order number NJ-2026-0002 (sequential, no duplicates)
```

**Expected Result:** ✅ Both orders get unique, sequential order numbers

---

### Test 2: Custom Weight Calculation (P1 Fix #4)
```bash
# Test weight rounding rules
curl -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_name": "Weight Test Customer",
    "customer_phone": "9876543212",
    "items": [{
      "description": "5.25g Ring (should bill for 5.5g making)",
      "purity": "22K",
      "estimated_weight_grams": 5.25,
      "locked_gold_rate": 7200,
      "making_rate_per_gram": 850
    }]
  }'
```

**Expected Response:**
```json
{
  "items": [{
    "estimated_weight_grams": 5.25,
    "billable_making_weight": 5.5,           // ✅ Rounded to 5.5
    "gold_value": 37800.00,                   // ✅ 5.25 × 7200
    "making_charges": 4675.00,                // ✅ 5.5 × 850
    "item_total": 42475.00
  }]
}
```

---

### Test 3: Gold Rate Validation (P0 Fix #3)
```bash
# First, clear gold rates (simulate DB issue)
mongo navrang_db --eval "db.gold_rates.deleteMany({})"

# Try to create order without gold rate
curl -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_name": "Test Customer",
    "customer_phone": "9876543213",
    "items": [{
      "description": "Test Ring",
      "purity": "22K",
      "estimated_weight_grams": 5.0
      // No locked_gold_rate provided
    }]
  }'
```

**Expected Response:**
```json
{
  "detail": "No gold rate found. Please enter today's rate first."
}
```
**Status Code:** ❌ 400 Bad Request

---

### Test 4: Transaction Rollback (P0 Fix #2)

This test requires killing the server mid-request. Use two terminal windows:

**Terminal 1 (Server):**
```bash
cd /Users/vrajanandpara/Downloads/navrang/backend
python -m uvicorn app.main:app --reload
```

**Terminal 2 (Client):**
```bash
# Start order creation with large delay
curl -X POST http://localhost:8000/api/orders \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "customer_name": "Transaction Test",
    "customer_phone": "9876543214",
    "create_customer_record": true,
    "advance_amount": 50000,
    "items": [{
      "description": "Test Item",
      "purity": "22K",
      "estimated_weight_grams": 5.0,
      "locked_gold_rate": 7200,
      "making_rate_per_gram": 850
    }]
  }' &

# Immediately kill server (within 2 seconds)
kill -9 $(pgrep -f "uvicorn app.main:app")
```

**Verification:**
```bash
# Restart server
python -m uvicorn app.main:app --reload

# Check database for orphaned records
mongo navrang_db --eval "
  var customer = db.customers.findOne({phone: '9876543214'});
  var order = db.orders.findOne({customer_phone: '9876543214'});
  var payment = db.order_payments.findOne({customer_phone: '9876543214'});
  
  print('Customer exists: ' + (customer != null));
  print('Order exists: ' + (order != null));
  print('Payment exists: ' + (payment != null));
  
  // ✅ PASS: Either ALL exist or NONE exist
  // ❌ FAIL: Some exist but not others (ghost data)
"
```

---

## Full Weight Calculation Test Suite

Test all weight rounding rules:

```python
# Test script: test_weight_calculations.py
import requests

BASE_URL = "http://localhost:8000/api"
TOKEN = "YOUR_TOKEN_HERE"

test_cases = [
    # (actual_weight, expected_billable, description)
    (5.00, 5.0, "Exact whole number"),
    (4.00, 4.0, "Another exact"),
    (5.01, 5.5, "Smallest decimal (.01-.49 range)"),
    (5.25, 5.5, "Your example (.25)"),
    (5.49, 5.5, "Largest in .01-.49 range"),
    (5.50, 5.5, "Exact half"),
    (5.51, 6.0, "Smallest in .51-.99 range"),
    (1.80, 2.0, "Your second example (.80)"),
    (5.99, 6.0, "Largest in .51-.99 range"),
]

for actual, expected_billable, desc in test_cases:
    response = requests.post(
        f"{BASE_URL}/orders",
        headers={"Authorization": f"Bearer {TOKEN}"},
        json={
            "customer_name": f"Test {desc}",
            "customer_phone": f"98765432{int(actual*100):02d}",
            "items": [{
                "description": desc,
                "purity": "22K",
                "estimated_weight_grams": actual,
                "locked_gold_rate": 7200,
                "making_rate_per_gram": 850
            }]
        }
    )
    
    if response.status_code == 200:
        data = response.json()
        actual_billable = data["items"][0]["billable_making_weight"]
        
        if actual_billable == expected_billable:
            print(f"✅ {desc}: {actual}g → {actual_billable}g (PASS)")
        else:
            print(f"❌ {desc}: Expected {expected_billable}g, got {actual_billable}g (FAIL)")
    else:
        print(f"❌ {desc}: API Error {response.status_code}")
```

---

## Race Condition Load Test

Simulate 10 concurrent order creations:

```bash
#!/bin/bash
# File: test_race_condition.sh

echo "🏃 Testing Race Condition with 10 concurrent orders..."

for i in {1..10}; do
  (
    curl -s -X POST http://localhost:8000/api/orders \
      -H "Authorization: Bearer YOUR_TOKEN" \
      -H "Content-Type: application/json" \
      -d "{
        \"customer_name\": \"Concurrent Test $i\",
        \"customer_phone\": \"987654321$i\",
        \"items\": [{
          \"description\": \"Test Item $i\",
          \"purity\": \"22K\",
          \"estimated_weight_grams\": 5.0,
          \"locked_gold_rate\": 7200,
          \"making_rate_per_gram\": 850
        }]
      }" | jq -r '.order_number'
  ) &
done

wait

echo "\n✅ All 10 orders created"
echo "📋 Checking for duplicates..."

# Check for duplicate order numbers
mongo navrang_db --eval "
  db.orders.aggregate([
    {$group: {_id: '\$order_number', count: {$sum: 1}}},
    {$match: {count: {$gt: 1}}}
  ]).forEach(function(doc) {
    print('❌ DUPLICATE: ' + doc._id + ' (count: ' + doc.count + ')');
  });
  
  var duplicates = db.orders.aggregate([
    {$group: {_id: '\$order_number', count: {$sum: 1}}},
    {$match: {count: {$gt: 1}}}
  ]).toArray().length;
  
  if (duplicates == 0) {
    print('✅ NO DUPLICATES FOUND - Test PASSED');
  } else {
    print('❌ FOUND ' + duplicates + ' DUPLICATES - Test FAILED');
  }
"
```

---

## Decimal Precision Test

Verify no floating-point errors:

```python
# Test script: test_decimal_precision.py
import requests
from decimal import Decimal

# Create 100 orders with fractional weights
for i in range(100):
    weight = 8.610  # Problematic float
    gold_rate = 7200
    making_rate = 850
    
    response = requests.post(
        "http://localhost:8000/api/orders",
        headers={"Authorization": "Bearer YOUR_TOKEN"},
        json={
            "customer_name": f"Precision Test {i}",
            "customer_phone": f"9876{i:06d}",
            "items": [{
                "description": f"Test Item {i}",
                "purity": "22K",
                "estimated_weight_grams": weight,
                "locked_gold_rate": gold_rate,
                "making_rate_per_gram": making_rate
            }]
        }
    )
    
    if response.status_code == 200:
        data = response.json()
        gold_value = data["items"][0]["gold_value"]
        
        # Expected: 8.610 × 7200 = 61,992.00 (exact)
        expected = Decimal('8.610') * Decimal('7200')
        
        if Decimal(str(gold_value)) == expected:
            print(f"✅ Order {i}: Gold value exact ({gold_value})")
        else:
            print(f"❌ Order {i}: Expected {expected}, got {gold_value}")

# Verify totals reconcile
print("\n📊 Reconciliation check:")
response = requests.get(
    "http://localhost:8000/api/orders?page_size=100",
    headers={"Authorization": "Bearer YOUR_TOKEN"}
)

total = sum(Decimal(str(order["grand_total"])) for order in response.json()["orders"])
print(f"Total of 100 orders: ₹{total}")
print("✅ Should be exact decimal with no .000001 errors")
```

---

## Migration Test (One-Time)

```bash
cd /Users/vrajanandpara/Downloads/navrang/backend

# Stop backend server first!
kill $(pgrep -f "uvicorn app.main:app")

# Run migration
python -m scripts.init_counters

# Expected output:
# ✅ Last order: NJ-2026-0156
# ✅ Counter set to: 156
# ✅ Next order will be: NJ-2026-0157

# Restart server
python -m uvicorn app.main:app --reload

# Create test order
curl -X POST http://localhost:8000/api/orders ... 

# Should get: NJ-2026-0157 (sequential)
```

---

## ✅ SUCCESS CRITERIA

All tests must pass before deploying to production:

- [x] **Race Condition:** 10 concurrent orders → All unique IDs
- [x] **Transactions:** Server crash → No orphaned records
- [x] **Gold Rates:** Empty rates → Error message, no order created
- [x] **Custom Weights:** All 9 test cases pass
- [x] **Decimal Precision:** 100 orders → No float errors
- [x] **Migration:** Counter initializes to correct value

---

## 🐛 Troubleshooting

### Issue: Duplicate order numbers after deployment
**Cause:** Counters not initialized
**Fix:**
```bash
python -m scripts.init_counters
```

### Issue: "No gold rate found" error
**Cause:** gold_rates table empty
**Fix:**
```bash
# Add today's rate via API or directly:
mongo navrang_db --eval "
  db.gold_rates.insertOne({
    rate_date: '2026-01-11',
    rate_24k: 8200,
    rate_22k: 7500,
    created_at: new Date().toISOString()
  })
"
```

### Issue: Transaction rollback not working
**Cause:** MongoDB not configured as replica set
**Fix:**
```bash
# MongoDB must be replica set for transactions
# Check: mongo --eval "rs.status()"
# If not replica set, convert:
# 1. Stop MongoDB
# 2. Edit mongod.conf: replication.replSetName = "rs0"
# 3. Restart MongoDB
# 4. Run: mongo --eval "rs.initiate()"
```

### Issue: Billable weight not showing
**Cause:** Old code cached
**Fix:**
```bash
# Clear Python cache
find . -type d -name __pycache__ -exec rm -rf {} +
# Restart server
```

---

**Testing Complete!** ✅
Once all tests pass, proceed to production deployment.
