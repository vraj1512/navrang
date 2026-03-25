import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Search, Plus, ChevronLeft, MapPin, Phone } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const MOCK_CUSTOMERS = [
  {
    id: '1', name: 'Vraj Anandpara', father: 'S/o Jayantibhai',
    phone: '9429159819', city: 'Junagadh, Gujarat',
    tags: ['VIP', 'Gold Member'], totalPurchase: 1240339, lastVisit: '18 Mar 2026',
  },
  {
    id: '2', name: 'Meena Shah', phone: '9876543210', city: 'Rajkot, Gujarat',
    tags: ['Regular'], totalPurchase: 50000, lastVisit: '15 Mar 2026',
  },
  {
    id: '3', name: 'Rajesh Patel', phone: '9988776655', city: 'Surat, Gujarat',
    tags: ['New'], totalPurchase: 124500,
  },
];

const TAG_COLORS = {
  VIP: 'bg-purple-100 text-purple-700',
  'Gold Member': 'bg-amber-100 text-amber-700',
  Regular: 'bg-blue-100 text-blue-700',
  New: 'bg-emerald-100 text-emerald-700',
};

const FILTER_TABS = ['All (12)', 'VIP (3)', 'Regular (7)', 'New (2)'];

function initials(name) {
  return name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
}
function fmtMoney(n) {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

const AVATAR_COLORS = ['bg-emerald-600', 'bg-blue-500', 'bg-amber-500', 'bg-purple-500', 'bg-rose-500'];

export default function CustomersPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState(0);
  const [customers, setCustomers] = useState(MOCK_CUSTOMERS);

  useEffect(() => {
    fetch('/api/customers')
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.customers) setCustomers(data.customers); })
      .catch(() => toast.error('Failed to load customers'));
  }, []);

  const filtered = customers.filter(c =>
    c.name.toLowerCase().includes(search.toLowerCase()) ||
    (c.phone || '').includes(search)
  );

  return (
    <AppLayout>
      {/* ── MOBILE HEADER ── */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm font-medium">
          <ChevronLeft size={18} /> Back
        </button>
        <span className="font-bold text-gray-900">Customers</span>
        <button onClick={() => {}} className="bg-emerald-600 text-white text-sm font-semibold px-3 py-1.5 rounded-xl flex items-center gap-1">
          <Plus size={14} /> Add
        </button>
      </div>

      {/* ── DESKTOP HEADER ── */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div>
          <div className="font-bold text-gray-900 text-xl">Customers</div>
          <div className="text-sm text-gray-500">Manage your customer base</div>
        </div>
        <button className="inline-flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
          <Plus size={16} /> Add Customer
        </button>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Search */}
        <div className="relative mb-4">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search by name or phone..."
            className="w-full pl-9 pr-4 py-2.5 bg-white rounded-2xl border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-300"
          />
        </div>

        {/* Filter tabs */}
        <div className="flex gap-2 mb-5 overflow-x-auto no-scrollbar">
          {FILTER_TABS.map((tab, i) => (
            <button
              key={tab}
              onClick={() => setActiveTab(i)}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                activeTab === i
                  ? 'bg-emerald-600 text-white'
                  : 'bg-white border border-gray-200 text-gray-600'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {/* Customer cards (mobile & desktop) */}
        <div className="flex flex-col gap-3">
          {filtered.map((c, idx) => (
            <div key={c.id || c._id || idx} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              {/* Top row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className={`w-12 h-12 rounded-full ${AVATAR_COLORS[idx % AVATAR_COLORS.length]} flex items-center justify-center text-white font-bold text-sm flex-shrink-0`}>
                    {initials(c.name)}
                  </div>
                  <div>
                    <div className="font-bold text-gray-900">{c.name}</div>
                    {c.father && <div className="text-xs text-gray-500">{c.father}</div>}
                    <div className="flex items-center gap-1 text-xs text-gray-500 mt-0.5">
                      <Phone size={10} /> {c.phone || c.whatsapp}
                    </div>
                    <div className="flex items-center gap-1 text-xs text-gray-500">
                      <MapPin size={10} /> {c.city || c.address}
                    </div>
                  </div>
                </div>
                <Link
                  to={`/customer/${c.id || c._id}`}
                  className="flex-shrink-0 border border-emerald-200 text-emerald-700 text-xs font-semibold px-3 py-1.5 rounded-xl hover:bg-emerald-50"
                >
                  → View
                </Link>
              </div>

              {/* Tags */}
              {c.tags?.length > 0 && (
                <div className="flex gap-2 mt-3">
                  {c.tags.map(tag => (
                    <span key={tag} className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${TAG_COLORS[tag] || 'bg-gray-100 text-gray-600'}`}>
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {/* Stats */}
              <div className="flex gap-6 mt-3 pt-3 border-t border-gray-50">
                <div>
                  <div className="text-xs text-gray-400">Total Purchases</div>
                  <div className="text-sm font-bold text-emerald-600">{fmtMoney(c.totalPurchase || c.total_purchase || 0)}</div>
                </div>
                {c.lastVisit && (
                  <div>
                    <div className="text-xs text-gray-400">Last Visit</div>
                    <div className="text-sm font-semibold text-gray-700">{c.lastVisit}</div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
