import React, { useEffect, useState, Suspense, lazy } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ModalProvider } from "./contexts/ModalContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import ErrorBoundary from "./components/ErrorBoundary";
import BiometricSetupModal from "./components/BiometricSetupModal";
import PageLoader from "./components/PageLoader";

// Lazy Load Pages
const Login = lazy(() => import("./auth/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const DashboardV2 = lazy(() => import("./pages/DashboardV2"));
const Module1Dashboard = lazy(() => import("./pages/Module1Dashboard"));
const SupplierMaster = lazy(() => import("./pages/SupplierMaster"));
const JewelleryEntry = lazy(() => import("./pages/JewelleryEntry"));
const LedgerView = lazy(() => import("./pages/LedgerView"));
const MasterLedgerAnalytics = lazy(() => import("./pages/MasterLedgerAnalytics"));
const SettlementForm = lazy(() => import("./pages/SettlementForm"));
const SupplierReturnForm = lazy(() => import("./pages/SupplierReturnForm"));
const PurgeModule = lazy(() => import("./pages/PurgeModule"));
const UserManagement = lazy(() => import("./pages/UserManagement"));
const CustomerInstallments = lazy(() => import("./pages/CustomerInstallments"));
const CustomerInstallmentsV2 = lazy(() => import("./pages/CustomerInstallments/CustomerInstallmentsPage"));
const JewelleryCard = lazy(() => import("./pages/JewelleryCard"));
const NotificationCenter = lazy(() => import("./pages/NotificationCenter"));
const DataManagement = lazy(() => import("./pages/DataManagement"));
const R2ImageManager = lazy(() => import("./pages/R2ImageManager"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));

// 📦 Order Manager
const OrderHub = lazy(() => import("./pages/orders/OrderHub"));
const OrderDashboard = lazy(() => import("./pages/orders/OrderDashboard"));
const OrderList = lazy(() => import("./pages/orders/OrderList"));
const OrderDetail = lazy(() => import("./pages/orders/OrderDetail"));
const OrderForm = lazy(() => import("./pages/orders/OrderForm"));
const VoiceOrderEntry = lazy(() => import("./pages/orders/VoiceOrderEntry"));
const ScanOrderEntry = lazy(() => import("./pages/orders/ScanOrderEntry"));
const OrderTemplates = lazy(() => import("./pages/orders/OrderTemplates"));
const OrderTemplateForm = lazy(() => import("./pages/orders/OrderTemplateForm"));

// 🔍 Customer Portal
const TrackOrder = lazy(() => import("./pages/TrackOrder"));

// 💳 Customer Finance
const CustomerDebits = lazy(() => import("./pages/CustomerDebits"));
const PaymentReminders = lazy(() => import("./pages/PaymentReminders"));

// ✅ Approvals & Workflow
const ApprovalsPage = lazy(() => import("./pages/ApprovalsPage"));

// 🏦 Inventory
const GoldInventory = lazy(() => import("./pages/GoldInventory"));

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const ONESIGNAL_APP_ID = process.env.REACT_APP_ONESIGNAL_APP_ID;

function App() {
  const [oneSignalInitialized, setOneSignalInitialized] = useState(false);
  const [showBiometricModal, setShowBiometricModal] = useState(false);

  useEffect(() => {
    const handleBiometricPrompt = (event) => {
      console.log('🔐 App.js: Received biometric-prompt-needed event', event.detail);
      setShowBiometricModal(event.detail.show);
    };
    
    window.addEventListener('biometric-prompt-needed', handleBiometricPrompt);
    return () => window.removeEventListener('biometric-prompt-needed', handleBiometricPrompt);
  }, []);

  useEffect(() => {
    if (ONESIGNAL_APP_ID && ONESIGNAL_APP_ID !== 'your-onesignal-app-id-here') {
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
        } catch (error) {
          console.warn('⚠️ OneSignal web initialization skipped');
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
              <Suspense fallback={<PageLoader />}>
                <Routes>
                  {/* Public Routes */}
                  <Route path="/login" element={<Login />} />
                  <Route path="/track-order" element={<TrackOrder />} />

                  {/* Protected Routes */}
                  <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                  <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
                  <Route path="/dashboard-v2" element={<ProtectedRoute><DashboardV2 /></ProtectedRoute>} />

                  <Route path="/suppliers" element={<ProtectedRoute><Module1Dashboard /></ProtectedRoute>} />
                  <Route path="/supplier-master" element={<ProtectedRoute><SupplierMaster /></ProtectedRoute>} />
                  <Route path="/jewellery-entry" element={<ProtectedRoute requiredModules={['jewellery']}><JewelleryEntry /></ProtectedRoute>} />
                  <Route path="/ledger" element={<ProtectedRoute requiredModules={['ledger']}><LedgerView /></ProtectedRoute>} />
                  <Route path="/master-ledger-analytics" element={<ProtectedRoute><MasterLedgerAnalytics /></ProtectedRoute>} />
                  <Route path="/settlement" element={<ProtectedRoute requiredModules={['settlements']}><SettlementForm /></ProtectedRoute>} />
                  <Route path="/supplier-returns" element={<ProtectedRoute requiredRoles={['admin', 'staff']}><SupplierReturnForm /></ProtectedRoute>} />
                  <Route path="/purge" element={<ProtectedRoute requiredRoles={['admin']}><PurgeModule /></ProtectedRoute>} />

                  <Route path="/users" element={<ProtectedRoute requiredRoles={['admin']}><UserManagement /></ProtectedRoute>} />

                  <Route path="/customer-installments" element={<ProtectedRoute requiredModules={['installments']}><CustomerInstallments /></ProtectedRoute>} />
                  <Route path="/customer-installments-v2" element={<ProtectedRoute requiredModules={['installments']}><CustomerInstallmentsV2 /></ProtectedRoute>} />

                  <Route path="/jewellery-card" element={<ProtectedRoute requiredRoles={['admin', 'staff']}><JewelleryCard /></ProtectedRoute>} />
                  <Route path="/notifications" element={<ProtectedRoute requiredRoles={['admin']}><NotificationCenter /></ProtectedRoute>} />
                  <Route path="/data-management" element={<ProtectedRoute requiredRoles={['admin']}><DataManagement /></ProtectedRoute>} />
                  <Route path="/r2-images" element={<ProtectedRoute requiredRoles={['admin']}><R2ImageManager /></ProtectedRoute>} />
                  <Route path="/reports" element={<ProtectedRoute requiredModules={['reports']}><ReportsPage /></ProtectedRoute>} />

                  {/* Order Routes */}
                  <Route path="/orders/hub" element={<ProtectedRoute requiredModules={['orders']}><OrderHub /></ProtectedRoute>} />
                  <Route path="/orders/dashboard" element={<ProtectedRoute requiredModules={['orders']}><OrderDashboard /></ProtectedRoute>} />
                  <Route path="/orders" element={<ProtectedRoute requiredModules={['orders']}><OrderList /></ProtectedRoute>} />
                  <Route path="/orders/:id" element={<ProtectedRoute requiredModules={['orders']}><OrderDetail /></ProtectedRoute>} />
                  <Route path="/orders/new" element={<ProtectedRoute requiredModules={['orders']}><OrderForm /></ProtectedRoute>} />
                  <Route path="/orders/:id/edit" element={<ProtectedRoute requiredModules={['orders']}><OrderForm /></ProtectedRoute>} />
                  <Route path="/orders/voice" element={<ProtectedRoute requiredModules={['orders']}><VoiceOrderEntry /></ProtectedRoute>} />
                  <Route path="/orders/scan" element={<ProtectedRoute requiredModules={['orders']}><ScanOrderEntry /></ProtectedRoute>} />
                  <Route path="/orders/templates" element={<ProtectedRoute requiredModules={['orders']}><OrderTemplates /></ProtectedRoute>} />
                  <Route path="/orders/templates/create" element={<ProtectedRoute requiredModules={['orders']}><OrderTemplateForm /></ProtectedRoute>} />
                  <Route path="/orders/templates/edit/:id" element={<ProtectedRoute requiredModules={['orders']}><OrderTemplateForm /></ProtectedRoute>} />

                  <Route path="/customer-debits" element={<ProtectedRoute requiredModules={['customers']}><CustomerDebits /></ProtectedRoute>} />
                  <Route path="/payment-reminders" element={<ProtectedRoute requiredRoles={['admin', 'staff']}><PaymentReminders /></ProtectedRoute>} />
                  <Route path="/approvals" element={<ProtectedRoute requiredRoles={['admin']}><ApprovalsPage /></ProtectedRoute>} />
                  <Route path="/inventory" element={<ProtectedRoute requiredModules={['inventory']}><GoldInventory /></ProtectedRoute>} />

                  <Route path="*" element={<Navigate to="/dashboard" replace />} />
                </Routes>
              </Suspense>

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

            <BiometricSetupModal
              isOpen={showBiometricModal}
              onClose={() => setShowBiometricModal(false)}
              onSuccess={() => {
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
