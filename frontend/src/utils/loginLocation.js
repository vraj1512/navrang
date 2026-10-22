/**
 * Login-location helpers.
 *
 * The backend only asks for a position when an admin has switched the login
 * geofence on, so staff are never prompted for nothing. Nothing here trusts the
 * coordinates — the server re-checks them.
 */

const POLICY_TIMEOUT_MS = 4000;
export const POSITION_TIMEOUT_MS = 12000;

export async function fetchLoginPolicy() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), POLICY_TIMEOUT_MS);
    const response = await fetch(`${process.env.REACT_APP_BACKEND_URL}/api/auth/login-policy`, {
      signal: controller.signal,
      credentials: 'omit',
    });
    clearTimeout(timer);
    if (!response.ok) return { location_required: false };
    const data = await response.json();
    return { location_required: Boolean(data?.location_required) };
  } catch {
    // A policy lookup failure must never block sign-in; the server still decides.
    return { location_required: false };
  }
}

export class LocationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Ask the device for its position. Rejects with a LocationError. */
export function requestPosition(timeoutMs = POSITION_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new LocationError('unsupported', 'This device cannot share its location.'));
      return;
    }
    if (!window.isSecureContext) {
      reject(new LocationError('insecure', 'Location needs a secure (https) connection.'));
      return;
    }

    let settled = false;
    const done = (fn, value) => {
      if (settled) return;
      settled = true;
      fn(value);
    };
    const timer = setTimeout(() => {
      done(reject, new LocationError('timeout', 'Could not get your location in time. Try again near a window or step outside.'));
    }, timeoutMs);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        clearTimeout(timer);
        const { latitude, longitude, accuracy } = position.coords || {};
        if (typeof latitude !== 'number' || typeof longitude !== 'number') {
          done(reject, new LocationError('error', 'Your device returned an unusable location.'));
          return;
        }
        done(resolve, { latitude, longitude, accuracy: typeof accuracy === 'number' ? accuracy : null });
      },
      (error) => {
        clearTimeout(timer);
        const code = error?.code;
        if (code === 1) {
          done(reject, new LocationError('denied', 'Location permission is blocked. Allow it in your browser/site settings, then try again.'));
        } else if (code === 2) {
          done(reject, new LocationError('unavailable', 'Location is unavailable right now. Move somewhere with a clearer signal and try again.'));
        } else if (code === 3) {
          done(reject, new LocationError('timeout', 'Could not get your location in time. Try again near a window or step outside.'));
        } else {
          done(reject, new LocationError('error', 'Could not read your location.'));
        }
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
    );
  });
}