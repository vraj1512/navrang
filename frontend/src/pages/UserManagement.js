import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import Header from '../components/Header';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Card } from '../components/ui/card';
import { get, post, put, del } from '../utils/api';
import { API } from '../App';
import Pagination from '../components/Pagination';
import ConfirmDialog from '../components/ConfirmDialog';

const UserManagement = () => {
  const navigate = useNavigate();
  const { user, isAdmin } = useAuth();
  const [users, setUsers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [editingPermissions, setEditingPermissions] = useState(null);
  const [moduleSettings, setModuleSettings] = useState([]);
  const [showModuleSettings, setShowModuleSettings] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(null);
  const [newPassword, setNewPassword] = useState('');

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
    requires_approval: true
  });
  const [userPermissions, setUserPermissions] = useState({
    allowed_modules: [],
    requires_approval: true
  });

  // Available modules for assignment - Readable IDs
  const availableModules = [
    { id: 'suppliers', name: 'Supplier Management', description: 'Manage suppliers & karigars' },
    { id: 'jewellery', name: 'Jewellery Entry', description: 'Add jewellery entries' },
    { id: 'settlements', name: 'Settlement Form', description: 'Create settlements' },
    { id: 'ledger', name: 'Ledger View', description: 'View balances & entries' },
    { id: 'purge', name: 'Purge Module', description: 'Archive settled accounts' },
    { id: 'customers', name: 'Customer Management', description: 'Customer CR/DR management' },
    { id: 'installments', name: 'Customer Installments', description: 'Installment plans & reminders' },
    { id: 'orders', name: 'Order Management', description: 'Create & manage orders' },
    { id: 'inventory', name: 'Gold Inventory', description: 'Track gold stock & transactions' },
    { id: 'reports', name: 'Reports & Analytics', description: 'Business reports & analytics' }
  ];

  // Redirect if not admin
  useEffect(() => {
    if (!isAdmin()) {
      toast.error('Access denied. Admin privileges required.');
      navigate('/dashboard');
    }
  }, [user, navigate, isAdmin]);

  useEffect(() => {
    fetchUsers();
    fetchModuleSettings();
  }, [currentPage]);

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

  const fetchModuleSettings = async () => {
    try {
      const response = await get('/modules/settings');
      setModuleSettings(response.data);
    } catch (error) {
      console.error('Error fetching module settings:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to load module settings: ${errorMsg}`);
      }
    }
  };

  const toggleModule = async (moduleId) => {
    try {
      await post(`/modules/${moduleId}/toggle`);
      toast.success('Module setting updated');
      fetchModuleSettings();
    } catch (error) {
      console.error('Error toggling module:', error);
      if (error.response?.status === 401) {
        toast.error('Session expired. Please login again.');
        navigate('/');
      } else {
        const errorDetail = error.response?.data?.detail || error.response?.data?.message || error.message || 'Unknown error';
      const errorMsg = typeof errorDetail === 'object' ? JSON.stringify(errorDetail) : errorDetail;
        toast.error(`Failed to update module setting: ${errorMsg}`);
      }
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
      allowed_modules: prev.allowed_modules.includes(moduleId)
        ? prev.allowed_modules.filter(id => id !== moduleId)
        : [...prev.allowed_modules, moduleId]
    }));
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
        requires_approval: true
      });
      setShowAddForm(false);
    } catch (error) {
      console.error('Error creating user:', error);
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
    if (!newPassword || newPassword.length < 8) {
      toast.error('Password must be at least 8 characters long');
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
      case 'admin': return 'bg-red-100 text-red-800 border-red-200';
      case 'staff': return 'bg-blue-100 text-blue-800 border-blue-200';
      case 'karigar': return 'bg-green-100 text-green-800 border-green-200';
      default: return 'bg-gray-100 text-gray-800 border-gray-200';
    }
  };

  if (!isAdmin()) {
    return null; // Prevent render if not admin
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900 transition-colors">
      <Header title="User Management" subtitle="Manage system users and roles" />
      
      <div className="container mx-auto px-4 py-6">
        {/* Add User Button */}
        <div className="mb-6 flex justify-between items-center">
          <div>
            <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">System Users</h2>
            <p className="text-gray-600">Manage user accounts and permissions</p>
          </div>
          <Button
            onClick={() => setShowAddForm(!showAddForm)}
            className="bg-amber-600 hover:bg-amber-700 text-white font-medium px-6 py-2 rounded-lg transition-colors"
          >
            {showAddForm ? 'Cancel' : 'Add New User'}
          </Button>
        </div>

        {/* Add User Form */}
        {showAddForm && (
          <Card className="mb-6 p-6 border border-amber-200 shadow-sm">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Create New User</h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="username">Username</Label>
                  <Input
                    type="text"
                    id="username"
                    name="username"
                    value={formData.username}
                    onChange={handleInputChange}
                    placeholder="Enter username"
                    required
                    className="focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>
                <div>
                  <Label htmlFor="full_name">Full Name</Label>
                  <Input
                    type="text"
                    id="full_name"
                    name="full_name"
                    value={formData.full_name}
                    onChange={handleInputChange}
                    placeholder="Enter full name"
                    required
                    className="focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>
                <div>
                  <Label htmlFor="password">Password</Label>
                  <Input
                    type="password"
                    id="password"
                    name="password"
                    value={formData.password}
                    onChange={handleInputChange}
                    placeholder="Enter password"
                    required
                    className="focus:ring-amber-500 focus:border-amber-500"
                  />
                </div>
                <div>
                  <Label htmlFor="role">Role</Label>
                  <select
                    id="role"
                    name="role"
                    value={formData.role}
                    onChange={handleInputChange}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 transition-colors"
                  >
                    <option value="karigar">Karigar</option>
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-3">
                <Button
                  type="submit"
                  className="bg-amber-600 hover:bg-amber-700 text-white px-6 py-2 rounded-lg font-medium transition-colors"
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
                      requires_approval: true
                    });
                  }}
                  className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-2 rounded-lg font-medium transition-colors"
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
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-amber-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Loading users...</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {users.map((userData) => (
              <Card key={userData.id} className="p-4 border border-amber-200 shadow-sm hover:shadow-md transition-shadow">
                <div className="flex items-start justify-between mb-3">
                  <div className="flex-1">
                    <h3 className="font-semibold text-gray-900 dark:text-gray-100">{userData.full_name}</h3>
                    <p className="text-sm text-gray-600">@{userData.username}</p>
                  </div>
                  <div className="flex gap-2">
                    <div className={`px-2 py-1 rounded-full text-xs font-medium border ${getRoleBadgeColor(userData.role)}`}>
                      {userData.role.toUpperCase()}
                    </div>
                    {userData.is_active === false && (
                      <div className="px-2 py-1 rounded-full text-xs font-medium border bg-gray-100 text-gray-700 border-gray-300">
                        DISABLED
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="text-xs text-gray-500 mb-4">
                  Created: {new Date(userData.created_at).toLocaleDateString()}
                </div>

                <div className="space-y-2">
                  {/* Permission status */}
                  <div className="text-xs text-gray-600">
                    Modules: {userData.allowed_modules?.length || 0} assigned | 
                    Approval: {userData.requires_approval !== false ? 
                      <span className="text-orange-600">Required</span> : 
                      <span className="text-green-600">Trusted</span>
                    }
                  </div>
                  
                  <div className="flex gap-2 flex-wrap">
                    <Button
                      onClick={() => handleEditPermissions(userData)}
                      className="flex-1 bg-blue-100 hover:bg-blue-200 text-blue-700 py-1 px-3 rounded text-sm font-medium transition-colors"
                    >
                      Edit Permissions
                    </Button>
                    <Button
                      onClick={() => {
                        setResettingPassword(userData);
                        setNewPassword('');
                      }}
                      className="flex-1 bg-green-100 hover:bg-green-200 text-green-700 py-1 px-3 rounded text-sm font-medium transition-colors"
                    >
                      Reset Password
                    </Button>
                    {userData.id !== user?.id && (
                      <>
                        <Button
                          onClick={() => handleToggleActiveStatus(userData.id, userData.full_name, userData.is_active !== false)}
                          className={`flex-1 py-1 px-3 rounded text-sm font-medium transition-colors ${
                            userData.is_active === false
                              ? 'bg-green-100 hover:bg-green-200 text-green-700'
                              : 'bg-orange-100 hover:bg-orange-200 text-orange-700'
                          }`}
                        >
                          {userData.is_active === false ? 'Enable Login' : 'Disable Login'}
                        </Button>
                        <Button
                          onClick={() => handleDeleteUser(userData.id, userData.full_name)}
                          className="flex-1 bg-red-100 hover:bg-red-200 text-red-700 py-1 px-3 rounded text-sm font-medium transition-colors"
                        >
                          Delete
                        </Button>
                      </>
                    )}
                    {userData.id === user?.id && (
                      <div className="flex-1 bg-amber-50 text-amber-700 py-1 px-3 rounded text-xs font-medium text-center border border-amber-200">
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
          <div className="text-center py-8 bg-white dark:bg-gray-800 rounded-lg border border-amber-200">
            <p className="text-gray-600">No users found. Create your first user above.</p>
          </div>
        )}

        {/* Module Management */}
        <Card className="mt-8 p-6 border border-amber-200 shadow-sm">
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">Module Management</h3>
            <Button
              onClick={() => setShowModuleSettings(!showModuleSettings)}
              className="bg-amber-600 hover:bg-amber-700 text-white text-sm"
            >
              {showModuleSettings ? 'Hide' : 'Manage Modules'}
            </Button>
          </div>
          
          {showModuleSettings && (
            <div className="space-y-3">
              <p className="text-sm text-gray-600 mb-4">
                Control which modules are accessible to Staff and Karigar users. Admin always has full access.
              </p>
              {moduleSettings.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {moduleSettings.map((module) => (
                    <div
                      key={module.module_id}
                      className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border"
                    >
                      <div>
                        <h4 className="font-medium text-gray-900 dark:text-gray-100">{module.module_name}</h4>
                        <p className="text-sm text-gray-600">
                          Status: {module.is_enabled ? 
                            <span className="text-green-600 font-medium">Enabled</span> : 
                            <span className="text-red-600 font-medium">Disabled</span>
                          }
                        </p>
                      </div>
                      <Button
                        onClick={() => toggleModule(module.module_id)}
                        className={`text-sm px-4 py-2 ${
                          module.is_enabled 
                            ? 'bg-red-500 hover:bg-red-600 text-white' 
                            : 'bg-green-500 hover:bg-green-600 text-white'
                        }`}
                      >
                        {module.is_enabled ? 'Disable' : 'Enable'}
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-4">
                  <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-amber-600 mx-auto"></div>
                  <p className="mt-2 text-gray-500">Loading module settings...</p>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* User Permissions Editor */}
        {editingPermissions && (
          <Card className="mt-8 p-6 border border-blue-200 shadow-lg bg-blue-50">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-900">
                Edit Permissions: {editingPermissions.full_name}
              </h3>
              <Button
                onClick={() => setEditingPermissions(null)}
                className="bg-gray-500 hover:bg-gray-600 text-white text-sm px-4 py-2"
              >
                Cancel
              </Button>
            </div>

            <div className="space-y-6">
              {/* Approval Setting */}
              <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border">
                <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">Approval Requirement</h4>
                <div className="space-y-2">
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="approval"
                      checked={userPermissions.requires_approval === false}
                      onChange={() => setUserPermissions(prev => ({ ...prev, requires_approval: false }))}
                      className="mr-2"
                    />
                    <span className="text-green-700 font-medium">Trusted User</span>
                    <span className="text-sm text-gray-600 ml-2">(No approval needed)</span>
                  </label>
                  <label className="flex items-center">
                    <input
                      type="radio"
                      name="approval"
                      checked={userPermissions.requires_approval === true}
                      onChange={() => setUserPermissions(prev => ({ ...prev, requires_approval: true }))}
                      className="mr-2"
                    />
                    <span className="text-orange-700 font-medium">Requires Approval</span>
                    <span className="text-sm text-gray-600 ml-2">(Admin must approve entries)</span>
                  </label>
                </div>
              </div>

              {/* Module Assignment */}
              <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border">
                <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">Module Access</h4>
                <p className="text-sm text-gray-600 mb-4">
                  Select which modules this user can access. Admin users always have full access.
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {availableModules.map((module) => (
                    <label key={module.id} className="flex items-start p-3 border rounded-lg cursor-pointer hover:bg-gray-50">
                      <input
                        type="checkbox"
                        checked={userPermissions.allowed_modules?.includes(module.id) || false}
                        onChange={() => toggleModuleForUser(module.id)}
                        disabled={editingPermissions?.role === 'admin'}
                        className="mr-3 mt-1"
                      />
                      <div>
                        <div className="font-medium text-gray-900 dark:text-gray-100">{module.name}</div>
                        <div className="text-sm text-gray-600">{module.description}</div>
                      </div>
                    </label>
                  ))}
                </div>
                {editingPermissions?.role === 'admin' && (
                  <p className="text-sm text-amber-600 mt-2 font-medium">
                    Admin users have access to all modules automatically.
                  </p>
                )}
              </div>

              {/* Login Time Restrictions */}
              <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border">
                <h4 className="font-medium text-gray-900 dark:text-gray-100 mb-3">Login Time Restrictions (IST)</h4>
                <p className="text-sm text-gray-600 mb-4">
                  Set allowed login hours for this user. Leave empty for no restrictions (24/7 access).
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="loginStart" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
                      Start Time (IST)
                    </Label>
                    <Input
                      id="loginStart"
                      type="time"
                      value={userPermissions.allowed_login_start || ''}
                      onChange={(e) => setUserPermissions(prev => ({ ...prev, allowed_login_start: e.target.value }))}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-500 mt-1">e.g., 09:00 for 9:00 AM</p>
                  </div>
                  <div>
                    <Label htmlFor="loginEnd" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
                      End Time (IST)
                    </Label>
                    <Input
                      id="loginEnd"
                      type="time"
                      value={userPermissions.allowed_login_end || ''}
                      onChange={(e) => setUserPermissions(prev => ({ ...prev, allowed_login_end: e.target.value }))}
                      className="w-full"
                    />
                    <p className="text-xs text-gray-500 mt-1">e.g., 21:00 for 9:00 PM</p>
                  </div>
                </div>
                {userPermissions.allowed_login_start && userPermissions.allowed_login_end && (
                  <p className="text-sm text-green-600 dark:text-green-400 mt-3 font-medium">
                    ✓ Login allowed: {userPermissions.allowed_login_start} - {userPermissions.allowed_login_end} IST
                  </p>
                )}
              </div>

              {/* Save Button */}
              <div className="flex gap-3">
                <Button
                  onClick={updateUserPermissions}
                  className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2"
                >
                  Save Permissions
                </Button>
                <Button
                  onClick={() => setEditingPermissions(null)}
                  className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-2"
                >
                  Cancel
                </Button>
              </div>
            </div>
          </Card>
        )}

        {/* Password Reset Modal */}
        {resettingPassword && (
          <Card className="mt-8 p-6 border border-green-200 shadow-lg bg-green-50">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
                Reset Password: {resettingPassword.full_name}
              </h3>
              <Button
                onClick={() => {
                  setResettingPassword(null);
                  setNewPassword('');
                }}
                className="bg-gray-500 hover:bg-gray-600 text-white text-sm px-4 py-2"
              >
                Cancel
              </Button>
            </div>

            <div className="space-y-4">
              <div className="bg-white dark:bg-gray-800 p-4 rounded-lg border">
                <Label htmlFor="newPassword" className="text-gray-900 dark:text-gray-100 font-medium mb-2 block">
                  New Password
                </Label>
                <Input
                  id="newPassword"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password (min 8 characters)"
                  className="w-full"
                  autoComplete="new-password"
                />
                <p className="text-sm text-gray-600 mt-2">
                  Password must be at least 8 characters long.
                </p>
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={handleResetPassword}
                  className="bg-green-600 hover:bg-green-700 text-white px-6 py-2"
                  disabled={!newPassword || newPassword.length < 8}
                >
                  Reset Password
                </Button>
                <Button
                  onClick={() => {
                    setResettingPassword(null);
                    setNewPassword('');
                  }}
                  className="bg-gray-500 hover:bg-gray-600 text-white px-6 py-2"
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
        <Card className="mt-8 p-6 border border-amber-200 shadow-sm">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-4">Role Permissions</h3>
          <div className="space-y-3">
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-red-500 rounded-full"></div>
              <div>
                <span className="font-medium text-red-800">Admin:</span>
                <span className="text-gray-600 ml-2">Full access to all modules and user management</span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-blue-500 rounded-full"></div>
              <div>
                <span className="font-medium text-blue-800">Staff:</span>
                <span className="text-gray-600 ml-2">Access to Modules 1-4 (no Staff Management)</span>
              </div>
            </div>
            <div className="flex items-center space-x-3">
              <div className="w-4 h-4 bg-green-500 rounded-full"></div>
              <div>
                <span className="font-medium text-green-800">Karigar:</span>
                <span className="text-gray-600 ml-2">Access to Module 1 only (Supplier & Jewellery Entry)</span>
              </div>
            </div>
          </div>
        </Card>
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