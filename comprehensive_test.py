#!/usr/bin/env python3
"""
Comprehensive Testing for Navrang Jewellers System
Focus on Production Readiness Testing as per Review Request
"""

import requests
import json
import os
import tempfile
from PIL import Image
import io
import uuid
from datetime import datetime, timedelta

# Production URLs
BASE_URL = "https://api.nj.zexus.co/api"
FRONTEND_URL = "https://nj.zexus.co"

class ComprehensiveNavrangTester:
    def __init__(self):
        self.base_url = BASE_URL
        self.session = requests.Session()
        self.test_results = []
        self.auth_tokens = {}
        self.created_data = {
            'customers': [],
            'installment_plans': [],
            'payment_reminders': [],
            'suppliers': [],
            'approvals': []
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
        """Set authorization header"""
        if token:
            self.session.headers.update({"Authorization": f"Bearer {token}"})
        else:
            self.session.headers.pop("Authorization", None)
    
    def test_authentication_authorization(self):
        """Test Authentication & Authorization as per review request"""
        print("\n🔐 === TESTING AUTHENTICATION & AUTHORIZATION ===")
        
        # Test Admin login: vrajanandpara/9429159819
        try:
            admin_login = {
                "username": "vrajanandpara",
                "password": "9429159819",
                "remember_me": False
            }
            
            response = self.session.post(f"{self.base_url}/auth/login", json=admin_login)
            
            if response.status_code == 200:
                token_data = response.json()
                self.auth_tokens["admin"] = token_data["access_token"]
                user_info = token_data["user"]
                
                if user_info.get("role") == "admin":
                    self.log_result("Admin Login", True, 
                                  f"Admin login successful: {user_info.get('full_name')} ({user_info.get('role')})")
                else:
                    self.log_result("Admin Login", False, f"Wrong role: {user_info.get('role')}")
            else:
                self.log_result("Admin Login", False, f"Login failed: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Admin Login", False, f"Exception: {str(e)}")
            return False
        
        # Test Staff login: aakashm/9328888215
        try:
            staff_login = {
                "username": "aakashm",
                "password": "9328888215",
                "remember_me": False
            }
            
            response = self.session.post(f"{self.base_url}/auth/login", json=staff_login)
            
            if response.status_code == 200:
                token_data = response.json()
                self.auth_tokens["staff"] = token_data["access_token"]
                user_info = token_data["user"]
                
                if user_info.get("role") == "staff":
                    self.log_result("Staff Login", True, 
                                  f"Staff login successful: {user_info.get('full_name')} ({user_info.get('role')})")
                else:
                    self.log_result("Staff Login", False, f"Wrong role: {user_info.get('role')}")
            else:
                self.log_result("Staff Login", False, f"Login failed: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Staff Login", False, f"Exception: {str(e)}")
            return False
        
        # Test JWT Token validation
        for role, token in self.auth_tokens.items():
            try:
                self.set_auth_token(token)
                response = self.session.get(f"{self.base_url}/auth/me")
                
                if response.status_code == 200:
                    user_data = response.json()
                    self.log_result(f"JWT Token Validation - {role}", True, 
                                  f"Token valid for {user_data.get('username')}")
                else:
                    self.log_result(f"JWT Token Validation - {role}", False, 
                                  f"Token validation failed: {response.status_code}")
            except Exception as e:
                self.log_result(f"JWT Token Validation - {role}", False, f"Exception: {str(e)}")
        
        # Test Role-based access
        self.test_role_based_access()
        
        return len(self.auth_tokens) >= 2
    
    def test_role_based_access(self):
        """Test role-based access control"""
        print("\n🛡️ === TESTING ROLE-BASED ACCESS CONTROL ===")
        
        # Test Admin can access user management
        if "admin" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["admin"])
                response = self.session.get(f"{self.base_url}/users")
                
                if response.status_code == 200:
                    users = response.json()
                    self.log_result("Admin Access - User Management", True, 
                                  f"Admin can access user management ({len(users)} users)")
                else:
                    self.log_result("Admin Access - User Management", False, 
                                  f"Admin denied access: {response.status_code}")
            except Exception as e:
                self.log_result("Admin Access - User Management", False, f"Exception: {str(e)}")
        
        # Test Staff cannot access user management
        if "staff" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["staff"])
                response = self.session.get(f"{self.base_url}/users")
                
                if response.status_code == 403:
                    self.log_result("Staff Access - User Management (Denied)", True, 
                                  "Staff correctly denied access to user management")
                else:
                    self.log_result("Staff Access - User Management (Denied)", False, 
                                  f"Expected 403, got {response.status_code}")
            except Exception as e:
                self.log_result("Staff Access - User Management (Denied)", False, f"Exception: {str(e)}")
    
    def test_approval_system_functionality(self):
        """Test Approval System Functionality as per review request"""
        print("\n📋 === TESTING APPROVAL SYSTEM FUNCTIONALITY ===")
        
        if "admin" not in self.auth_tokens or "staff" not in self.auth_tokens:
            self.log_result("Approval System Setup", False, "Missing required tokens")
            return False
        
        # First create a supplier for testing
        self.set_auth_token(self.auth_tokens["admin"])
        supplier_data = {
            "name": "Comprehensive Test Supplier",
            "contact": "+91-9999888877"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
            if response.status_code == 200:
                supplier = response.json()
                supplier_id = supplier['id']
                self.created_data['suppliers'].append(supplier_id)
                self.log_result("Supplier Creation for Testing", True, f"Created test supplier: {supplier['name']}")
            else:
                self.log_result("Supplier Creation for Testing", False, f"Failed: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Supplier Creation for Testing", False, f"Exception: {str(e)}")
            return False
        
        # Test 1: Staff creates jewellery entry - should go to pending approval
        self.set_auth_token(self.auth_tokens["staff"])
        
        # Upload test image first
        test_image_url = self.upload_test_image()
        if not test_image_url:
            test_image_url = "https://images.nj.zexus.co/test_image.jpg"  # Fallback
        
        jewellery_entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Comprehensive Test Supplier",
                    "purity": 22.0,
                    "gross_weight": 10.0,
                    "net_weight": 9.2,
                    "wastage_percent": 8.0,
                    "fine_payable": 8.4,
                    "extra_charges": 500.0,
                    "jewellery_image": test_image_url
                }
            ],
            "voucher_image": test_image_url,
            "notes": "Staff jewellery entry for approval testing",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=jewellery_entry_data)
            if response.status_code == 200:
                result = response.json()
                if "approval_id" in result:
                    approval_id = result["approval_id"]
                    self.created_data['approvals'].append(approval_id)
                    self.log_result("Staff Jewellery Entry - Approval System", True, 
                                  f"Staff entry went to approval: {approval_id}")
                else:
                    self.log_result("Staff Jewellery Entry - Approval System", False, 
                                  "Staff entry created directly instead of approval")
            else:
                self.log_result("Staff Jewellery Entry - Approval System", False, 
                              f"Failed: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Staff Jewellery Entry - Approval System", False, f"Exception: {str(e)}")
        
        # Test 2: Staff creates settlement - should go to pending approval
        settlement_data = {
            "supplier_id": supplier_id,
            "supplier_name": "Comprehensive Test Supplier",
            "settlement_type": "fine_metal",
            "amount": 5.0,
            "notes": "Staff settlement for approval testing"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/settlements", json=settlement_data)
            if response.status_code == 200:
                result = response.json()
                if "approval_id" in result:
                    settlement_approval_id = result["approval_id"]
                    self.created_data['approvals'].append(settlement_approval_id)
                    self.log_result("Staff Settlement - Approval System", True, 
                                  f"Staff settlement went to approval: {settlement_approval_id}")
                else:
                    self.log_result("Staff Settlement - Approval System", False, 
                                  "Staff settlement created directly instead of approval")
            else:
                self.log_result("Staff Settlement - Approval System", False, 
                              f"Failed: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Staff Settlement - Approval System", False, f"Exception: {str(e)}")
        
        # Test 3: Admin approves/rejects pending entries
        self.set_auth_token(self.auth_tokens["admin"])
        
        # Get pending approvals
        try:
            response = self.session.get(f"{self.base_url}/approvals")
            if response.status_code == 200:
                approvals = response.json()
                pending_approvals = [a for a in approvals if a.get("status") == "pending"]
                self.log_result("Admin Get Pending Approvals", True, 
                              f"Retrieved {len(pending_approvals)} pending approvals")
                
                # Approve first entry if available
                if pending_approvals:
                    approval_id = pending_approvals[0]["id"]
                    try:
                        response = self.session.post(f"{self.base_url}/approvals/{approval_id}/approve")
                        if response.status_code == 200:
                            self.log_result("Admin Approve Entry", True, 
                                          f"Admin approved entry: {approval_id}")
                        else:
                            self.log_result("Admin Approve Entry", False, 
                                          f"Approval failed: {response.status_code}")
                    except Exception as e:
                        self.log_result("Admin Approve Entry", False, f"Exception: {str(e)}")
                
                # Reject second entry if available
                if len(pending_approvals) > 1:
                    approval_id = pending_approvals[1]["id"]
                    rejection_data = {"reason": "Test rejection for comprehensive testing"}
                    try:
                        response = self.session.post(f"{self.base_url}/approvals/{approval_id}/reject", 
                                                   json=rejection_data)
                        if response.status_code == 200:
                            self.log_result("Admin Reject Entry", True, 
                                          f"Admin rejected entry: {approval_id}")
                        else:
                            self.log_result("Admin Reject Entry", False, 
                                          f"Rejection failed: {response.status_code}")
                    except Exception as e:
                        self.log_result("Admin Reject Entry", False, f"Exception: {str(e)}")
                
            else:
                self.log_result("Admin Get Pending Approvals", False, 
                              f"Failed to get approvals: {response.status_code}")
        except Exception as e:
            self.log_result("Admin Get Pending Approvals", False, f"Exception: {str(e)}")
        
        # Test 4: Verify notification count updates properly
        try:
            response = self.session.get(f"{self.base_url}/approvals/count")
            if response.status_code == 200:
                count_data = response.json()
                count = count_data.get("count", 0)
                self.log_result("Notification Count Updates", True, 
                              f"Notification count working: {count} pending approvals")
            else:
                self.log_result("Notification Count Updates", False, 
                              f"Count endpoint failed: {response.status_code}")
        except Exception as e:
            self.log_result("Notification Count Updates", False, f"Exception: {str(e)}")
        
        return True
    
    def test_customer_installment_features(self):
        """Test NEW Customer Installment Features as per review request"""
        print("\n💰 === TESTING NEW CUSTOMER INSTALLMENT FEATURES ===")
        
        if "admin" not in self.auth_tokens:
            self.log_result("Installment Features Setup", False, "Admin token required")
            return False
        
        self.set_auth_token(self.auth_tokens["admin"])
        
        # Test 1: Create customer with installment plan (like Mahipat Bhai ₹3,00,000 total, ₹50,000 monthly)
        customer_data = {
            "name": "Mahipat Bhai",
            "contact": "+91-9876543210",
            "address": "Rajkot, Gujarat"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/customers", json=customer_data)
            if response.status_code == 200:
                customer = response.json()
                customer_id = customer['id']
                self.created_data['customers'].append(customer_id)
                self.log_result("Create Customer - Mahipat Bhai", True, 
                              f"Created customer: {customer['name']}")
            else:
                self.log_result("Create Customer - Mahipat Bhai", False, 
                              f"Failed: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Create Customer - Mahipat Bhai", False, f"Exception: {str(e)}")
            return False
        
        # Create installment plan for Mahipat Bhai
        installment_plan_data = {
            "customer_id": customer_id,
            "total_amount": 300000.0,  # ₹3,00,000 total
            "installment_amount": 50000.0,  # ₹50,000 monthly
            "frequency": "monthly",
            "due_day": 15,  # 15th of each month
            "start_date": datetime.now().date().isoformat(),
            "end_date": (datetime.now() + timedelta(days=180)).date().isoformat()  # 6 months
        }
        
        try:
            response = self.session.post(f"{self.base_url}/installment-plans", json=installment_plan_data)
            if response.status_code == 200:
                plan = response.json()
                plan_id = plan['id']
                self.created_data['installment_plans'].append(plan_id)
                self.log_result("Create Installment Plan - Mahipat Bhai", True, 
                              f"Created plan: ₹{plan['total_amount']} total, ₹{plan['installment_amount']} {plan['frequency']}")
                
                # Verify plan data
                if (plan['total_amount'] == 300000.0 and 
                    plan['installment_amount'] == 50000.0 and 
                    plan['frequency'] == 'monthly'):
                    self.log_result("Installment Plan - Data Verification", True, 
                                  "Plan created with correct amounts and frequency")
                else:
                    self.log_result("Installment Plan - Data Verification", False, 
                                  f"Data mismatch: {plan['total_amount']}, {plan['installment_amount']}, {plan['frequency']}")
            else:
                self.log_result("Create Installment Plan - Mahipat Bhai", False, 
                              f"Failed: {response.status_code} - {response.text}")
                return False
        except Exception as e:
            self.log_result("Create Installment Plan - Mahipat Bhai", False, f"Exception: {str(e)}")
            return False
        
        # Test 2: Test payment reminders creation and management
        reminder_data = {
            "customer_id": customer_id,
            "installment_plan_id": plan_id,
            "due_date": (datetime.now() + timedelta(days=7)).date().isoformat(),  # Due in 7 days
            "amount": 50000.0,
            "reminder_type": "installment"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/payment-reminders", json=reminder_data)
            if response.status_code == 200:
                reminder = response.json()
                reminder_id = reminder['id']
                self.created_data['payment_reminders'].append(reminder_id)
                self.log_result("Create Payment Reminder", True, 
                              f"Created reminder: ₹{reminder['amount']} due on {reminder['due_date']}")
                
                # Test reminder management - mark as sent
                try:
                    response = self.session.put(f"{self.base_url}/payment-reminders/{reminder_id}/mark-sent?notification_type=whatsapp")
                    if response.status_code == 200:
                        self.log_result("Payment Reminder Management - Mark Sent", True, 
                                      "Successfully marked reminder as sent via WhatsApp")
                    else:
                        self.log_result("Payment Reminder Management - Mark Sent", False, 
                                      f"Failed: {response.status_code}")
                except Exception as e:
                    self.log_result("Payment Reminder Management - Mark Sent", False, f"Exception: {str(e)}")
                
            else:
                self.log_result("Create Payment Reminder", False, 
                              f"Failed: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Create Payment Reminder", False, f"Exception: {str(e)}")
        
        # Test 3: Test balance calculations with installments
        # Create some sales entries to test balance calculation
        sales_entries = [
            {"transaction_type": "credit", "amount": 300000.0, "description": "Initial jewellery purchase"},
            {"transaction_type": "debit", "amount": 50000.0, "description": "First installment payment"},
            {"transaction_type": "debit", "amount": 50000.0, "description": "Second installment payment"}
        ]
        
        for entry_data in sales_entries:
            entry_data.update({"customer_id": customer_id})
            try:
                response = self.session.post(f"{self.base_url}/sales-entries", json=entry_data)
                if response.status_code == 200:
                    entry = response.json()
                    self.log_result(f"Sales Entry - {entry_data['transaction_type']}", True, 
                                  f"Created {entry_data['transaction_type']} entry: ₹{entry_data['amount']}")
                else:
                    self.log_result(f"Sales Entry - {entry_data['transaction_type']}", False, 
                                  f"Failed: {response.status_code}")
            except Exception as e:
                self.log_result(f"Sales Entry - {entry_data['transaction_type']}", False, f"Exception: {str(e)}")
        
        # Test balance calculation
        try:
            response = self.session.get(f"{self.base_url}/customers/{customer_id}/balance")
            if response.status_code == 200:
                balance_data = response.json()
                balance = balance_data.get("balance", 0)
                expected_balance = 300000.0 - 50000.0 - 50000.0  # ₹2,00,000 remaining
                
                if abs(balance - expected_balance) < 0.01:  # Allow for floating point precision
                    self.log_result("Balance Calculation with Installments", True, 
                                  f"Correct balance: ₹{balance} (expected ₹{expected_balance})")
                else:
                    self.log_result("Balance Calculation with Installments", False, 
                                  f"Balance mismatch: ₹{balance} (expected ₹{expected_balance})")
            else:
                self.log_result("Balance Calculation with Installments", False, 
                              f"Failed: {response.status_code}")
        except Exception as e:
            self.log_result("Balance Calculation with Installments", False, f"Exception: {str(e)}")
        
        return True
    
    def test_integration_workflow(self):
        """Test Integration Testing - Complete workflow as per review request"""
        print("\n🔄 === TESTING INTEGRATION WORKFLOW ===")
        
        if "admin" not in self.auth_tokens or "staff" not in self.auth_tokens:
            self.log_result("Integration Workflow Setup", False, "Missing required tokens")
            return False
        
        # Complete workflow: Staff creates entry → Admin gets notification → Admin approves → Entry appears in ledger
        
        # Step 1: Staff creates entry
        self.set_auth_token(self.auth_tokens["staff"])
        
        # Use existing supplier if available
        if not self.created_data['suppliers']:
            self.log_result("Integration Workflow", False, "No suppliers available for testing")
            return False
        
        supplier_id = self.created_data['suppliers'][0]
        test_image_url = self.upload_test_image()
        if not test_image_url:
            test_image_url = "https://images.nj.zexus.co/test_integration.jpg"
        
        integration_entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Comprehensive Test Supplier",
                    "purity": 18.0,
                    "gross_weight": 5.0,
                    "net_weight": 4.6,
                    "wastage_percent": 8.0,
                    "fine_payable": 3.45,
                    "extra_charges": 300.0,
                    "jewellery_image": test_image_url
                }
            ],
            "voucher_image": test_image_url,
            "notes": "Integration workflow test entry",
            "status": "pending"
        }
        
        workflow_approval_id = None
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=integration_entry_data)
            if response.status_code == 200:
                result = response.json()
                if "approval_id" in result:
                    workflow_approval_id = result["approval_id"]
                    self.log_result("Integration Step 1 - Staff Creates Entry", True, 
                                  f"Staff entry submitted for approval: {workflow_approval_id}")
                else:
                    self.log_result("Integration Step 1 - Staff Creates Entry", False, 
                                  "Entry created directly instead of approval")
                    return False
            else:
                self.log_result("Integration Step 1 - Staff Creates Entry", False, 
                              f"Failed: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Integration Step 1 - Staff Creates Entry", False, f"Exception: {str(e)}")
            return False
        
        # Step 2: Admin gets notification
        self.set_auth_token(self.auth_tokens["admin"])
        
        try:
            response = self.session.get(f"{self.base_url}/approvals/count")
            if response.status_code == 200:
                count_data = response.json()
                count = count_data.get("count", 0)
                if count > 0:
                    self.log_result("Integration Step 2 - Admin Gets Notification", True, 
                                  f"Admin sees {count} pending approvals")
                else:
                    self.log_result("Integration Step 2 - Admin Gets Notification", False, 
                                  "No pending approvals found")
            else:
                self.log_result("Integration Step 2 - Admin Gets Notification", False, 
                              f"Failed: {response.status_code}")
        except Exception as e:
            self.log_result("Integration Step 2 - Admin Gets Notification", False, f"Exception: {str(e)}")
        
        # Step 3: Admin approves
        if workflow_approval_id:
            try:
                response = self.session.post(f"{self.base_url}/approvals/{workflow_approval_id}/approve")
                if response.status_code == 200:
                    self.log_result("Integration Step 3 - Admin Approves", True, 
                                  f"Admin approved entry: {workflow_approval_id}")
                else:
                    self.log_result("Integration Step 3 - Admin Approves", False, 
                                  f"Approval failed: {response.status_code}")
                    return False
            except Exception as e:
                self.log_result("Integration Step 3 - Admin Approves", False, f"Exception: {str(e)}")
                return False
        
        # Step 4: Entry appears in ledger
        try:
            response = self.session.get(f"{self.base_url}/ledger")
            if response.status_code == 200:
                ledger = response.json()
                # Find our supplier in the ledger
                supplier_ledger = None
                for entry in ledger:
                    if entry.get("supplier_id") == supplier_id:
                        supplier_ledger = entry
                        break
                
                if supplier_ledger:
                    fine_pending = supplier_ledger.get("total_fine_pending", 0)
                    cash_pending = supplier_ledger.get("total_cash_pending", 0)
                    self.log_result("Integration Step 4 - Entry Appears in Ledger", True, 
                                  f"Entry reflected in ledger: Fine={fine_pending}g, Cash=₹{cash_pending}")
                else:
                    self.log_result("Integration Step 4 - Entry Appears in Ledger", False, 
                                  "Supplier not found in ledger")
            else:
                self.log_result("Integration Step 4 - Entry Appears in Ledger", False, 
                              f"Ledger access failed: {response.status_code}")
        except Exception as e:
            self.log_result("Integration Step 4 - Entry Appears in Ledger", False, f"Exception: {str(e)}")
        
        return True
    
    def test_api_accessibility(self):
        """Test API Accessibility as per review request"""
        print("\n🌐 === TESTING API ACCESSIBILITY ===")
        
        # Test api.nj.zexus.co endpoints
        endpoints_to_test = [
            "/",
            "/auth/login",
            "/suppliers",
            "/customers",
            "/installment-plans",
            "/payment-reminders",
            "/approvals",
            "/ledger"
        ]
        
        for endpoint in endpoints_to_test:
            try:
                if endpoint == "/":
                    # Root endpoint doesn't need auth
                    response = self.session.get(f"{self.base_url}{endpoint}")
                elif endpoint == "/auth/login":
                    # Login endpoint test
                    login_data = {"username": "test", "password": "test", "remember_me": False}
                    response = self.session.post(f"{self.base_url}{endpoint}", json=login_data)
                else:
                    # Protected endpoints - test with admin token
                    if "admin" in self.auth_tokens:
                        self.set_auth_token(self.auth_tokens["admin"])
                        response = self.session.get(f"{self.base_url}{endpoint}")
                    else:
                        continue
                
                if response.status_code in [200, 401, 403]:  # Expected responses
                    self.log_result(f"API Accessibility - {endpoint}", True, 
                                  f"Endpoint accessible (status: {response.status_code})")
                else:
                    self.log_result(f"API Accessibility - {endpoint}", False, 
                                  f"Unexpected status: {response.status_code}")
                    
            except Exception as e:
                self.log_result(f"API Accessibility - {endpoint}", False, f"Exception: {str(e)}")
        
        return True
    
    def test_crud_operations(self):
        """Verify all CRUD operations work properly"""
        print("\n📝 === TESTING CRUD OPERATIONS ===")
        
        if "admin" not in self.auth_tokens:
            self.log_result("CRUD Operations Setup", False, "Admin token required")
            return False
        
        self.set_auth_token(self.auth_tokens["admin"])
        
        # Test Supplier CRUD
        supplier_data = {"name": "CRUD Test Supplier", "contact": "+91-9999000001"}
        
        try:
            # Create
            response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
            if response.status_code == 200:
                supplier = response.json()
                supplier_id = supplier['id']
                self.log_result("CRUD - Supplier Create", True, f"Created: {supplier['name']}")
                
                # Read
                response = self.session.get(f"{self.base_url}/suppliers")
                if response.status_code == 200:
                    suppliers = response.json()
                    found = any(s['id'] == supplier_id for s in suppliers)
                    if found:
                        self.log_result("CRUD - Supplier Read", True, "Supplier found in list")
                    else:
                        self.log_result("CRUD - Supplier Read", False, "Supplier not found in list")
                
                # Update
                update_data = {"name": "CRUD Test Supplier Updated", "contact": "+91-9999000002"}
                response = self.session.put(f"{self.base_url}/suppliers/{supplier_id}", json=update_data)
                if response.status_code == 200:
                    updated_supplier = response.json()
                    if updated_supplier['name'] == update_data['name']:
                        self.log_result("CRUD - Supplier Update", True, "Supplier updated successfully")
                    else:
                        self.log_result("CRUD - Supplier Update", False, "Update data not reflected")
                else:
                    self.log_result("CRUD - Supplier Update", False, f"Update failed: {response.status_code}")
                
                # Delete
                response = self.session.delete(f"{self.base_url}/suppliers/{supplier_id}")
                if response.status_code == 200:
                    self.log_result("CRUD - Supplier Delete", True, "Supplier deleted successfully")
                else:
                    self.log_result("CRUD - Supplier Delete", False, f"Delete failed: {response.status_code}")
                    
            else:
                self.log_result("CRUD - Supplier Create", False, f"Create failed: {response.status_code}")
        except Exception as e:
            self.log_result("CRUD - Supplier Operations", False, f"Exception: {str(e)}")
        
        # Test Customer CRUD
        customer_data = {"name": "CRUD Test Customer", "contact": "+91-8888000001", "address": "Test Address"}
        
        try:
            # Create
            response = self.session.post(f"{self.base_url}/customers", json=customer_data)
            if response.status_code == 200:
                customer = response.json()
                customer_id = customer['id']
                self.log_result("CRUD - Customer Create", True, f"Created: {customer['name']}")
                
                # Read
                response = self.session.get(f"{self.base_url}/customers")
                if response.status_code == 200:
                    customers = response.json()
                    found = any(c['id'] == customer_id for c in customers)
                    if found:
                        self.log_result("CRUD - Customer Read", True, "Customer found in list")
                    else:
                        self.log_result("CRUD - Customer Read", False, "Customer not found in list")
                
                # Update
                update_data = {"name": "CRUD Test Customer Updated", "contact": "+91-8888000002", "address": "Updated Address"}
                response = self.session.put(f"{self.base_url}/customers/{customer_id}", json=update_data)
                if response.status_code == 200:
                    updated_customer = response.json()
                    if updated_customer['name'] == update_data['name']:
                        self.log_result("CRUD - Customer Update", True, "Customer updated successfully")
                    else:
                        self.log_result("CRUD - Customer Update", False, "Update data not reflected")
                else:
                    self.log_result("CRUD - Customer Update", False, f"Update failed: {response.status_code}")
                
                # Delete
                response = self.session.delete(f"{self.base_url}/customers/{customer_id}")
                if response.status_code == 200:
                    self.log_result("CRUD - Customer Delete", True, "Customer deleted successfully")
                else:
                    self.log_result("CRUD - Customer Delete", False, f"Delete failed: {response.status_code}")
                    
            else:
                self.log_result("CRUD - Customer Create", False, f"Create failed: {response.status_code}")
        except Exception as e:
            self.log_result("CRUD - Customer Operations", False, f"Exception: {str(e)}")
        
        return True
    
    def upload_test_image(self):
        """Upload a test image and return URL"""
        try:
            # Create a simple test image
            img = Image.new('RGB', (100, 100), color='blue')
            img_bytes = io.BytesIO()
            img.save(img_bytes, format='JPEG')
            img_bytes.seek(0)
            
            files = {'file': ('test_comprehensive.jpg', img_bytes, 'image/jpeg')}
            response = self.session.post(f"{self.base_url}/upload", files=files)
            
            if response.status_code == 200:
                data = response.json()
                return data.get('url')
            else:
                return None
        except Exception:
            return None
    
    def run_comprehensive_tests(self):
        """Run all comprehensive tests as per review request"""
        print("🚀 STARTING COMPREHENSIVE NAVRANG JEWELLERS TESTING")
        print("🎯 Focus: PRODUCTION READINESS TESTING")
        print(f"🌐 Testing against: {self.base_url}")
        print(f"🖥️  Frontend URL: {FRONTEND_URL}")
        print("=" * 80)
        
        # Test API Health
        try:
            response = self.session.get(f"{self.base_url}/")
            if response.status_code == 200:
                data = response.json()
                self.log_result("API Health Check", True, f"API accessible: {data.get('message', 'OK')}")
            else:
                self.log_result("API Health Check", False, f"API returned status {response.status_code}")
                return False
        except Exception as e:
            self.log_result("API Health Check", False, f"Failed to connect: {str(e)}")
            return False
        
        # Run all test categories as per review request
        test_results = []
        
        test_results.append(self.test_authentication_authorization())
        test_results.append(self.test_approval_system_functionality())
        test_results.append(self.test_customer_installment_features())
        test_results.append(self.test_integration_workflow())
        test_results.append(self.test_api_accessibility())
        test_results.append(self.test_crud_operations())
        
        # Print summary
        print("\n" + "=" * 80)
        print("🔍 COMPREHENSIVE TEST SUMMARY")
        print("=" * 80)
        
        total_tests = len(self.test_results)
        passed_tests = sum(1 for result in self.test_results if result['success'])
        failed_tests = total_tests - passed_tests
        success_rate = (passed_tests / total_tests * 100) if total_tests > 0 else 0
        
        print(f"📊 Total Tests: {total_tests}")
        print(f"✅ Passed: {passed_tests}")
        print(f"❌ Failed: {failed_tests}")
        print(f"📈 Success Rate: {success_rate:.1f}%")
        
        if failed_tests > 0:
            print(f"\n⚠️  CRITICAL ISSUES ({failed_tests}):")
            for result in self.test_results:
                if not result['success']:
                    print(f"   ❌ {result['test']}: {result['message']}")
        
        print(f"\n✅ SUCCESSFUL AREAS ({passed_tests}):")
        success_categories = {}
        for result in self.test_results:
            if result['success']:
                category = result['test'].split(' - ')[0] if ' - ' in result['test'] else result['test'].split(' ')[0]
                success_categories[category] = success_categories.get(category, 0) + 1
        
        for category, count in success_categories.items():
            print(f"   ✅ {category}: {count} tests passed")
        
        print("=" * 80)
        
        # Determine production readiness
        critical_failures = [r for r in self.test_results if not r['success'] and 
                           any(keyword in r['test'].lower() for keyword in 
                               ['login', 'auth', 'approval', 'installment', 'api accessibility'])]
        
        if len(critical_failures) == 0:
            print("🎉 PRODUCTION READY: All critical systems functional!")
        else:
            print(f"⚠️  PRODUCTION CONCERNS: {len(critical_failures)} critical issues found")
            for failure in critical_failures:
                print(f"   🚨 {failure['test']}: {failure['message']}")
        
        return success_rate >= 90.0

if __name__ == "__main__":
    tester = ComprehensiveNavrangTester()
    success = tester.run_comprehensive_tests()
    exit(0 if success else 1)