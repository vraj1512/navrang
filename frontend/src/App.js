import React, { useEffect, useState } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ModalProvider } from "./contexts/ModalContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import BiometricSetupModal from "./components/BiometricSetupModal";
import Login from "./auth/Login";
import Dashboard from "./pages/Dashboard";
import DashboardV2 from "./pages/DashboardV2";
import Module1Dashboard from "./pages/Module1Dashboard";
import SupplierMaster from "./pages/SupplierMaster";
import JewelleryEntry from "./pages/JewelleryEntry";
import LedgerView from "./pages/LedgerView";
import MasterLedgerAnalytics from "./pages/MasterLedgerAnalytics";
import SettlementForm from "./pages/SettlementForm";
import SupplierReturnForm from "./pages/SupplierReturnForm";
import PurgeModule from "./pages/PurgeModule";
import UserManagement from "./pages/UserManagement";
import CustomerInstallments from "./pages/CustomerInstallments"; // OLD version
import CustomerInstallmentsV2 from "./pages/CustomerInstallments/CustomerInstallmentsPage"; // NEW: Redesigned version
import JewelleryCard from "./pages/JewelleryCard";
import NotificationCenter from "./pages/NotificationCenter";
import DataManagement from "./pages/DataManagement";
import R2ImageManager from "./pages/R2ImageManager";
import ReportsPage from "./pages/ReportsPage";

// 📦 Order Manager - WORLD-CLASS MULTI-MODAL ORDER SYSTEM
import OrderHub from "./pages/orders/OrderHub";  // NEW: Hub showing all 15 phases
import OrderDashboard from "./pages/orders/OrderDashboard";
import OrderList from "./pages/orders/OrderList";
import OrderDetail from "./pages/orders/OrderDetail";
import OrderForm from "./pages/orders/OrderForm";
import VoiceOrderEntry from "./pages/orders/VoiceOrderEntry";
import ScanOrderEntry from "./pages/orders/ScanOrderEntry";
import OrderTemplates from "./pages/orders/OrderTemplates";  // Phase 16
import OrderTemplateForm from "./pages/orders/OrderTemplateForm";  // Phase 16

// 🔍 Customer Portal - Phase 18
import TrackOrder from "./pages/TrackOrder";

// 💳 Customer Finance
import CustomerDebits from "./pages/CustomerDebits";
import PaymentReminders from "./pages/PaymentReminders";

// ✅ Approvals & Workflow
import ApprovalsPage from "./pages/ApprovalsPage";

// 🏦 Inventory
import GoldInventory from "./pages/GoldInventory";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// OneSignal App ID from environment variable
const ONESIGNAL_APP_ID = process.env.REACT_APP_ONESIGNAL_APP_ID;

function App() {
  const [oneSignalInitialized, setOneSignalInitialized] = useState(false);
  const [showBiometricModal, setShowBiometricModal] = useState(false);

  // Listen for biometric prompt needed event
  useEffect(() => {
    const handleBiometricPrompt = (event) => {
      console.log('🔐 App.js: Received biometric-prompt-needed event', event.detail);
      setShowBiometricModal(event.detail.show);
    };
    
    window.addEventListener('biometric-prompt-needed', handleBiometricPrompt);
    return () => window.removeEventListener('biometric-prompt-needed', handleBiometricPrompt);
  }, []);

  // Initialize OneSignal when app loads using native Web SDK
  useEffect(() => {
    // Silent initialization - only log important info
    if (ONESIGNAL_APP_ID && ONESIGNAL_APP_ID !== 'your-onesignal-app-id-here') {
      // Use OneSignalDeferred pattern (recommended by OneSignal for web)
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function(OneSignal) {
        try {
          await OneSignal.init({
            appId: ONESIGNAL_APP_ID,
            allowLocalhostAsSecureOrigin: true,
            serviceWorkerParam: { scope: '/' },
            serviceWorkerPath: 'OneSignalSDKWorker.js',
          });

          setOneSignalInitialized(true);
          console.log('✅ OneSignal ready (push notifications enabled)');

        } catch (error) {
          // Silently fail - OneSignal errors are usually service worker issues
          // Notifications still work on mobile apps even if web service worker fails
          console.warn('⚠️ OneSignal web initialization skipped (notifications work on mobile)');
        }
      });
    }
  }, []);
  return (
    <ErrorBoundary>
      <div className="App">
        <ModalProvider>
          <AuthProvider>
            <BrowserRouter>
            <Routes>
            {/* Public Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/track-order" element={<TrackOrder />} />  {/* Phase 18: Customer Portal */}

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

            {/* Dashboard V2 - Modern 3D Design */}
            <Route
              path="/dashboard-v2"
              element={
                <ProtectedRoute>
                  <DashboardV2 />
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
                <ProtectedRoute requiredModules={['jewellery']}>
                  <JewelleryEntry />
                </ProtectedRoute>
              } 
            />
            <Route
              path="/ledger"
              element={
                <ProtectedRoute requiredModules={['ledger']}>
                  <LedgerView />
                </ProtectedRoute>
              }
            />
            <Route
              path="/master-ledger-analytics"
              element={
                <ProtectedRoute>
                  <MasterLedgerAnalytics />
                </ProtectedRoute>
              }
            />
            <Route
              path="/settlement"
              element={
                <ProtectedRoute requiredModules={['settlements']}>
                  <SettlementForm />
                </ProtectedRoute>
              }
            />
            <Route
              path="/supplier-returns"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <SupplierReturnForm />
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
            
            {/* Customer Installments - Admin & Staff */}
            <Route
              path="/customer-installments"
              element={
                <ProtectedRoute requiredModules={['installments']}>
                  <CustomerInstallments />
                </ProtectedRoute>
              }
            />

            {/* NEW: Customer Installments V2 (Redesigned) - Admin & Staff */}
            <Route
              path="/customer-installments-v2"
              element={
                <ProtectedRoute requiredModules={['installments']}>
                  <CustomerInstallmentsV2 />
                </ProtectedRoute>
              }
            />

            {/* Jewellery Card - Admin & Staff */}
            <Route
              path="/jewellery-card"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <JewelleryCard />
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

            {/* Data Management - Admin Only (⚠️ DANGER ZONE) */}
            <Route
              path="/data-management"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <DataManagement />
                </ProtectedRoute>
              }
            />

            {/* R2 Image Manager - Admin Only */}
            <Route
              path="/r2-images"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <R2ImageManager />
                </ProtectedRoute>
              }
            />

            {/* 🎯 NEW: Reports & Analytics - Admin Only */}
            <Route
              path="/reports"
              element={
                <ProtectedRoute requiredModules={['reports']}>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />

            {/* 📦 ORDER MANAGER - WORLD-CLASS MULTI-MODAL ORDER SYSTEM */}

            {/* Order Hub - ALL 15 PHASES VISIBLE */}
            <Route
              path="/orders/hub"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderHub />
                </ProtectedRoute>
              }
            />

            {/* Order Dashboard - Main Hub */}
            <Route
              path="/orders/dashboard"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderDashboard />
                </ProtectedRoute>
              }
            />

            {/* Order List - Browse All Orders */}
            <Route
              path="/orders"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderList />
                </ProtectedRoute>
              }
            />

            {/* Order Detail - Single Order View */}
            <Route
              path="/orders/:id"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderDetail />
                </ProtectedRoute>
              }
            />

            {/* Manual Order Entry */}
            <Route
              path="/orders/new"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderForm />
                </ProtectedRoute>
              }
            />

            {/* Edit Order */}
            <Route
              path="/orders/:id/edit"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderForm />
                </ProtectedRoute>
              }
            />

            {/* 🎤 Voice Order Entry - AI-Powered */}
            <Route
              path="/orders/voice"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <VoiceOrderEntry />
                </ProtectedRoute>
              }
            />

            {/* 📷 Scan Order Entry - OCR-Powered */}
            <Route
              path="/orders/scan"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <ScanOrderEntry />
                </ProtectedRoute>
              }
            />

            {/* 📋 Order Templates - Phase 16 */}
            <Route
              path="/orders/templates"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderTemplates />
                </ProtectedRoute>
              }
            />

            {/* Create Template */}
            <Route
              path="/orders/templates/create"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderTemplateForm />
                </ProtectedRoute>
              }
            />

            {/* Edit Template */}
            <Route
              path="/orders/templates/edit/:id"
              element={
                <ProtectedRoute requiredModules={['orders']}>
                  <OrderTemplateForm />
                </ProtectedRoute>
              }
            />

            {/* Customer Debits */}
            <Route
              path="/customer-debits"
              element={
                <ProtectedRoute requiredModules={['customers']}>
                  <CustomerDebits />
                </ProtectedRoute>
              }
            />

            {/* Payment Reminders */}
            <Route
              path="/payment-reminders"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <PaymentReminders />
                </ProtectedRoute>
              }
            />

            {/* Approvals */}
            <Route
              path="/approvals"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <ApprovalsPage />
                </ProtectedRoute>
              }
            />

            {/* Gold Inventory */}
            <Route
              path="/inventory"
              element={
                <ProtectedRoute requiredModules={['inventory']}>
                  <GoldInventory />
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
            expand={false}
            style={{
              top: 'max(1rem, calc(env(safe-area-inset-top) + 0.5rem))',
              right: 'max(1rem, env(safe-area-inset-right))',
            }}
            toastOptions={{
              duration: 3000,
              style: {
                marginTop: 'env(safe-area-inset-top)',
                maxWidth: '400px',
                width: '100%',
              },
              classNames: {
                toast: 'bg-white dark:bg-gray-800 border-l-4 border-emerald-500 dark:border-emerald-600 shadow-lg',
                title: 'text-gray-900 dark:text-gray-100 font-semibold text-sm',
                description: 'text-gray-700 dark:text-gray-300 text-xs',
                success: 'border-l-emerald-500 dark:border-l-emerald-600',
                error: 'border-l-red-500 dark:border-l-red-600',
                warning: 'border-l-amber-500 dark:border-l-amber-600',
                info: 'border-l-blue-500 dark:border-l-blue-600',
              }
            }}
          />
        </BrowserRouter>

        {/* 🔐 Biometric Setup Modal - Mounted at app root */}
        <BiometricSetupModal
          isOpen={showBiometricModal}
          onClose={() => {
            console.log('🔐 App.js: Biometric modal closed');
            setShowBiometricModal(false);
          }}
          onSuccess={() => {
            console.log('🔐 App.js: Biometric setup successful');
            setShowBiometricModal(false);
            localStorage.setItem('biometric_setup_prompted', 'true');
          }}
        />
      </AuthProvider>
      </ModalProvider>
    </div>
    </ErrorBoundary>
  );
}

export default App;
