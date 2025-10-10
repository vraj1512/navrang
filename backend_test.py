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

# Production URLs from frontend/.env
BASE_URL = "https://api.nj.zexus.co/api"
FRONTEND_URL = "https://nj.zexus.co"

# Local URL for new features (due to routing issue with external URL)
LOCAL_BASE_URL = "http://localhost:8001/api"

class NavratnaAPITester:
    def __init__(self):
        self.base_url = BASE_URL
        self.local_base_url = LOCAL_BASE_URL
        self.session = requests.Session()
        self.test_results = []
        self.created_suppliers = []
        self.created_entries = []
        self.created_settlements = []
        self.auth_tokens = {}  # Store tokens for different users
        self.local_auth_tokens = {}  # Store tokens for local testing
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
    
    def set_auth_token(self, token):
        """Set authorization header for subsequent requests"""
        if token:
            self.session.headers.update({"Authorization": f"Bearer {token}"})
        else:
            self.session.headers.pop("Authorization", None)
    
    def test_login_endpoint(self):
        """Test JWT login endpoint with all three default users"""
        print("\n=== Testing JWT Authentication System ===")
        
        # Default users from the backend code
        default_users = [
            {
                "username": "vrajanandpara",
                "password": "9429159819",
                "expected_role": "admin",
                "full_name": "Vrajan Andpara"
            },
            {
                "username": "aakashm", 
                "password": "9328888215",
                "expected_role": "staff",
                "full_name": "Aakash M"
            },
            {
                "username": "mahendrabhai",
                "password": "9925511841",
                "expected_role": "karigar", 
                "full_name": "Mahendra Bhai"
            }
        ]
        
        for user_data in default_users:
            try:
                login_payload = {
                    "username": user_data["username"],
                    "password": user_data["password"],
                    "remember_me": False
                }
                
                response = self.session.post(f"{self.base_url}/auth/login", json=login_payload)
                
                if response.status_code == 200:
                    token_data = response.json()
                    
                    # Verify response structure
                    required_fields = ["access_token", "token_type", "user"]
                    missing_fields = [field for field in required_fields if field not in token_data]
                    
                    if missing_fields:
                        self.log_result(f"Login - {user_data['username']}", False, 
                                      f"Missing fields in response: {missing_fields}")
                        continue
                    
                    # Verify user data
                    user_info = token_data["user"]
                    if user_info.get("role") == user_data["expected_role"]:
                        self.log_result(f"Login - {user_data['username']} ({user_data['expected_role']})", True,
                                      f"Successfully logged in with correct role: {user_info.get('role')}")
                        
                        # Store token for later use
                        self.auth_tokens[user_data["username"]] = token_data["access_token"]
                        
                        # Verify token type
                        if token_data.get("token_type") == "bearer":
                            self.log_result(f"Token Type - {user_data['username']}", True, 
                                          "Correct token type: bearer")
                        else:
                            self.log_result(f"Token Type - {user_data['username']}", False,
                                          f"Incorrect token type: {token_data.get('token_type')}")
                    else:
                        self.log_result(f"Login - {user_data['username']}", False,
                                      f"Role mismatch. Expected: {user_data['expected_role']}, Got: {user_info.get('role')}")
                        
                else:
                    self.log_result(f"Login - {user_data['username']}", False,
                                  f"Login failed with status {response.status_code}: {response.text}")
                    
            except Exception as e:
                self.log_result(f"Login - {user_data['username']}", False, f"Exception: {str(e)}")
        
        return len(self.auth_tokens) > 0
    
    def get_local_auth_tokens(self):
        """Get auth tokens for local testing"""
        print("\n=== Getting Local Auth Tokens for New Features ===")
        
        # Default users from the backend code
        default_users = [
            {
                "username": "vrajanandpara",
                "password": "9429159819",
                "expected_role": "admin"
            },
            {
                "username": "aakashm", 
                "password": "9328888215",
                "expected_role": "staff"
            }
        ]
        
        for user_data in default_users:
            try:
                login_payload = {
                    "username": user_data["username"],
                    "password": user_data["password"],
                    "remember_me": False
                }
                
                response = self.session.post(f"{self.local_base_url}/auth/login", json=login_payload)
                
                if response.status_code == 200:
                    token_data = response.json()
                    self.local_auth_tokens[user_data["username"]] = token_data["access_token"]
                    self.log_result(f"Local Login - {user_data['username']}", True, 
                                  f"Got local auth token for new features testing")
                else:
                    self.log_result(f"Local Login - {user_data['username']}", False, 
                                  f"Failed to get local token: {response.status_code}")
            except Exception as e:
                self.log_result(f"Local Login - {user_data['username']}", False, f"Exception: {str(e)}")
        
        return len(self.local_auth_tokens) > 0
    
    def test_invalid_credentials(self):
        """Test login with invalid credentials"""
        print("\n=== Testing Invalid Credentials ===")
        
        invalid_attempts = [
            {
                "username": "vrajanandpara",
                "password": "wrongpassword",
                "test_name": "Wrong Password"
            },
            {
                "username": "nonexistentuser",
                "password": "anypassword", 
                "test_name": "Non-existent User"
            },
            {
                "username": "aakashm",
                "password": "9429159819",  # Wrong password for this user
                "test_name": "Wrong Password for Valid User"
            }
        ]
        
        for attempt in invalid_attempts:
            try:
                login_payload = {
                    "username": attempt["username"],
                    "password": attempt["password"],
                    "remember_me": False
                }
                
                response = self.session.post(f"{self.base_url}/auth/login", json=login_payload)
                
                if response.status_code == 401:
                    self.log_result(f"Invalid Login - {attempt['test_name']}", True,
                                  "Correctly rejected invalid credentials with 401")
                else:
                    self.log_result(f"Invalid Login - {attempt['test_name']}", False,
                                  f"Expected 401, got {response.status_code}: {response.text}")
                    
            except Exception as e:
                self.log_result(f"Invalid Login - {attempt['test_name']}", False, f"Exception: {str(e)}")
    
    def test_token_validation(self):
        """Test /auth/me endpoint with JWT tokens"""
        print("\n=== Testing Token Validation (/auth/me) ===")
        
        for username, token in self.auth_tokens.items():
            try:
                # Set authorization header
                self.set_auth_token(token)
                
                response = self.session.get(f"{self.base_url}/auth/me")
                
                if response.status_code == 200:
                    user_data = response.json()
                    
                    # Verify user data structure
                    required_fields = ["id", "username", "full_name", "role", "created_at"]
                    missing_fields = [field for field in required_fields if field not in user_data]
                    
                    if missing_fields:
                        self.log_result(f"Token Validation - {username}", False,
                                      f"Missing fields in user data: {missing_fields}")
                    else:
                        if user_data.get("username") == username:
                            self.log_result(f"Token Validation - {username}", True,
                                          f"Token valid, user data correct: {user_data.get('role')}")
                        else:
                            self.log_result(f"Token Validation - {username}", False,
                                          f"Username mismatch. Expected: {username}, Got: {user_data.get('username')}")
                else:
                    self.log_result(f"Token Validation - {username}", False,
                                  f"Token validation failed with status {response.status_code}: {response.text}")
                    
            except Exception as e:
                self.log_result(f"Token Validation - {username}", False, f"Exception: {str(e)}")
        
        # Test with invalid token
        try:
            self.set_auth_token("invalid_token_12345")
            response = self.session.get(f"{self.base_url}/auth/me")
            
            if response.status_code == 401:
                self.log_result("Token Validation - Invalid Token", True,
                              "Correctly rejected invalid token with 401")
            else:
                self.log_result("Token Validation - Invalid Token", False,
                              f"Expected 401 for invalid token, got {response.status_code}")
        except Exception as e:
            self.log_result("Token Validation - Invalid Token", False, f"Exception: {str(e)}")
        
        # Test without token
        try:
            self.set_auth_token(None)
            response = self.session.get(f"{self.base_url}/auth/me")
            
            if response.status_code == 403:  # FastAPI HTTPBearer returns 403 for missing token
                self.log_result("Token Validation - No Token", True,
                              "Correctly rejected missing token with 403")
            elif response.status_code == 401:
                self.log_result("Token Validation - No Token", True,
                              "Correctly rejected missing token with 401")
            else:
                self.log_result("Token Validation - No Token", False,
                              f"Expected 401/403 for missing token, got {response.status_code}")
        except Exception as e:
            self.log_result("Token Validation - No Token", False, f"Exception: {str(e)}")
    
    def test_protected_routes(self):
        """Test that supplier routes now require authentication"""
        print("\n=== Testing Protected Routes ===")
        
        # Test without authentication first
        self.set_auth_token(None)
        
        try:
            response = self.session.get(f"{self.base_url}/suppliers")
            
            if response.status_code in [401, 403]:
                self.log_result("Protected Route - Suppliers (No Auth)", True,
                              f"Correctly blocked unauthenticated access with {response.status_code}")
            else:
                self.log_result("Protected Route - Suppliers (No Auth)", False,
                              f"Expected 401/403 for unauthenticated access, got {response.status_code}")
        except Exception as e:
            self.log_result("Protected Route - Suppliers (No Auth)", False, f"Exception: {str(e)}")
        
        # Test with valid authentication
        if "vrajanandpara" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["vrajanandpara"])
                response = self.session.get(f"{self.base_url}/suppliers")
                
                if response.status_code == 200:
                    suppliers = response.json()
                    self.log_result("Protected Route - Suppliers (With Auth)", True,
                                  f"Successfully accessed with valid token, got {len(suppliers)} suppliers")
                else:
                    self.log_result("Protected Route - Suppliers (With Auth)", False,
                                  f"Failed to access with valid token: {response.status_code}")
            except Exception as e:
                self.log_result("Protected Route - Suppliers (With Auth)", False, f"Exception: {str(e)}")
    
    def test_role_based_access(self):
        """Test role-based access control"""
        print("\n=== Testing Role-Based Access Control ===")
        
        # Test Admin access to supplier creation
        if "vrajanandpara" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["vrajanandpara"])
                
                supplier_data = {
                    "name": "Test Supplier for Auth",
                    "contact": "+91-9999999999"
                }
                
                response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
                
                if response.status_code == 200:
                    supplier = response.json()
                    self.created_suppliers.append(supplier['id'])
                    self.log_result("Role Access - Admin Create Supplier", True,
                                  "Admin successfully created supplier")
                else:
                    self.log_result("Role Access - Admin Create Supplier", False,
                                  f"Admin failed to create supplier: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result("Role Access - Admin Create Supplier", False, f"Exception: {str(e)}")
        
        # Test Staff access to supplier creation
        if "aakashm" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["aakashm"])
                
                supplier_data = {
                    "name": "Test Supplier by Staff",
                    "contact": "+91-8888888888"
                }
                
                response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
                
                if response.status_code == 200:
                    supplier = response.json()
                    self.created_suppliers.append(supplier['id'])
                    self.log_result("Role Access - Staff Create Supplier", True,
                                  "Staff successfully created supplier")
                else:
                    self.log_result("Role Access - Staff Create Supplier", False,
                                  f"Staff failed to create supplier: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result("Role Access - Staff Create Supplier", False, f"Exception: {str(e)}")
        
        # Test Karigar access to supplier creation (should be denied)
        if "mahendrabhai" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["mahendrabhai"])
                
                supplier_data = {
                    "name": "Test Supplier by Karigar",
                    "contact": "+91-7777777777"
                }
                
                response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
                
                if response.status_code == 403:
                    self.log_result("Role Access - Karigar Create Supplier (Denied)", True,
                                  "Karigar correctly denied access to create supplier")
                else:
                    self.log_result("Role Access - Karigar Create Supplier (Denied)", False,
                                  f"Expected 403 for Karigar, got {response.status_code}")
            except Exception as e:
                self.log_result("Role Access - Karigar Create Supplier (Denied)", False, f"Exception: {str(e)}")
        
        # Test that all authenticated users can read suppliers
        for username, token in self.auth_tokens.items():
            try:
                self.set_auth_token(token)
                response = self.session.get(f"{self.base_url}/suppliers")
                
                if response.status_code == 200:
                    suppliers = response.json()
                    self.log_result(f"Role Access - {username} Read Suppliers", True,
                                  f"{username} can read suppliers ({len(suppliers)} found)")
                else:
                    self.log_result(f"Role Access - {username} Read Suppliers", False,
                                  f"{username} failed to read suppliers: {response.status_code}")
            except Exception as e:
                self.log_result(f"Role Access - {username} Read Suppliers", False, f"Exception: {str(e)}")

    def test_user_management_crud(self):
        """Test User Management CRUD operations (Admin only)"""
        print("\n=== Testing User Management APIs (Admin Only) ===")
        
        # Ensure we have admin token
        if "vrajanandpara" not in self.auth_tokens:
            self.log_result("User Management Setup", False, "Admin token not available")
            return False
        
        admin_token = self.auth_tokens["vrajanandpara"]
        created_user_ids = []
        
        # Test 1: Get All Users (Admin only)
        try:
            self.set_auth_token(admin_token)
            response = self.session.get(f"{self.base_url}/users")
            
            if response.status_code == 200:
                users = response.json()
                self.log_result("Get All Users - Admin", True, 
                              f"Admin successfully retrieved {len(users)} users")
                
                # Verify default users exist
                usernames = [user.get('username') for user in users]
                expected_users = ['vrajanandpara', 'aakashm', 'mahendrabhai']
                for expected_user in expected_users:
                    if expected_user in usernames:
                        self.log_result(f"Default User Check - {expected_user}", True,
                                      f"Default user {expected_user} exists in system")
                    else:
                        self.log_result(f"Default User Check - {expected_user}", False,
                                      f"Default user {expected_user} missing from system")
            else:
                self.log_result("Get All Users - Admin", False,
                              f"Admin failed to get users: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Get All Users - Admin", False, f"Exception: {str(e)}")
        
        # Test 2: Non-Admin access to users endpoint (should be denied)
        if "aakashm" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["aakashm"])
                response = self.session.get(f"{self.base_url}/users")
                
                if response.status_code == 403:
                    self.log_result("Get All Users - Staff (Denied)", True,
                                  "Staff correctly denied access to users endpoint")
                else:
                    self.log_result("Get All Users - Staff (Denied)", False,
                                  f"Expected 403 for staff, got {response.status_code}")
            except Exception as e:
                self.log_result("Get All Users - Staff (Denied)", False, f"Exception: {str(e)}")
        
        if "mahendrabhai" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["mahendrabhai"])
                response = self.session.get(f"{self.base_url}/users")
                
                if response.status_code == 403:
                    self.log_result("Get All Users - Karigar (Denied)", True,
                                  "Karigar correctly denied access to users endpoint")
                else:
                    self.log_result("Get All Users - Karigar (Denied)", False,
                                  f"Expected 403 for karigar, got {response.status_code}")
            except Exception as e:
                self.log_result("Get All Users - Karigar (Denied)", False, f"Exception: {str(e)}")
        
        # Test 3: Create New Staff User
        self.set_auth_token(admin_token)
        import uuid
        unique_suffix = str(uuid.uuid4())[:8]
        staff_user_data = {
            "username": f"teststaff_{unique_suffix}",
            "password": "testpass123",
            "full_name": "Test Staff Member",
            "role": "staff"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/users", json=staff_user_data)
            
            if response.status_code == 200:
                user = response.json()
                created_user_ids.append(user['id'])
                self.log_result("Create Staff User", True,
                              f"Successfully created staff user: {user['username']}")
                
                # Verify user data
                if user.get('role') == 'staff' and user.get('username') == staff_user_data['username']:
                    self.log_result("Create Staff User - Data Verification", True,
                                  "Staff user created with correct role and username")
                else:
                    self.log_result("Create Staff User - Data Verification", False,
                                  f"User data incorrect: role={user.get('role')}, username={user.get('username')}")
            else:
                self.log_result("Create Staff User", False,
                              f"Failed to create staff user: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Create Staff User", False, f"Exception: {str(e)}")
        
        # Test 4: Create Karigar User
        unique_suffix2 = str(uuid.uuid4())[:8]
        karigar_user_data = {
            "username": f"testkarigar_{unique_suffix2}",
            "password": "karigarpass123",
            "full_name": "Test Karigar Member",
            "role": "karigar"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/users", json=karigar_user_data)
            
            if response.status_code == 200:
                user = response.json()
                created_user_ids.append(user['id'])
                self.log_result("Create Karigar User", True,
                              f"Successfully created karigar user: {user['username']}")
                
                # Verify user data
                if user.get('role') == 'karigar' and user.get('username') == karigar_user_data['username']:
                    self.log_result("Create Karigar User - Data Verification", True,
                                  "Karigar user created with correct role and username")
                else:
                    self.log_result("Create Karigar User - Data Verification", False,
                                  f"User data incorrect: role={user.get('role')}, username={user.get('username')}")
            else:
                self.log_result("Create Karigar User", False,
                              f"Failed to create karigar user: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Create Karigar User", False, f"Exception: {str(e)}")
        
        # Test 5: Create Another Admin User
        unique_suffix3 = str(uuid.uuid4())[:8]
        admin_user_data = {
            "username": f"testadmin_{unique_suffix3}",
            "password": "adminpass123",
            "full_name": "Test Admin Member",
            "role": "admin"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/users", json=admin_user_data)
            
            if response.status_code == 200:
                user = response.json()
                created_user_ids.append(user['id'])
                self.log_result("Create Admin User", True,
                              f"Successfully created admin user: {user['username']}")
                
                # Verify user data
                if user.get('role') == 'admin' and user.get('username') == admin_user_data['username']:
                    self.log_result("Create Admin User - Data Verification", True,
                                  "Admin user created with correct role and username")
                else:
                    self.log_result("Create Admin User - Data Verification", False,
                                  f"User data incorrect: role={user.get('role')}, username={user.get('username')}")
            else:
                self.log_result("Create Admin User", False,
                              f"Failed to create admin user: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Create Admin User", False, f"Exception: {str(e)}")
        
        # Test 6: Duplicate Username Prevention
        duplicate_user_data = {
            "username": f"teststaff_{unique_suffix}",  # Same as created above
            "password": "anotherpass",
            "full_name": "Another Test User",
            "role": "staff"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/users", json=duplicate_user_data)
            
            if response.status_code == 400:
                self.log_result("Duplicate Username Prevention", True,
                              "Correctly prevented duplicate username creation")
            else:
                self.log_result("Duplicate Username Prevention", False,
                              f"Expected 400 for duplicate username, got {response.status_code}")
        except Exception as e:
            self.log_result("Duplicate Username Prevention", False, f"Exception: {str(e)}")
        
        # Test 7: Self-Deletion Prevention
        # Get current admin user ID
        try:
            response = self.session.get(f"{self.base_url}/auth/me")
            if response.status_code == 200:
                current_user = response.json()
                admin_user_id = current_user['id']
                
                # Try to delete own account
                response = self.session.delete(f"{self.base_url}/users/{admin_user_id}")
                
                if response.status_code == 400:
                    self.log_result("Self-Deletion Prevention", True,
                                  "Correctly prevented admin from deleting own account")
                else:
                    self.log_result("Self-Deletion Prevention", False,
                                  f"Expected 400 for self-deletion, got {response.status_code}")
            else:
                self.log_result("Self-Deletion Prevention", False,
                              "Failed to get current user info for self-deletion test")
        except Exception as e:
            self.log_result("Self-Deletion Prevention", False, f"Exception: {str(e)}")
        
        # Test 8: Delete Created Users (except if we want to keep them)
        for user_id in created_user_ids:
            try:
                response = self.session.delete(f"{self.base_url}/users/{user_id}")
                
                if response.status_code == 200:
                    self.log_result(f"Delete User - {user_id}", True,
                                  "Successfully deleted test user")
                else:
                    self.log_result(f"Delete User - {user_id}", False,
                                  f"Failed to delete user: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result(f"Delete User - {user_id}", False, f"Exception: {str(e)}")
        
        # Test 9: Non-Admin User Creation (should be denied)
        if "aakashm" in self.auth_tokens:
            try:
                self.set_auth_token(self.auth_tokens["aakashm"])
                
                unauthorized_user_data = {
                    "username": "unauthorizeduser",
                    "password": "testpass",
                    "full_name": "Unauthorized User",
                    "role": "staff"
                }
                
                response = self.session.post(f"{self.base_url}/users", json=unauthorized_user_data)
                
                if response.status_code == 403:
                    self.log_result("User Creation - Staff (Denied)", True,
                                  "Staff correctly denied access to create users")
                else:
                    self.log_result("User Creation - Staff (Denied)", False,
                                  f"Expected 403 for staff user creation, got {response.status_code}")
            except Exception as e:
                self.log_result("User Creation - Staff (Denied)", False, f"Exception: {str(e)}")
        
        return True
    
    def test_jwt_authentication_system(self):
        """Run all JWT authentication tests"""
        print(f"🔐 Starting JWT Authentication System Tests")
        print(f"🌐 Testing against: {self.base_url}")
        print("=" * 60)
        
        # Test login with all default users
        if not self.test_login_endpoint():
            self.log_result("JWT System", False, "No users could login - authentication system may be broken")
            return False
        
        # Test invalid credentials
        self.test_invalid_credentials()
        
        # Test token validation
        self.test_token_validation()
        
        # Test protected routes
        self.test_protected_routes()
        
        # Test role-based access
        self.test_role_based_access()
        
        # Test user management CRUD (NEW - Primary focus)
        self.test_user_management_crud()
        
        return True
    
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
    
    def test_approval_system(self):
        """Test the new approval system for staff submissions"""
        print("\n=== Testing Approval System (NEW FEATURE) ===")
        
        # Get local auth tokens for new features
        if not hasattr(self, 'local_auth_tokens') or not self.local_auth_tokens:
            if not self.get_local_auth_tokens():
                self.log_result("Approval System Setup", False, "Failed to get local auth tokens")
                return False
        
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        staff_token = self.local_auth_tokens.get("aakashm")
        
        if not admin_token or not staff_token:
            self.log_result("Approval System Setup", False, "Missing required tokens (admin/staff)")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        # Test 1: Staff submits jewellery entry for approval
        self.set_auth_token(staff_token)
        
        # First create a supplier for the test
        self.set_auth_token(admin_token)
        supplier_data = {
            "name": "Approval Test Supplier",
            "contact": "+91-9999999999"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/suppliers", json=supplier_data)
            if response.status_code == 200:
                supplier = response.json()
                supplier_id = supplier['id']
                self.created_suppliers.append(supplier_id)
            else:
                self.log_result("Approval System - Supplier Setup", False, "Failed to create test supplier")
                return False
        except Exception as e:
            self.log_result("Approval System - Supplier Setup", False, f"Exception: {str(e)}")
            return False
        
        # Switch back to staff token for submission
        self.set_auth_token(staff_token)
        
        # Upload test image first
        voucher_image_url = self.test_image_upload()
        if not voucher_image_url:
            voucher_image_url = "https://images.nj.zexus.co/test_voucher.jpg"  # Fallback
        
        # Staff submits jewellery entry (should go to approval)
        entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Approval Test Supplier",
                    "purity": 22.0,
                    "gross_weight": 5.0,
                    "net_weight": 4.5,
                    "wastage_percent": 10.0,
                    "fine_payable": 4.1,
                    "extra_charges": 200.0,
                    "jewellery_image": voucher_image_url
                }
            ],
            "voucher_image": voucher_image_url,
            "notes": "Staff submission for approval test",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=entry_data)
            if response.status_code == 200:
                result = response.json()
                if "approval_id" in result:
                    approval_id = result["approval_id"]
                    self.log_result("Staff Jewellery Submission", True, 
                                  f"Staff submission went to approval system: {approval_id}")
                else:
                    self.log_result("Staff Jewellery Submission", False, 
                                  "Staff submission should go to approval but created directly")
            else:
                self.log_result("Staff Jewellery Submission", False, 
                              f"Staff submission failed: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Staff Jewellery Submission", False, f"Exception: {str(e)}")
        
        # Test 2: Staff submits settlement for approval
        settlement_data = {
            "supplier_id": supplier_id,
            "supplier_name": "Approval Test Supplier",
            "settlement_type": "fine_metal",
            "amount": 2.5,
            "notes": "Staff settlement for approval test"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/settlements", json=settlement_data)
            if response.status_code == 200:
                result = response.json()
                if "approval_id" in result:
                    settlement_approval_id = result["approval_id"]
                    self.log_result("Staff Settlement Submission", True, 
                                  f"Staff settlement went to approval system: {settlement_approval_id}")
                else:
                    self.log_result("Staff Settlement Submission", False, 
                                  "Staff settlement should go to approval but created directly")
            else:
                self.log_result("Staff Settlement Submission", False, 
                              f"Staff settlement failed: {response.status_code} - {response.text}")
        except Exception as e:
            self.log_result("Staff Settlement Submission", False, f"Exception: {str(e)}")
        
        # Test 3: Admin views pending approvals
        self.set_auth_token(admin_token)
        
        try:
            response = self.session.get(f"{self.base_url}/approvals")
            if response.status_code == 200:
                approvals = response.json()
                self.log_result("Admin View Pending Approvals", True, 
                              f"Admin retrieved {len(approvals)} pending approvals")
                
                # Store approval IDs for further testing
                approval_ids = [approval["id"] for approval in approvals if approval.get("status") == "pending"]
                
            else:
                self.log_result("Admin View Pending Approvals", False, 
                              f"Failed to get approvals: {response.status_code}")
                approval_ids = []
        except Exception as e:
            self.log_result("Admin View Pending Approvals", False, f"Exception: {str(e)}")
            approval_ids = []
        
        # Test 4: Admin approves an entry
        if approval_ids:
            try:
                approval_id = approval_ids[0]
                response = self.session.post(f"{self.base_url}/approvals/{approval_id}/approve")
                if response.status_code == 200:
                    self.log_result("Admin Approve Entry", True, 
                                  f"Admin successfully approved entry: {approval_id}")
                else:
                    self.log_result("Admin Approve Entry", False, 
                                  f"Failed to approve: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result("Admin Approve Entry", False, f"Exception: {str(e)}")
        
        # Test 5: Admin rejects an entry (if we have more)
        if len(approval_ids) > 1:
            try:
                approval_id = approval_ids[1]
                rejection_data = {"reason": "Test rejection for approval system"}
                response = self.session.post(f"{self.base_url}/approvals/{approval_id}/reject", json=rejection_data)
                if response.status_code == 200:
                    self.log_result("Admin Reject Entry", True, 
                                  f"Admin successfully rejected entry: {approval_id}")
                else:
                    self.log_result("Admin Reject Entry", False, 
                                  f"Failed to reject: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result("Admin Reject Entry", False, f"Exception: {str(e)}")
        
        # Test 6: Get approval count for notifications
        try:
            response = self.session.get(f"{self.base_url}/approvals/count")
            if response.status_code == 200:
                count_data = response.json()
                count = count_data.get("count", 0)
                self.log_result("Approval Count Notifications", True, 
                              f"Approval count endpoint working: {count} pending")
            else:
                self.log_result("Approval Count Notifications", False, 
                              f"Failed to get count: {response.status_code}")
        except Exception as e:
            self.log_result("Approval Count Notifications", False, f"Exception: {str(e)}")
        
        # Test 7: Admin direct creation (should bypass approval)
        self.set_auth_token(admin_token)
        
        admin_entry_data = {
            "items": [
                {
                    "supplier_id": supplier_id,
                    "supplier_name": "Approval Test Supplier",
                    "purity": 18.0,
                    "gross_weight": 3.0,
                    "net_weight": 2.8,
                    "wastage_percent": 6.7,
                    "fine_payable": 2.1,
                    "extra_charges": 100.0,
                    "jewellery_image": voucher_image_url
                }
            ],
            "voucher_image": voucher_image_url,
            "notes": "Admin direct creation test",
            "status": "pending"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/jewellery-entries", json=admin_entry_data)
            if response.status_code == 200:
                result = response.json()
                if "id" in result and "approval_id" not in result:
                    entry_id = result["id"]
                    self.created_entries.append(entry_id)
                    self.log_result("Admin Direct Creation", True, 
                                  f"Admin created entry directly: {entry_id}")
                else:
                    self.log_result("Admin Direct Creation", False, 
                                  "Admin submission went to approval instead of direct creation")
            else:
                self.log_result("Admin Direct Creation", False, 
                              f"Admin direct creation failed: {response.status_code}")
        except Exception as e:
            self.log_result("Admin Direct Creation", False, f"Exception: {str(e)}")
        
        # Restore original base URL
        self.base_url = original_base_url
        return True
    
    def test_module_management(self):
        """Test module management system (Admin only)"""
        print("\n=== Testing Module Management (NEW FEATURE) ===")
        
        # Use local auth tokens for new features
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        
        if not admin_token:
            self.log_result("Module Management Setup", False, "Admin token not available")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        self.set_auth_token(admin_token)
        
        # Test 1: Get module settings
        try:
            response = self.session.get(f"{self.base_url}/modules/settings")
            if response.status_code == 200:
                modules = response.json()
                self.log_result("Get Module Settings", True, 
                              f"Retrieved {len(modules)} module settings")
                
                # Verify expected modules exist
                module_ids = [module.get("module_id") for module in modules]
                expected_modules = ["module1", "module2", "module3", "module4", "module5", "customers"]
                
                for expected_module in expected_modules:
                    if expected_module in module_ids:
                        self.log_result(f"Module Check - {expected_module}", True, 
                                      f"Module {expected_module} exists in settings")
                    else:
                        self.log_result(f"Module Check - {expected_module}", False, 
                                      f"Module {expected_module} missing from settings")
                
            else:
                self.log_result("Get Module Settings", False, 
                              f"Failed to get modules: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Get Module Settings", False, f"Exception: {str(e)}")
            return False
        
        # Test 2: Toggle module on/off (test with module1)
        try:
            response = self.session.post(f"{self.base_url}/modules/module1/toggle")
            if response.status_code == 200:
                result = response.json()
                new_status = result.get("is_enabled")
                self.log_result("Toggle Module - module1", True, 
                              f"Module1 toggled to: {new_status}")
                
                # Toggle back to original state
                response2 = self.session.post(f"{self.base_url}/modules/module1/toggle")
                if response2.status_code == 200:
                    result2 = response2.json()
                    final_status = result2.get("is_enabled")
                    self.log_result("Toggle Module - module1 (back)", True, 
                                  f"Module1 toggled back to: {final_status}")
                
            else:
                self.log_result("Toggle Module - module1", False, 
                              f"Failed to toggle module: {response.status_code}")
        except Exception as e:
            self.log_result("Toggle Module - module1", False, f"Exception: {str(e)}")
        
        # Test 3: Test with new customer module
        try:
            response = self.session.post(f"{self.base_url}/modules/customers/toggle")
            if response.status_code == 200:
                result = response.json()
                new_status = result.get("is_enabled")
                self.log_result("Toggle Module - customers", True, 
                              f"Customers module toggled to: {new_status}")
            else:
                self.log_result("Toggle Module - customers", False, 
                              f"Failed to toggle customers module: {response.status_code}")
        except Exception as e:
            self.log_result("Toggle Module - customers", False, f"Exception: {str(e)}")
        
        # Test 4: Non-admin access (should be denied)
        if "aakashm" in self.auth_tokens:
            self.set_auth_token(self.auth_tokens["aakashm"])
            
            try:
                response = self.session.post(f"{self.base_url}/modules/module1/toggle")
                if response.status_code == 403:
                    self.log_result("Module Toggle - Staff (Denied)", True, 
                                  "Staff correctly denied module toggle access")
                else:
                    self.log_result("Module Toggle - Staff (Denied)", False, 
                                  f"Expected 403 for staff, got {response.status_code}")
            except Exception as e:
                self.log_result("Module Toggle - Staff (Denied)", False, f"Exception: {str(e)}")
        
        return True
    
    def test_customer_sales_system(self):
        """Test the new customer sales system"""
        print("\n=== Testing Customer Sales System (NEW FEATURE) ===")
        
        # Get local auth tokens for new features
        if not hasattr(self, 'local_auth_tokens') or not self.local_auth_tokens:
            if not self.get_local_auth_tokens():
                self.log_result("Customer Sales Setup", False, "Failed to get local auth tokens")
                return False
        
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        staff_token = self.local_auth_tokens.get("aakashm")
        
        if not admin_token:
            self.log_result("Customer Sales Setup", False, "Admin token not available")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        created_customers = []
        
        # Test 1: Create customers (Admin)
        self.set_auth_token(admin_token)
        
        customers_data = [
            {
                "name": "Ramesh Patel",
                "contact": "+91-9876543210",
                "address": "123 Gold Street, Ahmedabad"
            },
            {
                "name": "Priya Shah", 
                "contact": "+91-9876543211",
                "address": "456 Silver Lane, Surat"
            },
            {
                "name": "Kiran Modi",
                "contact": "+91-9876543212"
                # No address - testing optional field
            }
        ]
        
        for customer_data in customers_data:
            try:
                response = self.session.post(f"{self.base_url}/customers", json=customer_data)
                if response.status_code == 200:
                    customer = response.json()
                    created_customers.append(customer["id"])
                    self.log_result(f"Create Customer - {customer_data['name']}", True, 
                                  f"Created customer: {customer['id']}")
                else:
                    self.log_result(f"Create Customer - {customer_data['name']}", False, 
                                  f"Failed: {response.status_code} - {response.text}")
            except Exception as e:
                self.log_result(f"Create Customer - {customer_data['name']}", False, f"Exception: {str(e)}")
        
        # Test 2: Get all customers
        try:
            response = self.session.get(f"{self.base_url}/customers")
            if response.status_code == 200:
                customers = response.json()
                self.log_result("Get All Customers", True, 
                              f"Retrieved {len(customers)} customers")
            else:
                self.log_result("Get All Customers", False, 
                              f"Failed: {response.status_code}")
        except Exception as e:
            self.log_result("Get All Customers", False, f"Exception: {str(e)}")
        
        # Test 3: Create sales entries (CR/DR transactions)
        if created_customers:
            customer_id = created_customers[0]
            
            sales_entries = [
                {
                    "customer_id": customer_id,
                    "transaction_type": "credit",
                    "amount": 50000.0,
                    "description": "Gold necklace purchase"
                },
                {
                    "customer_id": customer_id,
                    "transaction_type": "debit", 
                    "amount": 20000.0,
                    "description": "Partial payment received"
                },
                {
                    "customer_id": customer_id,
                    "transaction_type": "credit",
                    "amount": 15000.0,
                    "description": "Gold earrings purchase"
                }
            ]
            
            for entry_data in sales_entries:
                try:
                    response = self.session.post(f"{self.base_url}/sales-entries", json=entry_data)
                    if response.status_code == 200:
                        entry = response.json()
                        self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", True, 
                                      f"Created {entry_data['transaction_type']} entry: ₹{entry_data['amount']}")
                    else:
                        self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", False, 
                                      f"Failed: {response.status_code} - {response.text}")
                except Exception as e:
                    self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", False, f"Exception: {str(e)}")
        
        # Test 4: Get customer balance
        if created_customers:
            customer_id = created_customers[0]
            
            try:
                response = self.session.get(f"{self.base_url}/customers/{customer_id}/balance")
                if response.status_code == 200:
                    balance_data = response.json()
                    balance = balance_data.get("balance", 0)
                    balance_type = balance_data.get("balance_type", "unknown")
                    
                    # Expected: 50000 + 15000 - 20000 = 45000 (customer owes)
                    expected_balance = 45000.0
                    if abs(balance - expected_balance) < 0.01:  # Allow for floating point precision
                        self.log_result("Customer Balance Calculation", True, 
                                      f"Correct balance: ₹{balance} ({balance_type})")
                    else:
                        self.log_result("Customer Balance Calculation", False, 
                                      f"Incorrect balance: ₹{balance}, expected: ₹{expected_balance}")
                else:
                    self.log_result("Customer Balance Calculation", False, 
                                  f"Failed: {response.status_code}")
            except Exception as e:
                self.log_result("Customer Balance Calculation", False, f"Exception: {str(e)}")
        
        # Test 5: Staff access to customer operations
        if staff_token:
            self.set_auth_token(staff_token)
            
            # Staff should be able to create customers
            staff_customer_data = {
                "name": "Staff Created Customer",
                "contact": "+91-9999999999"
            }
            
            try:
                response = self.session.post(f"{self.base_url}/customers", json=staff_customer_data)
                if response.status_code == 200:
                    customer = response.json()
                    created_customers.append(customer["id"])
                    self.log_result("Staff Create Customer", True, 
                                  f"Staff created customer: {customer['id']}")
                else:
                    self.log_result("Staff Create Customer", False, 
                                  f"Staff failed to create customer: {response.status_code}")
            except Exception as e:
                self.log_result("Staff Create Customer", False, f"Exception: {str(e)}")
            
            # Staff should be able to create sales entries
            if created_customers:
                staff_entry_data = {
                    "customer_id": created_customers[-1],  # Use the staff-created customer
                    "transaction_type": "credit",
                    "amount": 25000.0,
                    "description": "Staff recorded sale"
                }
                
                try:
                    response = self.session.post(f"{self.base_url}/sales-entries", json=staff_entry_data)
                    if response.status_code == 200:
                        self.log_result("Staff Create Sales Entry", True, 
                                      "Staff created sales entry successfully")
                    else:
                        self.log_result("Staff Create Sales Entry", False, 
                                      f"Staff failed to create sales entry: {response.status_code}")
                except Exception as e:
                    self.log_result("Staff Create Sales Entry", False, f"Exception: {str(e)}")
        
        # Test 6: Karigar access (should be limited)
        if "mahendrabhai" in self.auth_tokens:
            self.set_auth_token(self.auth_tokens["mahendrabhai"])
            
            # Karigar should NOT be able to create customers
            karigar_customer_data = {
                "name": "Karigar Attempt Customer",
                "contact": "+91-8888888888"
            }
            
            try:
                response = self.session.post(f"{self.base_url}/customers", json=karigar_customer_data)
                if response.status_code == 403:
                    self.log_result("Karigar Create Customer (Denied)", True, 
                                  "Karigar correctly denied customer creation")
                else:
                    self.log_result("Karigar Create Customer (Denied)", False, 
                                  f"Expected 403 for karigar, got {response.status_code}")
            except Exception as e:
                self.log_result("Karigar Create Customer (Denied)", False, f"Exception: {str(e)}")
            
            # But Karigar should be able to read customers
            try:
                response = self.session.get(f"{self.base_url}/customers")
                if response.status_code == 200:
                    customers = response.json()
                    self.log_result("Karigar Read Customers", True, 
                                  f"Karigar can read {len(customers)} customers")
                else:
                    self.log_result("Karigar Read Customers", False, 
                                  f"Karigar failed to read customers: {response.status_code}")
            except Exception as e:
                self.log_result("Karigar Read Customers", False, f"Exception: {str(e)}")
        
        # Restore original base URL
        self.base_url = original_base_url
        return True
    
    def test_branding_update(self):
        """Test that branding has been updated to Navrang Jewellers"""
        print("\n=== Testing Branding Update ===")
        
        try:
            response = self.session.get(f"{self.base_url}/")
            if response.status_code == 200:
                data = response.json()
                message = data.get("message", "")
                
                if "Navrang" in message:
                    self.log_result("Branding Update", True, 
                                  f"Branding updated correctly: {message}")
                else:
                    self.log_result("Branding Update", False, 
                                  f"Branding not updated. Message: {message}")
            else:
                self.log_result("Branding Update", False, 
                              f"Failed to get root message: {response.status_code}")
        except Exception as e:
            self.log_result("Branding Update", False, f"Exception: {str(e)}")
        
        return True
    
    def test_installment_plans_api(self):
        """Test Installment Plans API (NEW FEATURE)"""
        print("\n=== Testing Installment Plans API (NEW FEATURE) ===")
        
        # Get local auth tokens for new features
        if not self.get_local_auth_tokens():
            self.log_result("Installment Plans Setup", False, "Failed to get local auth tokens")
            return False
        
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        staff_token = self.local_auth_tokens.get("aakashm")
        
        if not admin_token:
            self.log_result("Installment Plans Setup", False, "Admin token not available")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        # Ensure we have a customer for testing
        self.set_auth_token(admin_token)
        
        # Create test customer (Mahipat Bhai as mentioned in requirements)
        customer_data = {
            "name": "Mahipat Bhai",
            "contact": "+91-9876543210",
            "address": "Jewellery Market, Ahmedabad"
        }
        
        customer_id = None
        try:
            response = self.session.post(f"{self.base_url}/customers", json=customer_data)
            if response.status_code == 200:
                customer = response.json()
                customer_id = customer["id"]
                self.log_result("Create Test Customer - Mahipat Bhai", True, 
                              f"Created customer for installment testing: {customer['name']}")
            else:
                self.log_result("Create Test Customer - Mahipat Bhai", False, 
                              f"Failed to create customer: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Create Test Customer - Mahipat Bhai", False, f"Exception: {str(e)}")
            return False
        
        # Test 1: Create Installment Plan (₹3,00,000 total, ₹50,000 monthly as per requirements)
        installment_data = {
            "customer_id": customer_id,
            "total_amount": 300000.0,  # ₹3,00,000
            "installment_amount": 50000.0,  # ₹50,000 monthly
            "frequency": "monthly",
            "due_day": 15,  # 15th of each month
            "start_date": "2024-01-15",
            "end_date": "2024-07-15"  # 6 months plan
        }
        
        installment_plan_id = None
        try:
            response = self.session.post(f"{self.base_url}/installment-plans", json=installment_data)
            if response.status_code == 200:
                plan = response.json()
                installment_plan_id = plan["id"]
                self.log_result("Create Installment Plan - Mahipat Bhai", True, 
                              f"Created installment plan: ₹{plan['total_amount']} total, ₹{plan['installment_amount']} monthly")
                
                # Verify plan details
                if (plan["total_amount"] == 300000.0 and 
                    plan["installment_amount"] == 50000.0 and 
                    plan["frequency"] == "monthly"):
                    self.log_result("Installment Plan - Data Verification", True, 
                                  "Plan created with correct amounts and frequency")
                else:
                    self.log_result("Installment Plan - Data Verification", False, 
                                  f"Plan data mismatch: total={plan['total_amount']}, installment={plan['installment_amount']}")
            else:
                self.log_result("Create Installment Plan - Mahipat Bhai", False, 
                              f"Failed to create plan: {response.status_code} - {response.text}")
                return False
        except Exception as e:
            self.log_result("Create Installment Plan - Mahipat Bhai", False, f"Exception: {str(e)}")
            return False
        
        # Test 2: Get Customer Installment Plans
        try:
            response = self.session.get(f"{self.base_url}/installment-plans/{customer_id}")
            if response.status_code == 200:
                plans = response.json()
                self.log_result("Get Customer Installment Plans", True, 
                              f"Retrieved {len(plans)} installment plans for customer")
                
                # Verify our plan is in the list
                plan_found = any(plan["id"] == installment_plan_id for plan in plans)
                if plan_found:
                    self.log_result("Installment Plan - Retrieval Verification", True, 
                                  "Created plan found in customer's installment plans")
                else:
                    self.log_result("Installment Plan - Retrieval Verification", False, 
                                  "Created plan not found in customer's installment plans")
            else:
                self.log_result("Get Customer Installment Plans", False, 
                              f"Failed to get plans: {response.status_code}")
        except Exception as e:
            self.log_result("Get Customer Installment Plans", False, f"Exception: {str(e)}")
        
        # Test 3: Staff can also create installment plans
        if staff_token:
            self.set_auth_token(staff_token)
            
            staff_plan_data = {
                "customer_id": customer_id,
                "total_amount": 150000.0,  # ₹1,50,000
                "installment_amount": 25000.0,  # ₹25,000 monthly
                "frequency": "monthly",
                "due_day": 10,  # 10th of each month
                "start_date": "2024-02-10"
            }
            
            try:
                response = self.session.post(f"{self.base_url}/installment-plans", json=staff_plan_data)
                if response.status_code == 200:
                    staff_plan = response.json()
                    self.log_result("Create Installment Plan - Staff", True, 
                                  f"Staff created installment plan: ₹{staff_plan['total_amount']} total")
                else:
                    self.log_result("Create Installment Plan - Staff", False, 
                                  f"Staff failed to create plan: {response.status_code}")
            except Exception as e:
                self.log_result("Create Installment Plan - Staff", False, f"Exception: {str(e)}")
        
        # Test 4: Deactivate Installment Plan
        self.set_auth_token(admin_token)
        
        if installment_plan_id:
            try:
                response = self.session.put(f"{self.base_url}/installment-plans/{installment_plan_id}/deactivate")
                if response.status_code == 200:
                    self.log_result("Deactivate Installment Plan", True, 
                                  "Successfully deactivated installment plan")
                else:
                    self.log_result("Deactivate Installment Plan", False, 
                                  f"Failed to deactivate plan: {response.status_code}")
            except Exception as e:
                self.log_result("Deactivate Installment Plan", False, f"Exception: {str(e)}")
        
        # Restore original base URL
        self.base_url = original_base_url
        return True
    
    def test_payment_reminders_api(self):
        """Test Payment Reminders API (NEW FEATURE)"""
        print("\n=== Testing Payment Reminders API (NEW FEATURE) ===")
        
        # Use local auth tokens for new features
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        staff_token = self.local_auth_tokens.get("aakashm")
        
        if not admin_token:
            self.log_result("Payment Reminders Setup", False, "Admin token not available")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        # Get existing customer (should exist from previous test)
        self.set_auth_token(admin_token)
        
        customer_id = None
        try:
            response = self.session.get(f"{self.base_url}/customers")
            if response.status_code == 200:
                customers = response.json()
                if customers:
                    customer_id = customers[0]["id"]  # Use first customer
                    self.log_result("Payment Reminders - Customer Setup", True, 
                                  f"Using customer: {customers[0]['name']}")
                else:
                    self.log_result("Payment Reminders - Customer Setup", False, "No customers available")
                    return False
            else:
                self.log_result("Payment Reminders - Customer Setup", False, "Failed to get customers")
                return False
        except Exception as e:
            self.log_result("Payment Reminders - Customer Setup", False, f"Exception: {str(e)}")
            return False
        
        # Test 1: Create Payment Reminder
        from datetime import datetime, timedelta
        due_date = (datetime.now() + timedelta(days=7)).date().isoformat()  # Due in 7 days
        
        reminder_data = {
            "customer_id": customer_id,
            "due_date": due_date,
            "amount": 50000.0,  # ₹50,000
            "reminder_type": "installment"
        }
        
        reminder_id = None
        try:
            response = self.session.post(f"{self.base_url}/payment-reminders", json=reminder_data)
            if response.status_code == 200:
                reminder = response.json()
                reminder_id = reminder["id"]
                self.log_result("Create Payment Reminder", True, 
                              f"Created payment reminder: ₹{reminder['amount']} due on {reminder['due_date']}")
                
                # Verify reminder details
                if (reminder["amount"] == 50000.0 and 
                    reminder["reminder_type"] == "installment" and
                    reminder["status"] == "pending"):
                    self.log_result("Payment Reminder - Data Verification", True, 
                                  "Reminder created with correct amount and status")
                else:
                    self.log_result("Payment Reminder - Data Verification", False, 
                                  f"Reminder data incorrect: amount={reminder['amount']}, status={reminder['status']}")
            else:
                self.log_result("Create Payment Reminder", False, 
                              f"Failed to create reminder: {response.status_code} - {response.text}")
                return False
        except Exception as e:
            self.log_result("Create Payment Reminder", False, f"Exception: {str(e)}")
            return False
        
        # Test 2: Get All Pending Reminders
        try:
            response = self.session.get(f"{self.base_url}/payment-reminders")
            if response.status_code == 200:
                reminders = response.json()
                self.log_result("Get Pending Payment Reminders", True, 
                              f"Retrieved {len(reminders)} pending payment reminders")
                
                # Verify our reminder is in the list
                reminder_found = any(reminder["id"] == reminder_id for reminder in reminders)
                if reminder_found:
                    self.log_result("Payment Reminder - Retrieval Verification", True, 
                                  "Created reminder found in pending reminders list")
                else:
                    self.log_result("Payment Reminder - Retrieval Verification", False, 
                                  "Created reminder not found in pending reminders list")
            else:
                self.log_result("Get Pending Payment Reminders", False, 
                              f"Failed to get reminders: {response.status_code}")
        except Exception as e:
            self.log_result("Get Pending Payment Reminders", False, f"Exception: {str(e)}")
        
        # Test 3: Get Due Today Reminders
        today_due_date = datetime.now().date().isoformat()
        
        # Create a reminder due today
        today_reminder_data = {
            "customer_id": customer_id,
            "due_date": today_due_date,
            "amount": 25000.0,
            "reminder_type": "overdue"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/payment-reminders", json=today_reminder_data)
            if response.status_code == 200:
                today_reminder = response.json()
                self.log_result("Create Today Due Reminder", True, 
                              f"Created reminder due today: ₹{today_reminder['amount']}")
        except Exception as e:
            self.log_result("Create Today Due Reminder", False, f"Exception: {str(e)}")
        
        # Get due today reminders
        try:
            response = self.session.get(f"{self.base_url}/payment-reminders/due-today")
            if response.status_code == 200:
                due_today = response.json()
                self.log_result("Get Due Today Reminders", True, 
                              f"Retrieved {len(due_today)} reminders due today")
            else:
                self.log_result("Get Due Today Reminders", False, 
                              f"Failed to get due today reminders: {response.status_code}")
        except Exception as e:
            self.log_result("Get Due Today Reminders", False, f"Exception: {str(e)}")
        
        # Test 4: Mark Reminder as Sent (WhatsApp)
        if reminder_id:
            try:
                response = self.session.put(f"{self.base_url}/payment-reminders/{reminder_id}/mark-sent?notification_type=whatsapp")
                if response.status_code == 200:
                    self.log_result("Mark Reminder Sent - WhatsApp", True, 
                                  "Successfully marked reminder as sent via WhatsApp")
                else:
                    self.log_result("Mark Reminder Sent - WhatsApp", False, 
                                  f"Failed to mark as sent: {response.status_code}")
            except Exception as e:
                self.log_result("Mark Reminder Sent - WhatsApp", False, f"Exception: {str(e)}")
        
        # Test 5: Mark Reminder as Paid
        if reminder_id:
            try:
                response = self.session.put(f"{self.base_url}/payment-reminders/{reminder_id}/mark-paid")
                if response.status_code == 200:
                    self.log_result("Mark Reminder Paid", True, 
                                  "Successfully marked reminder as paid")
                else:
                    self.log_result("Mark Reminder Paid", False, 
                                  f"Failed to mark as paid: {response.status_code}")
            except Exception as e:
                self.log_result("Mark Reminder Paid", False, f"Exception: {str(e)}")
        
        # Test 6: Staff can also create reminders
        if staff_token:
            self.set_auth_token(staff_token)
            
            staff_reminder_data = {
                "customer_id": customer_id,
                "due_date": (datetime.now() + timedelta(days=14)).date().isoformat(),
                "amount": 30000.0,
                "reminder_type": "custom"
            }
            
            try:
                response = self.session.post(f"{self.base_url}/payment-reminders", json=staff_reminder_data)
                if response.status_code == 200:
                    staff_reminder = response.json()
                    self.log_result("Create Payment Reminder - Staff", True, 
                                  f"Staff created payment reminder: ₹{staff_reminder['amount']}")
                else:
                    self.log_result("Create Payment Reminder - Staff", False, 
                                  f"Staff failed to create reminder: {response.status_code}")
            except Exception as e:
                self.log_result("Create Payment Reminder - Staff", False, f"Exception: {str(e)}")
        
        # Restore original base URL
        self.base_url = original_base_url
        return True
    
    def test_enhanced_customer_module(self):
        """Test Enhanced Customer Module with Installment Tracking"""
        print("\n=== Testing Enhanced Customer Module (NEW FEATURE) ===")
        
        # Use local auth tokens for new features
        admin_token = self.local_auth_tokens.get("vrajanandpara")
        
        if not admin_token:
            self.log_result("Enhanced Customer Setup", False, "Admin token not available")
            return False
        
        # Use local base URL for new features
        original_base_url = self.base_url
        self.base_url = self.local_base_url
        
        self.set_auth_token(admin_token)
        
        # Test 1: Create customer with installment tracking capability
        customer_data = {
            "name": "Installment Test Customer",
            "contact": "+91-9999888777",
            "address": "Test Address for Installments"
        }
        
        customer_id = None
        try:
            response = self.session.post(f"{self.base_url}/customers", json=customer_data)
            if response.status_code == 200:
                customer = response.json()
                customer_id = customer["id"]
                self.log_result("Create Enhanced Customer", True, 
                              f"Created customer for installment tracking: {customer['name']}")
            else:
                self.log_result("Create Enhanced Customer", False, 
                              f"Failed to create customer: {response.status_code}")
                return False
        except Exception as e:
            self.log_result("Create Enhanced Customer", False, f"Exception: {str(e)}")
            return False
        
        # Test 2: Create multiple sales entries to test balance calculation
        sales_entries = [
            {
                "customer_id": customer_id,
                "transaction_type": "credit",  # Customer owes money
                "amount": 100000.0,
                "description": "Gold necklace purchase"
            },
            {
                "customer_id": customer_id,
                "transaction_type": "credit",  # Customer owes more money
                "amount": 75000.0,
                "description": "Diamond earrings purchase"
            },
            {
                "customer_id": customer_id,
                "transaction_type": "debit",   # Customer paid money
                "amount": 50000.0,
                "description": "Partial payment received"
            }
        ]
        
        for entry_data in sales_entries:
            try:
                response = self.session.post(f"{self.base_url}/sales-entries", json=entry_data)
                if response.status_code == 200:
                    entry = response.json()
                    self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", True, 
                                  f"Created {entry_data['transaction_type']} entry: ₹{entry_data['amount']}")
                else:
                    self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", False, 
                                  f"Failed to create entry: {response.status_code}")
            except Exception as e:
                self.log_result(f"Create Sales Entry - {entry_data['transaction_type']}", False, f"Exception: {str(e)}")
        
        # Test 3: Get Customer Balance (should be ₹100,000 + ₹75,000 - ₹50,000 = ₹125,000)
        try:
            response = self.session.get(f"{self.base_url}/customers/{customer_id}/balance")
            if response.status_code == 200:
                balance_data = response.json()
                balance = balance_data.get("balance", 0)
                expected_balance = 125000.0  # 100000 + 75000 - 50000
                
                if abs(balance - expected_balance) < 0.01:  # Allow for floating point precision
                    self.log_result("Customer Balance Calculation", True, 
                                  f"Correct balance calculated: ₹{balance} (expected ₹{expected_balance})")
                else:
                    self.log_result("Customer Balance Calculation", False, 
                                  f"Incorrect balance: ₹{balance} (expected ₹{expected_balance})")
                
                # Verify balance type
                balance_type = balance_data.get("balance_type")
                if balance_type == "owes":
                    self.log_result("Customer Balance Type", True, 
                                  f"Correct balance type: {balance_type}")
                else:
                    self.log_result("Customer Balance Type", False, 
                                  f"Incorrect balance type: {balance_type} (expected 'owes')")
            else:
                self.log_result("Customer Balance Calculation", False, 
                              f"Failed to get balance: {response.status_code}")
        except Exception as e:
            self.log_result("Customer Balance Calculation", False, f"Exception: {str(e)}")
        
        # Test 4: Get Customer Sales Entries
        try:
            response = self.session.get(f"{self.base_url}/sales-entries/customer/{customer_id}")
            if response.status_code == 200:
                entries = response.json()
                self.log_result("Get Customer Sales Entries", True, 
                              f"Retrieved {len(entries)} sales entries for customer")
                
                # Verify entries are sorted by created_at (newest first)
                if len(entries) >= 2:
                    first_entry_time = entries[0]["created_at"]
                    second_entry_time = entries[1]["created_at"]
                    if first_entry_time >= second_entry_time:
                        self.log_result("Sales Entries Sorting", True, 
                                      "Sales entries correctly sorted by date (newest first)")
                    else:
                        self.log_result("Sales Entries Sorting", False, 
                                      "Sales entries not properly sorted")
            else:
                self.log_result("Get Customer Sales Entries", False, 
                              f"Failed to get entries: {response.status_code}")
        except Exception as e:
            self.log_result("Get Customer Sales Entries", False, f"Exception: {str(e)}")
        
        # Test 5: Create installment plan for this customer
        installment_data = {
            "customer_id": customer_id,
            "total_amount": 125000.0,  # Match the outstanding balance
            "installment_amount": 25000.0,  # ₹25,000 monthly
            "frequency": "monthly",
            "due_day": 5,  # 5th of each month
            "start_date": "2024-02-05"
        }
        
        try:
            response = self.session.post(f"{self.base_url}/installment-plans", json=installment_data)
            if response.status_code == 200:
                plan = response.json()
                self.log_result("Create Installment Plan for Customer", True, 
                              f"Created installment plan matching customer balance: ₹{plan['total_amount']}")
                
                # Test 6: Get customer's installment plans
                response2 = self.session.get(f"{self.base_url}/installment-plans/{customer_id}")
                if response2.status_code == 200:
                    plans = response2.json()
                    self.log_result("Get Customer Installment Plans", True, 
                                  f"Customer has {len(plans)} active installment plans")
                else:
                    self.log_result("Get Customer Installment Plans", False, 
                                  f"Failed to get plans: {response2.status_code}")
            else:
                self.log_result("Create Installment Plan for Customer", False, 
                              f"Failed to create plan: {response.status_code}")
        except Exception as e:
            self.log_result("Create Installment Plan for Customer", False, f"Exception: {str(e)}")
        
        # Restore original base URL
        self.base_url = original_base_url
        return True

    def run_all_tests(self):
        """Run all backend API tests focusing on NEW FEATURES"""
        print(f"🚀 Starting Navrang Jewellers Enhanced Backend Tests")
        print(f"🌐 Testing against: {self.base_url}")
        print(f"📱 Frontend URL: {FRONTEND_URL}")
        print("=" * 60)
        
        # Test API connectivity first
        if not self.test_api_health():
            print("❌ API is not accessible. Stopping tests.")
            return False
        
        # Test branding update
        self.test_branding_update()
        
        # Run JWT authentication test suite (required for other tests)
        auth_success = self.test_jwt_authentication_system()
        
        if not auth_success or not self.auth_tokens:
            print("❌ Authentication failed. Cannot test protected features.")
            return False
        
        # Test NEW FEATURES (main focus)
        print("\n" + "=" * 60)
        print("🆕 TESTING NEW FEATURES")
        print("=" * 60)
        
        # 1. Test Approval System
        self.test_approval_system()
        
        # 2. Test Module Management
        self.test_module_management()
        
        # 3. Test Customer Sales System
        self.test_customer_sales_system()
        
        # 4. Test NEW Installment Plans API
        self.test_installment_plans_api()
        
        # 5. Test NEW Payment Reminders API
        self.test_payment_reminders_api()
        
        # 6. Test Enhanced Customer Module
        self.test_enhanced_customer_module()
        
        # 4. Test existing functionality still works
        print("\n=== Testing Existing Functionality ===")
        if "vrajanandpara" in self.auth_tokens:
            self.set_auth_token(self.auth_tokens["vrajanandpara"])
            self.test_supplier_crud()
            self.test_jewellery_entry_crud()
            self.test_settlement_crud()
            self.test_ledger_apis()
        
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