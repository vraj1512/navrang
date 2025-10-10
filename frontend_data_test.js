// Test the formatAmount function from NotificationSystem.js
// This simulates the exact data structure from the backend

const formatAmount = (data, type) => {
  if (type === 'settlement') {
    return `₹${data.amount || 0}`;
  }
  
  // For jewellery entries, calculate total fine payable from all items
  if (type === 'jewellery_entry' && data.items && Array.isArray(data.items)) {
    const totalFine = data.items.reduce((total, item) => total + (item.fine_payable || 0), 0);
    return `${totalFine.toFixed(2)}g fine`;
  }
  
  return `${data.fine_payable || 0}g fine`;
};

// Test with actual backend data structure
const testApprovalData = {
  id: "516d4684-441b-4e0a-a0ba-addb1fae7d9c",
  type: "jewellery_entry",
  data: {
    items: [
      {
        supplier_id: "b2f6c460-511d-4618-974d-9c1a759568e4",
        supplier_name: "Debug Test Supplier",
        purity: 22.0,
        gross_weight: 8.2,
        net_weight: 7.6,
        wastage_percent: 7.3,
        fine_payable: 6.95,
        extra_charges: 150.0,
        jewellery_image: "https://images.nj.zexus.co/test_jewellery.jpg"
      }
    ],
    voucher_image: "https://images.nj.zexus.co/test_voucher.jpg",
    notes: "Debug test entry - should show 7.6gm in notifications",
    status: "pending"
  },
  submitted_by: "aakashm",
  submitted_by_name: "Aakash M",
  submitted_at: "2024-12-19T10:30:00Z",
  status: "pending"
};

console.log("Testing formatAmount function:");
console.log("Input data:", JSON.stringify(testApprovalData.data, null, 2));
console.log("Type:", testApprovalData.type);

const result = formatAmount(testApprovalData.data, testApprovalData.type);
console.log("Result:", result);

// Test edge cases
console.log("\nTesting edge cases:");

// Test with missing items array
const testNoItems = { fine_payable: 5.0 };
console.log("No items array:", formatAmount(testNoItems, 'jewellery_entry'));

// Test with empty items array
const testEmptyItems = { items: [] };
console.log("Empty items array:", formatAmount(testEmptyItems, 'jewellery_entry'));

// Test with items but no fine_payable
const testNoFinePayable = { 
  items: [{ supplier_id: "test", net_weight: 7.6 }] 
};
console.log("No fine_payable:", formatAmount(testNoFinePayable, 'jewellery_entry'));

// Test with multiple items
const testMultipleItems = {
  items: [
    { fine_payable: 3.5 },
    { fine_payable: 2.1 },
    { fine_payable: 1.4 }
  ]
};
console.log("Multiple items:", formatAmount(testMultipleItems, 'jewellery_entry'));