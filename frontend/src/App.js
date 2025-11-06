import React, { useEffect, useState } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import BottomNavigation from "./components/BottomNavigation";
import { initMobileOptimizations } from "./utils/mobileUtils";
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
import NotificationCenter from "./pages/NotificationCenter";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// OneSignal App ID from environment variable
const ONESIGNAL_APP_ID = process.env.REACT_APP_ONESIGNAL_APP_ID;

function App() {
  const [oneSignalInitialized, setOneSignalInitialized] = useState(false);

  // 📱 Initialize Mobile Optimizations (Keyboard, Haptic, Device Detection)
  useEffect(() => {
    const keyboardManager = initMobileOptimizations();

    // Cleanup on unmount
    return () => {
      if (keyboardManager) {
        keyboardManager.destroy();
      }
    };
  }, []);

  // Initialize OneSignal when app loads using native Web SDK
  useEffect(() => {
    console.log('=== OneSignal Initialization Start ===');
    console.log('App ID from env:', ONESIGNAL_APP_ID);
    console.log('App ID valid:', ONESIGNAL_APP_ID && ONESIGNAL_APP_ID !== 'your-onesignal-app-id-here');

    if (ONESIGNAL_APP_ID && ONESIGNAL_APP_ID !== 'your-onesignal-app-id-here') {
      console.log('Initializing OneSignal with native Web SDK approach');

      // Use OneSignalDeferred pattern (recommended by OneSignal for web)
      window.OneSignalDeferred = window.OneSignalDeferred || [];
      window.OneSignalDeferred.push(async function(OneSignal) {
        try {
          console.log('OneSignal SDK loaded, starting init...');

          await OneSignal.init({
            appId: ONESIGNAL_APP_ID,
            allowLocalhostAsSecureOrigin: true,
            serviceWorkerParam: { scope: '/' },
            serviceWorkerPath: 'OneSignalSDKWorker.js',
          });

          console.log('✅ OneSignal initialized successfully!');
          console.log('window.OneSignal available:', !!window.OneSignal);
          setOneSignalInitialized(true);

        } catch (error) {
          console.error('❌ OneSignal initialization error:', error);
          console.error('Error details:', error);
        }
      });
    } else {
      console.warn('⚠️ OneSignal App ID not configured or invalid');
      console.warn('Expected format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
      console.warn('Current value:', ONESIGNAL_APP_ID);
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

          {/* 📱 BOTTOM NAVIGATION BAR - Makes app feel native! */}
          <BottomNavigation />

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
    </ErrorBoundary>
  );
}

export default App;
