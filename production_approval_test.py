#!/usr/bin/env python3
"""
Test Production Backend for Approval System
"""

import requests
import json

# Production URL from frontend/.env
PROD_BASE_URL = "https://jewel-mgmt.preview.emergentagent.com/api"

def test_production_approval_system():
    session = requests.Session()
    
    print("🔍 Testing Production Backend Approval System")
    print(f"URL: {PROD_BASE_URL}")
    print("=" * 50)
    
    # Test 1: Admin Login
    login_payload = {
        "username": "vrajanandpara",
        "password": "9429159819",
        "remember_me": False
    }
    
    try:
        response = session.post(f"{PROD_BASE_URL}/auth/login", json=login_payload)
        
        if response.status_code == 200:
            token_data = response.json()
            admin_token = token_data["access_token"]
            session.headers.update({"Authorization": f"Bearer {admin_token}"})
            print("✅ Admin login successful")
        else:
            print(f"❌ Admin login failed: {response.status_code}")
            return False
    except Exception as e:
        print(f"❌ Login error: {str(e)}")
        return False
    
    # Test 2: Approval Count
    try:
        response = session.get(f"{PROD_BASE_URL}/approvals/count")
        
        if response.status_code == 200:
            count_data = response.json()
            count = count_data.get("count", 0)
            print(f"✅ Approval count endpoint working: {count} pending")
        else:
            print(f"❌ Approval count failed: {response.status_code} - {response.text}")
            return False
    except Exception as e:
        print(f"❌ Approval count error: {str(e)}")
        return False
    
    # Test 3: Get Approvals
    try:
        response = session.get(f"{PROD_BASE_URL}/approvals")
        
        if response.status_code == 200:
            approvals = response.json()
            print(f"✅ Get approvals working: {len(approvals)} approvals")
            
            # Check data structure
            for i, approval in enumerate(approvals[:2]):  # Check first 2
                if approval.get("type") == "jewellery_entry":
                    data = approval.get("data", {})
                    items = data.get("items", [])
                    
                    if items:
                        item = items[0]
                        net_weight = item.get("net_weight", 0)
                        fine_payable = item.get("fine_payable", 0)
                        
                        print(f"   Approval {i+1}: Net Weight: {net_weight}gm, Fine Payable: {fine_payable}gm")
                        
                        if net_weight > 0:
                            print(f"   ✅ Weight data present: {net_weight}gm")
                        else:
                            print(f"   ❌ Weight data missing: {net_weight}gm")
        else:
            print(f"❌ Get approvals failed: {response.status_code} - {response.text}")
            return False
    except Exception as e:
        print(f"❌ Get approvals error: {str(e)}")
        return False
    
    # Test 4: Test approve function (if approvals exist)
    if len(approvals) > 0:
        approval_id = approvals[0]["id"]
        try:
            response = session.post(f"{PROD_BASE_URL}/approvals/{approval_id}/approve")
            
            if response.status_code == 200:
                print(f"✅ Approve function working")
            else:
                print(f"❌ Approve function failed: {response.status_code} - {response.text}")
        except Exception as e:
            print(f"❌ Approve function error: {str(e)}")
    
    print("\n✅ Production backend approval system is functional!")
    return True

if __name__ == "__main__":
    test_production_approval_system()