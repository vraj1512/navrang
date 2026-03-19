import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronDown, ChevronUp } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import BottomNavigation from '../components/BottomNavigation';

const QUEUE = [
  { id: 1, rank: 1, name: 'Vraj Anandpara', status: 'Estimate', statusColor: 'bg-amber-100 text-amber-700', items: 3, created: '18 Mar 2026', phone: '9429159819', amount: 610046 },
  { id: 2, rank: 2, name: 'Meena Shah', status: 'Quoted', statusColor: 'bg-blue-100 text-blue-600', items: 1, created: '15 Mar 2026', note: 'Jewelry Repair', amount: 50000 },
  { id: 3, rank: 3, name: 'Rajesh Patel', status: 'Draft', statusColor: 'bg-gray-100 text-gray-600', items: 2, created: '14 Mar 2026', note: 'Custom Ring Order', amount: 124500 },
  { id: 4, rank: 4, name: 'Anita Verma', status: 'Pending', statusColor: 'bg-orange-100 text-orange-700', items: 3, created: '13 Mar 2026', note: 'Bridal Set', amount: 280000 },
];

function fmt(n) {
  return `₹${Number(n).toLocaleString('en-IN')}`;
}

// Mobile GST card items
const MOBILE_ITEMS = [
  { initials: 'VA', color: 'bg-emerald-600', name: 'Vraj Anandpara', inv: 'INV/NJ/001', date: '18 Mar 2026', status: 'Pending', amount: 610046, gst: 18302 },
  { initials: 'MS', color: 'bg-purple-500', name: 'Meena Shah', inv: 'INV/NJ/002', date: '17 Mar 2026', status: 'Pending', amount: 50000, gst: 1500 },
];

export default function GSTQueue() {
  const navigate = useNavigate();
  const [queue, setQueue] = useState(QUEUE);

  const moveUp = (id) => {
    setQueue(prev => {
      const idx = prev.findIndex(q => q.id === id);
      if (idx <= 0) return prev;
      const arr = [...prev];
      [arr[idx - 1], arr[idx]] = [arr[idx], arr[idx - 1]];
      return arr.map((q, i) => ({ ...q, rank: i + 1 }));
    });
  };

  const moveDown = (id) => {
    setQueue(prev => {
      const idx = prev.findIndex(q => q.id === id);
      if (idx >= prev.length - 1) return prev;
      const arr = [...prev];
      [arr[idx], arr[idx + 1]] = [arr[idx + 1], arr[idx]];
      return arr.map((q, i) => ({ ...q, rank: i + 1 }));
    });
  };

  return (
    <AppLayout>
      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-4 bg-white border-b border-gray-100">
        <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-gray-700 text-sm font-medium">
          <ChevronLeft size={18} />
        </button>
        <span className="font-bold text-gray-900">GST Queue</span>
        <button className="bg-emerald-600 text-white text-sm font-semibold px-3 py-1.5 rounded-xl">
          File GST →
        </button>
      </div>

      {/* Desktop header */}
      <div className="hidden md:flex items-center justify-between px-8 py-5 border-b border-gray-100 bg-white">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-100 flex items-center justify-center text-emerald-600">≡</div>
          <div>
            <div className="font-bold text-gray-900 text-xl">GST Quotation Queue</div>
            <div className="text-sm text-gray-500">Estimates pending finalization</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-emerald-600 font-semibold text-sm">4 pending</span>
          <button className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold">
            Save Order
          </button>
        </div>
      </div>

      {/* Mobile green banner */}
      <div className="md:hidden bg-emerald-600 px-4 py-3">
        <div className="text-white text-xs font-semibold">Ready to file</div>
        <div className="text-white font-bold text-sm">4 invoices · ₹18.4L value · ₹1.65L GST</div>
      </div>

      <div className="px-4 md:px-8 py-4 pb-24 md:pb-8">
        {/* Desktop queue list */}
        <div className="hidden md:flex flex-col gap-3">
          {queue.map((item) => (
            <div key={item.id} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 flex items-center gap-4">
              {/* Rank + reorder */}
              <div className="flex flex-col items-center gap-1 flex-shrink-0 w-8">
                <button
                  onClick={() => moveUp(item.id)}
                  className="text-gray-400 hover:text-gray-700 p-0.5"
                >
                  <ChevronUp size={16} />
                </button>
                <span className="text-xs font-bold text-gray-500">#{item.rank}</span>
                <button
                  onClick={() => moveDown(item.id)}
                  className="text-gray-400 hover:text-gray-700 p-0.5"
                >
                  <ChevronDown size={16} />
                </button>
              </div>

              {/* Status + name */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-0.5">
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${item.statusColor}`}>{item.status}</span>
                  <span className="font-bold text-gray-900">{item.name}</span>
                </div>
                <div className="text-xs text-gray-500">
                  {item.items} items · {item.status} {item.created} {item.phone ? `· Ph: ${item.phone}` : item.note ? `· ${item.note}` : ''}
                </div>
              </div>

              {/* Amount */}
              <div className="text-emerald-600 font-bold text-lg flex-shrink-0">{fmt(item.amount)}</div>

              {/* Finalize */}
              <button className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-xl text-sm font-semibold flex-shrink-0">
                🔒 Finalize
              </button>
            </div>
          ))}
        </div>

        {/* Mobile cards */}
        <div className="md:hidden flex flex-col gap-3">
          {MOBILE_ITEMS.map((item, i) => (
            <div key={i} className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
              <div className="flex items-center gap-3 mb-3">
                <div className={`w-10 h-10 rounded-full ${item.color} text-white font-bold text-sm flex items-center justify-center`}>
                  {item.initials}
                </div>
                <div className="flex-1">
                  <div className="font-bold text-gray-900 text-sm">{item.name}</div>
                  <div className="text-xs text-gray-500">{item.inv} · {item.date}</div>
                </div>
                <span className="bg-amber-100 text-amber-700 text-xs font-semibold px-2 py-0.5 rounded-full">{item.status}</span>
              </div>
              <div className="flex items-center justify-between mb-3">
                <div className="text-xl font-bold text-gray-900">{fmt(item.amount)}</div>
                <div className="text-right">
                  <div className="text-xs text-gray-400">GST Amount</div>
                  <div className="text-sm font-bold text-red-600">{fmt(item.gst)}</div>
                </div>
              </div>
              <button className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2.5 rounded-xl text-sm">
                File GST →
              </button>
            </div>
          ))}
        </div>

        <div className="hidden md:block mt-6 text-xs text-gray-400 space-y-1">
          <p>Reorder estimates before finalizing to control invoice number series.</p>
          <p>Finalize assigns a permanent NJ/1/INV/XXXXXX number.</p>
        </div>
      </div>

      {/* Mobile sticky footer */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 bg-amber-500">
        <button className="w-full text-white font-bold text-sm py-4">
          File All Pending → 2 invoices · ₹19,802 GST
        </button>
      </div>

      <BottomNavigation />
    </AppLayout>
  );
}
