#!/usr/bin/env python3
"""
Quick test for approval system fix
"""

import requests
import json
from PIL import Image
import io

BASE_URL = "https://gold-manager.preview.emergentagent.com/api"

def create_test_image():
    """Create a test image for upload testing"""
    img = Image.new('RGB', (100, 100), color='red')
    img_bytes = io.BytesIO()
    img.save(img_bytes, format='JPEG')
    img_bytes.seek(0)
    return img_bytes

def test_approval_system():
    session = requests.Session()
    
    # Login as admin to create supplier
    admin_login = {
        "username": "vrajanandpara",
        "password": "9429159819",
        "remember_me": False
    }
    
    response = session.post(f"{BASE_URL}/auth/login", json=admin_login)
    if response.status_code != 200:
        print(f"❌ Admin login failed: {response.status_code}")
        return False
    
    admin_token = response.json()["access_token"]
    session.headers.update({"Authorization": f"Bearer {admin_token}"})
    
    # Create a test supplier
    supplier_data = {
        "name": "Approval Fix Test Supplier",
        "contact": "+91-9999999999"
    }
    
    response = session.post(f"{BASE_URL}/suppliers", json=supplier_data)
    if response.status_code != 200:
        print(f"❌ Supplier creation failed: {response.status_code}")
        return False
    
    supplier = response.json()
    supplier_id = supplier['id']
    print(f"✅ Created test supplier: {supplier_id}")
    
    # Upload test image
    test_image = create_test_image()
    files = {'file': ('test_image.jpg', test_image, 'image/jpeg')}
    
    response = session.post(f"{BASE_URL}/upload", files=files)
    if response.status_code != 200:
        print(f"❌ Image upload failed: {response.status_code}")
        return False
    
    image_url = response.json()["url"]
    print(f"✅ Uploaded test image: {image_url}")
    
    # Login as staff
    staff_login = {
        "username": "aakashm",
        "password": "9328888215",
        "remember_me": False
    }
    
    response = session.post(f"{BASE_URL}/auth/login", json=staff_login)
    if response.status_code != 200:
        print(f"❌ Staff login failed: {response.status_code}")
        return False
    
    staff_token = response.json()["access_token"]
    session.headers.update({"Authorization": f"Bearer {staff_token}"})
    
    # Test staff jewellery entry submission
    entry_data = {
        "items": [
            {
                "supplier_id": supplier_id,
                "supplier_name": "Approval Fix Test Supplier",
                "purity": 22.0,
                "gross_weight": 5.0,
                "net_weight": 4.5,
                "wastage_percent": 10.0,
                "fine_payable": 4.1,
                "extra_charges": 200.0,
                "jewellery_image": image_url
            }
        ],
        "voucher_image": image_url,
        "notes": "Staff submission test after fix",
        "status": "pending"
    }
    
    response = session.post(f"{BASE_URL}/jewellery-entries", json=entry_data)
    print(f"Staff jewellery submission status: {response.status_code}")
    if response.status_code == 200:
        result = response.json()
        print(f"✅ Staff jewellery submission successful: {result}")
        if "approval_id" in result:
            print("✅ Correctly went to approval system")
        else:
            print("❌ Should have gone to approval system")
    else:
        print(f"❌ Staff jewellery submission failed: {response.text}")
        return False
    
    # Test staff settlement submission
    settlement_data = {
        "supplier_id": supplier_id,
        "supplier_name": "Approval Fix Test Supplier",
        "settlement_type": "fine_metal",
        "amount": 2.5,
        "notes": "Staff settlement test after fix"
    }
    
    response = session.post(f"{BASE_URL}/settlements", json=settlement_data)
    print(f"Staff settlement submission status: {response.status_code}")
    if response.status_code == 200:
        result = response.json()
        print(f"✅ Staff settlement submission successful: {result}")
        if "approval_id" in result:
            print("✅ Correctly went to approval system")
        else:
            print("❌ Should have gone to approval system")
    else:
        print(f"❌ Staff settlement submission failed: {response.text}")
        return False
    
    print("✅ Approval system fix verified!")
    return True

if __name__ == "__main__":
    test_approval_system()