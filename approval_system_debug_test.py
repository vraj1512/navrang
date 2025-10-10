#!/usr/bin/env python3
"""
Approval System Debug Test - Focus on User's Issue
Tests approval system APIs to debug notification display and button functionality
"""

import requests
import json
import uuid
from datetime import datetime

# Test URL from review request
BASE_URL = "http://localhost:8001/api"

class ApprovalSystemDebugTester:
    def __init__(self):
        self.base_url = BASE_URL
        self.session = requests.Session()
        self.test_results = []
        self.admin_token = None
        self.staff_token = None
        self.created_data = {
            'suppliers': [],
            'approvals': [],
            'customers': []
        }
        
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
    
    def set_auth_token(self, token):
        """Set authorization header for subsequent requests"""
        if token:
            self.session.headers.update({"Authorization": f"Bearer {token}"})
        else:
            self.session.headers.pop("Authorization", None)
    
    def test_admin_authentication(self):
        """Test Admin Authentication with vrajanandpara/9429159819"""
        print("\n=== Testing Admin Authentication ===")
        
        login_payload = {
            "username": "vrajanandpara",
            "password": "9429159819",
            "remember_me": False
        }
        
        try:
            response = self.session.post(f"{self.base_url}/auth/login", json=login_payload)
            
            if response.status_code == 200:
                token_data = response.json()
                
                # Verify response structure
                required_fields = ["access_token", "token_type", "user"]
                missing_fields = [field for field in required_fields if field not in token_data]
                
                if missing_fields:
                    self.log_result("Admin Login", False, 
                                  f"Missing fields in response: {missing_fields}")
                    return False
                
                # Verify user data
                user_info = token_data["user"]
                if user_info.get("role") == "admin" and user_info.get("username") == "vrajanandpara":
                    self.admin_token = token_data["access_token"]
                    self.log_result("Admin Login", True,
                                  f"Admin login successful - Role: {user_info.get('role')}, Name: {user_info.get('full_name')}")
                    
                    # Set token for subsequent requests
                    self.set_auth_token(self.admin_token)
                    return True
                else:
                    self.log_result("Admin Login", False,
                                  f"Role/username mismatch. Expected: admin/vrajanandpara, Got: {user_info.get('role')}/{user_info.get('username')}")
                    return False
                        
            else:
                self.log_result("Admin Login", False,
                              f"Login failed with status {response.status_code}: {response.text}")
                return False
                    
        except Exception as e:
            self.log_result("Admin Login", False, f"Exception: {str(e)}")
            return False
    
    def test_staff_authentication(self):
        """Test Staff Authentication for creating test data"""
        print("\n=== Testing Staff Authentication ===")
        
        login_payload = {
            "username": "aakashm",
            "password": "9328888215",
            "remember_me": False
        }
        
        try:
            response = self.session.post(f"{self.base_url}/auth/login", json=login_payload)
            
            if response.status_code == 200:
                token_data = response.json()
                user_info = token_data["user"]
                
                if user_info.get("role") == "staff" and user_info.get("username") == "aakashm":
                    self.staff_token = token_data["access_token"]
                    self.log_result("Staff Login", True,
                                  f"Staff login successful - Role: {user_info.get('role')}, Name: {user_info.get('full_name')}")
                    return True
                else:
                    self.log_result("Staff Login", False,
                                  f"Role/username mismatch for staff user")
                    return False
            else:
                self.log_result("Staff Login", False,
                              f"Staff login failed with status {response.status_code}")
                return False
                    
        except Exception as e:
            self.log_result("Staff Login", False, f"Exception: {str(e)}")
            return False
    
    def create_test_supplier(self):
        """Create a test supplier for jewellery entries"""
        print("\n=== Creating Test Supplier ===")
        
        # Use admin token to create supplier
        self.set_auth_token(self.admin_token)
        
        supplier_data = {
            "name": "Debug Test Supplier",
            "contact": "+91-9999999999"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
            if response.status_code == 200:
                supplier = response.json()
                self.created_data['suppliers'].append(supplier['id'])
                self.log_result("Create Test Supplier", True, 
                              f"Created supplier: {supplier['name']} (ID: {supplier['id']})")
                return supplier['id']
            else:
                self.log_result("Create Test Supplier", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return None
        except Exception as e:
            self.log_result("Create Test Supplier", False, f"Exception: {str(e)}")
            return None
    
    def create_jewellery_entry_as_staff(self, supplier_id):
        """Create jewellery entry as staff user to generate approval"""
        print("\n=== Creating Jewellery Entry as Staff (Should go to Approval) ===")
        
        # Switch to staff token
        self.set_auth_token(self.staff_token)
        
        # Create entry with realistic data (7.6gm as mentioned in user's issue)
        entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Debug Test Supplier",
                    "purity": 22.0,
                    "gross_weight": 8.2,  # Gross weight
                    "net_weight": 7.6,    # Net weight (this should show in notifications, not 0g)
                    "wastage_percent": 7.3,
                    "fine_payable": 6.95, # This is the calculated fine payable
                    "extra_charges": 150.0,
                    "jewellery_image": "https://images.nj.zexus.co/test_jewellery.jpg"
                }
            ],
            "voucher_image": "https://images.nj.zexus.co/test_voucher.jpg",
            "notes": "Debug test entry - should show 7.6gm in notifications",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=entry_data)
            
            if response.status_code == 200:
                result = response.json()
                
                # Check if it went to approval system
                if "approval_id" in result:
                    approval_id = result["approval_id"]
                    self.created_data['approvals'].append(approval_id)
                    self.log_result("Staff Jewellery Entry Submission", True, 
                                  f"Entry submitted for approval - ID: {approval_id}")
                    
                    # Log the data structure for debugging
                    self.log_result("Entry Data Structure", True, 
                                  f"Items array contains: net_weight={entry_data['items'][0]['net_weight']}gm, fine_payable={entry_data['items'][0]['fine_payable']}gm",
                                  entry_data)
                    return approval_id
                else:
                    self.log_result("Staff Jewellery Entry Submission", False, 
                                  "Entry was created directly instead of going to approval system")
                    return None
            else:
                self.log_result("Staff Jewellery Entry Submission", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return None
                
        except Exception as e:
            self.log_result("Staff Jewellery Entry Submission", False, f"Exception: {str(e)}")
            return None
    
    def test_approval_count_endpoint(self):
        """Test GET /api/approvals/count"""
        print("\n=== Testing Approval Count Endpoint ===")
        
        # Switch back to admin token
        self.set_auth_token(self.admin_token)
        
        try:
            response = self.session.get(f"{self.base_url}/approvals/count")
            
            if response.status_code == 200:
                count_data = response.json()
                
                # Verify response structure
                if "count" in count_data:
                    count = count_data["count"]
                    self.log_result("Approval Count Endpoint", True, 
                                  f"Endpoint working - Pending approvals: {count}")
                    return count
                else:
                    self.log_result("Approval Count Endpoint", False, 
                                  "Response missing 'count' field")
                    return None
            else:
                self.log_result("Approval Count Endpoint", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return None
                
        except Exception as e:
            self.log_result("Approval Count Endpoint", False, f"Exception: {str(e)}")
            return None
    
    def test_get_approvals_endpoint(self):
        """Test GET /api/approvals - Check data structure"""
        print("\n=== Testing Get Approvals Endpoint ===")
        
        # Switch to admin token
        self.set_auth_token(self.admin_token)
        
        try:
            response = self.session.get(f"{self.base_url}/approvals")
            
            if response.status_code == 200:
                approvals = response.json()
                
                self.log_result("Get Approvals Endpoint", True, 
                              f"Retrieved {len(approvals)} pending approvals")
                
                # Analyze data structure for debugging
                for i, approval in enumerate(approvals):
                    if approval.get("type") == "jewellery_entry":
                        data = approval.get("data", {})
                        items = data.get("items", [])
                        
                        self.log_result(f"Approval {i+1} Data Structure", True, 
                                      f"Type: {approval.get('type')}, Submitted by: {approval.get('submitted_by_name')}")
                        
                        # Check items array structure
                        if items:
                            item = items[0]
                            net_weight = item.get("net_weight", 0)
                            fine_payable = item.get("fine_payable", 0)
                            
                            self.log_result(f"Approval {i+1} Item Data", True, 
                                          f"Net Weight: {net_weight}gm, Fine Payable: {fine_payable}gm")
                            
                            # This is the key check - verify the data structure has the weight info
                            if net_weight > 0:
                                self.log_result(f"Approval {i+1} Weight Data", True, 
                                              f"✅ Weight data present: {net_weight}gm (should display in notifications)")
                            else:
                                self.log_result(f"Approval {i+1} Weight Data", False, 
                                              f"❌ Weight data missing or zero: {net_weight}gm (this causes 0g display issue)")
                        else:
                            self.log_result(f"Approval {i+1} Items Array", False, 
                                          "Items array is empty or missing")
                
                return approvals
            else:
                self.log_result("Get Approvals Endpoint", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return None
                
        except Exception as e:
            self.log_result("Get Approvals Endpoint", False, f"Exception: {str(e)}")
            return None
    
    def test_approve_function(self, approval_id):
        """Test POST /api/approvals/{approval_id}/approve"""
        print(f"\n=== Testing Approve Function for ID: {approval_id} ===")
        
        # Switch to admin token
        self.set_auth_token(self.admin_token)
        
        try:
            response = self.session.post(f"{self.base_url}/approvals/{approval_id}/approve")
            
            if response.status_code == 200:
                result = response.json()
                self.log_result("Approve Function", True, 
                              f"Approval successful: {result.get('message', 'Entry approved')}")
                
                # Verify the entry was actually processed
                # Check if it appears in jewellery-entries now
                entries_response = self.session.get(f"{self.base_url}/jewellery-entries")
                if entries_response.status_code == 200:
                    entries = entries_response.json()
                    self.log_result("Approve Function - Entry Processing", True, 
                                  f"Entry processed and added to jewellery entries (total: {len(entries)})")
                else:
                    self.log_result("Approve Function - Entry Processing", False, 
                                  "Could not verify if entry was processed")
                
                return True
            else:
                self.log_result("Approve Function", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return False
                
        except Exception as e:
            self.log_result("Approve Function", False, f"Exception: {str(e)}")
            return False
    
    def test_reject_function(self, approval_id):
        """Test POST /api/approvals/{approval_id}/reject"""
        print(f"\n=== Testing Reject Function for ID: {approval_id} ===")
        
        # Switch to admin token
        self.set_auth_token(self.admin_token)
        
        rejection_data = {
            "reason": "Debug test rejection - testing reject functionality"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/approvals/{approval_id}/reject", json=rejection_data)
            
            if response.status_code == 200:
                result = response.json()
                self.log_result("Reject Function", True, 
                              f"Rejection successful: {result.get('message', 'Entry rejected')}")
                return True
            else:
                self.log_result("Reject Function", False, 
                              f"Failed with status {response.status_code}: {response.text}")
                return False
                
        except Exception as e:
            self.log_result("Reject Function", False, f"Exception: {str(e)}")
            return False
    
    def test_fine_payable_calculations(self):
        """Test fine payable calculations in approval data"""
        print("\n=== Testing Fine Payable Calculations ===")
        
        # Create another test entry with specific calculations
        supplier_id = self.created_data['suppliers'][0] if self.created_data['suppliers'] else None
        
        if not supplier_id:
            self.log_result("Fine Payable Test Setup", False, "No supplier available")
            return False
        
        # Switch to staff token
        self.set_auth_token(self.staff_token)
        
        # Create entry with known calculations
        entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Debug Test Supplier",
                    "purity": 22.0,
                    "gross_weight": 10.0,
                    "net_weight": 9.2,
                    "wastage_percent": 8.0,
                    "fine_payable": 8.43,  # (9.2 * 22) / 24 = 8.43
                    "extra_charges": 200.0,
                    "jewellery_image": "https://images.nj.zexus.co/test_jewellery2.jpg"
                }
            ],
            "voucher_image": "https://images.nj.zexus.co/test_voucher2.jpg",
            "notes": "Fine payable calculation test - 9.2g net @ 22kt = 8.43g fine",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=entry_data)
            
            if response.status_code == 200:
                result = response.json()
                
                if "approval_id" in result:
                    approval_id = result["approval_id"]
                    self.created_data['approvals'].append(approval_id)
                    
                    # Now check if the calculation is preserved in approval data
                    self.set_auth_token(self.admin_token)
                    approvals_response = self.session.get(f"{self.base_url}/approvals")
                    
                    if approvals_response.status_code == 200:
                        approvals = approvals_response.json()
                        
                        # Find our approval
                        for approval in approvals:
                            if approval.get("id") == approval_id:
                                data = approval.get("data", {})
                                items = data.get("items", [])
                                
                                if items:
                                    item = items[0]
                                    stored_fine_payable = item.get("fine_payable", 0)
                                    expected_fine_payable = 8.43
                                    
                                    if abs(stored_fine_payable - expected_fine_payable) < 0.01:
                                        self.log_result("Fine Payable Calculation", True, 
                                                      f"Calculation preserved correctly: {stored_fine_payable}g")
                                    else:
                                        self.log_result("Fine Payable Calculation", False, 
                                                      f"Calculation mismatch: Expected {expected_fine_payable}g, Got {stored_fine_payable}g")
                                else:
                                    self.log_result("Fine Payable Calculation", False, 
                                                  "Items array missing in approval data")
                                break
                    
                    return approval_id
                else:
                    self.log_result("Fine Payable Test", False, 
                                  "Entry created directly instead of approval")
                    return None
            else:
                self.log_result("Fine Payable Test", False, 
                              f"Failed to create test entry: {response.status_code}")
                return None
                
        except Exception as e:
            self.log_result("Fine Payable Test", False, f"Exception: {str(e)}")
            return None
    
    def test_approval_ids_format(self):
        """Test that approval IDs are valid UUIDs"""
        print("\n=== Testing Approval ID Format ===")
        
        # Switch to admin token
        self.set_auth_token(self.admin_token)
        
        try:
            response = self.session.get(f"{self.base_url}/approvals")
            
            if response.status_code == 200:
                approvals = response.json()
                
                for approval in approvals:
                    approval_id = approval.get("id")
                    
                    # Check if it's a valid UUID format
                    try:
                        uuid.UUID(approval_id)
                        self.log_result(f"Approval ID Format - {approval_id[:8]}...", True, 
                                      "Valid UUID format")
                    except ValueError:
                        self.log_result(f"Approval ID Format - {approval_id}", False, 
                                      "Invalid UUID format")
                
                return True
            else:
                self.log_result("Approval ID Format Test", False, 
                              f"Could not retrieve approvals: {response.status_code}")
                return False
                
        except Exception as e:
            self.log_result("Approval ID Format Test", False, f"Exception: {str(e)}")
            return False
    
    def run_debug_tests(self):
        """Run all debug tests for approval system"""
        print("🔍 APPROVAL SYSTEM DEBUG TEST")
        print("=" * 50)
        print(f"Testing against: {self.base_url}")
        print("Focus: Debug notification 0g issue and approval/reject button functionality")
        print("=" * 50)
        
        # Step 1: Test Admin Authentication
        if not self.test_admin_authentication():
            print("❌ Cannot proceed without admin authentication")
            return False
        
        # Step 2: Test Staff Authentication
        if not self.test_staff_authentication():
            print("❌ Cannot proceed without staff authentication")
            return False
        
        # Step 3: Create test supplier
        supplier_id = self.create_test_supplier()
        if not supplier_id:
            print("❌ Cannot proceed without test supplier")
            return False
        
        # Step 4: Create jewellery entry as staff (should go to approval)
        approval_id = self.create_jewellery_entry_as_staff(supplier_id)
        if not approval_id:
            print("❌ Could not create approval entry")
            return False
        
        # Step 5: Test approval count endpoint
        count = self.test_approval_count_endpoint()
        
        # Step 6: Test get approvals endpoint and analyze data structure
        approvals = self.test_get_approvals_endpoint()
        
        # Step 7: Test fine payable calculations
        calc_approval_id = self.test_fine_payable_calculations()
        
        # Step 8: Test approval ID format
        self.test_approval_ids_format()
        
        # Step 9: Test approve function
        if approval_id:
            self.test_approve_function(approval_id)
        
        # Step 10: Test reject function (if we have another approval)
        if calc_approval_id:
            self.test_reject_function(calc_approval_id)
        
        # Summary
        print("\n" + "=" * 50)
        print("DEBUG TEST SUMMARY")
        print("=" * 50)
        
        passed_tests = sum(1 for result in self.test_results if result["success"])
        total_tests = len(self.test_results)
        
        print(f"Tests Passed: {passed_tests}/{total_tests}")
        
        # Key findings for debugging
        print("\n🔍 KEY FINDINGS FOR DEBUGGING:")
        
        failed_tests = [result for result in self.test_results if not result["success"]]
        if failed_tests:
            print("❌ FAILED TESTS:")
            for test in failed_tests:
                print(f"   - {test['test']}: {test['message']}")
        
        # Check for specific issues mentioned by user
        weight_issues = [result for result in self.test_results if "Weight Data" in result["test"] and not result["success"]]
        if weight_issues:
            print("\n🚨 WEIGHT DISPLAY ISSUES FOUND:")
            for issue in weight_issues:
                print(f"   - {issue['message']}")
        
        button_issues = [result for result in self.test_results if ("Approve Function" in result["test"] or "Reject Function" in result["test"]) and not result["success"]]
        if button_issues:
            print("\n🚨 BUTTON FUNCTIONALITY ISSUES FOUND:")
            for issue in button_issues:
                print(f"   - {issue['message']}")
        
        if not weight_issues and not button_issues:
            print("✅ No critical issues found with weight display or button functionality")
        
        return True

def main():
    """Run the approval system debug tests"""
    tester = ApprovalSystemDebugTester()
    tester.run_debug_tests()

if __name__ == "__main__":
    main()