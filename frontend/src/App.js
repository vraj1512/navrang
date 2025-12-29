import React, { useEffect, useState } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import Login from "./auth/Login";
import Dashboard from "./pages/Dashboard";
import Module1Dashboard from "./pages/Module1Dashboard";
import SupplierMaster from "./pages/SupplierMaster";
import JewelleryEntry from "./pages/JewelleryEntry";
import LedgerView from "./pages/LedgerView";
import SettlementForm from "./pages/SettlementForm";
import PurgeModule from "./pages/PurgeModule";
import UserManagement from "./pages/UserManagement";
import CustomerInstallments from "./pages/CustomerInstallments";
import JewelleryCard from "./pages/JewelleryCard";
import NotificationCenter from "./pages/NotificationCenter";
import DataManagement from "./pages/DataManagement";
import R2ImageManager from "./pages/R2ImageManager";
import ReportsPage from "./pages/ReportsPage";
import Settings from "./pages/Settings";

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

// 💰 Gold Rates Management
import GoldRatesManagement from "./pages/GoldRatesManagement";

// 📨 Bulk WhatsApp Marketing System
import BulkWhatsAppDashboard from "./pages/bulk-whatsapp/BulkWhatsAppDashboard";
import CreateCampaign from "./pages/bulk-whatsapp/CreateCampaign";
import UploadRecipients from "./pages/bulk-whatsapp/UploadRecipients";
import CampaignDetail from "./pages/bulk-whatsapp/CampaignDetail";
import WhatsAppConnection from "./pages/WhatsAppConnection";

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
            
            {/* Customer Installments - Admin & Staff */}
            <Route
              path="/customer-installments"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <CustomerInstallments />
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
                <ProtectedRoute requiredRoles={['admin']}>
                  <ReportsPage />
                </ProtectedRoute>
              }
            />

            {/* ⚙️ Settings - Admin Only */}
            <Route
              path="/settings"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <Settings />
                </ProtectedRoute>
              }
            />

            {/* 📦 ORDER MANAGER - WORLD-CLASS MULTI-MODAL ORDER SYSTEM */}

            {/* Order Hub - ALL 15 PHASES VISIBLE */}
            <Route
              path="/orders/hub"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderHub />
                </ProtectedRoute>
              }
            />

            {/* Order Dashboard - Main Hub */}
            <Route
              path="/orders/dashboard"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderDashboard />
                </ProtectedRoute>
              }
            />

            {/* Order List - Browse All Orders */}
            <Route
              path="/orders"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderList />
                </ProtectedRoute>
              }
            />

            {/* Order Detail - Single Order View */}
            <Route
              path="/orders/:id"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderDetail />
                </ProtectedRoute>
              }
            />

            {/* Manual Order Entry */}
            <Route
              path="/orders/new"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderForm />
                </ProtectedRoute>
              }
            />

            {/* Edit Order */}
            <Route
              path="/orders/:id/edit"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderForm />
                </ProtectedRoute>
              }
            />

            {/* 🎤 Voice Order Entry - AI-Powered */}
            <Route
              path="/orders/voice"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <VoiceOrderEntry />
                </ProtectedRoute>
              }
            />

            {/* 📷 Scan Order Entry - OCR-Powered */}
            <Route
              path="/orders/scan"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <ScanOrderEntry />
                </ProtectedRoute>
              }
            />

            {/* 📋 Order Templates - Phase 16 */}
            <Route
              path="/orders/templates"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderTemplates />
                </ProtectedRoute>
              }
            />

            {/* Create Template */}
            <Route
              path="/orders/templates/create"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderTemplateForm />
                </ProtectedRoute>
              }
            />

            {/* Edit Template */}
            <Route
              path="/orders/templates/edit/:id"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <OrderTemplateForm />
                </ProtectedRoute>
              }
            />

            {/* 💰 Gold Rates Management */}
            <Route
              path="/gold-rates"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
                  <GoldRatesManagement />
                </ProtectedRoute>
              }
            />

            {/* 📨 BULK WHATSAPP MARKETING SYSTEM */}

            {/* Bulk WhatsApp Dashboard - Campaign List */}
            <Route
              path="/bulk-whatsapp"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <BulkWhatsAppDashboard />
                </ProtectedRoute>
              }
            />

            {/* Create New Campaign */}
            <Route
              path="/bulk-whatsapp/create"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <CreateCampaign />
                </ProtectedRoute>
              }
            />

            {/* Upload Recipients for Campaign */}
            <Route
              path="/bulk-whatsapp/campaigns/:campaignId/upload"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <UploadRecipients />
                </ProtectedRoute>
              }
            />

            {/* Campaign Detail & Progress */}
            <Route
              path="/bulk-whatsapp/campaigns/:campaignId"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <CampaignDetail />
                </ProtectedRoute>
              }
            />

            {/* WhatsApp Web Connection */}
            <Route
              path="/whatsapp-connection"
              element={
                <ProtectedRoute requiredRoles={['admin']}>
                  <WhatsAppConnection />
                </ProtectedRoute>
              }
            />

            {/* Customer Debits */}
            <Route
              path="/customer-debits"
              element={
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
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
                <ProtectedRoute requiredRoles={['admin', 'staff']}>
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
            toastOptions={{
              classNames: {
                toast: 'bg-white dark:bg-gray-800 border-amber-500 dark:border-amber-600',
                title: 'text-amber-900 dark:text-amber-100',
                description: 'text-amber-700 dark:text-amber-300',
              }
            }}
          />
        </BrowserRouter>
      </AuthProvider>
    </div>
    </ErrorBoundary>
  );
}

export default App;
