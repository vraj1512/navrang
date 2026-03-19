# Navrang Jewellers — Unified Pipeline Redesign

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform the disconnected billing pages into a cohesive, industry-standard jewellery ERP pipeline with smart navigation, contextual data, and status-based actions — matching DataCare/Synergics-level UX on a mobile-first PWA.

**Architecture:** Shared `BillingPipeline` component provides navigation + live stats across all billing pages. Backend gets 2 new endpoints (today's stats, customer mini-360). Each invoice card shows status-specific actions. POS gets customer context panel showing history + advance balance on selection. WhatsApp share via Web Share API.

**Tech Stack:** React 18 + Tailwind CSS (frontend), FastAPI + Motor/MongoDB (backend), Lucide icons, Sonner toasts, existing auth via httpOnly cookies.

---

## File Structure

### New Files
| File | Responsibility |
|------|----------------|
| `frontend/src/components/billing/BillingPipeline.js` | Shared pipeline navigation bar + today's stats |
| `frontend/src/components/billing/InvoiceCard.js` | Reusable invoice card with status-based actions |
| `frontend/src/components/billing/CustomerMini360.js` | Mini customer profile shown in POS when customer selected |

### Modified Files
| File | Changes |
|------|---------|
| `frontend/src/pages/POS.js` | Import BillingPipeline (collapsed mode), add CustomerMini360 after customer selection, add WhatsApp share to done screen |
| `frontend/src/pages/InvoiceList.js` | Import BillingPipeline, replace inline invoice cards with InvoiceCard component, add Estimate→Invoice button |
| `frontend/src/pages/GSTQueue.js` | Import BillingPipeline, add Convert to Invoice action on each estimate card |
| `frontend/src/pages/AdvanceMoney.js` | Import BillingPipeline |
| `backend/app/routers/billing.py` | Add `GET /billing/today-stats` and `GET /billing/customer-mini360/{customer_id}` endpoints |

---

## Task 1: Backend — Today's Stats + Customer Mini-360 Endpoints

**Files:**
- Modify: `backend/app/routers/billing.py` (add 2 endpoints before the customer-search route)

- [ ] **Step 1: Add today's billing stats endpoint**

Add after the `sanitize_doc` function, before the customer-search route:

```python
from datetime import datetime, timedelta

@router.get("/billing/today-stats")
async def get_today_stats(
    current_user: dict = Depends(get_current_user)
):
    """Get today's billing summary for pipeline bar"""
    today_start = datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).isoformat()

    pipeline_result = await database.db.invoices.aggregate([
        {"$match": {"created_at": {"$gte": today_start}, "status": {"$ne": "Cancelled"}}},
        {"$group": {
            "_id": None,
            "total_amount": {"$sum": "$grand_total"},
            "invoice_count": {"$sum": 1},
            "finalized_count": {"$sum": {"$cond": [{"$eq": ["$status", "Finalized"]}, 1, 0]}},
        }}
    ]).to_list(1)

    stats = pipeline_result[0] if pipeline_result else {"total_amount": 0, "invoice_count": 0, "finalized_count": 0}

    # Count pending estimates
    estimate_count = await database.db.invoices.count_documents({"status": "Estimate"})
    # Count draft invoices
    draft_count = await database.db.invoices.count_documents({"status": "Draft"})
    # Total invoices
    total_invoices = await database.db.invoices.count_documents({"status": {"$ne": "Cancelled"}})

    return {
        "today_amount": stats.get("total_amount", 0),
        "today_count": stats.get("invoice_count", 0),
        "today_finalized": stats.get("finalized_count", 0),
        "pending_estimates": estimate_count,
        "pending_drafts": draft_count,
        "total_invoices": total_invoices,
    }
```

- [ ] **Step 2: Add customer mini-360 endpoint**

Add after the today-stats endpoint:

```python
@router.get("/billing/customer-mini360/{customer_id}")
async def get_customer_mini360(
    customer_id: str,
    current_user: dict = Depends(get_current_user)
):
    """Quick customer context for POS — last purchase, advance balance, credit/debit"""
    customer = await database.db.customers.find_one({"id": customer_id, "deleted_at": None})
    if not customer:
        return {"found": False}

    # Last 3 invoices
    recent_invoices = []
    async for inv in database.db.invoices.find(
        {"customer_id": customer_id, "status": "Finalized"}
    ).sort("created_at", -1).limit(3):
        recent_invoices.append({
            "invoice_number": inv.get("invoice_number", ""),
            "grand_total": inv.get("grand_total", 0),
            "created_at": inv.get("created_at", ""),
            "items_count": len(inv.get("items", [])),
        })

    # Total purchases
    total_pipeline = await database.db.invoices.aggregate([
        {"$match": {"customer_id": customer_id, "status": "Finalized"}},
        {"$group": {"_id": None, "total": {"$sum": "$grand_total"}, "count": {"$sum": 1}}}
    ]).to_list(1)
    total_purchases = total_pipeline[0] if total_pipeline else {"total": 0, "count": 0}

    # Active advances
    advance_balance = 0
    async for adv in database.db.advance_money.find(
        {"customer_id": customer_id, "status": "Active"}
    ):
        advance_balance += adv.get("remaining_amount", adv.get("amount", 0))

    return {
        "found": True,
        "customer_name": customer.get("name", ""),
        "total_purchases": total_purchases.get("total", 0),
        "purchase_count": total_purchases.get("count", 0),
        "advance_balance": advance_balance,
        "recent_invoices": recent_invoices,
    }
```

- [ ] **Step 3: Verify endpoints work**

Run: `cd backend && python -c "from app.routers.billing import router; print('OK')"`
Expected: `OK` (no import errors)

- [ ] **Step 4: Commit**

```bash
git add backend/app/routers/billing.py
git commit -m "feat: add today-stats + customer-mini360 billing endpoints"
```

---

## Task 2: Frontend — BillingPipeline Component

**Files:**
- Create: `frontend/src/components/billing/BillingPipeline.js`

- [ ] **Step 1: Create the billing directory**

```bash
mkdir -p frontend/src/components/billing
```

- [ ] **Step 2: Create BillingPipeline component**

```jsx
// frontend/src/components/billing/BillingPipeline.js
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '../../utils/api';
import {
  ArrowLeft, Receipt, FileText, ListOrdered, Wallet, ChevronRight
} from 'lucide-react';

const PIPELINE_PAGES = [
  { id: 'pos', label: 'POS', icon: Receipt, path: '/pos' },
  { id: 'invoices', label: 'Invoices', icon: FileText, path: '/invoices' },
  { id: 'gst', label: 'GST Queue', icon: ListOrdered, path: '/gst-queue' },
  { id: 'advance', label: 'Advance', icon: Wallet, path: '/advance-money' },
];

export default function BillingPipeline({ active, collapsed = false }) {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const r = await get('/billing/today-stats');
        setStats(r.data || r);
      } catch {}
    };
    fetchStats();
    // Refresh every 60 seconds
    const interval = setInterval(fetchStats, 60000);
    return () => clearInterval(interval);
  }, []);

  const fmtAmount = n => {
    if (!n) return '₹0';
    if (n >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
    if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
    return `₹${n}`;
  };

  return (
    <div className="bg-white border-b border-slate-100">
      {/* Top row: Back + Stats */}
      <div className="flex items-center justify-between px-4 py-2">
        <button
          onClick={() => navigate('/')}
          className="flex items-center gap-2 text-slate-500 hover:text-slate-700 transition-colors"
        >
          <div className="w-7 h-7 rounded-lg bg-slate-100 flex items-center justify-center">
            <ArrowLeft size={14} />
          </div>
          <span className="text-xs font-medium hidden sm:inline">Dashboard</span>
        </button>

        {stats && (
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] font-semibold text-emerald-700">
              Today: {stats.today_count} bill{stats.today_count !== 1 ? 's' : ''} · {fmtAmount(stats.today_amount)}
            </span>
          </div>
        )}
      </div>

      {/* Pipeline pills (hidden if collapsed — for POS steps view) */}
      {!collapsed && (
        <div className="flex items-center justify-center gap-1 px-3 pb-2 overflow-x-auto scrollbar-hide">
          {PIPELINE_PAGES.map((page, i) => {
            const Icon = page.icon;
            const isActive = page.id === active;
            const badge =
              page.id === 'invoices' ? stats?.total_invoices :
              page.id === 'gst' ? stats?.pending_estimates :
              null;

            return (
              <React.Fragment key={page.id}>
                {i > 0 && <ChevronRight size={10} className="text-slate-300 flex-shrink-0" />}
                <button
                  onClick={() => navigate(page.path)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all flex-shrink-0 ${
                    isActive
                      ? 'bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-sm shadow-emerald-600/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  <Icon size={13} />
                  {page.label}
                  {badge > 0 && (
                    <span className={`text-[9px] font-bold px-1.5 rounded-full ${
                      isActive ? 'bg-white/25 text-white' :
                      page.id === 'gst' ? 'bg-amber-100 text-amber-700' :
                      'bg-slate-200 text-slate-600'
                    }`}>
                      {badge}
                    </span>
                  )}
                </button>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add frontend/src/components/billing/BillingPipeline.js
git commit -m "feat: add BillingPipeline shared navigation component"
```

---

## Task 3: Frontend — InvoiceCard Component

**Files:**
- Create: `frontend/src/components/billing/InvoiceCard.js`

- [ ] **Step 1: Create InvoiceCard with status-based actions**

```jsx
// frontend/src/components/billing/InvoiceCard.js
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { put, del } from '../../utils/api';
import { toast } from 'sonner';
import {
  Printer, Award, Link2, ChevronDown, ChevronUp, Trash2, Lock,
  Pencil, Share2, Clock, CircleCheck, XCircle, FileText
} from 'lucide-react';

const STATUS = {
  Draft: { bg: 'bg-slate-100', text: 'text-slate-600', icon: Clock },
  Estimate: { bg: 'bg-amber-100', text: 'text-amber-700', icon: Clock },
  Finalized: { bg: 'bg-emerald-50', text: 'text-emerald-700', icon: CircleCheck },
  Cancelled: { bg: 'bg-red-50', text: 'text-red-600', icon: XCircle },
};

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }

export default function InvoiceCard({ invoice, onRefresh }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);

  const s = STATUS[invoice.status] || STATUS.Draft;
  const StatusIcon = s.icon;

  const handleFinalize = async () => {
    if (!window.confirm('Finalize this invoice? This will assign a permanent invoice number.')) return;
    setLoading(true);
    try {
      await put(`/invoices/${invoice.id}/finalize`);
      toast.success('Invoice finalized!');
      onRefresh?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to finalize');
    } finally { setLoading(false); }
  };

  const handleConvertToInvoice = async () => {
    setLoading(true);
    try {
      const r = await put(`/invoices/${invoice.id}/finalize`);
      const data = r.data || r;
      toast.success(`Converted! ${data.invoice_number}`);
      onRefresh?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to convert');
    } finally { setLoading(false); }
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this invoice? This cannot be undone.')) return;
    try {
      await del(`/invoices/${invoice.id}`);
      toast.success('Deleted');
      onRefresh?.();
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'Failed to delete');
    }
  };

  const handleWhatsAppShare = () => {
    const text = `Invoice: ${invoice.invoice_number || 'Draft'}\nCustomer: ${invoice.customer_name}\nAmount: ₹${fmtINR(invoice.grand_total)}\n\nNavrang Jewellers\nOpp. COCO Bank, Choksi Bazar, Junagadh\n+91-9429420243`;
    if (navigator.share) {
      navigator.share({ title: `Invoice ${invoice.invoice_number}`, text });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
    }
  };

  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-100 overflow-hidden">
      {/* Main row */}
      <div className="p-3.5" onClick={() => setExpanded(!expanded)}>
        <div className="flex justify-between items-start">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-0.5">
              <span className="text-sm font-bold text-slate-900 truncate">
                {invoice.invoice_number || 'DRAFT'}
              </span>
              <span className={`text-[9px] font-semibold px-2 py-0.5 rounded-full flex items-center gap-1 ${s.bg} ${s.text}`}>
                <StatusIcon size={9} /> {invoice.status}
              </span>
            </div>
            <p className="text-xs text-slate-500 truncate">{invoice.customer_name}</p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-[10px] text-slate-400">
                {new Date(invoice.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · {invoice.items_count} item{invoice.items_count !== 1 ? 's' : ''}
              </span>
              {invoice.connected_bills?.length > 0 && (
                <span className="text-[9px] px-1.5 py-0.5 bg-blue-50 text-blue-600 rounded flex items-center gap-0.5 font-semibold">
                  <Link2 size={8} /> {invoice.connected_bills.length} linked
                </span>
              )}
            </div>
          </div>
          <div className="text-right ml-3">
            <span className={`text-base font-bold ${invoice.status === 'Finalized' ? 'text-emerald-600' : 'text-slate-800'}`}>
              ₹{fmtINR(invoice.grand_total)}
            </span>
            {invoice.advance_amount > 0 && (
              <p className="text-[10px] text-amber-600 font-medium">Adv: ₹{fmtINR(invoice.advance_amount)}</p>
            )}
            <ChevronDown size={14} className={`text-slate-400 ml-auto mt-1 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </div>
        </div>
      </div>

      {/* Expanded actions */}
      {expanded && (
        <div className="px-3.5 pb-3 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap gap-1.5">
            {/* Universal actions */}
            {invoice.status === 'Finalized' && (
              <>
                <ActionBtn icon={Printer} label="PDF" onClick={() => window.open(`/api/invoices/${invoice.id}/pdf`, '_blank')} />
                <ActionBtn icon={Share2} label="Share" onClick={handleWhatsAppShare} color="green" />
                <ActionBtn icon={Award} label="Certificate" onClick={() => window.open(`/api/invoices/${invoice.id}/certificate/0`, '_blank')} />
              </>
            )}

            {/* Draft actions */}
            {invoice.status === 'Draft' && (
              <>
                <ActionBtn icon={Pencil} label="Edit" onClick={() => {/* TODO: resume draft in POS */}} color="green" />
                <ActionBtn icon={Lock} label="Finalize" onClick={handleFinalize} color="emerald" loading={loading} />
                <ActionBtn icon={Trash2} label="Delete" onClick={handleDelete} color="red" />
              </>
            )}

            {/* Estimate actions */}
            {invoice.status === 'Estimate' && (
              <>
                <ActionBtn icon={FileText} label="→ Invoice" onClick={handleConvertToInvoice} color="emerald" loading={loading} />
                <ActionBtn icon={Pencil} label="Edit" onClick={() => {/* TODO */}} color="green" />
                <ActionBtn icon={Trash2} label="Delete" onClick={handleDelete} color="red" />
              </>
            )}
          </div>

          {/* Discount/advance info */}
          {(invoice.discount_amount > 0 || invoice.advance_amount > 0) && (
            <div className="flex gap-3 mt-2 text-[10px]">
              {invoice.discount_amount > 0 && <span className="text-red-500">Discount: -₹{fmtINR(invoice.discount_amount)}</span>}
              {invoice.advance_amount > 0 && <span className="text-amber-600">Advance: -₹{fmtINR(invoice.advance_amount)}</span>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ActionBtn({ icon: Icon, label, onClick, color = 'slate', loading }) {
  const colors = {
    slate: 'bg-slate-100 text-slate-600 hover:bg-slate-200',
    green: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
    emerald: 'bg-gradient-to-r from-emerald-600 to-emerald-500 text-white shadow-sm',
    red: 'bg-red-50 text-red-600 hover:bg-red-100',
  };
  return (
    <button
      onClick={e => { e.stopPropagation(); onClick?.(); }}
      disabled={loading}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${colors[color]} ${loading ? 'opacity-50' : ''}`}
    >
      <Icon size={11} /> {label}
    </button>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/billing/InvoiceCard.js
git commit -m "feat: add InvoiceCard component with status-based actions"
```

---

## Task 4: Frontend — CustomerMini360 Component

**Files:**
- Create: `frontend/src/components/billing/CustomerMini360.js`

- [ ] **Step 1: Create CustomerMini360 component**

```jsx
// frontend/src/components/billing/CustomerMini360.js
import React, { useState, useEffect } from 'react';
import { get } from '../../utils/api';
import { ShoppingBag, Wallet, TrendingUp, Loader2 } from 'lucide-react';

function fmtINR(n) { return (n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 }); }

export default function CustomerMini360({ customerId, onAdvanceFound }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!customerId) { setData(null); return; }
    const fetch360 = async () => {
      setLoading(true);
      try {
        const r = await get(`/billing/customer-mini360/${customerId}`);
        const d = r.data || r;
        setData(d);
        if (d.advance_balance > 0) onAdvanceFound?.(d.advance_balance);
      } catch { setData(null); }
      finally { setLoading(false); }
    };
    fetch360();
  }, [customerId, onAdvanceFound]);

  if (!customerId || loading) {
    return loading ? (
      <div className="bg-white rounded-xl border border-slate-100 p-3 flex items-center justify-center">
        <Loader2 size={16} className="animate-spin text-slate-400" />
        <span className="text-xs text-slate-400 ml-2">Loading customer history...</span>
      </div>
    ) : null;
  }

  if (!data?.found) return null;

  return (
    <div className="bg-gradient-to-r from-emerald-50 to-white rounded-xl border border-emerald-100 p-3">
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Customer History</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="text-center">
          <ShoppingBag size={14} className="text-emerald-600 mx-auto mb-1" />
          <div className="text-sm font-bold text-slate-800">{data.purchase_count}</div>
          <div className="text-[9px] text-slate-500">Purchases</div>
        </div>
        <div className="text-center">
          <TrendingUp size={14} className="text-emerald-600 mx-auto mb-1" />
          <div className="text-sm font-bold text-slate-800">₹{fmtINR(data.total_purchases)}</div>
          <div className="text-[9px] text-slate-500">Lifetime</div>
        </div>
        <div className="text-center">
          <Wallet size={14} className={`mx-auto mb-1 ${data.advance_balance > 0 ? 'text-amber-500' : 'text-slate-400'}`} />
          <div className={`text-sm font-bold ${data.advance_balance > 0 ? 'text-amber-600' : 'text-slate-400'}`}>
            ₹{fmtINR(data.advance_balance)}
          </div>
          <div className="text-[9px] text-slate-500">Advance</div>
        </div>
      </div>
      {data.recent_invoices?.length > 0 && (
        <div className="mt-2 pt-2 border-t border-emerald-100">
          <span className="text-[9px] text-slate-500">Recent:</span>
          {data.recent_invoices.map((inv, i) => (
            <div key={i} className="flex justify-between text-[10px] mt-0.5">
              <span className="text-slate-500">{inv.invoice_number} · {inv.items_count} items</span>
              <span className="font-semibold text-slate-700">₹{fmtINR(inv.grand_total)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add frontend/src/components/billing/CustomerMini360.js
git commit -m "feat: add CustomerMini360 component for POS customer context"
```

---

## Task 5: Integrate BillingPipeline into All Billing Pages

**Files:**
- Modify: `frontend/src/pages/InvoiceList.js`
- Modify: `frontend/src/pages/GSTQueue.js`
- Modify: `frontend/src/pages/AdvanceMoney.js`
- Modify: `frontend/src/pages/POS.js`

- [ ] **Step 1: Add BillingPipeline to InvoiceList.js**

At top of file, add import:
```jsx
import BillingPipeline from '../components/billing/BillingPipeline';
import InvoiceCard from '../components/billing/InvoiceCard';
```

Replace the existing header (back button + title section) with:
```jsx
<BillingPipeline active="invoices" />
```

Replace inline invoice card rendering with `<InvoiceCard>` component:
```jsx
{invoices.map(inv => (
  <InvoiceCard key={inv.id} invoice={inv} onRefresh={fetchInvoices} />
))}
```

- [ ] **Step 2: Add BillingPipeline to GSTQueue.js**

Import and add at top:
```jsx
import BillingPipeline from '../components/billing/BillingPipeline';
```
Replace header with `<BillingPipeline active="gst" />`

- [ ] **Step 3: Add BillingPipeline to AdvanceMoney.js**

Import and add at top:
```jsx
import BillingPipeline from '../components/billing/BillingPipeline';
```
Replace header with `<BillingPipeline active="advance" />`

- [ ] **Step 4: Add collapsed BillingPipeline to POS.js**

Import:
```jsx
import BillingPipeline from '../components/billing/BillingPipeline';
```

Replace the existing POS header (NJ logo + back button + step indicator) with:
```jsx
<BillingPipeline active="pos" collapsed={true} />
```
Keep the StepProgress bar below it.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/InvoiceList.js frontend/src/pages/GSTQueue.js frontend/src/pages/AdvanceMoney.js frontend/src/pages/POS.js
git commit -m "feat: integrate BillingPipeline across all billing pages"
```

---

## Task 6: Add CustomerMini360 to POS + WhatsApp Share

**Files:**
- Modify: `frontend/src/pages/POS.js`

- [ ] **Step 1: Import CustomerMini360**

```jsx
import CustomerMini360 from '../components/billing/CustomerMini360';
```

- [ ] **Step 2: Add CustomerMini360 after customer search in Step 1 (Customer)**

After the customer search card, before the customer details form, add:
```jsx
{customer.name && (
  <CustomerMini360
    customerId={selectedCustomerId}
    onAdvanceFound={(amt) => setAdvanceAmount(amt.toString())}
  />
)}
```

Track `selectedCustomerId` state — set it when customer is selected from search:
```jsx
const [selectedCustomerId, setSelectedCustomerId] = useState(null);
```

In `selectCustomer` function, add:
```jsx
setSelectedCustomerId(c.id);
```

- [ ] **Step 3: Add WhatsApp Share button to Done screen**

In the done screen's button grid, add after "Print Invoice":
```jsx
<button onClick={() => {
  const text = `Invoice: ${finalInvoice?.invoice_number}\nCustomer: ${customer.name}\nAmount: ₹${fmtINR(grandTotal)}\n\nNavrang Jewellers\nOpp. COCO Bank, Choksi Bazar, Junagadh\n9429420243`;
  if (navigator.share) navigator.share({ title: `Invoice ${finalInvoice?.invoice_number}`, text });
  else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
}} className="flex items-center justify-center gap-2 py-3 bg-green-600 text-white rounded-xl text-sm font-semibold hover:bg-green-700">
  <Share2 size={16} /> WhatsApp
</button>
```

Add `Share2` to the lucide imports at the top.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/pages/POS.js
git commit -m "feat: add CustomerMini360 to POS + WhatsApp share on done screen"
```

---

## Task 7: Final Integration Test

- [ ] **Step 1: Test pipeline navigation**
Navigate POS → Invoices → GST Queue → Advance Money — pipeline bar should appear on all 4 pages with correct active state and live stats.

- [ ] **Step 2: Test invoice card actions**
Create a draft invoice → verify Edit/Finalize/Delete buttons appear. Finalize it → verify PDF/Share/Certificate buttons appear. Convert an estimate → verify one-click conversion works.

- [ ] **Step 3: Test customer mini-360**
In POS, search and select a customer who has previous invoices → verify the mini-360 card appears showing purchase count, lifetime value, and advance balance.

- [ ] **Step 4: Test WhatsApp share**
Create and finalize an invoice → click WhatsApp share → verify it opens WhatsApp with formatted message.

- [ ] **Step 5: Final commit**

```bash
git add -A
git commit -m "feat: unified billing pipeline — navigation, smart cards, customer context, WhatsApp share"
git push origin main
```
