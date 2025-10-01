import React from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Link, useNavigate } from "react-router-dom";
import axios from "axios";
import SupplierMaster from "./pages/SupplierMaster";
import JewelleryEntry from "./pages/JewelleryEntry";
import LedgerView from "./pages/LedgerView";
import SettlementForm from "./pages/SettlementForm";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
export const API = `${BACKEND_URL}/api`;

const Dashboard = () => {
  const navigate = useNavigate();

  const modules = [
    {
      title: "Supplier Master",
      description: "Add and manage suppliers",
      icon: "👥",
      path: "/suppliers",
      color: "from-amber-100 to-yellow-50"
    },
    {
      title: "Jewellery Entry",
      description: "Log received jewellery items",
      icon: "💎",
      path: "/jewellery-entry",
      color: "from-orange-100 to-amber-50"
    },
    {
      title: "Settlement",
      description: "Record payments to suppliers",
      icon: "💰",
      path: "/settlement",
      color: "from-yellow-100 to-orange-50"
    },
    {
      title: "Ledger View",
      description: "View all entries and balances",
      icon: "📊",
      path: "/ledger",
      color: "from-rose-100 to-orange-50"
    }
  ];

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 via-orange-50 to-yellow-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-amber-800 to-orange-900 text-white py-8 shadow-lg">
        <div className="container mx-auto px-4">
          <h1 className="text-4xl font-bold mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
            Navratna Jewellers
          </h1>
          <p className="text-amber-100 text-lg">Business Management System</p>
        </div>
      </div>

      {/* Dashboard Content */}
      <div className="container mx-auto px-4 py-12">
        <h2 className="text-3xl font-bold text-amber-900 mb-8" style={{ fontFamily: "'Playfair Display', serif" }}>
          Module 1: Supplier Management
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {modules.map((module, index) => (
            <div
              key={index}
              onClick={() => navigate(module.path)}
              className={`bg-gradient-to-br ${module.color} rounded-2xl p-6 shadow-lg hover:shadow-2xl transform hover:scale-105 transition-all duration-300 cursor-pointer border-2 border-amber-200 hover:border-amber-400`}
              data-testid={`module-card-${index}`}
            >
              <div className="text-5xl mb-4">{module.icon}</div>
              <h3 className="text-xl font-bold text-amber-900 mb-2" style={{ fontFamily: "'Playfair Display', serif" }}>
                {module.title}
              </h3>
              <p className="text-amber-700 text-sm">{module.description}</p>
            </div>
          ))}
        </div>

        {/* Quick Stats */}
        <div className="mt-12 bg-white rounded-2xl shadow-xl p-8 border-2 border-amber-200">
          <h3 className="text-2xl font-bold text-amber-900 mb-4" style={{ fontFamily: "'Playfair Display', serif" }}>
            Quick Info
          </h3>
          <div className="text-amber-700 space-y-2">
            <p>✨ Welcome to Navrang Jewellers Management System</p>
            <p>📋 Start by adding suppliers in Supplier Master</p>
            <p>💎 Then log jewellery entries as you receive them</p>
            <p>📊 View complete ledger and track settlements</p>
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
        </Routes>
      </BrowserRouter>
    </div>
  );
}

export default App;