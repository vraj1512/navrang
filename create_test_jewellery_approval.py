#!/usr/bin/env python3
"""
Create a test jewellery entry approval to debug the 0g issue
"""

import requests
import json

BASE_URL = "http://localhost:8001/api"

def create_test_jewellery_approval():
    session = requests.Session()
    
    # Login as admin to create supplier
    login_payload = {
        "username": "vrajanandpara",
        "password": "9429159819",
        "remember_me": False
    }
    
    response = session.post(f"{BASE_URL}/auth/login", json=login_payload)
    admin_token = response.json()["access_token"]
    session.headers.update({"Authorization": f"Bearer {admin_token}"})
    
    # Create test supplier
    supplier_data = {
        "name": "Weight Test Supplier",
        "contact": "+91-1234567890"
    }
    
    response = session.post(f"{BASE_URL}/suppliers", json=supplier_data)
    supplier = response.json()
    supplier_id = supplier['id']
    print(f"Created supplier: {supplier_id}")
    
    # Login as staff to create jewellery entry
    staff_login = {
        "username": "aakashm",
        "password": "9328888215",
        "remember_me": False
    }
    
    response = session.post(f"{BASE_URL}/auth/login", json=staff_login)
    staff_token = response.json()["access_token"]
    session.headers.update({"Authorization": f"Bearer {staff_token}"})
    
    # Create jewellery entry with specific weight data
    entry_data = {
        "items": [
            {
                "supplier_id": supplier_id,
                "supplier_name": "Weight Test Supplier",
                "purity": 22.0,
                "gross_weight": 8.2,
                "net_weight": 7.6,  # This should show in notifications
                "wastage_percent": 7.3,
                "fine_payable": 6.95,  # This should show as "6.95g fine"
                "extra_charges": 150.0,
                "jewellery_image": "https://images.nj.zexus.co/test_jewellery.jpg"
            }
        ],
        "voucher_image": "https://images.nj.zexus.co/test_voucher.jpg",
        "notes": "Weight test entry - should show 6.95g fine in notifications",
        "status": "pending"
    }
    
    print("Creating jewellery entry with data:")
    print(json.dumps(entry_data, indent=2))
    
    response = session.post(f"{BASE_URL}/jewellery-entries", json=entry_data)
    
    if response.status_code == 200:
        result = response.json()
        if "approval_id" in result:
            approval_id = result["approval_id"]
            print(f"✅ Created approval: {approval_id}")
            
            # Switch back to admin to check the approval data
            session.headers.update({"Authorization": f"Bearer {admin_token}"})
            
            # Get the specific approval
            approvals_response = session.get(f"{BASE_URL}/approvals")
            approvals = approvals_response.json()
            
            # Find our approval
            for approval in approvals:
                if approval.get("id") == approval_id:
                    print("\n📊 Approval data structure:")
                    print(json.dumps(approval, indent=2))
                    
                    # Check the items data
                    data = approval.get("data", {})
                    items = data.get("items", [])
                    
                    if items:
                        item = items[0]
                        net_weight = item.get("net_weight")
                        fine_payable = item.get("fine_payable")
                        
                        print(f"\n🔍 Item data:")
                        print(f"   Net Weight: {net_weight}")
                        print(f"   Fine Payable: {fine_payable}")
                        
                        if net_weight is not None and fine_payable is not None:
                            print(f"✅ Data is correct - should display: {fine_payable}g fine")
                        else:
                            print(f"❌ Data is null - this causes 0g display issue")
                    else:
                        print("❌ No items array found")
                    
                    break
            
            return approval_id
        else:
            print("❌ Entry created directly instead of approval")
            return None
    else:
        print(f"❌ Failed to create entry: {response.status_code} - {response.text}")
        return None

if __name__ == "__main__":
    create_test_jewellery_approval()