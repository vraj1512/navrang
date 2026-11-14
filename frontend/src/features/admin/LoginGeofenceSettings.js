import React, { useEffect, useState } from 'react';
import { MapPin, Loader2, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { get, put } from '../../utils/api';
import { requestPosition } from '../../utils/loginLocation';

/**
 * Admin-only policy control for shop-locked sign-in.
 *
 * Deliberately starts in "warn" mode: it records out-of-area attempts without
 * blocking anyone, so the owner can sanity-check the fence before enforcing.
 */
export default function LoginGeofenceSettings() {
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    get('/settings/login-geofence')
      .then(r => { if (!cancelled) setConfig(r.data || r); })
      .catch(() => { if (!cancelled) toast.error('Could not load the login-location policy'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const patch = (fields) => setConfig(prev => ({ ...prev, ...fields }));

  const useMyLocation = async () => {
    setLocating(true);
    try {
      const position = await requestPosition();
      patch({ center_lat: Number(position.latitude.toFixed(6)), center_lng: Number(position.longitude.toFixed(6)) });
      toast.success(`Shop pin set to ${position.latitude.toFixed(5)}, ${position.longitude.toFixed(5)}`);
    } catch (error) {
      toast.error(error?.message || 'Could not read your location');
    } finally {
      setLocating(false);
    }
  };

  const save = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const body = {
        enabled: Boolean(config.enabled),
        mode: config.mode,
        radius_m: Number(config.radius_m),
        max_accuracy_m: Number(config.max_accuracy_m),
        exempt_roles: config.exempt_roles || ['admin'],
      };
      // Only send the centre when we actually have one; omitting keeps the old value.
      if (typeof config.center_lat === 'number') body.center_lat = config.center_lat;
      if (typeof config.center_lng === 'number') body.center_lng = config.center_lng;

      const response = await put('/settings/login-geofence', body);
      setConfig(response.data || response);
      toast.success('Login-location policy saved');
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-stone-100 dark:border-stone-700 p-4 flex items-center gap-2 text-sm text-stone-500 dark:text-stone-400">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading login location…
      </div>
    );
  }
  if (!config) return null;

  const hasCentre = typeof config.center_lat === 'number' && typeof config.center_lng === 'number';

  return (
    <div className="bg-white dark:bg-stone-800 rounded-card shadow-card border border-stone-100 dark:border-stone-700 overflow-hidden mb-4">
      <div className="px-4 py-2 text-xs font-bold text-stone-500 dark:text-stone-400 tracking-wider uppercase flex items-center gap-1.5">
        <ShieldCheck className="w-3.5 h-3.5" /> Login location (admin)
      </div>

      <div className="px-4 pb-4 space-y-3.5">
        <label className="flex items-center justify-between gap-3">
          <span className="text-sm text-stone-700 dark:text-stone-200">
            Only allow sign-in near the shop
            <span className="block text-xs text-stone-500 dark:text-stone-400">Staff must be within the radius below.</span>
          </span>
          <input
            type="checkbox"
            checked={Boolean(config.enabled)}
            onChange={e => patch({ enabled: e.target.checked })}
            className="w-5 h-5 accent-green-600"
          />
        </label>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs text-stone-500 dark:text-stone-400">
            Enforcement
            <select
              value={config.mode || 'warn'}
              onChange={e => patch({ mode: e.target.value })}
              className="mt-1 w-full rounded-lg border border-stone-200 dark:border-stone-600 bg-white dark:bg-stone-700 px-2 py-2 text-sm text-stone-800 dark:text-stone-100"
            >
              <option value="warn">Warn only (log, don't block)</option>
              <option value="block">Block sign-in outside</option>
            </select>
          </label>
          <label className="text-xs text-stone-500 dark:text-stone-400">
            Radius (metres)
            <input
              type="number"
              min={50}
              max={5000}
              value={config.radius_m ?? 250}
              onChange={e => patch({ radius_m: e.target.value })}
              className="mt-1 w-full rounded-lg border border-stone-200 dark:border-stone-600 bg-white dark:bg-stone-700 px-2 py-2 text-sm text-stone-800 dark:text-stone-100"
            />
          </label>
        </div>

        <div className="rounded-xl bg-stone-50 dark:bg-stone-700/40 p-3">
          <div className="text-xs text-stone-500 dark:text-stone-400 mb-1.5">
            Shop centre {hasCentre
              ? <span className="font-mono text-stone-700 dark:text-stone-200">{config.center_lat}, {config.center_lng}</span>
              : <span className="text-[#7A591D] dark:text-[#C89B4B] font-semibold">not set — sign-in stays unlocked</span>}
          </div>
          <button
            type="button"
            onClick={useMyLocation}
            disabled={locating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-800 text-white px-3 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {locating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
            Use my current location
          </button>
          <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
            Stand inside the shop when you tap this.
          </p>
        </div>

        <label className="text-xs text-stone-500 dark:text-stone-400 block">
          Location must be accurate to within (metres)
          <input
            type="number"
            min={25}
            max={2000}
            value={config.max_accuracy_m ?? 200}
            onChange={e => patch({ max_accuracy_m: e.target.value })}
            className="mt-1 w-full rounded-lg border border-stone-200 dark:border-stone-600 bg-white dark:bg-stone-700 px-2 py-2 text-sm text-stone-800 dark:text-stone-100"
          />
          <span className="mt-1 block text-[11px] text-stone-500 dark:text-stone-400">
            Indoor GPS is often 50–200m off. Too strict locks out staff standing at the counter.
          </span>
        </label>

        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="w-full py-3 rounded-xl bg-[hsl(var(--success))] text-white font-semibold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {saving ? 'Saving…' : 'Save login location'}
        </button>

        <p className="text-[11px] leading-4 text-stone-500 dark:text-stone-400">
          Admins are always exempt. A browser's location can be faked, so treat this as a
          policy nudge, not a lock. Grant a temporary pass from User Management when staff
          work away from the shop.
        </p>
      </div>
    </div>
  );
}