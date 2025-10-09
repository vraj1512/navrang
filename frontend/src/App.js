import React from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "sonner";
import { AuthProvider } from "./contexts/AuthContext";
import ProtectedRoute from "./auth/ProtectedRoute";
import Login from "./auth/Login";
import Dashboard from "./pages/Dashboard";
import SupplierMaster from "./pages/SupplierMaster";
import JewelleryEntry from "./pages/JewelleryEntry";
import LedgerView from "./pages/LedgerView";
import SettlementForm from "./pages/SettlementForm";
import PurgeModule from "./pages/PurgeModule";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const Dashboard = () => {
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-stone-50 to-neutral-100">
      {/* Elegant Header */}
      <div className="relative bg-gradient-to-r from-amber-900 via-yellow-800 to-orange-900 text-white shadow-2xl">
        <div className="absolute inset-0 bg-black/10"></div>
        <div className="relative container mx-auto px-6 py-16">
          <div className="flex items-center gap-4 mb-4">
            <div className="text-6xl">💎</div>
            <div>
              <h1 className="text-5xl font-bold mb-2 tracking-tight" style={{ fontFamily: "'Playfair Display', serif" }}>
                Navratna Jewellers
              </h1>
              <p className="text-amber-100 text-xl font-light">Business Management System</p>
            </div>
          </div>
        </div>
        <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-yellow-400 via-amber-300 to-orange-400"></div>
      </div>

      {/* Dashboard Content */}
      <div className="container mx-auto px-6 py-12">
        <div className="mb-10">
          <h2 className="text-4xl font-bold bg-gradient-to-r from-amber-800 to-orange-700 bg-clip-text text-transparent mb-3" 
              style={{ fontFamily: "'Playfair Display', serif" }}>
            Module 1: Supplier Management
          </h2>
          <p className="text-stone-600 text-lg">Manage your jewellery business with elegance and precision</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {modules.map((module, index) => (
            <div
              key={index}
              onClick={() => navigate(module.path)}
              className="group relative bg-white rounded-3xl p-8 shadow-xl hover:shadow-2xl transform hover:scale-105 transition-all duration-500 cursor-pointer border border-stone-200 hover:border-amber-300 overflow-hidden"
              data-testid={`module-card-${index}`}
            >
              {/* Gradient Background on Hover */}
              <div className={`absolute inset-0 bg-gradient-to-br ${module.gradient} opacity-0 group-hover:opacity-10 transition-opacity duration-500`}></div>
              
              <div className="relative z-10">
                <div className="text-6xl mb-6 transform group-hover:scale-110 transition-transform duration-300">
                  {module.icon}
                </div>
                <h3 className="text-2xl font-bold text-stone-800 mb-3 group-hover:text-amber-900 transition-colors" 
                    style={{ fontFamily: "'Playfair Display', serif" }}>
                  {module.title}
                </h3>
                <p className="text-stone-600 text-base group-hover:text-stone-700">
                  {module.description}
                </p>
                
                {/* Arrow Indicator */}
                <div className="mt-6 flex items-center text-amber-600 font-semibold opacity-0 group-hover:opacity-100 transform translate-x-0 group-hover:translate-x-2 transition-all duration-300">
                  <span>Open</span>
                  <svg className="w-5 h-5 ml-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Info Card */}
        <div className="mt-16 bg-gradient-to-br from-white to-amber-50 rounded-3xl shadow-2xl p-10 border border-amber-200">
          <div className="flex items-start gap-6">
            <div className="text-5xl">✨</div>
            <div>
              <h3 className="text-3xl font-bold text-stone-800 mb-4" style={{ fontFamily: "'Playfair Display', serif" }}>
                Welcome to Your Business Hub
              </h3>
              <div className="space-y-3 text-stone-700 text-lg">
                <p className="flex items-center gap-3">
                  <span className="text-2xl">📋</span>
                  <span>Start by adding suppliers in <strong>Supplier Master</strong></span>
                </p>
                <p className="flex items-center gap-3">
                  <span className="text-2xl">💎</span>
                  <span>Log jewellery entries as you receive them</span>
                </p>
                <p className="flex items-center gap-3">
                  <span className="text-2xl">💰</span>
                  <span>Track settlements with three payment modes</span>
                </p>
                <p className="flex items-center gap-3">
                  <span className="text-2xl">📊</span>
                  <span>View complete ledger and monitor balances</span>
                </p>
                <p className="flex items-center gap-3">
                  <span className="text-2xl">🗄️</span>
                  <span>Purge settled accounts to keep data clean</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

function App() {
  return (
    <div className="App">
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/suppliers" element={<SupplierMaster />} />
          <Route path="/jewellery-entry" element={<JewelleryEntry />} />
          <Route path="/ledger" element={<LedgerView />} />
          <Route path="/settlement" element={<SettlementForm />} />
          <Route path="/purge" element={<PurgeModule />} />
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;
