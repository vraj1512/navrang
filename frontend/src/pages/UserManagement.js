import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import AppLayout from '../components/AppLayout';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { get, post, put, del } from '../utils/api';
import Pagination from '../components/Pagination';
import ConfirmDialog from '../components/ConfirmDialog';
import SessionManager from '../components/SessionManager';
import UserActivityPanel from '../components/UserActivityPanel';

const UserManagement = () => {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingPermissions, setEditingPermissions] = useState(null);
  const [resettingPassword, setResettingPassword] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [activityUser, setActivityUser] = useState(null);
  const [accessCatalog, setAccessCatalog] = useState({ groups: [], profiles: [] });

  // Confirmation dialog state
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    onConfirm: null,
    confirmText: 'Confirm',
    confirmVariant: 'default',
  });

  // Pagination state
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [pageSize] = useState(50);

  const [formData, setFormData] = useState({
    username: '',
    password: '',
    full_name: '',
    role: 'staff',
    allowed_modules: [],
    permission_profile: null,
    requires_approval: true
  });
  const [userPermissions, setUserPermissions] = useState({
    allowed_modules: [],
    effective_permissions: [],
    permission_profile: null,
    change_reason: '',
    requires_approval: true
  });

  // Time-boxed "sign in from anywhere" pass (customer's house, hallmark centre).
  const [passHours, setPassHours] = useState('8');
  const [passReason, setPassReason] = useState('');
  const [passBusy, setPassBusy] = useState(false);

  const grantLocationPass = async () => {
    const userId = userPermissions.user_id;
    const hours = Number(passHours);
    if (!userId || !Number.isFinite(hours) || hours <= 0) {
      toast.error('Choose how long the pass should last');
      return;
    }
    setPassBusy(true);
    try {
      const response = await post(`/users/${userId}/login-exemption`, {
        hours,
        reason: passReason.trim() || undefined,
      });
      const data = response.data || response;
      setUserPermissions(prev => ({
        ...prev,
        login_geofence_exempt_until: data.login_geofence_exempt_until || prev.login_geofence_exempt_until,
        login_geofence_exempt_reason: passReason.trim() || prev.login_geofence_exempt_reason,
      }));
      setPassReason('');
      toast.success(data.message || 'Location pass granted');
      fetchUsers?.();
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not grant the pass');
    } finally {
      setPassBusy(false);
    }
  };

  const revokeLocationPass = async () => {
    const userId = userPermissions.user_id;
    if (!userId) return;
    setPassBusy(true);
    try {
      const response = await del(`/users/${userId}/login-exemption`);
      const data = response?.data || response;
      setUserPermissions(prev => ({
        ...prev,
        login_geofence_exempt_until: null,
        login_geofence_exempt_reason: null,
      }));
      toast.success(data?.message || 'Location pass removed');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not remove the pass');
    } finally {
      setPassBusy(false);
    }
  };

  // Available modules for assignment - Readable IDs
  const FALLBACK_MODULE_GROUPS = [
    {
      group: 'Billing & POS',
      modules: [
        { id: 'pos',     name: 'POS — Create Invoices',   description: 'Access point-of-sale to create new invoices' },
        { id: 'billing', name: 'Billing — View All Invoices', description: 'Search, print, edit and manage invoices' },
      ],
    },
    {
      group: 'Customers',
      modules: [
        { id: 'customers',        name: 'Customer Management',      description: 'Add, edit and view customer records' },
        { id: 'customer_finance', name: '↳ Customer Finance',        description: 'Debits + installments combined view' },
        { id: 'installments',     name: '↳ Installment Plans',       description: 'Create & track installment schedules' },
      ],
    },
    {
      group: 'Suppliers & Jewellery',
      modules: [
        { id: 'suppliers',   name: 'Supplier Management', description: 'Add, edit suppliers & karigars' },
        { id: 'jewellery',   name: 'Jewellery Entry',     description: 'Add incoming jewellery stock entries' },
        { id: 'settlements', name: 'Settlement Form',     description: 'Create supplier gold/money settlements' },
        { id: 'ledger',      name: 'Ledger View',         description: 'View supplier balances & entry history' },
      ],
    },
    {
      group: 'Inventory & Stock',
      modules: [
        { id: 'inventory',       name: 'Gold Inventory (Full)',     description: 'Full inventory read + write (legacy gate)' },
        { id: 'inventory_read',  name: '↳ Inventory — View Only',  description: 'View stock levels, no edits' },
        { id: 'inventory_write', name: '↳ Inventory — Edit / Add', description: 'Create and update stock records' },
        { id: 'stock_read',      name: 'Stock — View',             description: 'Browse physical stock items & barcodes' },
        { id: 'stock_write',     name: 'Stock — Add / Edit',       description: 'Add and edit tagged stock items' },
        { id: 'stock_audit',     name: 'Stock — Audit',            description: 'Run stock audits & reconciliation' },
        { id: 'stock_import',    name: 'Stock — Bulk Import',      description: 'Import stock in bulk via CSV' },
        { id: 'stock_print',     name: 'Stock — Print Labels',     description: 'Print Zebra barcode labels' },
        { id: 'stock_delete',    name: 'Stock — Delete',           description: 'Soft-delete stock items' },
      ],
    },
    {
      group: 'Orders',
      modules: [
        { id: 'orders', name: 'Order Management', description: 'Create, track and manage customer orders' },
      ],
    },
    {
      group: 'Finance & Cash Flow',
      modules: [
        { id: 'cash_flow',         name: 'Cash Flow (Full)',          description: 'Add entries, approve, view all accounts' },
        { id: 'cash_flow_read',    name: '↳ Cash Flow — View Only',  description: 'View cash flow only, no mutations' },
        { id: 'purge',             name: 'Archive / Purge',          description: 'Archive settled supplier accounts' },
        { id: 'approvals_manage',  name: 'Approve Entries',          description: 'View and approve pending jewellery/settlement submissions' },
      ],
    },
    {
      group: 'Reports & Analytics',
      modules: [
        { id: 'reports',          name: 'Reports (Full Legacy)',         description: 'All business reports (legacy gate)' },
        { id: 'reports_full',     name: '↳ Reports — All Organisation', description: 'See all-staff reports and totals' },
        { id: 'reports_my_only',  name: '↳ Reports — Own Data Only',    description: 'See only own invoices & commissions' },
        { id: 'today_summary',    name: "Today's Summary KPI",          description: 'Daily sales & pending totals on dashboard' },
        { id: 'export_center',    name: 'Export Centre',                 description: 'Download CSV / PDF data exports' },
        { id: 'voucher_generator',name: 'Voucher Generator',             description: 'Generate payment receipt vouchers' },
      ],
    },
    {
      group: 'Hub Dashboards',
      modules: [
        { id: 'admin_hub',        name: 'Admin Hub',            description: 'Admin dashboard & system metrics' },
        { id: 'finance_hub',      name: 'Finance Hub',          description: 'Financial metrics, collections, receivables' },
        { id: 'order_hub',        name: 'Order Hub',            description: 'Order tracking & delivery schedules' },
        { id: 'order_hub_manager',name: 'Order Hub (Manager)',  description: 'Full order management & karigar view' },
        { id: 'operations_hub',   name: 'Operations Hub',       description: 'Production metrics, inventory, supplier status' },
        { id: 'analytics_hub',    name: 'Analytics Hub',        description: 'Business analytics & revenue trends' },
        { id: 'system_hub',       name: 'System Hub',           description: 'System health, DB, backups (admin-grade)' },
      ],
    },
    {
      group: 'System & Admin',
      modules: [
        { id: 'audit_logs_view',    name: 'Audit Logs',              description: 'View system-wide audit trail' },
        { id: 'notification_center',name: 'Notification Centre',     description: 'Approval management & system alerts' },
        { id: 'payment_reminders',  name: 'Payment Reminders',       description: 'Automated payment scheduling' },
        { id: 'data_management',    name: 'Data Management',         description: 'Database entry management tools' },
        { id: 'image_manager',      name: 'Image Manager',           description: 'Cloud image library (R2)' },
        { id: 'biometric_auth',     name: 'Biometric Login Setup',   description: 'Register face / fingerprint login on device' },
        { id: 'ai_services',        name: 'AI Services',             description: 'Voice recognition & image scanning for orders' },
      ],
    },
    {
      group: 'Communication',
      modules: [
        { id: 'whatsapp_integration', name: 'WhatsApp Integration', description: 'Automated messages & receipts via WhatsApp' },
        { id: 'customer_portal',      name: 'Customer Portal',      description: 'Public order tracking page for customers' },
      ],
    },
  ];
  const MODULE_GROUPS = accessCatalog.groups.length > 0
    ? accessCatalog.groups
    : FALLBACK_MODULE_GROUPS;
  const ACCESS_PROFILES = accessCatalog.profiles || [];

  const validatePasswordStrength = (password) => {
    const errors = [];
    if (password.length < 8) errors.push('At least 8 characters');
    if (!/[A-Z]/.test(password)) errors.push('At least one uppercase letter');
    if (!/[a-z]/.test(password)) errors.push('At least one lowercase letter');
    if (!/\d/.test(password)) errors.push('At least one number');
    if (!/[!@#$%^&*(),.?":{}|<>_\-+=\[\]\\;'/`~]/.test(password)) errors.push('At least one symbol');
    return { isValid: errors.length === 0, errors };
  };

  const passwordValidation = validatePasswordStrength(formData.password);
  const resetPasswordValidation = validatePasswordStrength(newPassword);
  // Redirect if not admin
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin]);

  useEffect(() => {
    fetchUsers();
  }, [currentPage]);

  useEffect(() => {
    const fetchAccessCatalog = async () => {
      try {
        const response = await get('/users/access/catalog');
        setAccessCatalog(response.data || { groups: [], profiles: [] });
      } catch (error) {
        console.error('Error fetching access catalog:', error);
        toast.error('Using the fallback permission list because the access catalog could not load.');
      }
    };
    fetchAccessCatalog();
  }, []);

  const fetchUsers = async () => {
    try {
      setIsLoading(true);
      const params = new URLSearchParams({
        page: currentPage.toString(),
        page_size: pageSize.toString()
      });

      const response = await get(`/users?${params.toString()}`);

      // Handle paginated response
      if (response.data.items) {
        setUsers(response.data.items);
        setTotalPages(response.data.total_pages);
        setTotalItems(response.data.total);
      } else {
        // Fallback for old non-paginated response
        setUsers(response.data);
      }
    } catch (error) {
      console.error('Error fetching users:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to load users: ${errorMsg}`);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const fetchUserPermissions = async (userId) => {
    try {
      const response = await get(`/users/${userId}/permissions`);
      setUserPermissions(response.data);
    } catch (error) {
      console.error('Error fetching user permissions:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to load user permissions: ${errorMsg}`);
      }
    }
  };

  const handleEditPermissions = async (user) => {
    setEditingPermissions(user);
    await fetchUserPermissions(user.id);
  };

  const updateUserPermissions = async () => {
    try {
      await put(`/users/${editingPermissions.id}/permissions`, userPermissions);
      toast.success('User permissions updated successfully');
      setEditingPermissions(null);
      fetchUsers();
    } catch (error) {
      console.error('Error updating user permissions:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to update user permissions: ${errorMsg}`);
      }
    }
  };

  const toggleModuleForUser = (moduleId) => {
    setUserPermissions(prev => ({
      ...prev,
      permission_profile: null,
      allowed_modules: prev.allowed_modules.includes(moduleId)
        ? prev.allowed_modules.filter(id => id !== moduleId)
        : [...prev.allowed_modules, moduleId]
    }));
  };

  const applyAccessProfile = (profile, target = 'permissions') => {
    const next = {
      role: target === 'permissions' && editingPermissions?.id === user?.id
        ? editingPermissions.role
        : profile.recommended_role,
      permission_profile: profile.id,
      allowed_modules: profile.permission_ids,
      requires_approval: profile.requires_approval,
    };
    if (target === 'create') {
      setFormData(prev => ({ ...prev, ...next }));
    } else {
      setUserPermissions(prev => ({ ...prev, ...next }));
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    
    if (!formData.username || !formData.password || !formData.full_name) {
      toast.error('Please fill in all required fields');
      return;
    }

    try {
      const response = await post('/users', formData);
      
      toast.success(`User ${formData.full_name} created successfully`);
      setUsers(prev => [...prev, response.data]);
      setFormData({ 
        username: '', 
        password: '', 
        full_name: '', 
        role: 'staff',
        allowed_modules: [],
        permission_profile: null,
        requires_approval: true
      });
      setShowAddForm(false);
    } catch (error) {
      console.error('Error creating user:', error);
      setFormData(prev => ({ ...prev, password: '' }));
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else if (error.response?.status === 422) {
        // Validation error - extract message from Pydantic error format
        const detail = error.response?.data?.detail;
        if (Array.isArray(detail)) {
          // Pydantic returns array of validation errors
          const errorMessages = detail.map(err => `${err.loc.join('.')}: ${err.msg}`).join(', ');
          toast.error(`Validation error: ${errorMessages}`);
        } else if (typeof detail === 'string') {
          toast.error(detail);
        } else {
          toast.error('Validation error. Please check all required fields.');
        }
      } else {
        const errorMsg = typeof error.response?.data?.detail === 'string'
          ? error.response.data.detail
          : 'Failed to create user';
        toast.error(errorMsg);
      }
    }
  };

  const handleDeleteUser = (userId, userName) => {
    if (userId === user?.id) {
      toast.error('You cannot delete your own account');
      return;
    }

    setConfirmDialog({
      open: true,
      title: 'Delete User',
      description: `Are you sure you want to delete user "${userName}"?\n\nThis action cannot be undone.`,
      confirmText: 'Delete',
      confirmVariant: 'destructive',
      onConfirm: async () => {
        try {
          await del(`/users/${userId}`);
          toast.success(`User ${userName} deleted successfully`);
          setUsers(prev => prev.filter(u => u.id !== userId));
        } catch (error) {
          console.error('Error deleting user:', error);
          if (error.response?.status === 401) {
            toast.error('Session expired. Please login again.');
            navigate('/');
          } else {
            toast.error(error.response?.data?.detail || 'Failed to delete user');
          }
        }
      },
    });
  };

  const handleResetPassword = async () => {
    const validation = validatePasswordStrength(newPassword);
    if (!newPassword || !validation.isValid) {
      toast.error(`Password missing: ${validation.errors.join(', ')}`);
      return;
    }

    try {
      const response = await post(`/users/${resettingPassword.id}/reset-password`, {
        new_password: newPassword
      });
      toast.success(response.data.message || 'Password reset successfully');
      setResettingPassword(null);
      setNewPassword('');
    } catch (error) {
      console.error('Error resetting password:', error);
      setNewPassword('');
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        toast.error(error.response?.data?.detail || 'Failed to reset password');
      }
    }
  };

  const handleToggleActiveStatus = (userId, userName, currentStatus) => {
    if (userId === user?.id) {
      toast.error('You cannot disable your own account');
      return;
    }

    const action = currentStatus ? 'disable' : 'enable';
    const description = currentStatus
      ? `Are you sure you want to disable login for "${userName}"?\n\nThey will not be able to log in, but their historical entries will remain visible.`
      : `Are you sure you want to enable login for "${userName}"?\n\nThey will be able to log in and use the system again.`;

    setConfirmDialog({
      open: true,
      title: `${action === 'disable' ? 'Disable' : 'Enable'} User Login`,
      description,
      confirmText: action === 'disable' ? 'Disable Login' : 'Enable Login',
      confirmVariant: action === 'disable' ? 'warning' : 'default',
      onConfirm: async () => {
        try {
          const response = await post(`/users/${userId}/toggle-active`);
          toast.success(response.data.message || `User ${userName} ${action}d successfully`);
          // Refresh users list to show updated status
          fetchUsers();
        } catch (error) {
          console.error('Error toggling user status:', error);
          if (error.response?.status === 401) {
            toast.error('Session expired. Please login again.');
            navigate('/');
          } else {
            toast.error(error.response?.data?.detail || `Failed to ${action} user`);
          }
        }
      },
    });
  };

  const getRoleBadgeColor = (role) => {
    switch (role) {
      case 'admin': return 'bg-[hsl(var(--destructive)/0.08)] text-destructive border-[hsl(var(--destructive)/0.3)]';
      case 'manager': return 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border';
      case 'staff': return 'bg-[#F1ECE3] dark:bg-[#2A231D] text-[#5C4A3F] dark:text-[#CBBBA9] border-border';
      case 'karigar': return 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] border-[hsl(var(--success)/0.3)]';
      default: return 'bg-stone-100 text-stone-800 dark:text-stone-100 border-stone-200';
    }
  };

  const getRoleLabel = (role) => {
    switch (role) {
      case 'admin': return 'ADMIN';
      case 'manager': return 'MANAGER';
      case 'staff': return 'STAFF';
      case 'karigar': return 'KARIGAR';
      default: return (role || 'UNKNOWN').toUpperCase();
    }
  };

  if (!isAdmin()) {
    return null; // Prevent render if not admin
  }

  return (
    <div className="min-h-screen bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] transition-colors">
      <div className="container mx-auto px-4 py-6">
        {/* Add User Button */}
        <div className="mb-6 flex justify-between items-center">
          <div>
            <h2 className="text-2xl font-bold text-stone-900 dark:text-stone-100">System Users</h2>
            <p className="text-stone-600 dark:text-stone-300">Manage user accounts and permissions</p>
          </div>
          <Button
            onClick={() => setShowAddForm(!showAddForm)}
            className="bg-[#B58A3A] hover:bg-[#9C7530] text-white font-medium px-6 py-2 rounded-lg transition-colors"
          >
            {showAddForm ? 'Cancel' : 'Add New User'}
          </Button>
        </div>

        {/* Add User Form */}
        {showAddForm && (
          <Card className="mb-6 p-6 border border-[#D9C9A8] dark:border-[#4A3D2A] shadow-sm bg-white dark:bg-stone-800">
            <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">Create New User</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="username" className="text-stone-700 dark:text-stone-300">Username</Label>
                  <Input
                    type="text"
                    id="username"
                    name="username"
                    value={formData.username}
                    onChange={handleInputChange}
                    placeholder="Enter username"
                    required
                    className="focus:ring-ring focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] dark:bg-stone-700 dark:border-stone-600 dark:text-white"
                  />
                </div>
                <div>
                  <Label htmlFor="full_name" className="text-stone-700 dark:text-stone-300">Full Name</Label>
                  <Input
                    type="text"
                    id="full_name"
                    name="full_name"
                    value={formData.full_name}
                    onChange={handleInputChange}
                    placeholder="Enter full name"
                    required
                    className="focus:ring-ring focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] dark:bg-stone-700 dark:border-stone-600 dark:text-white"
                  />
                </div>
                <div>
                  <Label htmlFor="password" className="text-stone-700 dark:text-stone-300">Password</Label>
                  <Input
                    type="password"
                    id="password"
                    name="password"
                    value={formData.password}
                    onChange={handleInputChange}
                    placeholder="Enter password"
                    required
                    className={`focus:ring-ring focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] dark:bg-stone-700 dark:border-stone-600 dark:text-white ${
                      formData.password && !passwordValidation.isValid ? 'border-[hsl(var(--destructive)/0.3)] dark:border-[hsl(var(--destructive)/0.3)]' : ''
                    }`}
                  />
                  {formData.password && !passwordValidation.isValid && (
                    <div className="mt-1 text-xs text-destructive">
                      Missing: {passwordValidation.errors.join(', ')}
                    </div>
                  )}
                  {formData.password && passwordValidation.isValid && (
                    <div className="mt-1 text-xs text-[hsl(var(--success))]">
                      Password meets requirements
                    </div>
                  )}
                </div>
                <div>
                  <Label htmlFor="role" className="text-stone-700 dark:text-stone-300">Role</Label>
                  <select
                    id="role"
                    name="role"
                    value={formData.role}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-stone-300 dark:border-stone-600 rounded-lg focus:ring-2 focus:ring-ring focus:border-[#D9C9A8] dark:focus:border-[#4A3D2A] transition-colors bg-white dark:bg-stone-700 dark:text-white"
                  >
                    <option value="karigar">Karigar</option>
                    <option value="staff">Staff</option>
                    <option value="manager">Manager (Middle Admin)</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>
              {ACCESS_PROFILES.length > 0 && (
                <div>
                  <Label className="text-stone-700 dark:text-stone-300">Access Profile</Label>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {ACCESS_PROFILES.map((profile) => (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => applyAccessProfile(profile, 'create')}
                        className={`border px-3 py-2 text-left transition-colors ${
                          formData.permission_profile === profile.id
                            ? 'border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D]'
                            : 'border-stone-200 hover:border-[#D9C9A8] dark:hover:border-[#4A3D2A] dark:border-stone-600 dark:hover:border-[#6B5836]'
                        }`}
                      >
                        <span className="block text-sm font-medium text-stone-900 dark:text-stone-100">{profile.name}</span>
                        <span className="mt-1 block text-xs text-stone-500 dark:text-stone-400">{profile.description}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex gap-3">
                <Button
                  type="submit"
                  disabled={!passwordValidation.isValid}
                  className={`px-6 py-2 rounded-lg font-medium transition-colors ${
                    passwordValidation.isValid 
                      ? 'bg-[#B58A3A] hover:bg-[#9C7530] text-white' 
                      : 'bg-stone-400 cursor-not-allowed text-stone-200'
                  }`}
                >
                  Create User
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    setShowAddForm(false);
                    setFormData({ 
                      username: '', 
                      password: '', 
                      full_name: '', 
                      role: 'staff',
                      allowed_modules: [],
                      permission_profile: null,
                      requires_approval: true
                    });
                  }}
                  className="bg-stone-500 hover:bg-stone-600 text-white px-6 py-2 rounded-lg font-medium transition-colors"
                >
                  Cancel
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* Users List */}
        {isLoading ? (
          <div className="text-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#D9C9A8] dark:border-[#4A3D2A] mx-auto"></div>
            <p className="mt-4 text-stone-600 dark:text-stone-400">Loading users...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {users.map((userData) => (
              <Card key={userData.id} className="p-4 border border-[#D9C9A8] dark:border-[#4A3D2A] shadow-sm hover:shadow-md transition-shadow bg-white dark:bg-stone-800">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <h3 className="font-semibold text-stone-900 dark:text-stone-100">{userData.full_name}</h3>
                    <p className="text-sm text-stone-600 dark:text-stone-400">@{userData.username}</p>
                  </div>
                  <div className="flex gap-2">
                    <div className={`px-2 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(userData.role)}`}>
                      {getRoleLabel(userData.role)}
                    </div>
                    {userData.is_active === false && (
                      <div className="px-2 py-1 rounded-full text-xs font-medium border bg-stone-100 dark:bg-stone-700 text-stone-700 dark:text-stone-300 border-stone-300 dark:border-stone-600">
                        DISABLED
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="text-xs text-stone-500 dark:text-stone-400 mb-4">
                  Created: {new Date(userData.created_at).toLocaleDateString()}
                </div>

                <div className="space-y-2">
                  {/* Permission status */}
                  <div className="text-xs text-stone-600 dark:text-stone-400">
                    Assigned: {userData.allowed_modules?.length || 0} | Effective: {userData.effective_permissions?.length || userData.allowed_modules?.length || 0} |
                    Approval: {userData.requires_approval !== false ? 
                      <span className="text-[#7A591D] dark:text-[#C89B4B]">Required</span> : 
                      <span className="text-[hsl(var(--success))]">Trusted</span>
                    }
                  </div>
                  {userData.permission_profile && (
                    <div className="text-xs font-medium text-stone-600 dark:text-stone-300">
                      Profile: {ACCESS_PROFILES.find((profile) => profile.id === userData.permission_profile)?.name || userData.permission_profile}
                    </div>
                  )}
                  
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      onClick={() => handleEditPermissions(userData)}
                      className="flex-1 bg-[#F1ECE3] hover:bg-blue-200 dark:bg-muted dark:hover:bg-muted text-[#5C4A3F] dark:text-[#A08D7B] py-1 px-3 rounded text-sm font-medium transition-colors"
                    >
                      Edit Permissions
                    </Button>
                    <Button
                      onClick={() => {
                        setResettingPassword(userData);
                        setNewPassword('');
                      }}
                      className="flex-1 bg-[hsl(var(--success)/0.08)] hover:bg-green-200 dark:bg-[hsl(var(--success)/0.1)] dark:hover:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] py-1 px-3 rounded text-sm font-medium transition-colors"
                    >
                      Reset Password
                    </Button>
                    <Button
                      onClick={() => setActivityUser(userData)}
                      className="flex-1 bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-700 dark:text-stone-200 py-1 px-3 rounded text-sm font-medium transition-colors"
                    >
                      Activity
                    </Button>
                    {userData.id !== user?.id && (
                      <>
                        <Button
                          onClick={() => handleToggleActiveStatus(userData.id, userData.full_name, userData.is_active !== false)}
                          className={`flex-1 py-1 px-3 rounded text-sm font-medium transition-colors ${
                            userData.is_active === false
                              ? 'bg-[hsl(var(--success)/0.08)] hover:bg-green-200 dark:bg-[hsl(var(--success)/0.1)] dark:hover:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))] dark:text-[hsl(var(--success))]'
                              : 'bg-[#E9D9B4]/40 hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D] dark:bg-[#3A2F1D] dark:hover:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B]'
                          }`}
                        >
                          {userData.is_active === false ? 'Enable Login' : 'Disable Login'}
                        </Button>
                        <Button
                          onClick={() => handleDeleteUser(userData.id, userData.full_name)}
                          className="flex-1 bg-[hsl(var(--destructive)/0.08)] hover:bg-red-200 dark:bg-[hsl(var(--destructive)/0.1)] dark:hover:bg-[hsl(var(--destructive)/0.1)] text-destructive py-1 px-3 rounded text-sm font-medium transition-colors"
                        >
                          Delete
                        </Button>
                      </>
                    )}
                    {userData.id === user?.id && (
                      <div className="flex-1 bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] py-1 px-3 rounded text-xs font-medium text-center border border-[#D9C9A8] dark:border-[#4A3D2A]">
                        (You)
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}

        {users.length === 0 && !isLoading && (
          <div className="text-center py-8 bg-white dark:bg-stone-800 rounded-lg border border-[#D9C9A8] dark:border-[#4A3D2A]">
            <p className="text-stone-600 dark:text-stone-300">No users found. Create your first user above.</p>
          </div>
        )}

        {activityUser && (
          <UserActivityPanel user={activityUser} onClose={() => setActivityUser(null)} />
        )}

        {/* User Permissions Editor */}
        {editingPermissions && (
          <Card className="mt-8 p-6 border border-border shadow-lg bg-[#F1ECE3] dark:bg-muted">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Edit Permissions: {editingPermissions.full_name}
              </h3>
              <Button
                onClick={() => setEditingPermissions(null)}
                className="bg-stone-500 hover:bg-stone-600 text-white text-sm px-4 py-2"
              >
                Cancel
              </Button>
            </div>

            <div className="space-y-6">
              {ACCESS_PROFILES.length > 0 && (userPermissions.role || editingPermissions?.role) !== 'admin' && (
                <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                  <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-1">Quick Access Profiles</h4>
                  <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
                    Start from a practical staff bundle, then adjust individual capabilities below.
                  </p>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                    {ACCESS_PROFILES.map((profile) => (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => applyAccessProfile(profile)}
                        className={`border px-3 py-3 text-left transition-colors ${
                          userPermissions.permission_profile === profile.id
                            ? 'border-border bg-[#F1ECE3] dark:bg-muted'
                            : 'border-stone-200 hover:border-border dark:border-stone-600 dark:hover:border-border'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-stone-900 dark:text-stone-100">{profile.name}</span>
                        <span className="mt-1 block text-xs leading-5 text-stone-500 dark:text-stone-400">{profile.description}</span>
                        <span className="mt-2 block text-xs font-medium text-[#5C4A3F] dark:text-[#A08D7B]">
                          {profile.permission_ids.length} assigned permissions
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Role Selector */}
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-1">User Role</h4>
                <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
                  Controls what this user can access. You cannot change your own role.
                </p>
                {editingPermissions?.id === user?.id ? (
                  <p className="text-sm text-[#7A591D] dark:text-[#C89B4B] font-medium">You cannot change your own role.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {[
                      { value: 'admin', label: 'Admin', color: 'red', desc: 'Full access to everything — user management, financials, all modules.' },
                      { value: 'manager', label: 'Manager (Middle Admin)', color: 'purple', desc: 'Elevated staff — you choose exactly which modules they can access.' },
                      { value: 'staff', label: 'Staff', color: 'blue', desc: 'Standard employee — only selected modules below are accessible.' },
                      { value: 'karigar', label: 'Karigar', color: 'amber', desc: 'Workshop worker — can only see their own assigned orders.' },
                    ].map(({ value, label, color, desc }) => {
                      const isSelected = (userPermissions.role || editingPermissions?.role) === value;
                      // Literal class maps — `border-${color}-400` etc. never reach Tailwind's JIT.
                      const roleSelected = {
                        red: 'border-[#8A1414] bg-[#F6E4E4] dark:bg-[#400909]/40 dark:border-[#8A1414]',
                        purple: 'border-[#7A1F2E] bg-[#F1ECE3] dark:bg-[#2A231D] dark:border-[#7A1F2E]',
                        blue: 'border-[#5C4A3F] bg-[#F1ECE3] dark:bg-[#2A231D] dark:border-[#5C4A3F]',
                        amber: 'border-[#B58A3A] bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] dark:border-[#9C7530]',
                      };
                      const roleText = {
                        red: 'text-[#8A1414] dark:text-[#E4B8B8]',
                        purple: 'text-[#5C0E1B] dark:text-[#C98F98]',
                        blue: 'text-[#3A2E26] dark:text-[#CBBBA9]',
                        amber: 'text-[#7A591D] dark:text-[#C89B4B]',
                      };
                      return (
                        <label
                          key={value}
                          className={`flex items-start p-2.5 border rounded-lg cursor-pointer transition-colors ${
                            isSelected
                              ? roleSelected[color]
                              : 'border-stone-200 dark:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-700'
                          }`}
                        >
                          <input
                            type="radio"
                            name="userRole"
                            value={value}
                            checked={isSelected}
                            onChange={() => setUserPermissions(prev => ({ ...prev, role: value }))}
                            className="mr-2.5 mt-0.5"
                          />
                          <div>
                            <div className={`text-sm font-medium ${isSelected ? roleText[color] : 'text-stone-900 dark:text-stone-100'}`}>
                              {label}
                            </div>
                            <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">{desc}</div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Approval Setting */}
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-3">Approval Requirement</h4>
                <div className="space-y-2">
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="approval"
                      checked={userPermissions.requires_approval === false}
                      onChange={() => setUserPermissions(prev => ({ ...prev, requires_approval: false }))}
                      className="mr-2"
                    />
                    <span className="text-[hsl(var(--success))] font-medium">Trusted User</span>
                    <span className="text-sm text-stone-600 dark:text-stone-400 ml-2">(No approval needed)</span>
                  </label>
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="approval"
                      checked={userPermissions.requires_approval === true}
                      onChange={() => setUserPermissions(prev => ({ ...prev, requires_approval: true }))}
                      className="mr-2"
                    />
                    <span className="text-[#7A591D] dark:text-[#C89B4B] font-medium">Requires Approval</span>
                    <span className="text-sm text-stone-600 dark:text-stone-400 ml-2">(Admin must approve entries)</span>
                  </label>
                </div>
              </div>

              {/* Module Assignment */}
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-1">Modules & Action Permissions</h4>
                <p className="text-sm text-stone-600 dark:text-stone-400 mb-4">
                  Choose workspaces and individual server-enforced actions. Critical actions are intentionally separate.
                </p>
                {(userPermissions.role || editingPermissions?.role) === 'admin' ? (
                  <p className="text-sm text-[#7A591D] dark:text-[#C89B4B] font-medium">
                    Admin users have access to all modules automatically — no toggles needed.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {MODULE_GROUPS.map((group) => {
                      const groupIds = group.modules.map(m => m.id);
                      const bulkIds = group.modules.filter(m => m.risk !== 'critical').map(m => m.id);
                      const allOn = bulkIds.length > 0 && bulkIds.every(id => userPermissions.allowed_modules?.includes(id));
                      const someOn = bulkIds.some(id => userPermissions.allowed_modules?.includes(id));
                      return (
                        <div key={group.group}>
                          {/* Section header with Select All toggle */}
                          <div className="flex items-start justify-between gap-4 mb-2">
                            <div>
                              <span className="text-xs font-bold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                                {group.group}
                              </span>
                              {group.description && <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">{group.description}</p>}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const enabled = userPermissions.allowed_modules || [];
                                const next = allOn
                                  ? enabled.filter(id => !groupIds.includes(id))
                                  : [...new Set([...enabled, ...bulkIds])];
                                setUserPermissions(prev => ({ ...prev, permission_profile: null, allowed_modules: next }));
                              }}
                              className={`text-xs px-2 py-0.5 rounded font-medium transition-colors ${
                                allOn
                                  ? 'bg-[hsl(var(--destructive)/0.08)] text-destructive hover:bg-red-200'
                                  : someOn
                                    ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#7A591D] dark:text-[#C89B4B] hover:bg-[#E9D9B4]/40 dark:hover:bg-[#3A2F1D]'
                                    : 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))] hover:bg-green-200'
                              }`}
                            >
                              {allOn ? 'Disable all' : 'Enable safe'}
                            </button>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {group.modules.map((module) => {
                              const isOn = userPermissions.allowed_modules?.includes(module.id) || false;
                              return (
                                <label
                                  key={module.id}
                                  className={`flex items-start p-2.5 border rounded-lg cursor-pointer transition-colors ${
                                    isOn
                                      ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] dark:border-[hsl(var(--success)/0.3)]'
                                      : 'border-stone-200 dark:border-stone-600 hover:bg-stone-50 dark:hover:bg-stone-700'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isOn}
                                    onChange={() => toggleModuleForUser(module.id)}
                                    className="mr-2.5 mt-0.5 accent-green-600"
                                  />
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <div className={`text-sm font-medium ${isOn ? 'text-[hsl(var(--success))] dark:text-[hsl(var(--success))]' : 'text-stone-900 dark:text-stone-100'}`}>
                                        {module.name}
                                      </div>
                                      {module.type === 'action' && (
                                        <span className="bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-stone-600 dark:bg-stone-700 dark:text-stone-300">Action</span>
                                      )}
                                      {module.risk && (
                                        <span className={`px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                          module.risk === 'critical'
                                            ? 'bg-[hsl(var(--destructive)/0.08)] text-destructive dark:bg-[hsl(var(--destructive)/0.1)] dark:text-destructive'
                                            : 'bg-[#E9D9B4]/40 text-[#7A591D] dark:bg-[#3A2F1D] dark:text-[#C89B4B]'
                                        }`}>{module.risk}</span>
                                      )}
                                    </div>
                                    <div className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                                      {module.description}
                                    </div>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Login Time Restrictions */}
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-3">Login Time Restrictions (IST)</h4>
                <p className="text-sm text-stone-600 dark:text-stone-400 mb-4">
                  Set allowed login hours for this user. Leave empty for no restrictions (24/7 access).
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="loginStart" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                      Start Time (IST)
                    </Label>
                    <Input
                      id="loginStart"
                      type="time"
                      value={userPermissions.allowed_login_start || ''}
                      onChange={(e) => setUserPermissions(prev => ({ ...prev, allowed_login_start: e.target.value }))}
                      className="w-full dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    />
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">e.g., 09:00 for 9:00 AM</p>
                  </div>
                  <div>
                    <Label htmlFor="loginEnd" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                      End Time (IST)
                    </Label>
                    <Input
                      id="loginEnd"
                      type="time"
                      value={userPermissions.allowed_login_end || ''}
                      onChange={(e) => setUserPermissions(prev => ({ ...prev, allowed_login_end: e.target.value }))}
                      className="w-full dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    />
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">e.g., 21:00 for 9:00 PM</p>
                  </div>
                </div>
                {userPermissions.allowed_login_start && userPermissions.allowed_login_end && (
                  <p className="text-sm text-[hsl(var(--success))] mt-3 font-medium">
                    ✓ Login allowed: {userPermissions.allowed_login_start} - {userPermissions.allowed_login_end} IST
                  </p>
                )}
              </div>

              {/* Location pass — staff working away from the shop */}
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <h4 className="font-medium text-stone-900 dark:text-stone-100 mb-1">Sign in from anywhere</h4>
                <p className="text-sm text-stone-600 dark:text-stone-400 mb-3">
                  If sign-in is limited to the shop, give a time-boxed pass for a customer visit
                  or a hallmarking-centre run. It expires on its own.
                </p>
                {(() => {
                  const until = userPermissions.login_geofence_exempt_until;
                  const active = until && new Date(until) > new Date();
                  return (
                    <div className="mb-3 rounded-lg p-3 text-sm bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)] text-[hsl(var(--success))]">
                      {active ? (
                        <>
                          <div className="font-semibold">Pass active until {new Date(until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
                          {userPermissions.login_geofence_exempt_reason && (
                            <div className="text-xs mt-0.5">{userPermissions.login_geofence_exempt_reason}</div>
                          )}
                          <div className="text-xs mt-0.5">Granted by {userPermissions.login_geofence_exempt_by || 'admin'}</div>
                          <button
                            type="button"
                            onClick={revokeLocationPass}
                            disabled={passBusy}
                            className="mt-2 text-xs font-semibold underline underline-offset-2 disabled:opacity-60"
                          >
                            End it now
                          </button>
                        </>
                      ) : (
                        <span className="text-stone-600 dark:text-stone-300">No pass — this user can only sign in inside the shop area.</span>
                      )}
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="passHours" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                      Allow for
                    </Label>
                    <select
                      id="passHours"
                      value={passHours}
                      onChange={(e) => setPassHours(e.target.value)}
                      className="w-full rounded-md border border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-700 px-3 py-2 text-sm text-stone-900 dark:text-white"
                    >
                      <option value="2">2 hours</option>
                      <option value="4">4 hours</option>
                      <option value="8">8 hours (a full day)</option>
                      <option value="24">24 hours</option>
                      <option value="72">3 days</option>
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="passReason" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                      Reason (optional)
                    </Label>
                    <Input
                      id="passReason"
                      value={passReason}
                      onChange={(e) => setPassReason(e.target.value)}
                      placeholder="e.g. customer house, hallmark centre"
                      maxLength={200}
                      className="w-full dark:bg-stone-700 dark:text-white dark:border-stone-600"
                    />
                  </div>
                </div>
                <Button
                  type="button"
                  onClick={grantLocationPass}
                  disabled={passBusy}
                  className="mt-3"
                >
                  {passBusy ? 'Working…' : 'Allow sign-in from anywhere'}
                </Button>
              </div>

              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <Label htmlFor="accessChangeReason" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                  Change Note
                </Label>
                <Input
                  id="accessChangeReason"
                  value={userPermissions.change_reason || ''}
                  onChange={(event) => setUserPermissions(prev => ({ ...prev, change_reason: event.target.value }))}
                  placeholder="Example: Vivek now handles RFID stock entry and label printing"
                  maxLength={300}
                  className="w-full dark:bg-stone-700 dark:text-white dark:border-stone-600"
                />
                <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">Saved in the audit trail with the old and new access lists.</p>
              </div>

              {/* Save Button */}
              <div className="flex gap-3">
                <Button
                  onClick={updateUserPermissions}
                  className="bg-[#F1ECE3] dark:bg-[#2A231D] hover:bg-[#F1ECE3] dark:hover:bg-[#2A231D] text-[#1F1612] dark:text-[#F1EAE0] px-6 py-2"
                >
                  Save Permissions
                </Button>
                <Button
                  onClick={() => setEditingPermissions(null)}
                  className="bg-stone-500 hover:bg-stone-600 text-white px-6 py-2"
                >
                  Cancel
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Password Reset Modal */}
        {resettingPassword && (
          <Card className="mt-8 p-6 border border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-lg bg-[hsl(var(--success)/0.08)] dark:bg-[hsl(var(--success)/0.1)]">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
                Reset Password: {resettingPassword.full_name}
              </h3>
              <Button
                onClick={() => {
                  setResettingPassword(null);
                  setNewPassword('');
                }}
                className="bg-stone-500 hover:bg-stone-600 text-white text-sm px-4 py-2"
              >
                Cancel
              </Button>
            </div>

            <div className="space-y-4">
              <div className="bg-white dark:bg-stone-800 p-4 rounded-lg border dark:border-stone-700">
                <Label htmlFor="newPassword" className="text-stone-900 dark:text-stone-100 font-medium mb-2 block">
                  New Password
                </Label>
                <Input
                  id="newPassword"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password (min 8 characters)"
                  className="w-full dark:bg-stone-700 dark:text-white dark:border-stone-600"
                  autoComplete="new-password"
                />
                <p className="text-sm text-stone-600 dark:text-stone-400 mt-2">
                  Password requires 8 characters, uppercase, lowercase, a number, and a symbol.
                </p>
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={handleResetPassword}
                  className="bg-[hsl(var(--success))] hover:bg-[hsl(var(--success))] text-white px-6 py-2"
                  disabled={!newPassword || !resetPasswordValidation.isValid}
                >
                  Reset Password
                </Button>
                <Button
                  onClick={() => {
                    setResettingPassword(null);
                    setNewPassword('');
                  }}
                  className="bg-stone-500 hover:bg-stone-600 text-white px-6 py-2"
                >
                  Cancel
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Pagination */}
        {!isLoading && totalPages > 1 && (
          <div className="mt-6">
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalItems}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              loading={isLoading}
            />
          </div>
        )}

        {/* Role Information */}
        <Card className="mt-8 p-6 border border-[#D9C9A8] dark:border-[#4A3D2A] shadow-sm">
          <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100 mb-4">Role Permissions</h3>
          <div className="space-y-3">
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-destructive rounded-full"></div>
              <div>
                <span className="font-medium text-destructive">Admin:</span>
                <span className="text-stone-600 dark:text-stone-300 ml-2">Full access to all modules and user management</span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-[#F1ECE3] dark:bg-[#2A231D] rounded-full"></div>
              <div>
                <span className="font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">Manager:</span>
                <span className="text-stone-600 dark:text-stone-300 ml-2">Staff route access plus the exact modules and actions you assign</span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-[#F1ECE3] dark:bg-[#2A231D] rounded-full"></div>
              <div>
                <span className="font-medium text-[#5C4A3F] dark:text-[#CBBBA9]">Staff:</span>
                <span className="text-stone-600 dark:text-stone-300 ml-2">Only assigned modules and actions; financial and stock mutations are enforced by the server</span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-[hsl(var(--success))] rounded-full"></div>
              <div>
                <span className="font-medium text-[hsl(var(--success))]">Karigar:</span>
                <span className="text-stone-600 dark:text-stone-300 ml-2">Workshop access only, normally through the Karigar profile</span>
              </div>
            </div>
          </div>
        </Card>

        {/* Session Management - Admin Only */}
        {isAdmin() && (
          <Card className="mt-8 p-6 border border-border shadow-sm bg-[#F1ECE3] dark:bg-muted">
            <div className="flex items-center gap-2 mb-4">
              <span className="text-xl">🔒</span>
              <h3 className="text-lg font-semibold text-stone-900 dark:text-stone-100">Session Management</h3>
            </div>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-4">
              Monitor and remotely revoke user sessions. Use this if you suspect a user's credentials have been compromised.
            </p>
            <SessionManager userId={user?.id} userName={user?.full_name} isAdmin={isAdmin()} />
          </Card>
        )}
      </div>

      {/* Accessible Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDialog.open}
        onOpenChange={(open) => setConfirmDialog({ ...confirmDialog, open })}
        title={confirmDialog.title}
        description={confirmDialog.description}
        onConfirm={confirmDialog.onConfirm}
        confirmText={confirmDialog.confirmText}
        confirmVariant={confirmDialog.confirmVariant}
      />
    </div>
  );
};

export default UserManagement;
