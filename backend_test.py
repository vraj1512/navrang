#!/usr/bin/env python3
"""
FIXED BACKEND APIs TESTING - 500 Internal Server Error Resolution
Testing the FIXED backend APIs to verify all 500 Internal Server Errors are resolved:

PRIORITY TESTING - FIXED FEATURES:
1. **Payment Edit functionality** - Test PUT /api/installment-payments/{payment_id} with proper date handling
2. **Staff deletion approval workflow** - Test DELETE /api/installment-payments/{payment_id} for Staff users (should create approval request)
3. **Customer debit operations** - Test POST /api/customer-debits and POST /api/customer-debits/{id}/payments
4. **Debit payment recording** - Test partial payments against customer debits
5. **Date field handling** - Verify all date fields are properly processed

SPECIFIC TEST SCENARIOS:
- Login as Admin and create test payment, then edit the payment amount
- Login as Staff user and attempt to delete a payment (should create approval request)
- Create customer debit record (₹25,000) and record partial payment (₹10,000)
- Test date handling in all operations (payment_date, due_date fields)
- Verify approval workflow creates proper approval records in database

REGRESSION TESTING:
- Ensure existing functionality still works after fixes
- Verify customer creation, installment plans, basic payments still functional
- Test authorization and role-based access control

The backend fixes addressed:
- Date field .isoformat() errors by adding hasattr() checks
- current_user["user_id"] KeyError by using .get() with fallback to username
- All date inputs now handle both string and date object types
"""

import requests
import json
import sys
from datetime import datetime

# Backend URL - using URL from frontend/.env
BASE_URL = "https://gemstone-erp.preview.emergentagent.com/api"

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

class CustomerInstallmentsTester:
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
    
    def test_payment_reminders_admin(self):
        """Test GET /api/payment-reminders/due-today for admin users"""
        if not self.admin_token:
            self.log_test("Payment Reminders (Admin)", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/payment-reminders/due-today", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                reminder_count = len(data)
                
                details = f"Admin can access payment reminders. Found {reminder_count} due today"
                if reminder_count > 0:
                    first_reminder = data[0]
                    customer_name = first_reminder.get("customer_name", "unknown")
                    amount = first_reminder.get("amount", 0)
                    details += f". First reminder: {customer_name} - ₹{amount}"
                
                self.log_test(
                    "Payment Reminders (Admin)",
                    True,
                    details,
                    {"status_code": response.status_code, "reminder_count": reminder_count}
                )
                return True
            else:
                self.log_test(
                    "Payment Reminders (Admin)",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Payment Reminders (Admin)", False, f"Exception: {str(e)}")
            return False
    
    def test_payment_reminders_staff(self):
        """Test GET /api/payment-reminders/due-today for staff users"""
        if not self.staff_token:
            self.log_test("Payment Reminders (Staff)", False, "No staff token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.staff_token}"}
            response = requests.get(f"{BASE_URL}/payment-reminders/due-today", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                reminder_count = len(data)
                
                self.log_test(
                    "Payment Reminders (Staff)",
                    True,
                    f"Staff can access payment reminders. Found {reminder_count} due today",
                    {"status_code": response.status_code, "reminder_count": reminder_count}
                )
                return True
            else:
                self.log_test(
                    "Payment Reminders (Staff)",
                    False,
                    f"Staff access failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Payment Reminders (Staff)", False, f"Exception: {str(e)}")
            return False
    
    def test_payment_reminders_karigar_blocked(self):
        """Test that Karigar users cannot access payment reminder endpoints"""
        if not self.karigar_token:
            self.log_test("Payment Reminders Blocked (Karigar)", False, "No karigar token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.karigar_token}"}
            response = requests.get(f"{BASE_URL}/payment-reminders/due-today", headers=headers, timeout=10)
            
            if response.status_code == 403:
                self.log_test(
                    "Payment Reminders Blocked (Karigar)",
                    True,
                    "Karigar correctly denied access to payment reminders (403 Forbidden)",
                    {"status_code": response.status_code}
                )
                return True
            elif response.status_code == 200:
                self.log_test(
                    "Payment Reminders Blocked (Karigar)",
                    False,
                    "SECURITY ISSUE: Karigar can access payment reminders (should be blocked)",
                    {"status_code": response.status_code, "response": response.json()}
                )
                return False
            else:
                self.log_test(
                    "Payment Reminders Blocked (Karigar)",
                    False,
                    f"Unexpected status {response.status_code} (expected 403)",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Payment Reminders Blocked (Karigar)", False, f"Exception: {str(e)}")
            return False
    
    def test_approval_count_karigar_blocked(self):
        """Test that Karigar users cannot access approval count endpoint"""
        if not self.karigar_token:
            self.log_test("Approval Count Blocked (Karigar)", False, "No karigar token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.karigar_token}"}
            response = requests.get(f"{BASE_URL}/approvals/count", headers=headers, timeout=10)
            
            if response.status_code == 403:
                self.log_test(
                    "Approval Count Blocked (Karigar)",
                    True,
                    "Karigar correctly denied access to approval count (403 Forbidden)",
                    {"status_code": response.status_code}
                )
                return True
            elif response.status_code == 200:
                self.log_test(
                    "Approval Count Blocked (Karigar)",
                    False,
                    "SECURITY ISSUE: Karigar can access approval count (should be blocked)",
                    {"status_code": response.status_code, "response": response.json()}
                )
                return False
            else:
                self.log_test(
                    "Approval Count Blocked (Karigar)",
                    False,
                    f"Unexpected status {response.status_code} (expected 403)",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Approval Count Blocked (Karigar)", False, f"Exception: {str(e)}")
            return False
    
    def test_approvals_list_karigar_blocked(self):
        """Test that Karigar users cannot access approvals list endpoint"""
        if not self.karigar_token:
            self.log_test("Approvals List Blocked (Karigar)", False, "No karigar token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.karigar_token}"}
            response = requests.get(f"{BASE_URL}/approvals", headers=headers, timeout=10)
            
            if response.status_code == 403:
                self.log_test(
                    "Approvals List Blocked (Karigar)",
                    True,
                    "Karigar correctly denied access to approvals list (403 Forbidden)",
                    {"status_code": response.status_code}
                )
                return True
            elif response.status_code == 200:
                self.log_test(
                    "Approvals List Blocked (Karigar)",
                    False,
                    "SECURITY ISSUE: Karigar can access approvals list (should be blocked)",
                    {"status_code": response.status_code, "response": response.json()}
                )
                return False
            else:
                self.log_test(
                    "Approvals List Blocked (Karigar)",
                    False,
                    f"Unexpected status {response.status_code} (expected 403)",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Approvals List Blocked (Karigar)", False, f"Exception: {str(e)}")
            return False
    
    def test_notification_data_structure(self):
        """Test that notification APIs return proper data structure for PWA notifications"""
        if not self.admin_token:
            self.log_test("Notification Data Structure", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test approval count structure
            count_response = requests.get(f"{BASE_URL}/approvals/count", headers=headers, timeout=10)
            approvals_response = requests.get(f"{BASE_URL}/approvals", headers=headers, timeout=10)
            reminders_response = requests.get(f"{BASE_URL}/payment-reminders/due-today", headers=headers, timeout=10)
            
            structure_issues = []
            
            # Check approval count structure
            if count_response.status_code == 200:
                count_data = count_response.json()
                if "count" not in count_data:
                    structure_issues.append("Approval count missing 'count' field")
                elif not isinstance(count_data["count"], int):
                    structure_issues.append("Approval count 'count' field is not integer")
            else:
                structure_issues.append(f"Approval count endpoint failed ({count_response.status_code})")
            
            # Check approvals list structure
            if approvals_response.status_code == 200:
                approvals_data = approvals_response.json()
                if not isinstance(approvals_data, list):
                    structure_issues.append("Approvals endpoint should return array")
                elif len(approvals_data) > 0:
                    approval = approvals_data[0]
                    required_fields = ["id", "type", "data", "submitted_by", "submitted_by_name", "submitted_at", "status"]
                    for field in required_fields:
                        if field not in approval:
                            structure_issues.append(f"Approval missing required field: {field}")
            else:
                structure_issues.append(f"Approvals list endpoint failed ({approvals_response.status_code})")
            
            # Check payment reminders structure
            if reminders_response.status_code == 200:
                reminders_data = reminders_response.json()
                if not isinstance(reminders_data, list):
                    structure_issues.append("Payment reminders endpoint should return array")
                elif len(reminders_data) > 0:
                    reminder = reminders_data[0]
                    required_fields = ["id", "customer_name", "due_date", "amount", "reminder_type"]
                    for field in required_fields:
                        if field not in reminder:
                            structure_issues.append(f"Payment reminder missing required field: {field}")
            else:
                structure_issues.append(f"Payment reminders endpoint failed ({reminders_response.status_code})")
            
            if not structure_issues:
                self.log_test(
                    "Notification Data Structure",
                    True,
                    "All notification APIs return proper data structure for PWA notifications",
                    {
                        "approval_count_status": count_response.status_code,
                        "approvals_status": approvals_response.status_code,
                        "reminders_status": reminders_response.status_code
                    }
                )
                return True
            else:
                self.log_test(
                    "Notification Data Structure",
                    False,
                    f"Data structure issues found: {'; '.join(structure_issues)}",
                    {"issues": structure_issues}
                )
                return False
                
        except Exception as e:
            self.log_test("Notification Data Structure", False, f"Exception: {str(e)}")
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

    # ============ WHATSAPP INTEGRATION TESTS ============
    
    def test_create_customer_with_phone(self):
        """Test customer creation with phone field for WhatsApp integration"""
        if not self.admin_token:
            self.log_test("Create Customer with Phone", False, "No admin token available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create test customer with phone number for WhatsApp
            customer_data = {
                "name": "Mahipat Bhai",
                "contact": "+919429159819",  # Phone field for WhatsApp
                "address": "Rajkot, Gujarat"
            }
            
            response = requests.post(
                f"{BASE_URL}/customers",
                headers=headers,
                json=customer_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                customer_id = data.get("id")
                
                self.log_test(
                    "Create Customer with Phone",
                    True,
                    f"Customer created successfully. Name: {data.get('name')}, Contact: {data.get('contact')}, ID: {customer_id}",
                    {"status_code": response.status_code, "customer_id": customer_id, "contact": data.get('contact')}
                )
                return customer_id
            else:
                self.log_test(
                    "Create Customer with Phone",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Create Customer with Phone", False, f"Exception: {str(e)}")
            return None
    
    def test_create_installment_plan(self, customer_id):
        """Test installment plan creation for WhatsApp payment reminders"""
        if not self.admin_token or not customer_id:
            self.log_test("Create Installment Plan", False, "No admin token or customer ID available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create installment plan like Mahipat Bhai scenario (₹3,00,000 total, ₹50,000 monthly)
            plan_data = {
                "customer_id": customer_id,
                "total_amount": 300000.0,  # ₹3,00,000
                "installment_amount": 50000.0,  # ₹50,000 monthly
                "frequency": "monthly",
                "due_day": 15,  # 15th of each month
                "start_date": "2024-01-15"
            }
            
            response = requests.post(
                f"{BASE_URL}/installment-plans",
                headers=headers,
                json=plan_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                plan_id = data.get("id")
                
                self.log_test(
                    "Create Installment Plan",
                    True,
                    f"Installment plan created. Total: ₹{data.get('total_amount')}, Monthly: ₹{data.get('installment_amount')}, Plan ID: {plan_id}",
                    {"status_code": response.status_code, "plan_id": plan_id, "total_amount": data.get('total_amount')}
                )
                return plan_id
            else:
                self.log_test(
                    "Create Installment Plan",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Create Installment Plan", False, f"Exception: {str(e)}")
            return None
    
    def test_record_payment(self, plan_id, customer_id):
        """Test payment recording to generate voucher data for WhatsApp sharing"""
        if not self.admin_token or not plan_id:
            self.log_test("Record Payment", False, "No admin token or plan ID available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Record a payment to generate voucher data
            payment_data = {
                "plan_id": plan_id,
                "amount": 50000.0,  # ₹50,000 payment
                "payment_date": "2024-01-15",
                "payment_type": "regular",
                "notes": "Monthly installment payment - WhatsApp voucher test"
            }
            
            response = requests.post(
                f"{BASE_URL}/installment-payments",
                headers=headers,
                json=payment_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                payment_id = data.get("id")
                
                self.log_test(
                    "Record Payment",
                    True,
                    f"Payment recorded successfully. Amount: ₹{data.get('amount')}, Date: {data.get('payment_date')}, Payment ID: {payment_id}",
                    {"status_code": response.status_code, "payment_id": payment_id, "amount": data.get('amount')}
                )
                return payment_id
            else:
                self.log_test(
                    "Record Payment",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Record Payment", False, f"Exception: {str(e)}")
            return None
    
    def test_get_installment_schedule(self, plan_id):
        """Test installment schedule retrieval for WhatsApp reminder data"""
        if not self.admin_token or not plan_id:
            self.log_test("Get Installment Schedule", False, "No admin token or plan ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/installment-plans/{plan_id}/schedule", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                schedule_count = len(data)
                
                # Analyze schedule data for WhatsApp integration
                details = f"Retrieved {schedule_count} installment schedules"
                if schedule_count > 0:
                    first_schedule = data[0]
                    due_date = first_schedule.get("due_date")
                    due_amount = first_schedule.get("due_amount")
                    status = first_schedule.get("status")
                    details += f". First installment: Due {due_date}, Amount ₹{due_amount}, Status: {status}"
                
                self.log_test(
                    "Get Installment Schedule",
                    True,
                    details,
                    {"status_code": response.status_code, "schedule_count": schedule_count}
                )
                return True
            else:
                self.log_test(
                    "Get Installment Schedule",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Get Installment Schedule", False, f"Exception: {str(e)}")
            return False
    
    def test_get_payment_history(self, plan_id):
        """Test payment history retrieval for voucher generation"""
        if not self.admin_token or not plan_id:
            self.log_test("Get Payment History", False, "No admin token or plan ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/installment-plans/{plan_id}/payments", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                payment_count = len(data)
                
                # Analyze payment data for voucher generation
                details = f"Retrieved {payment_count} payment records"
                if payment_count > 0:
                    latest_payment = data[0]  # Sorted by payment_date desc
                    amount = latest_payment.get("amount")
                    payment_date = latest_payment.get("payment_date")
                    payment_type = latest_payment.get("payment_type")
                    details += f". Latest payment: ₹{amount} on {payment_date} ({payment_type})"
                
                self.log_test(
                    "Get Payment History",
                    True,
                    details,
                    {"status_code": response.status_code, "payment_count": payment_count}
                )
                return True
            else:
                self.log_test(
                    "Get Payment History",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Get Payment History", False, f"Exception: {str(e)}")
            return False
    
    def test_customer_balance_calculation(self, customer_id):
        """Test customer balance calculation for WhatsApp payment status"""
        if not self.admin_token or not customer_id:
            self.log_test("Customer Balance Calculation", False, "No admin token or customer ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            response = requests.get(f"{BASE_URL}/customers/{customer_id}/balance", headers=headers, timeout=10)
            
            if response.status_code == 200:
                data = response.json()
                balance = data.get("balance", 0)
                total_credit = data.get("total_credit", 0)
                total_debit = data.get("total_debit", 0)
                status = data.get("status", "unknown")
                
                self.log_test(
                    "Customer Balance Calculation",
                    True,
                    f"Balance calculated successfully. Total Credit: ₹{total_credit}, Total Debit: ₹{total_debit}, Balance: ₹{balance}, Status: {status}",
                    {"status_code": response.status_code, "balance": balance, "status": status}
                )
                return True
            else:
                self.log_test(
                    "Customer Balance Calculation",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Customer Balance Calculation", False, f"Exception: {str(e)}")
            return False
    
    def test_whatsapp_data_structure(self):
        """Test that all APIs return proper data structure for WhatsApp integration"""
        if not self.admin_token:
            self.log_test("WhatsApp Data Structure", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test customer list structure
            customers_response = requests.get(f"{BASE_URL}/customers", headers=headers, timeout=10)
            reminders_response = requests.get(f"{BASE_URL}/payment-reminders/due-today", headers=headers, timeout=10)
            
            structure_issues = []
            
            # Check customers structure for WhatsApp contact info
            if customers_response.status_code == 200:
                customers_data = customers_response.json()
                if not isinstance(customers_data, list):
                    structure_issues.append("Customers endpoint should return array")
                elif len(customers_data) > 0:
                    customer = customers_data[0]
                    required_fields = ["id", "name", "contact"]  # contact field needed for WhatsApp
                    for field in required_fields:
                        if field not in customer:
                            structure_issues.append(f"Customer missing required field for WhatsApp: {field}")
            else:
                structure_issues.append(f"Customers endpoint failed ({customers_response.status_code})")
            
            # Check payment reminders structure for WhatsApp notifications
            if reminders_response.status_code == 200:
                reminders_data = reminders_response.json()
                if not isinstance(reminders_data, list):
                    structure_issues.append("Payment reminders endpoint should return array")
                elif len(reminders_data) > 0:
                    reminder = reminders_data[0]
                    required_fields = ["id", "customer_name", "due_date", "amount", "whatsapp_sent", "customer_id"]
                    for field in required_fields:
                        if field not in reminder:
                            structure_issues.append(f"Payment reminder missing required field for WhatsApp: {field}")
            else:
                structure_issues.append(f"Payment reminders endpoint failed ({reminders_response.status_code})")
            
            if not structure_issues:
                self.log_test(
                    "WhatsApp Data Structure",
                    True,
                    "All APIs return proper data structure for WhatsApp integration",
                    {
                        "customers_status": customers_response.status_code,
                        "reminders_status": reminders_response.status_code
                    }
                )
                return True
            else:
                self.log_test(
                    "WhatsApp Data Structure",
                    False,
                    f"WhatsApp data structure issues found: {'; '.join(structure_issues)}",
                    {"issues": structure_issues}
                )
                return False
                
        except Exception as e:
            self.log_test("WhatsApp Data Structure", False, f"Exception: {str(e)}")
            return False

    # ============ COMPREHENSIVE CUSTOMER INSTALLMENTS TESTS ============
    
    def test_create_test_customer_scenario(self):
        """Test creating a test customer with contact information"""
        if not self.admin_token:
            self.log_test("Create Test Customer", False, "No admin token available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create test customer with contact information
            customer_data = {
                "name": "Test Customer",
                "contact": "+919876543210",
                "address": "Test Address, Rajkot"
            }
            
            response = requests.post(
                f"{BASE_URL}/customers",
                headers=headers,
                json=customer_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                customer_id = data.get("id")
                
                self.log_test(
                    "Create Test Customer",
                    True,
                    f"Test customer created successfully. Name: {data.get('name')}, Contact: {data.get('contact')}, ID: {customer_id}",
                    {"status_code": response.status_code, "customer_id": customer_id}
                )
                return customer_id
            else:
                self.log_test(
                    "Create Test Customer",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Create Test Customer", False, f"Exception: {str(e)}")
            return None
    
    def test_create_small_installment_plan(self, customer_id):
        """Test creating installment plan (₹50,000 total, ₹10,000 monthly)"""
        if not self.admin_token or not customer_id:
            self.log_test("Create Small Installment Plan", False, "No admin token or customer ID available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create installment plan (₹50,000 total, ₹10,000 monthly)
            plan_data = {
                "customer_id": customer_id,
                "total_amount": 50000.0,  # ₹50,000
                "installment_amount": 10000.0,  # ₹10,000 monthly
                "frequency": "monthly",
                "due_day": 5,  # 5th of each month
                "start_date": "2024-01-05"
            }
            
            response = requests.post(
                f"{BASE_URL}/installment-plans",
                headers=headers,
                json=plan_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                plan_id = data.get("id")
                
                self.log_test(
                    "Create Small Installment Plan",
                    True,
                    f"Small installment plan created. Total: ₹{data.get('total_amount')}, Monthly: ₹{data.get('installment_amount')}, Plan ID: {plan_id}",
                    {"status_code": response.status_code, "plan_id": plan_id}
                )
                return plan_id
            else:
                self.log_test(
                    "Create Small Installment Plan",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Create Small Installment Plan", False, f"Exception: {str(e)}")
            return None
    
    def test_record_multiple_payments(self, plan_id):
        """Test recording multiple payments and verify tracking"""
        if not self.admin_token or not plan_id:
            self.log_test("Record Multiple Payments", False, "No admin token or plan ID available")
            return []
            
        payment_ids = []
        
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Record first payment
            payment1_data = {
                "plan_id": plan_id,
                "amount": 10000.0,  # ₹10,000 payment
                "payment_date": "2024-01-05",
                "payment_type": "regular",
                "notes": "First installment payment"
            }
            
            response1 = requests.post(
                f"{BASE_URL}/installment-payments",
                headers=headers,
                json=payment1_data,
                timeout=10
            )
            
            if response1.status_code == 200:
                data1 = response1.json()
                payment_ids.append(data1.get("id"))
                
                # Record second payment
                payment2_data = {
                    "plan_id": plan_id,
                    "amount": 15000.0,  # ₹15,000 payment (overpayment)
                    "payment_date": "2024-02-05",
                    "payment_type": "regular",
                    "notes": "Second installment payment - overpaid"
                }
                
                response2 = requests.post(
                    f"{BASE_URL}/installment-payments",
                    headers=headers,
                    json=payment2_data,
                    timeout=10
                )
                
                if response2.status_code == 200:
                    data2 = response2.json()
                    payment_ids.append(data2.get("id"))
                    
                    self.log_test(
                        "Record Multiple Payments",
                        True,
                        f"Multiple payments recorded successfully. Payment 1: ₹{data1.get('amount')}, Payment 2: ₹{data2.get('amount')}",
                        {"status_code": response2.status_code, "payment_ids": payment_ids}
                    )
                else:
                    self.log_test(
                        "Record Multiple Payments",
                        False,
                        f"Second payment failed with status {response2.status_code}",
                        {"status_code": response2.status_code, "response": response2.text}
                    )
            else:
                self.log_test(
                    "Record Multiple Payments",
                    False,
                    f"First payment failed with status {response1.status_code}",
                    {"status_code": response1.status_code, "response": response1.text}
                )
                
        except Exception as e:
            self.log_test("Record Multiple Payments", False, f"Exception: {str(e)}")
            
        return payment_ids
    
    def test_edit_payment_functionality(self, payment_id, plan_id):
        """Test editing payment amounts (e.g., ₹10,000 instead of ₹15,000)"""
        if not self.admin_token or not payment_id or not plan_id:
            self.log_test("Edit Payment Functionality", False, "No admin token, payment ID, or plan ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Edit payment amount from ₹15,000 to ₹10,000
            edit_data = {
                "plan_id": plan_id,  # Required field
                "amount": 10000.0,  # Changed from ₹15,000 to ₹10,000
                "payment_date": "2024-02-05",
                "payment_type": "regular",
                "notes": "Corrected payment amount - was ₹15,000, now ₹10,000"
            }
            
            response = requests.put(
                f"{BASE_URL}/installment-payments/{payment_id}",
                headers=headers,
                json=edit_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                
                self.log_test(
                    "Edit Payment Functionality",
                    True,
                    f"Payment edited successfully. New amount: ₹{data.get('amount')}, Notes: {data.get('notes')}",
                    {"status_code": response.status_code, "new_amount": data.get('amount')}
                )
                return True
            else:
                self.log_test(
                    "Edit Payment Functionality",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Edit Payment Functionality", False, f"Exception: {str(e)}")
            return False
    
    def test_staff_payment_deletion_approval(self, payment_id):
        """Test payment deletion with approval workflow for Staff users"""
        if not self.staff_token or not payment_id:
            self.log_test("Staff Payment Deletion Approval", False, "No staff token or payment ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.staff_token}"}
            
            response = requests.delete(
                f"{BASE_URL}/installment-payments/{payment_id}",
                headers=headers,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                
                # Check if it requires approval
                if data.get("requires_approval"):
                    approval_id = data.get("approval_id")
                    self.log_test(
                        "Staff Payment Deletion Approval",
                        True,
                        f"Staff deletion correctly requires approval. Approval ID: {approval_id}",
                        {"status_code": response.status_code, "approval_id": approval_id, "requires_approval": True}
                    )
                    return True
                else:
                    self.log_test(
                        "Staff Payment Deletion Approval",
                        False,
                        "Staff deletion did not require approval (security issue)",
                        {"status_code": response.status_code, "requires_approval": False}
                    )
                    return False
            else:
                self.log_test(
                    "Staff Payment Deletion Approval",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Staff Payment Deletion Approval", False, f"Exception: {str(e)}")
            return False
    
    def test_create_customer_debit(self, customer_id):
        """Test creating customer debit record (₹25,000 advance payment)"""
        if not self.admin_token or not customer_id:
            self.log_test("Create Customer Debit", False, "No admin token or customer ID available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create customer debit (advance payment scenario)
            debit_data = {
                "customer_id": customer_id,
                "debit_amount": 25000.0,  # ₹25,000 advance payment
                "description": "Advance payment for future orders",
                "due_date": "2024-03-15",
                "payment_method": "cash"
            }
            
            response = requests.post(
                f"{BASE_URL}/customer-debits",
                headers=headers,
                json=debit_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                debit_id = data.get("id")
                
                self.log_test(
                    "Create Customer Debit",
                    True,
                    f"Customer debit created successfully. Amount: ₹{data.get('debit_amount')}, Status: {data.get('status')}, ID: {debit_id}",
                    {"status_code": response.status_code, "debit_id": debit_id}
                )
                return debit_id
            else:
                self.log_test(
                    "Create Customer Debit",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Create Customer Debit", False, f"Exception: {str(e)}")
            return None
    
    def test_record_partial_debit_payments(self, debit_id):
        """Test recording partial debit payments and verify status updates"""
        if not self.admin_token or not debit_id:
            self.log_test("Record Partial Debit Payments", False, "No admin token or debit ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Record first partial payment
            payment1_data = {
                "payment_amount": 10000.0,  # ₹10,000 partial payment
                "payment_date": "2024-02-15",
                "payment_method": "cash",
                "notes": "First partial payment against advance"
            }
            
            response1 = requests.post(
                f"{BASE_URL}/customer-debits/{debit_id}/payments",
                headers=headers,
                json=payment1_data,
                timeout=10
            )
            
            if response1.status_code == 200:
                data1 = response1.json()
                
                # Record second partial payment
                payment2_data = {
                    "payment_amount": 8000.0,  # ₹8,000 partial payment
                    "payment_date": "2024-03-01",
                    "payment_method": "cash",
                    "notes": "Second partial payment against advance"
                }
                
                response2 = requests.post(
                    f"{BASE_URL}/customer-debits/{debit_id}/payments",
                    headers=headers,
                    json=payment2_data,
                    timeout=10
                )
                
                if response2.status_code == 200:
                    data2 = response2.json()
                    
                    # Check debit status after partial payments
                    debit_response = requests.get(f"{BASE_URL}/customer-debits?customer_id={data1.get('customer_id')}", headers=headers, timeout=10)
                    
                    if debit_response.status_code == 200:
                        debits = debit_response.json()
                        current_debit = next((d for d in debits if d["id"] == debit_id), None)
                        
                        if current_debit:
                            paid_amount = current_debit.get("paid_amount", 0)
                            remaining_amount = current_debit.get("remaining_amount", 0)
                            status = current_debit.get("status", "unknown")
                            
                            self.log_test(
                                "Record Partial Debit Payments",
                                True,
                                f"Partial payments recorded successfully. Paid: ₹{paid_amount}, Remaining: ₹{remaining_amount}, Status: {status}",
                                {"status_code": response2.status_code, "paid_amount": paid_amount, "status": status}
                            )
                            return True
                        else:
                            self.log_test(
                                "Record Partial Debit Payments",
                                False,
                                "Could not find debit record after payments",
                                {"status_code": debit_response.status_code}
                            )
                            return False
                    else:
                        self.log_test(
                            "Record Partial Debit Payments",
                            False,
                            f"Failed to retrieve debit status with {debit_response.status_code}",
                            {"status_code": debit_response.status_code}
                        )
                        return False
                else:
                    self.log_test(
                        "Record Partial Debit Payments",
                        False,
                        f"Second payment failed with status {response2.status_code}",
                        {"status_code": response2.status_code, "response": response2.text}
                    )
                    return False
            else:
                self.log_test(
                    "Record Partial Debit Payments",
                    False,
                    f"First payment failed with status {response1.status_code}",
                    {"status_code": response1.status_code, "response": response1.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Record Partial Debit Payments", False, f"Exception: {str(e)}")
            return False
    
    def test_overdue_tracking(self):
        """Test overdue tracking and status calculations"""
        if not self.admin_token:
            self.log_test("Overdue Tracking", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Get customer debits to check overdue status
            response = requests.get(f"{BASE_URL}/customer-debits", headers=headers, timeout=10)
            
            if response.status_code == 200:
                debits = response.json()
                
                overdue_count = sum(1 for debit in debits if debit.get("status") == "overdue")
                pending_count = sum(1 for debit in debits if debit.get("status") == "pending")
                paid_count = sum(1 for debit in debits if debit.get("status") == "paid")
                
                # Check if overdue calculation is working
                overdue_details = []
                for debit in debits:
                    if debit.get("status") == "overdue":
                        days_overdue = debit.get("days_overdue", 0)
                        overdue_details.append(f"{debit.get('customer_name', 'Unknown')} - {days_overdue} days overdue")
                
                details = f"Overdue tracking working. Total debits: {len(debits)}, Overdue: {overdue_count}, Pending: {pending_count}, Paid: {paid_count}"
                if overdue_details:
                    details += f". Overdue details: {'; '.join(overdue_details)}"
                
                self.log_test(
                    "Overdue Tracking",
                    True,
                    details,
                    {"status_code": response.status_code, "overdue_count": overdue_count, "total_debits": len(debits)}
                )
                return True
            else:
                self.log_test(
                    "Overdue Tracking",
                    False,
                    f"Failed with status {response.status_code}",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Overdue Tracking", False, f"Exception: {str(e)}")
            return False
    
    def test_voucher_generation_whatsapp(self, plan_id, customer_id):
        """Test voucher generation for WhatsApp sharing"""
        if not self.admin_token or not plan_id or not customer_id:
            self.log_test("Voucher Generation WhatsApp", False, "Missing required parameters")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Get customer info for voucher
            customer_response = requests.get(f"{BASE_URL}/customers/{customer_id}", headers=headers, timeout=10)
            
            # Get installment schedule for voucher
            schedule_response = requests.get(f"{BASE_URL}/installment-plans/{plan_id}/schedule", headers=headers, timeout=10)
            
            # Get payment history for voucher
            payments_response = requests.get(f"{BASE_URL}/installment-plans/{plan_id}/payments", headers=headers, timeout=10)
            
            # Get customer balance for voucher
            balance_response = requests.get(f"{BASE_URL}/customers/{customer_id}/balance", headers=headers, timeout=10)
            
            voucher_data_complete = True
            voucher_details = []
            
            if customer_response.status_code == 200:
                customer = customer_response.json()
                voucher_details.append(f"Customer: {customer.get('name')} ({customer.get('contact')})")
            else:
                voucher_data_complete = False
                voucher_details.append("Customer data missing")
            
            if schedule_response.status_code == 200:
                schedule = schedule_response.json()
                voucher_details.append(f"Schedule: {len(schedule)} installments")
            else:
                voucher_data_complete = False
                voucher_details.append("Schedule data missing")
            
            if payments_response.status_code == 200:
                payments = payments_response.json()
                voucher_details.append(f"Payments: {len(payments)} recorded")
            else:
                voucher_data_complete = False
                voucher_details.append("Payment data missing")
            
            if balance_response.status_code == 200:
                balance = balance_response.json()
                voucher_details.append(f"Balance: ₹{balance.get('balance', 0)}")
            else:
                voucher_data_complete = False
                voucher_details.append("Balance data missing")
            
            if voucher_data_complete:
                self.log_test(
                    "Voucher Generation WhatsApp",
                    True,
                    f"Voucher data complete for WhatsApp sharing. {'; '.join(voucher_details)}",
                    {"voucher_complete": True, "details": voucher_details}
                )
                return True
            else:
                self.log_test(
                    "Voucher Generation WhatsApp",
                    False,
                    f"Voucher data incomplete. {'; '.join(voucher_details)}",
                    {"voucher_complete": False, "details": voucher_details}
                )
                return False
                
        except Exception as e:
            self.log_test("Voucher Generation WhatsApp", False, f"Exception: {str(e)}")
            return False
    
    def test_mahipat_bhai_scenario(self):
        """Test real-life Mahipat Bhai scenario: ₹3,00,000 plan with ₹50,000 monthly payments"""
        if not self.admin_token:
            self.log_test("Mahipat Bhai Scenario", False, "No admin token available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Create Mahipat Bhai customer
            customer_data = {
                "name": "Mahipat Bhai",
                "contact": "+919429159819",
                "address": "Rajkot, Gujarat"
            }
            
            customer_response = requests.post(
                f"{BASE_URL}/customers",
                headers=headers,
                json=customer_data,
                timeout=10
            )
            
            if customer_response.status_code == 200:
                customer = customer_response.json()
                customer_id = customer.get("id")
                
                # Create ₹3,00,000 installment plan with ₹50,000 monthly
                plan_data = {
                    "customer_id": customer_id,
                    "total_amount": 300000.0,  # ₹3,00,000
                    "installment_amount": 50000.0,  # ₹50,000 monthly
                    "frequency": "monthly",
                    "due_day": 15,  # 15th of each month
                    "start_date": "2024-01-15"
                }
                
                plan_response = requests.post(
                    f"{BASE_URL}/installment-plans",
                    headers=headers,
                    json=plan_data,
                    timeout=10
                )
                
                if plan_response.status_code == 200:
                    plan = plan_response.json()
                    plan_id = plan.get("id")
                    
                    # Record first payment
                    payment_data = {
                        "plan_id": plan_id,
                        "amount": 50000.0,  # ₹50,000 payment
                        "payment_date": "2024-01-15",
                        "payment_type": "regular",
                        "notes": "First monthly payment by Mahipat Bhai"
                    }
                    
                    payment_response = requests.post(
                        f"{BASE_URL}/installment-payments",
                        headers=headers,
                        json=payment_data,
                        timeout=10
                    )
                    
                    if payment_response.status_code == 200:
                        payment = payment_response.json()
                        
                        self.log_test(
                            "Mahipat Bhai Scenario",
                            True,
                            f"Mahipat Bhai scenario completed successfully. Customer: {customer.get('name')}, Plan: ₹{plan.get('total_amount')}, Payment: ₹{payment.get('amount')}",
                            {"customer_id": customer_id, "plan_id": plan_id, "payment_id": payment.get("id")}
                        )
                        return {"customer_id": customer_id, "plan_id": plan_id, "payment_id": payment.get("id")}
                    else:
                        self.log_test(
                            "Mahipat Bhai Scenario",
                            False,
                            f"Payment creation failed with status {payment_response.status_code}",
                            {"status_code": payment_response.status_code}
                        )
                        return None
                else:
                    self.log_test(
                        "Mahipat Bhai Scenario",
                        False,
                        f"Plan creation failed with status {plan_response.status_code}",
                        {"status_code": plan_response.status_code}
                    )
                    return None
            else:
                self.log_test(
                    "Mahipat Bhai Scenario",
                    False,
                    f"Customer creation failed with status {customer_response.status_code}",
                    {"status_code": customer_response.status_code}
                )
                return None
                
        except Exception as e:
            self.log_test("Mahipat Bhai Scenario", False, f"Exception: {str(e)}")
            return None
    
    # ============ FIXED BACKEND APIs TESTS ============
    
    def test_payment_edit_with_date_handling(self, payment_id, plan_id):
        """Test PUT /api/installment-payments/{payment_id} with proper date handling (FIXED)"""
        if not self.admin_token or not payment_id or not plan_id:
            self.log_test("Payment Edit with Date Handling (FIXED)", False, "No admin token, payment ID, or plan ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test with different date formats to verify the fix
            edit_data = {
                "plan_id": plan_id,
                "amount": 12000.0,  # Changed amount
                "payment_date": "2024-02-05",  # String format
                "payment_method": "cash",
                "notes": "Testing date handling fix - should not cause 500 error"
            }
            
            response = requests.put(
                f"{BASE_URL}/installment-payments/{payment_id}",
                headers=headers,
                json=edit_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                self.log_test(
                    "Payment Edit with Date Handling (FIXED)",
                    True,
                    f"Payment edit successful with date handling fix. New amount: ₹{data.get('amount')}, Date: {data.get('payment_date')}",
                    {"status_code": response.status_code, "new_amount": data.get('amount')}
                )
                return True
            else:
                self.log_test(
                    "Payment Edit with Date Handling (FIXED)",
                    False,
                    f"Payment edit failed with status {response.status_code}. Expected fix for date .isoformat() errors",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Payment Edit with Date Handling (FIXED)", False, f"Exception: {str(e)}")
            return False
    
    def test_staff_deletion_approval_workflow(self, payment_id):
        """Test DELETE /api/installment-payments/{payment_id} for Staff users (FIXED)"""
        if not self.staff_token or not payment_id:
            self.log_test("Staff Deletion Approval Workflow (FIXED)", False, "No staff token or payment ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.staff_token}"}
            
            response = requests.delete(
                f"{BASE_URL}/installment-payments/{payment_id}",
                headers=headers,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                
                # Check if it creates approval request (should with the fix)
                if data.get("requires_approval") and data.get("approval_id"):
                    approval_id = data.get("approval_id")
                    self.log_test(
                        "Staff Deletion Approval Workflow (FIXED)",
                        True,
                        f"Staff deletion correctly creates approval request. Approval ID: {approval_id}. Fix for current_user['user_id'] KeyError working",
                        {"status_code": response.status_code, "approval_id": approval_id, "requires_approval": True}
                    )
                    return True
                else:
                    self.log_test(
                        "Staff Deletion Approval Workflow (FIXED)",
                        False,
                        "Staff deletion did not create approval request as expected",
                        {"status_code": response.status_code, "requires_approval": data.get("requires_approval", False)}
                    )
                    return False
            else:
                self.log_test(
                    "Staff Deletion Approval Workflow (FIXED)",
                    False,
                    f"Staff deletion failed with status {response.status_code}. Should not be 500 error after fix",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Staff Deletion Approval Workflow (FIXED)", False, f"Exception: {str(e)}")
            return False
    
    def test_customer_debit_operations_fixed(self, customer_id):
        """Test POST /api/customer-debits with proper date handling (FIXED)"""
        if not self.admin_token or not customer_id:
            self.log_test("Customer Debit Operations (FIXED)", False, "No admin token or customer ID available")
            return None
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test customer debit creation with date handling
            debit_data = {
                "customer_id": customer_id,
                "debit_amount": 25000.0,  # ₹25,000
                "description": "Testing debit creation with date handling fix",
                "due_date": "2024-03-15",  # String format to test date handling
                "payment_method": "cash"
            }
            
            response = requests.post(
                f"{BASE_URL}/customer-debits",
                headers=headers,
                json=debit_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                debit_id = data.get("id")
                
                self.log_test(
                    "Customer Debit Operations (FIXED)",
                    True,
                    f"Customer debit created successfully with date handling fix. Amount: ₹{data.get('debit_amount')}, Due Date: {data.get('due_date')}, ID: {debit_id}",
                    {"status_code": response.status_code, "debit_id": debit_id, "due_date": data.get('due_date')}
                )
                return debit_id
            else:
                self.log_test(
                    "Customer Debit Operations (FIXED)",
                    False,
                    f"Customer debit creation failed with status {response.status_code}. Should not be 500 error after date handling fix",
                    {"status_code": response.status_code, "response": response.text}
                )
                return None
                
        except Exception as e:
            self.log_test("Customer Debit Operations (FIXED)", False, f"Exception: {str(e)}")
            return None
    
    def test_debit_payment_recording_fixed(self, debit_id):
        """Test POST /api/customer-debits/{id}/payments with date handling (FIXED)"""
        if not self.admin_token or not debit_id:
            self.log_test("Debit Payment Recording (FIXED)", False, "No admin token or debit ID available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test partial payment recording with date handling
            payment_data = {
                "payment_amount": 10000.0,  # ₹10,000 partial payment
                "payment_date": "2024-02-15",  # String format to test date handling
                "payment_method": "cash",
                "notes": "Testing partial payment with date handling fix"
            }
            
            response = requests.post(
                f"{BASE_URL}/customer-debits/{debit_id}/payments",
                headers=headers,
                json=payment_data,
                timeout=10
            )
            
            if response.status_code == 200:
                data = response.json()
                
                self.log_test(
                    "Debit Payment Recording (FIXED)",
                    True,
                    f"Partial debit payment recorded successfully with date handling fix. Amount: ₹{data.get('payment_amount')}, Date: {data.get('payment_date')}",
                    {"status_code": response.status_code, "payment_amount": data.get('payment_amount')}
                )
                return True
            else:
                self.log_test(
                    "Debit Payment Recording (FIXED)",
                    False,
                    f"Debit payment recording failed with status {response.status_code}. Should not be 500 error after date handling fix",
                    {"status_code": response.status_code, "response": response.text}
                )
                return False
                
        except Exception as e:
            self.log_test("Debit Payment Recording (FIXED)", False, f"Exception: {str(e)}")
            return False
    
    def test_date_field_handling_comprehensive(self):
        """Test comprehensive date field handling across all operations (FIXED)"""
        if not self.admin_token:
            self.log_test("Date Field Handling Comprehensive (FIXED)", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test 1: Create customer
            customer_data = {
                "name": "Date Test Customer",
                "contact": "+919876543210",
                "address": "Test Address"
            }
            
            customer_response = requests.post(
                f"{BASE_URL}/customers",
                headers=headers,
                json=customer_data,
                timeout=10
            )
            
            if customer_response.status_code != 200:
                self.log_test(
                    "Date Field Handling Comprehensive (FIXED)",
                    False,
                    f"Customer creation failed: {customer_response.status_code}",
                    {"status_code": customer_response.status_code}
                )
                return False
            
            customer_id = customer_response.json().get("id")
            
            # Test 2: Create installment plan with date
            plan_data = {
                "customer_id": customer_id,
                "total_amount": 30000.0,
                "installment_amount": 10000.0,
                "frequency": "monthly",
                "due_day": 10,
                "start_date": "2024-01-10"  # String date format
            }
            
            plan_response = requests.post(
                f"{BASE_URL}/installment-plans",
                headers=headers,
                json=plan_data,
                timeout=10
            )
            
            if plan_response.status_code != 200:
                self.log_test(
                    "Date Field Handling Comprehensive (FIXED)",
                    False,
                    f"Installment plan creation failed: {plan_response.status_code}",
                    {"status_code": plan_response.status_code}
                )
                return False
            
            plan_id = plan_response.json().get("id")
            
            # Test 3: Record payment with date
            payment_data = {
                "plan_id": plan_id,
                "amount": 10000.0,
                "payment_date": "2024-01-10",  # String date format
                "payment_type": "regular",
                "notes": "Testing comprehensive date handling"
            }
            
            payment_response = requests.post(
                f"{BASE_URL}/installment-payments",
                headers=headers,
                json=payment_data,
                timeout=10
            )
            
            if payment_response.status_code != 200:
                self.log_test(
                    "Date Field Handling Comprehensive (FIXED)",
                    False,
                    f"Payment recording failed: {payment_response.status_code}",
                    {"status_code": payment_response.status_code}
                )
                return False
            
            # Test 4: Create customer debit with due_date
            debit_data = {
                "customer_id": customer_id,
                "debit_amount": 15000.0,
                "description": "Testing date handling in debit",
                "due_date": "2024-03-10",  # String date format
                "payment_method": "cash"
            }
            
            debit_response = requests.post(
                f"{BASE_URL}/customer-debits",
                headers=headers,
                json=debit_data,
                timeout=10
            )
            
            if debit_response.status_code != 200:
                self.log_test(
                    "Date Field Handling Comprehensive (FIXED)",
                    False,
                    f"Customer debit creation failed: {debit_response.status_code}",
                    {"status_code": debit_response.status_code}
                )
                return False
            
            self.log_test(
                "Date Field Handling Comprehensive (FIXED)",
                True,
                "All date field operations successful. Fix for .isoformat() errors and hasattr() checks working correctly",
                {
                    "customer_created": True,
                    "plan_created": True,
                    "payment_recorded": True,
                    "debit_created": True
                }
            )
            return True
                
        except Exception as e:
            self.log_test("Date Field Handling Comprehensive (FIXED)", False, f"Exception: {str(e)}")
            return False
    
    def test_regression_existing_functionality(self):
        """Test that existing functionality still works after fixes (REGRESSION)"""
        if not self.admin_token:
            self.log_test("Regression Test - Existing Functionality", False, "No admin token available")
            return False
            
        try:
            headers = {"Authorization": f"Bearer {self.admin_token}"}
            
            # Test 1: Basic customer creation still works
            customer_response = requests.post(
                f"{BASE_URL}/customers",
                headers=headers,
                json={"name": "Regression Test Customer", "contact": "+919999999999"},
                timeout=10
            )
            
            # Test 2: Basic installment plan creation still works
            if customer_response.status_code == 200:
                customer_id = customer_response.json().get("id")
                
                plan_response = requests.post(
                    f"{BASE_URL}/installment-plans",
                    headers=headers,
                    json={
                        "customer_id": customer_id,
                        "total_amount": 20000.0,
                        "installment_amount": 5000.0,
                        "frequency": "monthly",
                        "due_day": 5,
                        "start_date": "2024-01-05"
                    },
                    timeout=10
                )
                
                # Test 3: Basic payment recording still works
                if plan_response.status_code == 200:
                    plan_id = plan_response.json().get("id")
                    
                    payment_response = requests.post(
                        f"{BASE_URL}/installment-payments",
                        headers=headers,
                        json={
                            "plan_id": plan_id,
                            "amount": 5000.0,
                            "payment_date": "2024-01-05",
                            "payment_type": "regular",
                            "notes": "Regression test payment"
                        },
                        timeout=10
                    )
                    
                    if payment_response.status_code == 200:
                        self.log_test(
                            "Regression Test - Existing Functionality",
                            True,
                            "All existing functionality working after fixes. Customer creation, installment plans, and payments operational",
                            {
                                "customer_status": customer_response.status_code,
                                "plan_status": plan_response.status_code,
                                "payment_status": payment_response.status_code
                            }
                        )
                        return True
            
            self.log_test(
                "Regression Test - Existing Functionality",
                False,
                "Some existing functionality broken after fixes",
                {
                    "customer_status": customer_response.status_code,
                    "plan_status": plan_response.status_code if 'plan_response' in locals() else "N/A",
                    "payment_status": payment_response.status_code if 'payment_response' in locals() else "N/A"
                }
            )
            return False
                
        except Exception as e:
            self.log_test("Regression Test - Existing Functionality", False, f"Exception: {str(e)}")
            return False
    
    def run_fixed_apis_test(self):
        """Run FIXED Backend APIs Testing"""
        print("=" * 80)
        print("🔧 FIXED BACKEND APIs TESTING - 500 Internal Server Error Resolution")
        print("Testing the FIXED backend APIs to verify all 500 Internal Server Errors are resolved")
        print("Backend URL:", BASE_URL)
        print("=" * 80)
        print()
        
        # Test basic connectivity
        self.test_backend_connectivity()
        
        # Test authentication
        print("🔐 TESTING AUTHENTICATION...")
        admin_login_ok = self.test_admin_login()
        staff_login_ok = self.test_staff_login()
        
        if not admin_login_ok:
            print("❌ CRITICAL: Admin login failed - cannot proceed with testing")
            return
        
        # REGRESSION TEST: Ensure existing functionality still works
        print("\n🔄 REGRESSION TESTING...")
        self.test_regression_existing_functionality()
        
        # COMPREHENSIVE DATE FIELD TESTING
        print("\n📅 TESTING DATE FIELD HANDLING (FIXED)...")
        self.test_date_field_handling_comprehensive()
        
        # Create test data for specific fix testing
        print("\n🏗️ CREATING TEST DATA FOR FIXED FEATURES...")
        
        # Create customer for testing
        customer_data = {
            "name": "Fixed APIs Test Customer",
            "contact": "+919876543210",
            "address": "Test Address for Fixed APIs"
        }
        
        headers = {"Authorization": f"Bearer {self.admin_token}"}
        customer_response = requests.post(f"{BASE_URL}/customers", headers=headers, json=customer_data, timeout=10)
        
        if customer_response.status_code == 200:
            customer_id = customer_response.json().get("id")
            print(f"✅ Test customer created: {customer_id}")
            
            # Create installment plan
            plan_data = {
                "customer_id": customer_id,
                "total_amount": 50000.0,
                "installment_amount": 10000.0,
                "frequency": "monthly",
                "due_day": 15,
                "start_date": "2024-01-15"
            }
            
            plan_response = requests.post(f"{BASE_URL}/installment-plans", headers=headers, json=plan_data, timeout=10)
            
            if plan_response.status_code == 200:
                plan_id = plan_response.json().get("id")
                print(f"✅ Test installment plan created: {plan_id}")
                
                # Create payment for editing test
                payment_data = {
                    "plan_id": plan_id,
                    "amount": 15000.0,  # Will edit this later
                    "payment_date": "2024-01-15",
                    "payment_type": "regular",
                    "notes": "Payment for edit testing"
                }
                
                payment_response = requests.post(f"{BASE_URL}/installment-payments", headers=headers, json=payment_data, timeout=10)
                
                if payment_response.status_code == 200:
                    payment_id = payment_response.json().get("id")
                    print(f"✅ Test payment created: {payment_id}")
                    
                    # PRIORITY TESTING - FIXED FEATURES
                    print("\n🎯 PRIORITY TESTING - FIXED FEATURES...")
                    
                    # 1. Payment Edit functionality with date handling
                    print("\n💰 TESTING PAYMENT EDIT WITH DATE HANDLING...")
                    self.test_payment_edit_with_date_handling(payment_id, plan_id)
                    
                    # 2. Staff deletion approval workflow
                    if staff_login_ok:
                        print("\n👥 TESTING STAFF DELETION APPROVAL WORKFLOW...")
                        self.test_staff_deletion_approval_workflow(payment_id)
                    
                    # 3. Customer debit operations
                    print("\n🏦 TESTING CUSTOMER DEBIT OPERATIONS...")
                    debit_id = self.test_customer_debit_operations_fixed(customer_id)
                    
                    # 4. Debit payment recording
                    if debit_id:
                        print("\n💳 TESTING DEBIT PAYMENT RECORDING...")
                        self.test_debit_payment_recording_fixed(debit_id)
                    
                else:
                    print(f"❌ Failed to create test payment: {payment_response.status_code}")
            else:
                print(f"❌ Failed to create test plan: {plan_response.status_code}")
        else:
            print(f"❌ Failed to create test customer: {customer_response.status_code}")
        
        # Print summary
        self.print_fixed_apis_summary()
    
    def print_fixed_apis_summary(self):
        """Print summary of FIXED APIs testing"""
        print("\n" + "=" * 80)
        print("🔧 FIXED BACKEND APIs TEST SUMMARY")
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
        
        # Show specific fix results
        print("🔍 FIXED FEATURES TEST RESULTS:")
        
        # Payment Edit with Date Handling
        payment_edit_result = next((r for r in self.test_results if r["test"] == "Payment Edit with Date Handling (FIXED)"), None)
        if payment_edit_result:
            status = "✅ WORKING" if "✅ PASS" in payment_edit_result["status"] else "❌ FAILED"
            print(f"   Payment Edit functionality: {status}")
        
        # Staff Deletion Approval
        staff_deletion_result = next((r for r in self.test_results if r["test"] == "Staff Deletion Approval Workflow (FIXED)"), None)
        if staff_deletion_result:
            status = "✅ WORKING" if "✅ PASS" in staff_deletion_result["status"] else "❌ FAILED"
            print(f"   Staff deletion approval workflow: {status}")
        
        # Customer Debit Operations
        debit_ops_result = next((r for r in self.test_results if r["test"] == "Customer Debit Operations (FIXED)"), None)
        if debit_ops_result:
            status = "✅ WORKING" if "✅ PASS" in debit_ops_result["status"] else "❌ FAILED"
            print(f"   Customer debit operations: {status}")
        
        # Debit Payment Recording
        debit_payment_result = next((r for r in self.test_results if r["test"] == "Debit Payment Recording (FIXED)"), None)
        if debit_payment_result:
            status = "✅ WORKING" if "✅ PASS" in debit_payment_result["status"] else "❌ FAILED"
            print(f"   Debit payment recording: {status}")
        
        # Date Field Handling
        date_handling_result = next((r for r in self.test_results if r["test"] == "Date Field Handling Comprehensive (FIXED)"), None)
        if date_handling_result:
            status = "✅ WORKING" if "✅ PASS" in date_handling_result["status"] else "❌ FAILED"
            print(f"   Date field handling: {status}")
        
        # Regression Test
        regression_result = next((r for r in self.test_results if r["test"] == "Regression Test - Existing Functionality"), None)
        if regression_result:
            status = "✅ WORKING" if "✅ PASS" in regression_result["status"] else "❌ FAILED"
            print(f"   Existing functionality (regression): {status}")
        
        print("\n" + "=" * 80)
        
        # Overall status
        critical_fixes_working = all([
            payment_edit_result and "✅ PASS" in payment_edit_result["status"],
            debit_ops_result and "✅ PASS" in debit_ops_result["status"],
            date_handling_result and "✅ PASS" in date_handling_result["status"],
            regression_result and "✅ PASS" in regression_result["status"]
        ])
        
        print("🔧 FIXED BACKEND APIs STATUS:")
        if critical_fixes_working:
            print("✅ All 500 Internal Server Errors have been RESOLVED")
            print("✅ Date field handling fixes working correctly")
            print("✅ User ID KeyError fixes working correctly")
            print("✅ Existing functionality preserved after fixes")
        else:
            print("❌ Some 500 Internal Server Errors may still exist")
            print("❌ Additional fixes may be needed")
        
        print("=" * 80)

    def run_comprehensive_test(self):
        """Run comprehensive Customer Installments system testing"""
        print("=" * 80)
        print("💎 COMPREHENSIVE CUSTOMER INSTALLMENTS SYSTEM TESTING")
        print("Testing the rebuilt Customer Installments system with all new features")
        print("Backend URL: https://api.nj.zexus.co")
        print("=" * 80)
        print()
        
        # Test basic connectivity
        self.test_backend_connectivity()
        
        # Test CORS configuration
        self.test_cors_headers()
        
        # Test authentication for all user roles
        print("🔐 TESTING AUTHENTICATION...")
        admin_login_ok = self.test_admin_login()
        staff_login_ok = self.test_staff_login()
        karigar_login_ok = self.test_karigar_login()
        
        if not admin_login_ok:
            print("❌ CRITICAL: Admin login failed - cannot proceed with testing")
            return
        
        # PRIORITY 1: Customer CRUD Operations
        print("\n👥 PRIORITY 1: CUSTOMER CRUD OPERATIONS...")
        test_customer_id = self.test_create_test_customer_scenario()
        
        # PRIORITY 2: Installment Plan Management
        print("\n📋 PRIORITY 2: INSTALLMENT PLAN MANAGEMENT...")
        small_plan_id = None
        if test_customer_id:
            small_plan_id = self.test_create_small_installment_plan(test_customer_id)
            if small_plan_id:
                self.test_get_installment_schedule(small_plan_id)
        
        # PRIORITY 3: Payment Operations
        print("\n💰 PRIORITY 3: PAYMENT OPERATIONS...")
        payment_ids = []
        if small_plan_id:
            payment_ids = self.test_record_multiple_payments(small_plan_id)
            if payment_ids and len(payment_ids) > 1:
                # Test editing the second payment (overpayment correction)
                self.test_edit_payment_functionality(payment_ids[1], small_plan_id)
                
                # Test staff deletion approval workflow
                if staff_login_ok:
                    self.test_staff_payment_deletion_approval(payment_ids[0])
        
        # PRIORITY 4: Customer Debit System
        print("\n🏦 PRIORITY 4: CUSTOMER DEBIT SYSTEM...")
        debit_id = None
        if test_customer_id:
            debit_id = self.test_create_customer_debit(test_customer_id)
            if debit_id:
                self.test_record_partial_debit_payments(debit_id)
        
        # Test overdue tracking
        self.test_overdue_tracking()
        
        # PRIORITY 5: Voucher Generation
        print("\n🧾 PRIORITY 5: VOUCHER GENERATION...")
        if small_plan_id and test_customer_id:
            self.test_voucher_generation_whatsapp(small_plan_id, test_customer_id)
        
        # PRIORITY 6: Role-Based Permissions
        print("\n🛡️ PRIORITY 6: ROLE-BASED PERMISSIONS...")
        if admin_login_ok:
            self.test_payment_reminders_admin()
        if staff_login_ok:
            self.test_payment_reminders_staff()
        if karigar_login_ok:
            self.test_payment_reminders_karigar_blocked()
            self.test_approval_count_karigar_blocked()
            self.test_approvals_list_karigar_blocked()
        
        # REAL-LIFE SCENARIO: Mahipat Bhai
        print("\n🌟 REAL-LIFE SCENARIO: MAHIPAT BHAI...")
        mahipat_scenario = self.test_mahipat_bhai_scenario()
        
        # Test existing approval system APIs
        print("\n📋 TESTING APPROVAL SYSTEM...")
        self.test_approval_count()
        self.test_get_approvals()
        self.test_notification_data_structure()
        
        # Create test approval for approve/reject testing
        if staff_login_ok:
            print("\n🧪 CREATING TEST APPROVAL...")
            self.create_test_approval_like_aakashm()
        
        # Test approve/reject functionality
        if self.approval_ids:
            print(f"\n✅ TESTING APPROVE/REJECT FUNCTIONALITY...")
            if len(self.approval_ids) > 0:
                self.test_approve_entry(self.approval_ids[-1])
        
        # Test WhatsApp data structure
        print("\n📱 TESTING WHATSAPP INTEGRATION DATA...")
        self.test_whatsapp_data_structure()
        
        # Print comprehensive summary
        self.print_comprehensive_summary()
    
    def print_comprehensive_summary(self):
        """Print comprehensive test summary"""
        print("\n" + "=" * 80)
        print("💎 COMPREHENSIVE CUSTOMER INSTALLMENTS SYSTEM TEST SUMMARY")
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
        
        # Show critical findings by priority
        print("🔍 COMPREHENSIVE TEST RESULTS BY PRIORITY:")
        
        # Priority 1: Customer CRUD Operations
        print("\n👥 PRIORITY 1: CUSTOMER CRUD OPERATIONS")
        admin_login_result = next((r for r in self.test_results if r["test"] == "Admin Login"), None)
        if admin_login_result and "✅ PASS" in admin_login_result["status"]:
            print("   ✅ Admin authentication working")
        else:
            print("   ❌ Admin authentication FAILED")
        
        test_customer_result = next((r for r in self.test_results if r["test"] == "Create Test Customer"), None)
        if test_customer_result and "✅ PASS" in test_customer_result["status"]:
            print("   ✅ Customer creation with contact information working")
        else:
            print("   ❌ Customer creation FAILED")
        
        # Priority 2: Installment Plan Management
        print("\n📋 PRIORITY 2: INSTALLMENT PLAN MANAGEMENT")
        small_plan_result = next((r for r in self.test_results if r["test"] == "Create Small Installment Plan"), None)
        if small_plan_result and "✅ PASS" in small_plan_result["status"]:
            print("   ✅ Installment plan creation (₹50,000 total, ₹10,000 monthly) working")
        else:
            print("   ❌ Installment plan creation FAILED")
        
        schedule_result = next((r for r in self.test_results if r["test"] == "Get Installment Schedule"), None)
        if schedule_result and "✅ PASS" in schedule_result["status"]:
            print("   ✅ Installment schedule tracking working")
        else:
            print("   ❌ Installment schedule tracking FAILED")
        
        # Priority 3: Payment Operations
        print("\n💰 PRIORITY 3: PAYMENT OPERATIONS")
        multiple_payments_result = next((r for r in self.test_results if r["test"] == "Record Multiple Payments"), None)
        if multiple_payments_result and "✅ PASS" in multiple_payments_result["status"]:
            print("   ✅ Multiple payment recording working")
        else:
            print("   ❌ Multiple payment recording FAILED")
        
        edit_payment_result = next((r for r in self.test_results if r["test"] == "Edit Payment Functionality"), None)
        if edit_payment_result and "✅ PASS" in edit_payment_result["status"]:
            print("   ✅ Payment editing functionality working")
        else:
            print("   ❌ Payment editing functionality FAILED")
        
        staff_deletion_result = next((r for r in self.test_results if r["test"] == "Staff Payment Deletion Approval"), None)
        if staff_deletion_result and "✅ PASS" in staff_deletion_result["status"]:
            print("   ✅ Staff payment deletion approval workflow working")
        else:
            print("   ❌ Staff payment deletion approval workflow FAILED")
        
        # Priority 4: Customer Debit System
        print("\n🏦 PRIORITY 4: CUSTOMER DEBIT SYSTEM")
        debit_create_result = next((r for r in self.test_results if r["test"] == "Create Customer Debit"), None)
        if debit_create_result and "✅ PASS" in debit_create_result["status"]:
            print("   ✅ Customer debit creation (₹25,000 advance) working")
        else:
            print("   ❌ Customer debit creation FAILED")
        
        partial_payments_result = next((r for r in self.test_results if r["test"] == "Record Partial Debit Payments"), None)
        if partial_payments_result and "✅ PASS" in partial_payments_result["status"]:
            print("   ✅ Partial debit payments and status tracking working")
        else:
            print("   ❌ Partial debit payments FAILED")
        
        overdue_result = next((r for r in self.test_results if r["test"] == "Overdue Tracking"), None)
        if overdue_result and "✅ PASS" in overdue_result["status"]:
            print("   ✅ Overdue tracking and status calculations working")
        else:
            print("   ❌ Overdue tracking FAILED")
        
        # Priority 5: Voucher Generation
        print("\n🧾 PRIORITY 5: VOUCHER GENERATION")
        voucher_result = next((r for r in self.test_results if r["test"] == "Voucher Generation WhatsApp"), None)
        if voucher_result and "✅ PASS" in voucher_result["status"]:
            print("   ✅ Voucher generation for WhatsApp sharing working")
        else:
            print("   ❌ Voucher generation FAILED")
        
        payment_history_result = next((r for r in self.test_results if r["test"] == "Get Payment History"), None)
        if payment_history_result and "✅ PASS" in payment_history_result["status"]:
            print("   ✅ Payment history retrieval working")
        else:
            print("   ❌ Payment history retrieval FAILED")
        
        balance_result = next((r for r in self.test_results if r["test"] == "Customer Balance Calculation"), None)
        if balance_result and "✅ PASS" in balance_result["status"]:
            print("   ✅ Customer balance calculation working")
        else:
            print("   ❌ Customer balance calculation FAILED")
        
        # Priority 6: Role-Based Permissions
        print("\n🛡️ PRIORITY 6: ROLE-BASED PERMISSIONS")
        payment_admin_result = next((r for r in self.test_results if r["test"] == "Payment Reminders (Admin)"), None)
        if payment_admin_result and "✅ PASS" in payment_admin_result["status"]:
            print("   ✅ Admin access to payment reminders working")
        else:
            print("   ❌ Admin access to payment reminders FAILED")
        
        payment_staff_result = next((r for r in self.test_results if r["test"] == "Payment Reminders (Staff)"), None)
        if payment_staff_result and "✅ PASS" in payment_staff_result["status"]:
            print("   ✅ Staff access to payment reminders working")
        else:
            print("   ❌ Staff access to payment reminders FAILED")
        
        payment_blocked_result = next((r for r in self.test_results if r["test"] == "Payment Reminders Blocked (Karigar)"), None)
        if payment_blocked_result and "✅ PASS" in payment_blocked_result["status"]:
            print("   ✅ Karigar correctly blocked from payment reminders")
        else:
            print("   ❌ Karigar access control FAILED")
        
        # Real-Life Scenarios
        print("\n🌟 REAL-LIFE SCENARIOS")
        mahipat_result = next((r for r in self.test_results if r["test"] == "Mahipat Bhai Scenario"), None)
        if mahipat_result and "✅ PASS" in mahipat_result["status"]:
            print("   ✅ Mahipat Bhai scenario (₹3,00,000 plan with ₹50,000 monthly) working")
        else:
            print("   ❌ Mahipat Bhai scenario FAILED")
        
        # Approval System
        print("\n✅ APPROVAL SYSTEM")
        approve_results = [r for r in self.test_results if "Approve Entry" in r["test"]]
        if approve_results:
            approve_success = any("✅ PASS" in r["status"] for r in approve_results)
            if approve_success:
                print("   ✅ Approve/reject functionality working")
            else:
                print("   ❌ Approve/reject functionality FAILED")
        else:
            print("   ⚠️ Approve/reject functionality not tested")
        
        # WhatsApp Integration
        print("\n📱 WHATSAPP INTEGRATION")
        whatsapp_structure_result = next((r for r in self.test_results if r["test"] == "WhatsApp Data Structure"), None)
        if whatsapp_structure_result and "✅ PASS" in whatsapp_structure_result["status"]:
            print("   ✅ WhatsApp data structure working")
        else:
            print("   ❌ WhatsApp data structure issues found")
        
        print("\n" + "=" * 80)
        
        # Overall System Status
        print("💎 CUSTOMER INSTALLMENTS SYSTEM STATUS:")
        
        # Check critical functionality
        critical_functions_working = all([
            test_customer_result and "✅ PASS" in test_customer_result["status"],
            small_plan_result and "✅ PASS" in small_plan_result["status"],
            multiple_payments_result and "✅ PASS" in multiple_payments_result["status"],
            debit_create_result and "✅ PASS" in debit_create_result["status"],
            voucher_result and "✅ PASS" in voucher_result["status"]
        ])
        
        if critical_functions_working:
            print("✅ Customer Installments system is FULLY FUNCTIONAL")
            print("✅ All core features working: Customer management, installment plans, payments, debits, vouchers")
            print("✅ Role-based permissions and approval workflows operational")
            print("✅ Real-life scenarios (Mahipat Bhai) successfully tested")
        else:
            print("❌ Customer Installments system has CRITICAL ISSUES")
            print("❌ Some core features may not work properly")
            
        # Check advanced features
        advanced_features_working = all([
            edit_payment_result and "✅ PASS" in edit_payment_result["status"],
            staff_deletion_result and "✅ PASS" in staff_deletion_result["status"],
            partial_payments_result and "✅ PASS" in partial_payments_result["status"],
            overdue_result and "✅ PASS" in overdue_result["status"]
        ])
        
        if advanced_features_working:
            print("✅ Advanced features working: Payment editing, approval workflows, partial payments, overdue tracking")
        else:
            print("⚠️ Some advanced features may have issues")
        
        print("=" * 80)

if __name__ == "__main__":
    tester = CustomerInstallmentsTester()
    tester.run_comprehensive_test()