import React, { useEffect, useState, Suspense, lazy } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { MotionConfig } from "framer-motion";
import { Toaster } from "sonner";
import UpdateGate from "./components/UpdateGate";
import NotificationCards from "./components/NotificationCards";
import NotificationsRuntime from "./components/NotificationsRuntime";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ModalProvider } from "./components/ModalManager";
import { PanicProvider } from "./contexts/PanicContext";
import { SecondFirmProvider } from "./contexts/SecondFirmContext";
// PanicBanner removed — Ghost Mode v2: zero visual indicators
import ProtectedRoute from "./auth/ProtectedRoute";
import AppLayout from "./components/AppLayout";
import ErrorBoundary from "./components/ErrorBoundary";
import BiometricSetupModal from "./components/BiometricSetupModal";
import PageLoader from "./components/PageLoader";
import ScrollToTop from "./components/ScrollToTop";
import InstallAppPrompt from "./components/InstallAppPrompt";
import RouteTransition from "./components/RouteTransition";
import { roleHomePath } from "./utils/roleHome";
import { isPublicSiteHost, TRADE_PORTAL_ORIGIN } from "./utils/serviceWorkerPolicy";

// Lazy Load Pages
const Login = lazy(() => import("./auth/Login"));
const PanicLock = lazy(() => import("./pages/PanicLock"));
const POS = lazy(() => import("./pages/POS"));
const POSNew = lazy(() => import("./pages/POSNew"));
const GSTQueue = lazy(() => import("./pages/GSTQueue"));
const Customer360 = lazy(() => import("./pages/Customer360"));
const AdvanceMoney = lazy(() => import("./pages/AdvanceMoney"));
const GoldPurchase = lazy(() => import("./pages/GoldPurchase"));
const Trash = lazy(() => import("./pages/Trash"));
const ChallanList = lazy(() => import("./pages/ChallanList"));
const ChallanForm = lazy(() => import("./pages/ChallanForm"));
const ChallanDetail = lazy(() => import("./pages/ChallanDetail"));
const BringBackChallanList = lazy(() => import("./pages/BringBackChallanList"));
const BringBackChallanForm = lazy(() => import("./pages/BringBackChallanForm"));
const BringBackChallanDetail = lazy(() => import("./pages/BringBackChallanDetail"));
const InvoiceList = lazy(() => import("./pages/InvoiceListV2"));
const Updates = lazy(() => import("./pages/Updates"));
const WhatsAppMeta = lazy(() => import("./pages/WhatsAppMeta"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CommandCenter = lazy(() => import("./pages/CommandCenter"));
const TradePortal = lazy(() => import("./pages/TradePortal"));
const TheCounter = lazy(() => import("./pages/TheCounter"));
const StaffDashboard = lazy(() => import("./pages/StaffDashboard"));
const KarigarDashboard = lazy(() => import("./pages/KarigarDashboard"));

// 🏠 2026 Futuristic AI Hub Dashboards
// HomeDashboard removed — was an orphaned route at /home, not linked from anywhere
const OrderHubDashboard = lazy(() => import("./pages/hubs/OrderHubDashboard"));
const OperationsHubDashboard = lazy(() => import("./pages/hubs/OperationsHubDashboard"));
// FinanceHubDashboard removed — empty scaffolding; data lived in Customer 360 / Reports
const AnalyticsHubDashboard = lazy(() => import("./pages/hubs/AnalyticsHubDashboard"));
// AdminHub + SystemHub merged into the unified AdminControlPanel below
const AdminControlPanel = lazy(() => import("./pages/AdminControlPanel"));
const StockSystemSettings = lazy(() => import("./pages/StockSystemSettings"));

const Module1Dashboard = lazy(() => import("./pages/Module1Dashboard"));
const SupplierMaster = lazy(() => import("./pages/SupplierMaster"));
const JewelleryEntry = lazy(() => import("./pages/JewelleryEntry"));
const LedgerView = lazy(() => import("./pages/LedgerView"));
const LedgerViewV2 = lazy(() => import("./pages/LedgerViewV2"));
const ApprovalsPage = lazy(() => import("./pages/ApprovalsPage"));
const MasterLedgerAnalytics = lazy(() => import("./pages/MasterLedgerAnalytics"));
const SettlementForm = lazy(() => import("./pages/SettlementForm"));
const SupplierReturnForm = lazy(() => import("./pages/SupplierReturnForm"));
const PurgeModule = lazy(() => import("./pages/PurgeModule"));
const SupplierPurge = lazy(() => import("./pages/SupplierPurge"));
const SupplierCardCapture = lazy(() => import("./pages/SupplierCardCapture"));
const SupplierGallery = lazy(() => import("./pages/SupplierGallery"));
const UserManagement = lazy(() => import("./pages/UserManagement"));
const CustomerInstallments = lazy(() => import("./pages/CustomerInstallments"));
const JewelleryCard = lazy(() => import("./pages/JewelleryCard"));
const NotificationCenter = lazy(() => import("./pages/NotificationCenter"));
const DataManagement = lazy(() => import("./pages/DataManagement"));
const SystemOps = lazy(() => import("./pages/SystemOps"));
const R2ImageManager = lazy(() => import("./pages/R2ImageManager"));
const StockGallery = lazy(() => import("./pages/StockGallery"));
const PublicStockGallery = lazy(() => import("./pages/PublicStockGallery"));
const PublicCashfreePayment = lazy(() => import("./pages/PublicCashfreePayment"));
const StockGalleryManager = lazy(() => import("./pages/StockGalleryManager"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));

// 📦 Order Manager - WORLD-CLASS MULTI-MODAL ORDER SYSTEM
const OrderHub = lazy(() => import("./pages/orders/OrderHub"));  // NEW: Hub showing all 15 phases
const OrderDashboard = lazy(() => import("./pages/orders/OrderDashboard"));
const OrderList = lazy(() => import("./pages/orders/OrderList"));
const OrderDetail = lazy(() => import("./pages/orders/OrderDetail"));
const OrderForm = lazy(() => import("./pages/orders/OrderForm"));
const VoiceOrderEntry = lazy(() => import("./pages/orders/VoiceOrderEntry"));
const ScanOrderEntry = lazy(() => import("./pages/orders/ScanOrderEntry"));
const OrderTemplates = lazy(() => import("./pages/orders/OrderTemplates"));  // Phase 16
const OrderTemplateForm = lazy(() => import("./pages/orders/OrderTemplateForm"));  // Phase 16
const OrderKarigarView = lazy(() => import("./pages/orders/KarigarDashboard"));  // Karigar work view
const OrderReports = lazy(() => import("./pages/orders/OrderReports"));  // Order reports & analytics

// 🔍 Customer Portal - Phase 18
const TrackOrder = lazy(() => import("./pages/TrackOrder"));

// 💳 Customer Finance
const CustomerDebits = lazy(() => import("./pages/CustomerDebits"));



// 🏦 Inventory
const GoldInventory = lazy(() => import("./pages/GoldInventory"));
const StockList = lazy(() => import("./pages/StockList"));
const StockTallyPage = lazy(() => import("./pages/StockTallyPage"));
const StockEntry = lazy(() => import("./pages/StockEntry"));
const StockReport = lazy(() => import("./pages/StockReport"));
const StockImport = lazy(() => import("./pages/StockImport"));
const StockImportCatalog = lazy(() => import("./pages/StockImportCatalog"));
const StockPhotoCapture = lazy(() => import("./pages/StockPhotoCapture"));
const StockBatchDetail = lazy(() => import("./features/stock/StockBatchDetail"));
const HUIDManager = lazy(() => import("./pages/HUIDManager"));
const IE1Melting = lazy(() => import("./pages/IE1Melting"));
const HallmarkDispatch = lazy(() => import("./pages/HallmarkDispatch"));

// 🔧 Admin Tools - NEW MODULES
const CustomersPage = lazy(() => import("./pages/CustomersPage"));
const CustomerDirectoryPage = lazy(() => import("./features/customers2/CustomerDirectoryPage"));
const FamiliesPage = lazy(() => import("./pages/FamiliesPage"));
const HouseholdPage = lazy(() => import("./features/customers2/HouseholdPage"));
const AddressQueuePage = lazy(() => import("./pages/AddressQueuePage"));
const CustomerSegmentsPage = lazy(() => import("./pages/CustomerSegmentsPage"));
const GoldRatesPage = lazy(() => import('./pages/GoldRatesPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const BusinessInsights = lazy(() => import('./pages/BusinessInsights'));
const ExportCenterPage = lazy(() => import("./pages/ExportCenterPage"));
const ApiCredits = lazy(() => import("./pages/ApiCredits"));
const AngelOneMonitor = lazy(() => import("./pages/AngelOneMonitor"));
const AISafetyPage = lazy(() => import("./pages/AISafetyPage"));

// 💰 Cash Flow Module
const CashFlow = lazy(() => import("./pages/CashFlow"));

const StaffInvoiceReport = lazy(() => import("./pages/StaffInvoiceReport"));

// 🚚 Parcel Delivery Module
const ParcelDelivery = lazy(() => import("./pages/ParcelDelivery"));

// AIAssistantWidget hidden — will be integrated in future
// import AIAssistantWidget from "./components/AIAssistantWidget";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

// Redirects "/" based on role: admin → Command Center, staff → StaffDashboard, karigar → KarigarDashboard
function HomeRedirect() {
  const { user } = useAuth();
  if (!user) return null;
  return <Navigate to={roleHomePath(user)} replace />;
}

// /dashboard is the owner's business dashboard. Staff and karigars used to
// render it for a frame and then bounce through a redirect, which is why a
// "Dashboard" tap felt dead. Send them straight to their own screen.
function BusinessDashboardRoute() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role !== 'admin') return <Navigate to={roleHomePath(user)} replace />;
  return <Dashboard />;
}

// The family trade portal lives on trade.zexus.co (nj.zexus.co stays a
// working alias). On the public jewellery site, /trade hard-redirects to
// the trade domain before any auth or portal code runs.
function TradePortalGate() {
  if (isPublicSiteHost(window.location.hostname)) {
    window.location.replace(`${TRADE_PORTAL_ORIGIN}/trade`);
    return null;
  }
  return (
    <ProtectedRoute requiredRoles={['admin']}>
      <TradePortal />
    </ProtectedRoute>
  );
}

function App() {
  const [showBiometricModal, setShowBiometricModal] = useState(false);

  // Theme boot: apply the saved theme on EVERY route (previously only
  // Dashboard.js applied it, so the Counter and other pages opened light even
  // when the user had chosen dark). Also keeps the browser/PWA chrome color in
  // step with the app theme, and follows theme toggles from any page.
  useEffect(() => {
    const apply = () => {
      let dark = false;
      try { dark = localStorage.getItem('darkMode') === 'true'; } catch {}
      document.documentElement.classList.toggle('dark', dark);
      const meta = document.querySelector('meta[name="theme-color"]:not([media])');
      if (meta) meta.setAttribute('content', dark ? '#181310' : '#5C0E1B');
    };
    apply();
    window.addEventListener('navrang:theme-changed', apply);
    window.addEventListener('storage', apply);
    return () => {
      window.removeEventListener('navrang:theme-changed', apply);
      window.removeEventListener('storage', apply);
    };
  }, []);

  // Listen for biometric prompt needed event
  useEffect(() => {
    const handleBiometricPrompt = (event) => {
      setShowBiometricModal(event.detail.show);
    };

    window.addEventListener('biometric-prompt-needed', handleBiometricPrompt);
    return () => window.removeEventListener('biometric-prompt-needed', handleBiometricPrompt);
  }, []);

  return (
    <ErrorBoundary>
      {/* reducedMotion=user: framer animates inline styles, which the
          prefers-reduced-motion CSS guard cannot override. */}
      <MotionConfig reducedMotion="user">
      <div className="App">
        <PanicProvider>
          <SecondFirmProvider>
            <ModalProvider>
              <AuthProvider>
                <BrowserRouter>
                  <ScrollToTop />
                  <InstallAppPrompt />
                  <Suspense fallback={<PageLoader />}>
                    <RouteTransition>
                    <Routes>
                      {/* Public Routes */}
                      <Route path="/login" element={<Login />} />
                      <Route path="/track-order" element={<TrackOrder />} />  {/* Phase 18: Customer Portal */}
                      <Route path="/stock-gallery/s/:token" element={<PublicStockGallery />} />
                      <Route path="/pay/:token" element={<PublicCashfreePayment />} />
                      <Route path="/v" element={<PanicLock />} />

                      {/* Main Dashboard - "/" sends admin → Command Center, staff → StaffDashboard, karigar → KarigarDashboard */}
                      <Route
                        path="/"
                        element={
                          <ProtectedRoute>
                            <HomeRedirect />
                          </ProtectedRoute>
                        }
                      />

                      {/* Navrang Trade — standalone full-screen family trading portal (admin only, trade.zexus.co) */}
                      <Route
                        path="/trade"
                        element={<TradePortalGate />}
                      />

                      {/* Command Center — full-screen admin dashboard */}
                      <Route
                        path="/command-center"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <TheCounter />
                          </ProtectedRoute>
                        }
                      />

                      {/* Old Command Center — kept as instant rollback (admin only) */}
                      <Route
                        path="/command-center-old"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <CommandCenter />
                          </ProtectedRoute>
                        }
                      />

                      {/* Dashboard alternate route */}
                      <Route
                        path="/dashboard"
                        element={
                          <ProtectedRoute>
                            <BusinessDashboardRoute />
                          </ProtectedRoute>
                        }
                      />

                      {/* Staff Dashboard - Role-based for staff users */}
                      <Route
                        path="/staff-dashboard"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']}>
                            <StaffDashboard />
                          </ProtectedRoute>
                        }
                      />

                      {/* Karigar Dashboard - Role-based for karigar users */}
                      <Route
                        path="/karigar-dashboard"
                        element={
                          <ProtectedRoute requiredRoles={['karigar']}>
                            <AppLayout><KarigarDashboard /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* ═══════════════════════════════════════════════════════════════
                🏠 2026 FUTURISTIC AI HUB DASHBOARDS
                ═══════════════════════════════════════════════════════════════ */}

                      {/* /home removed — orphaned route, not linked from anywhere */}

                      {/* Order Hub Dashboard */}
                      <Route
                        path="/orders/hub-dashboard"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <OrderHubDashboard />
                          </ProtectedRoute>
                        }
                      />

                      {/* Operations Hub Dashboard */}
                      <Route
                        path="/operations/hub-dashboard"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <OperationsHubDashboard />
                          </ProtectedRoute>
                        }
                      />

                      {/* Analytics Hub Dashboard */}
                      <Route
                        path="/analytics/hub-dashboard"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AppLayout><AnalyticsHubDashboard /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Admin Control Panel — unified admin tools (was AdminHub + SystemHub + ad-hoc admin links) */}
                      <Route
                        path="/admin"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AdminControlPanel />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock-system-settings"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <StockSystemSettings />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/api-credits"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <ApiCredits />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/angel-one"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AngelOneMonitor />
                          </ProtectedRoute>
                        }
                      />

                      {/* Legacy hub redirects — keep old bookmarks working */}
                      <Route path="/finance/hub-dashboard" element={<Navigate to="/customer-installments" replace />} />
                      <Route path="/admin/hub-dashboard" element={<Navigate to="/admin" replace />} />
                      <Route path="/system/hub-dashboard" element={<Navigate to="/admin" replace />} />

                      {/* Module 1 Routes - All authenticated users */}
                      <Route
                        path="/suppliers"
                        element={
                          <ProtectedRoute>
                            <AppLayout><Module1Dashboard /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/supplier-master"
                        element={
                          <ProtectedRoute requiredModules={['suppliers']}>
                            <AppLayout><SupplierMaster /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/supplier-card-capture"
                        element={
                          <ProtectedRoute requiredModules={['suppliers']}>
                            <SupplierCardCapture />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/jewellery-entry"
                        element={
                          <ProtectedRoute requiredModules={['jewellery']}>
                            <AppLayout><JewelleryEntry /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/ledger"
                        element={
                          <ProtectedRoute requiredModules={['ledger']}>
                            <LedgerViewV2 />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/approvals"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['approvals_manage']}>
                            <ApprovalsPage />
                          </ProtectedRoute>
                        }
                      />
                      {/* Rollback: the pre-2.0 ledger, untouched. */}
                      <Route
                        path="/ledger-v1"
                        element={
                          <ProtectedRoute requiredModules={['ledger']}>
                            <AppLayout><LedgerView /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/master-ledger-analytics"
                        element={
                          <ProtectedRoute requiredModules={['ledger']}>
                            <AppLayout><MasterLedgerAnalytics /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/settlement"
                        element={
                          <ProtectedRoute requiredModules={['settlements']}>
                            <AppLayout><SettlementForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/supplier-returns"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['settlements']}>
                            <AppLayout><SupplierReturnForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/purge"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AppLayout><PurgeModule /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/supplier-purge"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <SupplierPurge />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/supplier-gallery"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <SupplierGallery />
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
                            <AppLayout><CustomerInstallments /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Jewellery Card - Admin & Staff */}
                      <Route
                        path="/jewellery-card"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']}>
                            <AppLayout><JewelleryCard /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Notification Center - Admin Only */}
                      <Route
                        path="/notifications"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['approvals_manage']}>
                            <NotificationCenter />
                          </ProtectedRoute>
                        }
                      />

                      {/* Data Management - Admin Only (⚠️ DANGER ZONE) */}
                      <Route
                        path="/data-management"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AppLayout><DataManagement /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* System Ops Portal - Admin Only: real server/backup telemetry */}
                      <Route
                        path="/system-ops"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <SystemOps />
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

                      {/* Staff Invoice Report - Admin Only */}
                      <Route
                        path="/staff-report"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <StaffInvoiceReport />
                          </ProtectedRoute>
                        }
                      />

                      {/* 📦 ORDER MANAGER - WORLD-CLASS MULTI-MODAL ORDER SYSTEM */}

                      {/* Order Hub - ALL 15 PHASES VISIBLE */}
                      <Route
                        path="/orders/hub"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderHub /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Order Dashboard - Main Hub */}
                      <Route
                        path="/orders/dashboard"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderDashboard /></AppLayout>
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
                            <AppLayout><OrderDetail /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Manual Order Entry */}
                      <Route
                        path="/orders/new"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Edit Order */}
                      <Route
                        path="/orders/:id/edit"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* 🎤 Voice Order Entry - AI-Powered */}
                      <Route
                        path="/orders/voice"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><VoiceOrderEntry /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* 📷 Scan Order Entry - OCR-Powered */}
                      <Route
                        path="/orders/scan"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><ScanOrderEntry /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* 📋 Order Templates - Phase 16 */}
                      <Route
                        path="/orders/templates"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderTemplates /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Create Template */}
                      <Route
                        path="/orders/templates/create"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderTemplateForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Edit Template */}
                      <Route
                        path="/orders/templates/edit/:id"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderTemplateForm /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Karigar Work View */}
                      <Route
                        path="/orders/karigar"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <OrderKarigarView />
                          </ProtectedRoute>
                        }
                      />

                      {/* Order Reports & Analytics */}
                      <Route
                        path="/orders/reports"
                        element={
                          <ProtectedRoute requiredModules={['orders']}>
                            <AppLayout><OrderReports /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Customer Debits */}
                      <Route
                        path="/customer-debits"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <AppLayout><CustomerDebits /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Payment Reminders */}
                      <Route
                        path="/whatsapp"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <WhatsAppMeta />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/payment-reminders"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['installments', 'customers']}>
                            {/* Reminders merged into the unified Dues hub */}
                            <Navigate to="/customer-debits" replace />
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

                      {/* Admin Stock Weight Report */}
                      <Route
                        path="/stock/report"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AppLayout><StockReport /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Stock Items (individual tagged stock) */}
                      <Route
                        path="/stock"
                        element={
                          <ProtectedRoute requiredModules={['inventory_read']}>
                            <StockList />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/gallery"
                        element={
                          <ProtectedRoute requiredModules={['inventory_read']}>
                            <StockGallery />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/gallery/shares"
                        element={
                          <ProtectedRoute requiredModules={['inventory_read']}>
                            <StockGalleryManager />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/new"
                        element={
                          <ProtectedRoute requiredModules={['inventory_write']}>
                            <StockEntry />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/import"
                        element={
                          <ProtectedRoute requiredModules={['stock_import']}>
                            <StockImport />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/import/catalog"
                        element={
                          <ProtectedRoute requiredModules={['stock_import']}>
                            <StockImportCatalog />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/photos"
                        element={
                          <ProtectedRoute requiredModules={['inventory_write']}>
                            <StockPhotoCapture />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/tally"
                        element={
                          <ProtectedRoute requiredModules={['inventory_read']}>
                            <StockTallyPage />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/tally/:tallyId"
                        element={
                          <ProtectedRoute requiredModules={['inventory_read']}>
                            <StockTallyPage />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/hallmark-dispatches"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['inventory_write']}>
                            <HallmarkDispatch />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/hallmark-dispatches/:dispatchId"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['inventory_write']}>
                            <HallmarkDispatch />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/:tagNumber/edit"
                        element={
                          <ProtectedRoute requiredModules={['inventory_write']}>
                            <StockEntry />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/stock/batches/:batchId"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['inventory_read']}>
                            <StockBatchDetail />
                          </ProtectedRoute>
                        }
                      />

                      {/* HUID Manager */}
                      <Route
                        path="/huid-manager"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['huid']}>
                            <HUIDManager />
                          </ProtectedRoute>
                        }
                      />

                      {/* IE1 melting — owner only, IE1 firm view only */}
                      <Route
                        path="/ie1/melting"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <IE1Melting />
                          </ProtectedRoute>
                        }
                      />

                      {/* 💰 CASH FLOW MODULE */}
                      <Route
                        path="/cash-flow"
                        element={
                          <ProtectedRoute requiredModules={['cash_flow']}>
                            <AppLayout><CashFlow /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* 🚚 PARCEL DELIVERY - Admin & Staff */}
                      <Route
                        path="/parcel-delivery"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']}>
                            <AppLayout><ParcelDelivery /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* 🔧 ADMIN TOOLS - NEW MODULES */}

                      {/* Customer Management */}
                      <Route
                        path="/customers"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <CustomerDirectoryPage />
                          </ProtectedRoute>
                        }
                      />

                      {/* Previous directory: one release rollback path */}
                      <Route
                        path="/customers/address-queue"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <AddressQueuePage />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/customers/classic"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <CustomersPage />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/customer-segments"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <CustomerSegmentsPage />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/customer-families"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <FamiliesPage />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/households/:familyId"
                        element={
                          <ProtectedRoute requiredModules={['customers']}>
                            <HouseholdPage />
                          </ProtectedRoute>
                        }
                      />

                      {/* Gold Rate Management */}
                      <Route
                        path="/gold-rates"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <GoldRatesPage />
                          </ProtectedRoute>
                        }
                      />

                      <Route
                        path="/ai-safety"
                        element={
                          <ProtectedRoute requiredModules={['audit_logs_view']}>
                            <AISafetyPage />
                          </ProtectedRoute>
                        }
                      />

                      {/* Export Center */}
                      <Route
                        path="/export-center"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <AppLayout><ExportCenterPage /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Billing & POS */}
                      <Route
                        path="/pos"
                        element={
                          <ProtectedRoute requiredModules={['billing.create']}>
                            <POSNew />
                          </ProtectedRoute>
                        }
                      />

                      {/* Old POS — instant rollback */}
                      <Route
                        path="/pos-old"
                        element={
                          <ProtectedRoute requiredModules={['billing.create']}>
                            <POS />
                          </ProtectedRoute>
                        }
                      />

                      {/* Invoice List / History */}
                      <Route
                        path="/invoices"
                        element={
                          <ProtectedRoute requiredModules={['billing.view']}>
                            <InvoiceList />
                          </ProtectedRoute>
                        }
                      />

                      {/* GST Quotation Queue */}
                      <Route
                        path="/gst-queue"
                        element={
                          <ProtectedRoute requiredModules={['billing.manage_estimates']}>
                            <GSTQueue />
                          </ProtectedRoute>
                        }
                      />

                      {/* Customer 360° Profile */}
                      <Route
                        path="/customer/:customerId"
                        element={
                          <ProtectedRoute>
                            <Customer360 />
                          </ProtectedRoute>
                        }
                      />

                      {/* Advance Money */}
                      <Route
                        path="/advance-money"
                        element={
                          <ProtectedRoute requiredModules={['customer_finance']}>
                            <AdvanceMoney />
                          </ProtectedRoute>
                        }
                      />

                      {/* Gold Purchase / Period Reconciliation (Admin only) */}
                      <Route
                        path="/gold-purchase"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <GoldPurchase />
                          </ProtectedRoute>
                        }
                      />

                      {/* 📦 Digital Delivery Challan (CGST Rule 55) */}
                      <Route
                        path="/challan"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <ChallanList />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/challan/new"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <ChallanForm />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/challan/:challanId"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <ChallanDetail />
                          </ProtectedRoute>
                        }
                      />

                      {/* 📦 Bring Back Challan (Supplier to Navrang) */}
                      <Route
                        path="/bring-back-challan"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <AppLayout><BringBackChallanList /></AppLayout>
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/bring-back-challan/new"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <BringBackChallanForm />
                          </ProtectedRoute>
                        }
                      />
                      <Route
                        path="/bring-back-challan/:challanId"
                        element={
                          <ProtectedRoute requiredRoles={['admin', 'staff']} requiredModules={['billing']}>
                            <BringBackChallanDetail />
                          </ProtectedRoute>
                        }
                      />

                      {/* Trash / Recycle Bin */}
                      <Route
                        path="/trash"
                        element={
                          <ProtectedRoute requiredRoles={['admin']}>
                            <Trash />
                          </ProtectedRoute>
                        }
                      />

                      {/* Updates / Changelog */}
                      <Route
                        path="/updates"
                        element={
                          <ProtectedRoute>
                            <AppLayout><Updates /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Settings */}
                      <Route
                        path="/settings"
                        element={
                          <ProtectedRoute>
                            <SettingsPage />
                          </ProtectedRoute>
                        }
                      />

                      {/* Business Insights: health, ageing, duplicates, audit, search */}
                      <Route
                        path="/insights"
                        element={
                          <ProtectedRoute>
                            <AppLayout><BusinessInsights /></AppLayout>
                          </ProtectedRoute>
                        }
                      />

                      {/* Default redirect */}
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                    </RouteTransition>
                  </Suspense>

                  {/* Toast notifications */}
                  <Toaster
                    position="top-right"
                    richColors
                    closeButton
                    expand={false}
                    style={{
                      top: 'max(1rem, calc(env(safe-area-inset-top) + 0.5rem))',
                      right: 'max(1rem, env(safe-area-inset-right))',
                      zIndex: 130,
                    }}
                    toastOptions={{
                      duration: 3000,
                      style: {
                        marginTop: 'env(safe-area-inset-top)',
                        maxWidth: '400px',
                        width: '100%',
                      },
                      classNames: {
                        toast: 'bg-white dark:bg-stone-800 border-l-4 border-[hsl(var(--success)/0.3)] dark:border-[hsl(var(--success)/0.3)] shadow-lg',
                        title: 'text-stone-900 dark:text-stone-100 font-semibold text-sm',
                        description: 'text-stone-700 dark:text-stone-300 text-xs',
                        success: 'border-l-emerald-500 dark:border-l-emerald-600',
                        error: 'border-l-red-500 dark:border-l-red-600',
                        warning: 'border-l-[#B58A3A] dark:border-l-[#9C7530]',
                        // Info stays in the house palette: sonner richColors
                        // otherwise paints it default blue (off-brand).
                        info: '!bg-[#FBF8F1] !border-[#E7DCC6] !border-l-[#B58A3A] !text-[#1A1310] dark:!bg-[#241C18] dark:!border-[#3A2F26] dark:!border-l-[#C89B4B] dark:!text-[#F1EAE0] [&_[data-icon]]:!text-[#7A591D] dark:[&_[data-icon]]:!text-[#C89B4B]',
                        infoIcon: 'text-[#7A591D] dark:text-[#C89B4B]',
                      }
                    }}
                  />
                  <UpdateGate />
                  <NotificationCards />
                  <NotificationsRuntime />
                </BrowserRouter>

                {/* 🔐 Biometric Setup Modal - Mounted at app root */}
                <BiometricSetupModal
                  isOpen={showBiometricModal}
                  onClose={() => {
                    setShowBiometricModal(false);
                  }}
                  onSuccess={() => {
                    setShowBiometricModal(false);
                    localStorage.setItem('biometric_setup_prompted', 'true');
                  }}
                />

                {/* 🤖 AI Assistant Widget — hidden, will be integrated in future */}
                {/* <AIAssistantWidget /> */}
              </AuthProvider>
            </ModalProvider>
          </SecondFirmProvider>
        </PanicProvider>
      </div>
      </MotionConfig>
    </ErrorBoundary>
  );
}

export default App;
