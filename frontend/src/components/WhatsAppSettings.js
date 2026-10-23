import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { get } from '../utils/api';

export default function WhatsAppSettings() {
  const [status, setStatus] = useState(null);

  useEffect(() => {
    get('/settings/whatsapp').then((res) => setStatus(res.data || res)).catch(() => setStatus(null));
  }, []);

  if (!status) return null;
  const on = status.enabled;

  return (
    <div className="mb-4">
      <div className="px-4 py-2 text-xs font-bold text-gray-400 tracking-wider uppercase">WhatsApp</div>
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 px-4 py-3.5">
        <div className="flex items-center gap-2">
          <MessageCircle size={15} className={on ? 'text-emerald-600' : 'text-gray-400'} />
          <span className="text-sm font-semibold text-gray-900">AiSensy</span>
          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${on ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
            {on ? 'Connected' : 'Not configured'}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-gray-500">
          {on ? `Sender: ${status.sender_name}` : 'Add AISENSY_ENABLED and AISENSY_API_KEY to the server .env, then recreate the backend.'}
        </p>
        {on && (
          <ul className="mt-2 space-y-0.5 text-xs text-gray-600">
            <li>Payment links: {status.payment_link_campaign || '—'}</li>
            <li>Payment reminders: {status.reminders_ready ? status.reminder_campaign : 'not configured'}</li>
            <li>Order updates: {status.orders_ready ? status.order_campaign : 'not configured'}</li>
          </ul>
        )}
        <p className="mt-2 text-[11px] text-gray-400">
          Keys stay on the server and never reach the browser. Broadcasts and templates are managed in the AiSensy dashboard.
        </p>
      </div>
    </div>
  );
}
