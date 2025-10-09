#!/usr/bin/env python3
"""
Backend API Testing for Navratna Jewellers
Tests all backend functionality including CRUD operations and image uploads
"""

import requests
import json
import os
import tempfile
from PIL import Image
import io
import uuid
from datetime import datetime

# Production URLs from review request
BASE_URL = "https://gold-manager.preview.emergentagent.com/api"
FRONTEND_URL = "https://gold-manager.preview.emergentagent.com"

class NavratnaAPITester:
    def __init__(self):
        self.base_url = BASE_URL
        self.session = requests.Session()
        self.test_results = []
        self.created_suppliers = []
        self.created_entries = []
        self.created_settlements = []
        self.auth_tokens = {}  # Store tokens for different users
        self.current_user = None
        
    def log_result(self, test_name, success, message, details=None):
        """Log test results"""
        result = {
            "test": test_name,
            "success": success,
            "message": message,
            "details": details,
            "timestamp": datetime.now().isoformat()
        }
        self.test_results.append(result)
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status}: {test_name} - {message}")
        if details:
            print(f"   Details: {details}")
    
    def test_api_health(self):
        """Test if API is accessible"""
        try:
            response = self.session.get(f"{self.base_url}/")
            if response.status_code == 200:
                data = response.json()
                self.log_result("API Health Check", True, f"API is accessible: {data.get('message', 'OK')}")
                return True
            else:
                self.log_result("API Health Check", False, f"API returned status {response.status_code}")
                return False
        except Exception as e:
            self.log_result("API Health Check", False, f"Failed to connect to API: {str(e)}")
            return False
    
    def test_supplier_crud(self):
        """Test Supplier CRUD operations"""
        print("\n=== Testing Supplier Management APIs ===")
        
        # Test Create Supplier
        supplier_data = {
            "name": "Rajesh Kumar Jewellers",
            "contact": "+91-9876543210"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
            if response.status_code == 200:
                supplier = response.json()
                self.created_suppliers.append(supplier['id'])
                self.log_result("Create Supplier", True, f"Created supplier: {supplier['name']}", supplier['id'])
                supplier_id = supplier['id']
            else:
                self.log_result("Create Supplier", False, f"Failed with status {response.status_code}: {response.text}")
                return False
        except Exception as e:
            self.log_result("Create Supplier", False, f"Exception: {str(e)}")
            return False
        
        # Test Get All Suppliers
        try:
            response = self.session.get(f"{self.base_url}/suppliers")
            if response.status_code == 200:
                suppliers = response.json()
                self.log_result("Get All Suppliers", True, f"Retrieved {len(suppliers)} suppliers")
            else:
                self.log_result("Get All Suppliers", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get All Suppliers", False, f"Exception: {str(e)}")
        
        # Test Update Supplier
        update_data = {
            "name": "Rajesh Kumar Jewellers Updated",
            "contact": "+91-9876543211"
        }
        
        try:
            response = self.session.put(f"{self.base_url}/suppliers/{supplier_id}", json=update_data)
            if response.status_code == 200:
                updated_supplier = response.json()
                self.log_result("Update Supplier", True, f"Updated supplier name to: {updated_supplier['name']}")
            else:
                self.log_result("Update Supplier", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Update Supplier", False, f"Exception: {str(e)}")
        
        return True
    
    def create_test_image(self):
        """Create a test image for upload testing"""
        # Create a simple test image
        img = Image.new('RGB', (100, 100), color='red')
        img_bytes = io.BytesIO()
        img.save(img_bytes, format='JPEG')
        img_bytes.seek(0)
        return img_bytes
    
    def test_image_upload(self):
        """Test image upload functionality - CRITICAL TEST"""
        print("\n=== Testing Image Upload (CRITICAL) ===")
        
        try:
            # Create test image
            test_image = self.create_test_image()
            
            files = {
                'file': ('test_image.jpg', test_image, 'image/jpeg')
            }
            
            response = self.session.post(f"{self.base_url}/upload", files=files)
            
            if response.status_code == 200:
                data = response.json()
                filename = data.get('filename')
                url = data.get('url')
                
                # Critical check: Verify full R2 URL is returned
                if url and url.startswith('https://'):
                    if 'r2.dev' in url or 'nj.zexus.co' in url:
                        self.log_result("Image Upload - Full URL Check", True, 
                                      f"✅ CRITICAL: Full R2 URL returned: {url}")
                    else:
                        self.log_result("Image Upload - Full URL Check", False, 
                                      f"❌ CRITICAL: URL doesn't appear to be R2 URL: {url}")
                else:
                    self.log_result("Image Upload - Full URL Check", False, 
                                  f"❌ CRITICAL: No valid URL returned. Got: {url}")
                
                # Test if the URL is accessible
                try:
                    img_response = requests.get(url, timeout=10)
                    if img_response.status_code == 200:
                        self.log_result("Image Upload - URL Accessibility", True, 
                                      "Uploaded image is accessible via returned URL")
                    else:
                        self.log_result("Image Upload - URL Accessibility", False, 
                                      f"Uploaded image not accessible: {img_response.status_code}")
                except Exception as e:
                    self.log_result("Image Upload - URL Accessibility", False, 
                                  f"Failed to access uploaded image: {str(e)}")
                
                return url  # Return URL for use in jewellery entry test
            else:
                self.log_result("Image Upload", False, 
                              f"Upload failed with status {response.status_code}: {response.text}")
                return None
                
        except Exception as e:
            self.log_result("Image Upload", False, f"Exception during upload: {str(e)}")
            return None
    
    def test_jewellery_entry_crud(self):
        """Test Jewellery Entry APIs with image uploads"""
        print("\n=== Testing Jewellery Entry APIs ===")
        
        # First upload an image for voucher
        voucher_image_url = self.test_image_upload()
        if not voucher_image_url:
            self.log_result("Jewellery Entry Setup", False, "Failed to upload voucher image")
            return False
        
        # Upload another image for jewellery item
        jewellery_image_url = self.test_image_upload()
        
        # Use first supplier if available
        if not self.created_suppliers:
            self.log_result("Jewellery Entry Setup", False, "No suppliers available for testing")
            return False
        
        supplier_id = self.created_suppliers[0]
        
        # Create jewellery entry
        entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Rajesh Kumar Jewellers Updated",
                    "purity": 22.0,
                    "gross_weight": 10.5,
                    "net_weight": 9.8,
                    "wastage_percent": 8.0,
                    "fine_payable": 8.95,
                    "extra_charges": 500.0,
                    "jewellery_image": jewellery_image_url
                }
            ],
            "voucher_image": voucher_image_url,
            "notes": "Test jewellery entry with image uploads",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=entry_data)
            if response.status_code == 200:
                entry = response.json()
                self.created_entries.append(entry['id'])
                
                # Verify image URLs are stored correctly
                stored_voucher_url = entry.get('voucher_image')
                stored_jewellery_url = entry['items'][0].get('jewellery_image')
                
                if stored_voucher_url == voucher_image_url:
                    self.log_result("Jewellery Entry - Voucher Image Storage", True, 
                                  "✅ CRITICAL: Voucher image URL stored correctly")
                else:
                    self.log_result("Jewellery Entry - Voucher Image Storage", False, 
                                  f"❌ CRITICAL: Voucher URL mismatch. Expected: {voucher_image_url}, Got: {stored_voucher_url}")
                
                if stored_jewellery_url == jewellery_image_url:
                    self.log_result("Jewellery Entry - Item Image Storage", True, 
                                  "✅ CRITICAL: Jewellery image URL stored correctly")
                else:
                    self.log_result("Jewellery Entry - Item Image Storage", False, 
                                  f"❌ CRITICAL: Jewellery URL mismatch. Expected: {jewellery_image_url}, Got: {stored_jewellery_url}")
                
                self.log_result("Create Jewellery Entry", True, f"Created entry with ID: {entry['id']}")
                entry_id = entry['id']
            else:
                self.log_result("Create Jewellery Entry", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return False
        except Exception as e:
            self.log_result("Create Jewellery Entry", False, f"Exception: {str(e)}")
            return False
        
        # Test Get All Entries
        try:
            response = self.session.get(f"{self.base_url}/jewellery-entries")
            if response.status_code == 200:
                entries = response.json()
                self.log_result("Get All Jewellery Entries", True, f"Retrieved {len(entries)} entries")
            else:
                self.log_result("Get All Jewellery Entries", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get All Jewellery Entries", False, f"Exception: {str(e)}")
        
        # Test Get Single Entry
        try:
            response = self.session.get(f"{self.base_url}/jewellery-entries/{entry_id}")
            if response.status_code == 200:
                entry = response.json()
                self.log_result("Get Single Jewellery Entry", True, f"Retrieved entry: {entry['id']}")
            else:
                self.log_result("Get Single Jewellery Entry", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get Single Jewellery Entry", False, f"Exception: {str(e)}")
        
        return True
    
    def test_settlement_crud(self):
        """Test Settlement APIs"""
        print("\n=== Testing Settlement APIs ===")
        
        if not self.created_suppliers:
            self.log_result("Settlement Setup", False, "No suppliers available for testing")
            return False
        
        supplier_id = self.created_suppliers[0]
        
        # Test different settlement types
        settlement_types = [
            {
                "settlement_type": "fine_metal",
                "amount": 5.0,
                "notes": "Fine metal payment test"
            },
            {
                "settlement_type": "rate_cut", 
                "amount": 2.0,
                "rate_per_gram": 11200.0,
                "notes": "Rate cut settlement test"
            },
            {
                "settlement_type": "money",
                "amount": 10000.0,
                "notes": "Cash payment test"
            }
        ]
        
        for settlement_data in settlement_types:
            settlement_data.update({
                "supplier_id": supplier_id,
                "supplier_name": "Rajesh Kumar Jewellers Updated"
            })
            
            try:
                response = self.session.post(f"{self.base_url}/settlements", json=settlement_data)
                if response.status_code == 200:
                    settlement = response.json()
                    self.created_settlements.append(settlement['id'])
                    self.log_result(f"Create Settlement - {settlement_data['settlement_type']}", True, 
                                  f"Created {settlement_data['settlement_type']} settlement")
                else:
                    self.log_result(f"Create Settlement - {settlement_data['settlement_type']}", False, 
                                  f"Failed with status {response.status_code}: {response.text}")
            except Exception as e:
                self.log_result(f"Create Settlement - {settlement_data['settlement_type']}", False, 
                              f"Exception: {str(e)}")
        
        # Test Get All Settlements
        try:
            response = self.session.get(f"{self.base_url}/settlements")
            if response.status_code == 200:
                settlements = response.json()
                self.log_result("Get All Settlements", True, f"Retrieved {len(settlements)} settlements")
            else:
                self.log_result("Get All Settlements", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get All Settlements", False, f"Exception: {str(e)}")
        
        # Test Get Supplier Settlements
        try:
            response = self.session.get(f"{self.base_url}/settlements/supplier/{supplier_id}")
            if response.status_code == 200:
                settlements = response.json()
                self.log_result("Get Supplier Settlements", True, f"Retrieved {len(settlements)} settlements for supplier")
            else:
                self.log_result("Get Supplier Settlements", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get Supplier Settlements", False, f"Exception: {str(e)}")
        
        return True
    
    def test_ledger_apis(self):
        """Test Ledger APIs for balance calculations"""
        print("\n=== Testing Ledger APIs ===")
        
        # Test Get All Ledger
        try:
            response = self.session.get(f"{self.base_url}/ledger")
            if response.status_code == 200:
                ledger = response.json()
                self.log_result("Get Ledger Summary", True, f"Retrieved ledger for {len(ledger)} suppliers")
                
                # Verify balance calculations
                for entry in ledger:
                    if 'total_fine_pending' in entry and 'total_cash_pending' in entry:
                        self.log_result("Ledger Balance Calculation", True, 
                                      f"Supplier {entry['supplier_name']}: Fine={entry['total_fine_pending']}g, Cash=₹{entry['total_cash_pending']}")
                    else:
                        self.log_result("Ledger Balance Calculation", False, 
                                      f"Missing balance fields for supplier {entry.get('supplier_name', 'Unknown')}")
            else:
                self.log_result("Get Ledger Summary", False, f"Failed with status {response.status_code}")
        except Exception as e:
            self.log_result("Get Ledger Summary", False, f"Exception: {str(e)}")
        
        # Test Get Supplier Ledger Details
        if self.created_suppliers:
            supplier_id = self.created_suppliers[0]
            try:
                response = self.session.get(f"{self.base_url}/ledger/supplier/{supplier_id}")
                if response.status_code == 200:
                    ledger_detail = response.json()
                    self.log_result("Get Supplier Ledger Detail", True, 
                                  f"Retrieved detailed ledger with {len(ledger_detail.get('entries', []))} entries and {len(ledger_detail.get('settlements', []))} settlements")
                else:
                    self.log_result("Get Supplier Ledger Detail", False, f"Failed with status {response.status_code}")
            except Exception as e:
                self.log_result("Get Supplier Ledger Detail", False, f"Exception: {str(e)}")
        
        return True
    
    def cleanup_test_data(self):
        """Clean up test data (optional - for development testing)"""
        print("\n=== Cleaning up test data ===")
        
        # Note: In production, we might want to skip cleanup
        # Uncomment below if cleanup is needed
        
        # # Delete test settlements
        # for settlement_id in self.created_settlements:
        #     try:
        #         response = self.session.delete(f"{self.base_url}/settlements/{settlement_id}")
        #         if response.status_code == 200:
        #             print(f"Deleted settlement: {settlement_id}")
        #     except Exception as e:
        #         print(f"Failed to delete settlement {settlement_id}: {str(e)}")
        
        # # Delete test entries
        # for entry_id in self.created_entries:
        #     try:
        #         response = self.session.delete(f"{self.base_url}/jewellery-entries/{entry_id}")
        #         if response.status_code == 200:
        #             print(f"Deleted entry: {entry_id}")
        #     except Exception as e:
        #         print(f"Failed to delete entry {entry_id}: {str(e)}")
        
        # # Delete test suppliers
        # for supplier_id in self.created_suppliers:
        #     try:
        #         response = self.session.delete(f"{self.base_url}/suppliers/{supplier_id}")
        #         if response.status_code == 200:
        #             print(f"Deleted supplier: {supplier_id}")
        #     except Exception as e:
        #         print(f"Failed to delete supplier {supplier_id}: {str(e)}")
        
        print("Cleanup completed (test data preserved for production)")
    
    def run_all_tests(self):
        """Run all backend API tests"""
        print(f"🚀 Starting Navratna Jewellers Backend API Tests")
        print(f"🌐 Testing against: {self.base_url}")
        print(f"📱 Frontend URL: {FRONTEND_URL}")
        print("=" * 60)
        
        # Test API connectivity first
        if not self.test_api_health():
            print("❌ API is not accessible. Stopping tests.")
            return False
        
        # Run all test suites
        self.test_supplier_crud()
        self.test_jewellery_entry_crud()  # This includes critical image upload tests
        self.test_settlement_crud()
        self.test_ledger_apis()
        
        # Optional cleanup (disabled for production)
        # self.cleanup_test_data()
        
        # Print summary
        self.print_test_summary()
        
        return True
    
    def print_test_summary(self):
        """Print comprehensive test summary"""
        print("\n" + "=" * 60)
        print("🔍 BACKEND API TEST SUMMARY")
        print("=" * 60)
        
        total_tests = len(self.test_results)
        passed_tests = len([r for r in self.test_results if r['success']])
        failed_tests = total_tests - passed_tests
        
        print(f"📊 Total Tests: {total_tests}")
        print(f"✅ Passed: {passed_tests}")
        print(f"❌ Failed: {failed_tests}")
        print(f"📈 Success Rate: {(passed_tests/total_tests)*100:.1f}%")
        
        # Show critical failures first
        critical_failures = [r for r in self.test_results if not r['success'] and 'CRITICAL' in r['message']]
        if critical_failures:
            print(f"\n🚨 CRITICAL FAILURES ({len(critical_failures)}):")
            for result in critical_failures:
                print(f"   ❌ {result['test']}: {result['message']}")
        
        # Show other failures
        other_failures = [r for r in self.test_results if not r['success'] and 'CRITICAL' not in r['message']]
        if other_failures:
            print(f"\n⚠️  OTHER FAILURES ({len(other_failures)}):")
            for result in other_failures:
                print(f"   ❌ {result['test']}: {result['message']}")
        
        # Show successful tests (summary)
        if passed_tests > 0:
            print(f"\n✅ SUCCESSFUL TESTS ({passed_tests}):")
            success_categories = {}
            for result in [r for r in self.test_results if r['success']]:
                category = result['test'].split(' - ')[0] if ' - ' in result['test'] else result['test'].split()[0]
                success_categories[category] = success_categories.get(category, 0) + 1
            
            for category, count in success_categories.items():
                print(f"   ✅ {category}: {count} tests passed")
        
        print("=" * 60)

def main():
    """Main test execution"""
    tester = NavratnaAPITester()
    success = tester.run_all_tests()
    
    if success:
        print("🎉 Backend API testing completed!")
    else:
        print("💥 Backend API testing failed!")
    
    return success

if __name__ == "__main__":
    main()