import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Clock3,
  Laptop,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Tablet,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { get } from '../utils/api';
import { Button } from './ui/button';
import { Card } from './ui/card';

const formatDateTime = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
};

const actionLabel = (value = '') => value
  .replaceAll('_', ' ')
  .replace(/\b\w/g, (letter) => letter.toUpperCase());

const detailText = (details) => {
  if (!details || typeof details !== 'object') return '';
  return Object.entries(details)
    .filter(([, value]) => value !== null && value !== '' && value !== undefined)
    .slice(0, 5)
    .map(([key, value]) => {
      const rendered = typeof value === 'object' ? JSON.stringify(value) : String(value);
      return `${actionLabel(key)}: ${rendered}`;
    })
    .join(' | ');
};

const DeviceIcon = ({ type }) => {
  if (type === 'mobile') return <Smartphone className="h-4 w-4" />;
  if (type === 'tablet') return <Tablet className="h-4 w-4" />;
  return <Laptop className="h-4 w-4" />;
};

export default function UserActivityPanel({ user, onClose }) {
  const [activity, setActivity] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    if (!user?.id) return;
    try {
      setLoading(true);
      const [activityResponse, sessionsResponse] = await Promise.all([
        get(`/users/${user.id}/activity?page=${page}&page_size=25`),
        get(`/sessions/user/${user.id}?active_only=false`),
      ]);
      setActivity(activityResponse.data);
      setSessions(Array.isArray(sessionsResponse.data) ? sessionsResponse.data : []);
    } catch (error) {
      console.error('Failed to load user activity:', error);
      toast.error(error.response?.data?.detail || 'Failed to load user activity');
    } finally {
      setLoading(false);
    }
  }, [page, user?.id]);

  useEffect(() => {
    load();
  }, [load]);

  const summary = activity?.summary || {};
  const activeSessions = sessions.filter((session) => session.is_active);

  return (
    <Card className="mt-8 border border-stone-300 bg-white p-0 shadow-lg dark:border-stone-700 dark:bg-stone-900">
      <div className="flex flex-col gap-3 border-b border-stone-200 px-5 py-4 dark:border-stone-700 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-stone-700 dark:text-stone-200" />
            <h3 className="text-lg font-semibold text-stone-950 dark:text-stone-100">
              Activity: {user.full_name}
            </h3>
          </div>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            @{user.username} | {actionLabel(user.role)}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="outline" size="sm" onClick={load} disabled={loading} title="Refresh activity">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="ml-2">Refresh</span>
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClose} title="Close activity panel">
            <X className="h-4 w-4" />
            <span className="ml-2">Close</span>
          </Button>
        </div>
      </div>

      {loading && !activity ? (
        <div className="flex min-h-48 items-center justify-center text-sm text-stone-500 dark:text-stone-400">
          <RefreshCw className="mr-2 h-4 w-4 animate-spin" /> Loading activity
        </div>
      ) : (
        <div className="space-y-6 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="border-l-4 border-stone-500 bg-stone-50 px-3 py-3 dark:bg-stone-800/70">
              <div className="flex items-center gap-2 text-xs font-medium uppercase text-stone-500 dark:text-stone-400"><Activity className="h-4 w-4" /> Events</div>
              <div className="mt-2 text-2xl font-semibold text-stone-950 dark:text-white">{summary.total_events || 0}</div>
            </div>
            <div className="border-l-4 border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] px-3 py-3 dark:bg-[hsl(var(--success)/0.1)]">
              <div className="flex items-center gap-2 text-xs font-medium uppercase text-stone-500 dark:text-stone-400"><ShieldCheck className="h-4 w-4" /> Active devices</div>
              <div className="mt-2 text-2xl font-semibold text-stone-950 dark:text-white">{summary.active_sessions || 0}</div>
            </div>
            <div className="border-l-4 border-[#D9C9A8] dark:border-[#4A3D2A] bg-[#E9D9B4]/40 px-3 py-3 dark:bg-[#3A2F1D]">
              <div className="flex items-center gap-2 text-xs font-medium uppercase text-stone-500 dark:text-stone-400"><AlertTriangle className="h-4 w-4" /> Denied requests</div>
              <div className="mt-2 text-2xl font-semibold text-stone-950 dark:text-white">{summary.access_denied_count || 0}</div>
            </div>
            <div className="border-l-4 border-border bg-[#F1ECE3] px-3 py-3 dark:bg-muted">
              <div className="flex items-center gap-2 text-xs font-medium uppercase text-stone-500 dark:text-stone-400"><LogIn className="h-4 w-4" /> Last login</div>
              <div className="mt-2 text-sm font-semibold text-stone-950 dark:text-white">{formatDateTime(summary.last_login?.timestamp)}</div>
            </div>
          </div>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h4 className="font-semibold text-stone-950 dark:text-stone-100">Device sessions</h4>
              <span className="text-xs text-stone-500 dark:text-stone-400">{activeSessions.length} active / {sessions.length} recorded</span>
            </div>
            {sessions.length === 0 ? (
              <p className="border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500 dark:text-stone-400 dark:border-stone-700">No sessions recorded.</p>
            ) : (
              <div className="divide-y divide-stone-200 border-y border-stone-200 dark:divide-stone-700 dark:border-stone-700">
                {sessions.slice(0, 8).map((session) => (
                  <div key={session.id} className="flex items-start justify-between gap-4 py-3">
                    <div className="flex min-w-0 gap-3">
                      <div className="mt-0.5 text-stone-500 dark:text-stone-400"><DeviceIcon type={session.device_type} /></div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-stone-900 dark:text-stone-100">
                          {session.browser} on {session.os}
                        </p>
                        <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
                          {session.ip_address || 'IP unavailable'} | Last active {formatDateTime(session.last_activity)}
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 text-xs font-medium ${session.is_active ? 'text-[hsl(var(--success))] dark:text-[hsl(var(--success))]' : 'text-stone-500 dark:text-stone-400'}`}>
                      {session.is_active ? 'Active' : 'Closed'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h4 className="font-semibold text-stone-950 dark:text-stone-100">ERP activity timeline</h4>
              <span className="text-xs text-stone-500 dark:text-stone-400">Page {activity?.page || 1} of {activity?.total_pages || 1}</span>
            </div>
            {(activity?.items || []).length === 0 ? (
              <p className="border border-dashed border-stone-300 px-4 py-6 text-center text-sm text-stone-500 dark:text-stone-400 dark:border-stone-700">No activity recorded.</p>
            ) : (
              <div className="divide-y divide-stone-200 border-y border-stone-200 dark:divide-stone-700 dark:border-stone-700">
                {activity.items.map((item) => (
                  <div key={item.id || `${item.timestamp}-${item.action}`} className="grid gap-2 py-3 sm:grid-cols-[180px_1fr]">
                    <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                      <Clock3 className="h-3.5 w-3.5" /> {formatDateTime(item.timestamp)}
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`text-sm font-semibold ${item.action === 'access_denied' || item.action === 'login_failed' ? 'text-destructive dark:text-destructive' : 'text-stone-900 dark:text-stone-100'}`}>
                          {actionLabel(item.action)}
                        </span>
                        <span className="text-xs text-stone-500 dark:text-stone-400">{actionLabel(item.resource_type)}</span>
                      </div>
                      {detailText(item.details) && (
                        <p className="mt-1 break-words text-xs leading-5 text-stone-500 dark:text-stone-400">{detailText(item.details)}</p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {(activity?.total_pages || 1) > 1 && (
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Previous</Button>
                <Button type="button" variant="outline" size="sm" disabled={page >= activity.total_pages || loading} onClick={() => setPage((value) => value + 1)}>Next</Button>
              </div>
            )}
          </section>
        </div>
      )}
    </Card>
  );
}
