import React from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import Login from "./auth/Login";
import Dashboard from "./pages/Dashboard";
import Module1Dashboard from "./pages/Module1Dashboard";
import SupplierMaster from "./pages/SupplierMaster";
import JewelleryEntry from "./pages/JewelleryEntry";
import LedgerView from "./pages/LedgerView";
import SettlementForm from "./pages/SettlementForm";
import PurgeModule from "./pages/PurgeModule";
import UserManagement from "./pages/UserManagement";
import CustomerSales from "./pages/CustomerSales";
import CustomerInstallments from "./pages/CustomerInstallments";
import NotificationCenter from "./pages/NotificationCenter";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// Module 1 Dashboard Component (existing module)
const Module1Dashboard = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const modules = [
    {
      title: "Supplier Master",
      description: "Manage suppliers & karigars",
      icon: "👥",
      path: "/suppliers",
      gradient: "from-rose-400 via-orange-300 to-amber-200"
    },
    {
      title: "Jewellery Entry",
      description: "Log received items",
      icon: "💎",
      path: "/jewellery-entry",
      gradient: "from-amber-400 via-yellow-300 to-orange-200"
    },
    {
      title: "Settlement",
      description: "Record payments",
      icon: "💰",
      path: "/settlement",
      gradient: "from-emerald-400 via-teal-300 to-cyan-200"
    },
    {
      title: "Ledger View",
      description: "View balances & entries",
      icon: "📊",
      path: "/ledger",
      gradient: "from-blue-400 via-indigo-300 to-purple-200"
    },
    {
      title: "Purge Module",
      description: "Clear settled accounts",
      icon: "🗄️",
      path: "/purge",
      gradient: "from-purple-400 via-pink-300 to-rose-200"
    }
  ];

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100">
      {/* Header with User Info */}
      <div className="relative bg-gradient-to-r from-amber-900 via-yellow-800 to-orange-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-4 sm:px-6 py-8 sm:py-16">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-4">
              <div className="text-4xl sm:text-6xl">💎</div>
              <div>
                <h1 className="text-3xl sm:text-5xl font-bold mb-2 tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
                  Navrang Jewellers
                </h1>
                <p className="text-amber-100 text-lg sm:text-xl font-light">Business Management System</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-right">
                <p className="text-amber-100 text-sm">Welcome back,</p>
                <p className="text-white font-semibold">{user?.full_name}</p>
                <p className="text-amber-200 text-xs uppercase tracking-wide">{user?.role}</p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => navigate('/dashboard')}
                  className="bg-white bg-opacity-20 hover:bg-opacity-30 text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium"
                >
                  Dashboard
                </button>
                <button
                  onClick={handleLogout}
                  className="bg-white bg-opacity-20 hover:bg-opacity-30 text-white px-4 py-2 rounded-lg transition-colors text-sm font-medium"
                >
                  Logout
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-yellow-400 via-amber-300 to-orange-400"></div>
      </div>

      {/* Dashboard Content - Mobile Responsive */}
      <div className="container mx-auto px-4 sm:px-6 py-6 sm:py-12">
        <div className="mb-8 sm:mb-10">
          <h2 className="text-2xl sm:text-4xl font-bold bg-gradient-to-r from-amber-800 to-orange-700 bg-clip-text text-transparent mb-3" 
              style={{ fontFamily: "'Playfair Display', serif" }}>
            Module 1: Supplier Management
          </h2>
          <p className="text-stone-600 text-base sm:text-lg">Manage your jewellery business with elegance and precision</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-8">
          {modules.map((module, index) => (
            <div
              key={index}
              onClick={() => navigate(module.path)}
              className="group relative bg-white rounded-2xl sm:rounded-3xl p-6 sm:p-8 shadow-lg hover:shadow-xl transform hover:scale-105 transition-all duration-300 cursor-pointer border border-stone-200 hover:border-amber-300 overflow-hidden"
            >
              <div className={`absolute inset-0 bg-gradient-to-br ${module.gradient} opacity-0 group-hover:opacity-10 transition-opacity duration-500`}></div>
              
              <div className="relative z-10">
                <div className="text-4xl sm:text-6xl mb-4 sm:mb-6 transform group-hover:scale-110 transition-transform duration-300">
                  {module.icon}
                </div>
                <h3 className="text-lg sm:text-2xl font-bold text-stone-800 mb-2 sm:mb-3 group-hover:text-amber-900 transition-colors" 
                    style={{ fontFamily: "'Playfair Display', serif" }}>
                  {module.title}
                </h3>
                <p className="text-stone-600 text-sm sm:text-base group-hover:text-stone-700">
                  {module.description}
                </p>
                
                <div className="mt-4 sm:mt-6 flex items-center text-amber-600 font-semibold opacity-0 group-hover:opacity-100 transform translate-x-0 group-hover:translate-x-2 transition-all duration-300">
                  <span className="text-sm sm:text-base">Open</span>
                  <svg className="w-4 h-4 sm:w-5 sm:h-5 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

function App() {
  return (
    <div className="App">
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<Login />} />
            
            {/* Main Dashboard - Homepage for authenticated users */}
            <Route 
              path="/" 
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              } 
            />
            
            {/* Dashboard alternate route */}
            <Route 
              path="/dashboard" 
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              } 
            />
            
            {/* Module 1 Routes - All authenticated users */}
            <Route 
              path="/suppliers" 
              element={
                <ProtectedRoute>
                  <Module1Dashboard />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/supplier-master" 
              element={
                <ProtectedRoute>
                  <SupplierMaster />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/jewellery-entry" 
              element={
                <ProtectedRoute>
                  <JewelleryEntry />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/ledger" 
              element={
                <ProtectedRoute>
                  <LedgerView />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/settlement" 
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <SettlementForm />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/purge" 
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <PurgeModule />
                </ProtectedRoute>
              } 
            />
            
            {/* User Management - Admin Only */}
            <Route 
              path="/users" 
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <UserManagement />
                </ProtectedRoute>
              } 
            />
            
            {/* Customer Sales - Admin & Staff */}
            <Route 
              path="/customers" 
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <CustomerSales />
                </ProtectedRoute>
              } 
            />
            
            {/* Customer Installments - Admin & Staff */}
            <Route 
              path="/customer-installments" 
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <CustomerInstallments />
                </ProtectedRoute>
              } 
            />
            
            {/* Notification Center - Admin Only */}
            <Route 
              path="/notifications" 
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <NotificationCenter />
                </ProtectedRoute>
              } 
            />
            
            {/* Default redirect */}
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
          
          {/* Toast notifications */}
          <Toaster 
            position="top-right" 
            richColors 
            closeButton 
            toastOptions={{
              style: {
                background: 'white',
                border: '1px solid #f59e0b',
                color: '#92400e'
              }
            }}
          />
        </BrowserRouter>
      </AuthProvider>
    </div>
  );
}

export default App;
