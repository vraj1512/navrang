#!/bin/bash
# Quick MongoDB Purge Script using mongosh
# Alternative to Python script if dependencies aren't installed

echo "🗑️  MongoDB Database Purge - mongosh Version"
echo "=============================================="
echo ""
echo "⚠️  WARNING: This will delete ALL data except users!"
echo ""
read -p "Are you SURE you want to purge? Type 'YES' to confirm: " confirm

if [ "$confirm" != "YES" ]; then
    echo "❌ Cancelled. No data deleted."
    exit 0
fi

# Load MongoDB URL from .env
if [ -f .env ]; then
    export $(cat .env | grep -v '^#' | xargs)
else
    echo "❌ Error: .env file not found"
    exit 1
fi

if [ -z "$MONGO_URL" ]; then
    echo "❌ Error: MONGO_URL not set in .env"
    exit 1
fi

if [ -z "$DB_NAME" ]; then
    echo "❌ Error: DB_NAME not set in .env"
    exit 1
fi

echo ""
echo "🗑️  Purging database: $DB_NAME"
echo "=============================================="

# Create mongosh commands
mongosh "$MONGO_URL/$DB_NAME" <<EOF
// Show current status
print("📊 Current Database Status:");
print("============================");

db.approval_requests.countDocuments();
db.customer_debit_payments.countDocuments();
db.customer_debits.countDocuments();
db.customers.countDocuments();
db.installment_payments.countDocuments();
db.installment_plans.countDocuments();
db.installment_schedules.countDocuments();
db.jewellery_entries.countDocuments();
db.module_settings.countDocuments();
db.payment_reminders.countDocuments();
db.pending_approvals.countDocuments();
db.sales_entries.countDocuments();
db.settlements.countDocuments();
db.suppliers.countDocuments();

print("\n🗑️  Deleting collections...");
print("============================");

// Purge all collections (except users)
db.approval_requests.deleteMany({});
db.customer_debit_payments.deleteMany({});
db.customer_debits.deleteMany({});
db.customers.deleteMany({});
db.installment_payments.deleteMany({});
db.installment_plans.deleteMany({});
db.installment_schedules.deleteMany({});
db.jewellery_entries.deleteMany({});
db.module_settings.deleteMany({});
db.payment_reminders.deleteMany({});
db.pending_approvals.deleteMany({});
db.sales_entries.deleteMany({});
db.settlements.deleteMany({});
db.suppliers.deleteMany({});

print("\n✅ Purge Complete!");
print("============================");

// Show final status
print("\n📊 Final Database Status:");
print("============================");

print("approval_requests: " + db.approval_requests.countDocuments());
print("customer_debit_payments: " + db.customer_debit_payments.countDocuments());
print("customer_debits: " + db.customer_debits.countDocuments());
print("customers: " + db.customers.countDocuments());
print("installment_payments: " + db.installment_payments.countDocuments());
print("installment_plans: " + db.installment_plans.countDocuments());
print("installment_schedules: " + db.installment_schedules.countDocuments());
print("jewellery_entries: " + db.jewellery_entries.countDocuments());
print("module_settings: " + db.module_settings.countDocuments());
print("payment_reminders: " + db.payment_reminders.countDocuments());
print("pending_approvals: " + db.pending_approvals.countDocuments());
print("sales_entries: " + db.sales_entries.countDocuments());
print("settlements: " + db.settlements.countDocuments());
print("suppliers: " + db.suppliers.countDocuments());
print("users (PROTECTED): " + db.users.countDocuments());

EOF

echo ""
echo "✅ Database purge completed successfully!"
echo ""
