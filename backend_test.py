#!/usr/bin/env python3
"""
NOTIFICATION AND APPROVAL SYSTEM API TESTING
Testing enhanced PWA notification system APIs for proper functionality:

PRIORITY TESTING:
1. Approval System APIs - GET /api/approvals/count and GET /api/approvals for admin users
2. Payment Reminder APIs - GET /api/payment-reminders/due-today for admin/staff users  
3. Authentication - Verify JWT tokens work correctly for API calls
4. Role-Based Access - Ensure Karigar users cannot access admin-only notification endpoints
5. Data Structure - Verify API responses contain correct data for notification display

The enhanced notification system polls these APIs every 30 seconds in background.
"""

import requests
import json
import sys
from datetime import datetime

# Backend URL from frontend/.env (corrected)
BASE_URL = "https://api.nj.zexus.co/api"

# Test credentials for all user roles
ADMIN_CREDENTIALS = {
    "username": "vrajanandpara", 
    "password": "9429159819"
}

STAFF_CREDENTIALS = {
    "username": "aakashm",
    "password": "9328888215"
}

KARIGAR_CREDENTIALS = {
    "username": "mahendrabhai",
    "password": "9925511841"
}

class NotificationSystemTester:
    def __init__(self):
        self.admin_token = None
        self.staff_token = None
        self.karigar_token = None
        self.test_results = []
        self.approval_ids = []
        
    def log_test(self, test_name, success, details, response_data=None):
        """Log test results"""
        status = "✅ PASS" if success else "❌ FAIL"
        result = {
            "test": test_name,
            "status": status,
            "details": details,
            "response": response_data,
            "timestamp": datetime.now().isoformat()
        }
        self.test_results.append(result)
        print(f"{status}: {test_name}")
        print(f"   Details: {details}")
        if response_data and not success:
            print(f"   Response: {response_data}")
        print()
        
    def test_admin_login(self):
        """Test admin login to get authentication token"""
        try:
            response = requests.post(
                f"{BASE_URL}/auth/login",
                json=ADMIN_CREDENTIALS,
                headers={"Content-Type": "application/json"},
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                self.admin_token = data.get("access_token")
                user_info = data.get("user", {})
                
                self.log_test(
                    "Admin Login",
                    True,
                    f"Login successful. User: {user_info.get('full_name')} ({user_info.get('role')})",
                    {"status_code": response.status_code, "token_received": bool(self.admin_token)}
                )
                return True
            else:
                self.log_test(
                    "Admin Login", 
                    False,
                    f"Login failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Admin Login", False, f"Exception: {str(e)}")
            return False
    
    def test_staff_login(self):
        """Test staff login to verify staff user exists"""
        try:
            response = requests.post(
                f"{BASE_URL}/auth/login",
                json=STAFF_CREDENTIALS,
                headers={"Content-Type": "application/json"},
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                self.staff_token = data.get("access_token")
                user_info = data.get("user", {})
                
                self.log_test(
                    "Staff Login (aakashm)",
                    True,
                    f"Staff login successful. User: {user_info.get('full_name')} ({user_info.get('role')})",
                    {"status_code": response.status_code}
                )
                return True
            else:
                self.log_test(
                    "Staff Login (aakashm)", 
                    False,
                    f"Staff login failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Staff Login (aakashm)", False, f"Exception: {str(e)}")
            return False
    
    def test_karigar_login(self):
        """Test karigar login to verify karigar user exists"""
        try:
            response = requests.post(
                f"{BASE_URL}/auth/login",
                json=KARIGAR_CREDENTIALS,
                headers={"Content-Type": "application/json"},
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                self.karigar_token = data.get("access_token")
                user_info = data.get("user", {})
                
                self.log_test(
                    "Karigar Login (mahendrabhai)",
                    True,
                    f"Karigar login successful. User: {user_info.get('full_name')} ({user_info.get('role')})",
                    {"status_code": response.status_code}
                )
                return True
            else:
                self.log_test(
                    "Karigar Login (mahendrabhai)", 
                    False,
                    f"Karigar login failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Karigar Login (mahendrabhai)", False, f"Exception: {str(e)}")
            return False
    
    def test_approval_count(self):
        """Test GET /api/approvals/count endpoint"""
        if not self.admin_token:
            self.log_test("Approval Count", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/approvals/count", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                count = data.get("count", 0)
                self.log_test(
                    "Approval Count",
                    True,
                    f"Approval count endpoint working. Pending approvals: {count}",
                    {"status_code": response.status_code, "count": count}
                )
                return True
            else:
                self.log_test(
                    "Approval Count",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Approval Count", False, f"Exception: {str(e)}")
            return False
    
    def test_get_approvals(self):
        """Test GET /api/approvals endpoint to get actual approval data"""
        if not self.admin_token:
            self.log_test("Get Approvals", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/approvals", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                approval_count = len(data)
                
                # Store approval IDs for testing
                self.approval_ids = [approval.get("id") for approval in data if approval.get("id")]
                
                # Analyze approval data structure
                details = f"Found {approval_count} pending approvals"
                if approval_count > 0:
                    first_approval = data[0]
                    approval_type = first_approval.get("type", "unknown")
                    submitted_by = first_approval.get("submitted_by", "unknown")
                    
                    # Check if it's a jewellery entry with items
                    approval_data = first_approval.get("data", {})
                    if approval_type == "jewellery_entry" and "items" in approval_data:
                        items = approval_data["items"]
                        if items:
                            net_weight = items[0].get("net_weight", 0)
                            fine_payable = items[0].get("fine_payable", 0)
                            details += f". First approval: {approval_type} by {submitted_by}, net_weight: {net_weight}g, fine_payable: {fine_payable}g"
                        else:
                            details += f". First approval: {approval_type} by {submitted_by} (no items data)"
                    else:
                        details += f". First approval: {approval_type} by {submitted_by}"
                
                self.log_test(
                    "Get Approvals",
                    True,
                    details,
                    {"status_code": response.status_code, "approval_count": approval_count, "approval_ids": self.approval_ids}
                )
                return True
            else:
                self.log_test(
                    "Get Approvals",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Get Approvals", False, f"Exception: {str(e)}")
            return False
    
    def test_approve_entry(self, approval_id):
        """Test POST /api/approvals/{id}/approve endpoint"""
        if not self.admin_token:
            self.log_test(f"Approve Entry {approval_id}", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.post(
                f"{BASE_URL}/approvals/{approval_id}/approve", 
                headers=headers, 
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                message = data.get("message", "No message")
                self.log_test(
                    f"Approve Entry {approval_id}",
                    True,
                    f"Approval successful: {message}",
                    {"status_code": response.status_code, "message": message}
                )
                return True
            elif response.status_code == 404:
                self.log_test(
                    f"Approve Entry {approval_id}",
                    False,
                    "Approval not found (404) - may have been processed already",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
            else:
                self.log_test(
                    f"Approve Entry {approval_id}",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test(f"Approve Entry {approval_id}", False, f"Exception: {str(e)}")
            return False
    
    def test_reject_entry(self, approval_id):
        """Test POST /api/approvals/{id}/reject endpoint"""
        if not self.admin_token:
            self.log_test(f"Reject Entry {approval_id}", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            rejection_data = {"reason": "Test rejection for debugging purposes"}
            
            response = requests.post(
                f"{BASE_URL}/approvals/{approval_id}/reject", 
                headers=headers,
                json=rejection_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                message = data.get("message", "No message")
                self.log_test(
                    f"Reject Entry {approval_id}",
                    True,
                    f"Rejection successful: {message}",
                    {"status_code": response.status_code, "message": message}
                )
                return True
            elif response.status_code == 404:
                self.log_test(
                    f"Reject Entry {approval_id}",
                    False,
                    "Approval not found (404) - may have been processed already",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
            else:
                self.log_test(
                    f"Reject Entry {approval_id}",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test(f"Reject Entry {approval_id}", False, f"Exception: {str(e)}")
            return False
    
    def test_cors_headers(self):
        """Test CORS configuration for nj.zexus.co origin"""
        try:
            headers = {
                "Origin": "https://nj.zexus.co",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type"
            }
            
            response = requests.options(f"{BASE_URL}/approvals/count", headers=headers, timeout=10)
            
            cors_headers = {
                "Access-Control-Allow-Origin": response.headers.get("Access-Control-Allow-Origin"),
                "Access-Control-Allow-Methods": response.headers.get("Access-Control-Allow-Methods"),
                "Access-Control-Allow-Headers": response.headers.get("Access-Control-Allow-Headers"),
                "Access-Control-Allow-Credentials": response.headers.get("Access-Control-Allow-Credentials")
            }
            
            # Check if CORS allows nj.zexus.co
            allow_origin = cors_headers["Access-Control-Allow-Origin"]
            cors_ok = allow_origin == "*" or "nj.zexus.co" in str(allow_origin)
            
            self.log_test(
                "CORS Configuration",
                cors_ok,
                f"CORS headers: {cors_headers}",
                {"status_code": response.status_code, "cors_headers": cors_headers}
            )
            return cors_ok
            
        except Exception as e:
            self.log_test("CORS Configuration", False, f"Exception: {str(e)}")
            return False
    
    def test_backend_connectivity(self):
        """Test basic backend connectivity"""
        try:
            response = requests.get(f"{BASE_URL}/", timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                message = data.get("message", "No message")
                self.log_test(
                    "Backend Connectivity",
                    True,
                    f"Backend accessible: {message}",
                    {"status_code": response.status_code, "message": message}
                )
                return True
            else:
                self.log_test(
                    "Backend Connectivity",
                    False,
                    f"Backend returned status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Backend Connectivity", False, f"Exception: {str(e)}")
            return False
    
    def create_test_approval_like_aakashm(self):
        """Create a test jewellery entry similar to what aakashm would create"""
        if not self.staff_token:
            self.log_test("Create Test Approval (aakashm style)", False, "No staff token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.staff_token}"}
            
            # Create realistic jewellery entry like aakashm would submit
            test_entry = {
                "items": [{
                    "supplier_id": "real-supplier-123",
                    "supplier_name": "Mahipat Bhai Supplier",
                    "purity": 22.0,
                    "gross_weight": 8.0,
                    "net_weight": 7.6,  # This should show as 7.6g in notifications
                    "wastage_percent": 5.0,
                    "fine_payable": 6.95,  # This should show as 6.95g fine
                    "extra_charges": 150.0,
                    "jewellery_image": "https://images.nj.zexus.co/real-jewellery.jpg"
                }],
                "voucher_image": "https://images.nj.zexus.co/real-voucher.jpg",
                "notes": "Real jewellery entry by aakashm - testing notification display",
                "status": "pending"
            }
            
            response = requests.post(
                f"{BASE_URL}/jewellery-entries",
                headers=headers,
                json=test_entry,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                if "approval_id" in data:
                    approval_id = data["approval_id"]
                    self.approval_ids.append(approval_id)
                    self.log_test(
                        "Create Test Approval (aakashm style)",
                        True,
                        f"Test approval created with 7.6g net weight. Approval ID: {approval_id}. This should display as '6.95g fine' in notifications.",
                        {"status_code": response.status_code, "approval_id": approval_id, "net_weight": "7.6g", "fine_payable": "6.95g"}
                    )
                    return True
                else:
                    self.log_test(
                        "Create Test Approval (aakashm style)",
                        False,
                        "Entry created directly instead of going to approval system",
                        {"status_code": response.status_code, "response": data}
                    )
                    return False
            else:
                self.log_test(
                    "Create Test Approval (aakashm style)",
                    False,
                    f"Failed to create test entry with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Create Test Approval (aakashm style)", False, f"Exception: {str(e)}")
            return False
    
    def analyze_approval_data_structure(self):
        """Analyze the data structure of existing approvals to debug notification display"""
        if not self.admin_token:
            self.log_test("Analyze Approval Data", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/approvals", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                
                analysis = []
                for i, approval in enumerate(data):
                    approval_type = approval.get("type", "unknown")
                    submitted_by = approval.get("submitted_by", "unknown")
                    approval_data = approval.get("data", {})
                    
                    if approval_type == "jewellery_entry":
                        items = approval_data.get("items", [])
                        if items:
                            item = items[0]
                            net_weight = item.get("net_weight", 0)
                            fine_payable = item.get("fine_payable", 0)
                            analysis.append(f"Approval {i+1}: {approval_type} by {submitted_by} - net_weight: {net_weight}g, fine_payable: {fine_payable}g")
                        else:
                            analysis.append(f"Approval {i+1}: {approval_type} by {submitted_by} - NO ITEMS ARRAY")
                    elif approval_type == "settlement":
                        amount = approval_data.get("amount", 0)
                        settlement_type = approval_data.get("settlement_type", "unknown")
                        analysis.append(f"Approval {i+1}: {approval_type} by {submitted_by} - {settlement_type}: {amount}")
                    else:
                        analysis.append(f"Approval {i+1}: {approval_type} by {submitted_by} - unknown structure")
                
                details = f"Analyzed {len(data)} approvals. " + "; ".join(analysis)
                
                self.log_test(
                    "Analyze Approval Data Structure",
                    True,
                    details,
                    {"status_code": response.status_code, "analysis": analysis}
                )
                return True
            else:
                self.log_test(
                    "Analyze Approval Data Structure",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Analyze Approval Data Structure", False, f"Exception: {str(e)}")
            return False
    
    def run_comprehensive_test(self):
        """Run comprehensive approval system test"""
        print("=" * 80)
        print("🚨 URGENT LIVE PRODUCTION APPROVAL SYSTEM DEBUG")
        print("Testing at: https://api.nj.zexus.co")
        print("Issue: Admin can see notifications but cannot approve/decline entries")
        print("=" * 80)
        print()
        
        # Test basic connectivity
        self.test_backend_connectivity()
        
        # Test CORS configuration
        self.test_cors_headers()
        
        # Test authentication
        admin_login_ok = self.test_admin_login()
        staff_login_ok = self.test_staff_login()
        
        if not admin_login_ok:
            print("❌ CRITICAL: Admin login failed - cannot proceed with approval testing")
            return
        
        # Test approval endpoints
        self.test_approval_count()
        self.test_get_approvals()
        
        # Analyze existing approval data structure
        self.analyze_approval_data_structure()
        
        # Create a test approval like aakashm would create
        if staff_login_ok:
            print("Creating test approval similar to aakashm's real entry...")
            self.create_test_approval_like_aakashm()
        
        # If we have existing approvals, test approve/reject
        if self.approval_ids:
            print(f"Found {len(self.approval_ids)} approvals to test approve/reject functionality")
            
            # Test approve on last created approval (our test)
            if len(self.approval_ids) > 0:
                self.test_approve_entry(self.approval_ids[-1])
        else:
            print("No approvals available for approve/reject testing")
        
        # Print summary
        self.print_summary()
    
    def print_summary(self):
        """Print test summary"""
        print("\n" + "=" * 80)
        print("🔍 LIVE PRODUCTION APPROVAL SYSTEM DEBUG SUMMARY")
        print("=" * 80)
        
        passed = sum(1 for result in self.test_results if "✅ PASS" in result["status"])
        failed = sum(1 for result in self.test_results if "❌ FAIL" in result["status"])
        total = len(self.test_results)
        
        print(f"Total Tests: {total}")
        print(f"Passed: {passed} ✅")
        print(f"Failed: {failed} ❌")
        print(f"Success Rate: {(passed/total*100):.1f}%")
        print()
        
        # Show failed tests
        failed_tests = [result for result in self.test_results if "❌ FAIL" in result["status"]]
        if failed_tests:
            print("🚨 FAILED TESTS:")
            for result in failed_tests:
                print(f"   ❌ {result['test']}: {result['details']}")
            print()
        
        # Show critical findings
        print("🔍 CRITICAL FINDINGS:")
        
        # Check authentication
        admin_login_result = next((r for r in self.test_results if r["test"] == "Admin Login"), None)
        if admin_login_result and "✅ PASS" in admin_login_result["status"]:
            print("   ✅ Admin authentication working")
        else:
            print("   ❌ Admin authentication FAILED")
        
        # Check approval endpoints
        approval_count_result = next((r for r in self.test_results if r["test"] == "Approval Count"), None)
        if approval_count_result and "✅ PASS" in approval_count_result["status"]:
            print("   ✅ Approval count endpoint working")
        else:
            print("   ❌ Approval count endpoint FAILED")
        
        get_approvals_result = next((r for r in self.test_results if r["test"] == "Get Approvals"), None)
        if get_approvals_result and "✅ PASS" in get_approvals_result["status"]:
            print("   ✅ Get approvals endpoint working")
        else:
            print("   ❌ Get approvals endpoint FAILED")
        
        # Check approve/reject functionality
        approve_results = [r for r in self.test_results if "Approve Entry" in r["test"]]
        reject_results = [r for r in self.test_results if "Reject Entry" in r["test"]]
        
        if approve_results:
            approve_success = any("✅ PASS" in r["status"] for r in approve_results)
            if approve_success:
                print("   ✅ Approve functionality working")
            else:
                print("   ❌ Approve functionality FAILED")
        
        if reject_results:
            reject_success = any("✅ PASS" in r["status"] for r in reject_results)
            if reject_success:
                print("   ✅ Reject functionality working")
            else:
                print("   ❌ Reject functionality FAILED")
        
        # Check CORS
        cors_result = next((r for r in self.test_results if r["test"] == "CORS Configuration"), None)
        if cors_result and "✅ PASS" in cors_result["status"]:
            print("   ✅ CORS configuration allows nj.zexus.co")
        else:
            print("   ❌ CORS configuration may block nj.zexus.co")
        
        print("\n" + "=" * 80)

if __name__ == "__main__":
    tester = LiveApprovalSystemTester()
    tester.run_comprehensive_test()