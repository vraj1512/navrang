import React, { useState, useEffect, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { toast } from 'sonner';
import { Eye, EyeOff, Fingerprint, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { safeNextUrl } from '../utils/loginRedirect';
import {
  registerBiometric,
  getBiometricName,
  isPlatformAuthenticatorAvailable,
  loginBiometricDiscoverable
} from '../utils/webauthn';
import { fetchLoginPolicy, requestPosition } from '../utils/loginLocation';

const Login = () => {
  const { login, loginWithBiometric, isAuthenticated } = useAuth();
  const routerLocation = useLocation();

  // Cross-domain bounce target: /login?next=https://trade.zexus.co/trade
  // (or the Godview :8443 door). Validated against our own https hosts only.
  const nextUrl = safeNextUrl(
    new URLSearchParams(routerLocation.search).get('next')
  );

  // Form state
  const [formData, setFormData] = useState({ username: '', password: '', rememberMe: false });
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Login rate limiting — exponential backoff after failed attempts
  const failedAttemptsRef = useRef(0);
  const [lockoutUntil, setLockoutUntil] = useState(null);

  // Device lock auto-auth state
  const [phase, setPhase] = useState('checking'); // 'checking' | 'form'
  const [biometricSupported, setBiometricSupported] = useState(false);
  const [biometricName, setBiometricName] = useState('Device Lock');
  const [biometricLoading, setBiometricLoading] = useState(false);

  // Enrollment prompt state (shown after first password login)
  const [showEnrollPrompt, setShowEnrollPrompt] = useState(false);
  const [enrollLoading, setEnrollLoading] = useState(false);
  const [loggedInUser, setLoggedInUser] = useState(null);

  // Login location gate. Only active when an admin has switched it on; until
  // then the page behaves exactly as before and never asks for a position.
  const [locationRequired, setLocationRequired] = useState(false);
  const [locationState, setLocationState] = useState('idle'); // idle|requesting|ready|blocked
  const [locationMessage, setLocationMessage] = useState('');
  const [coords, setCoords] = useState(null);
  // The auto-trigger effect runs once, so it would capture a stale `coords`.
  // Mirror the latest position into a ref for it to read.
  const coordsRef = useRef(coords);
  // Resolves once the fence check is done. The auto-triggered device-lock sign-in
  // awaits this, so it never fires before GPS has answered.
  const locationReadyRef = useRef(Promise.resolve(true));

  const checkLocation = async () => {
    setLocationState('requesting');
    setLocationMessage('Checking you are at the shop...');
    try {
      const position = await requestPosition();
      setCoords(position);
      coordsRef.current = position;
      setLocationState('ready');
      setLocationMessage('Shop location confirmed.');
      return true;
    } catch (error) {
      setCoords(null);
      coordsRef.current = null;
      setLocationState('blocked');
      setLocationMessage(error?.message || 'Could not read your location.');
      return false;
    }
  };

  useEffect(() => {
    let cancelled = false;
    locationReadyRef.current = (async () => {
      const policy = await fetchLoginPolicy();
      if (cancelled || !policy.location_required) return true;
      setLocationRequired(true);
      return await checkLocation();
    })();
    return () => { cancelled = true; };
  }, []);

  // On mount: check device support, then auto-trigger if previously enrolled
  useEffect(() => {
    const init = async () => {
      // Device-lock carries the same position the password form would. Without
      // this wait, GPS is still pending and the server rejects the sign-in even
      // for staff standing inside the shop.
      const locationReady = await locationReadyRef.current;
      if (!locationReady) {
        setPhase('form');
        return;
      }
      const supported = await isPlatformAuthenticatorAvailable();
      setBiometricSupported(supported);
      if (supported) {
        setBiometricName(getBiometricName());
      }

      // Auto-trigger only if this device has been enrolled before
      const hasRegistered = localStorage.getItem('device_lock_registered') === 'true';
      if (supported && hasRegistered) {
        // Auto-trigger device lock immediately
        const result = await loginBiometricDiscoverable(coordsRef.current);
        if (result.success) {
          await loginWithBiometric(result.user);
          // Fresh login must always start in NJ — drop any stale IE1 state.
          window.dispatchEvent(new CustomEvent('navrang:user-logged-in'));
          toast.success(`Welcome back, ${result.user.full_name}!`);
          return; // redirect will happen via isAuthenticated
        }
        // Auto-trigger failed or cancelled.
        // Migration fix: if this device never went through enrollment flow
        // (biometric_setup_prompted not set), device_lock_registered was likely
        // set incorrectly (from another device's biometric_enabled flag).
        // Reset it so the enrollment prompt can appear after password login.
        const hasBeenPrompted = localStorage.getItem('biometric_setup_prompted') === 'true';
        if (!hasBeenPrompted) {
          localStorage.removeItem('device_lock_registered');
        }
      }

      setPhase('form');
    };

    init();
  }, []);

  // Redirect if already authenticated
  if (isAuthenticated && !showEnrollPrompt) {
    if (nextUrl) {
      // Full navigation: the target is a different origin (trade.zexus.co or
      // the :8443 front door); the httpOnly cookie is shared via .zexus.co.
      window.location.replace(nextUrl);
      return null;
    }
    return <Navigate to="/" replace />;
  }

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({ ...prev, [name]: type === 'checkbox' ? checked : value }));
  };

  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    if (!formData.username.trim() || !formData.password) {
      toast.error('Please enter username and password');
      return;
    }

    // Enforce exponential backoff lockout
    if (lockoutUntil && Date.now() < lockoutUntil) {
      const secsLeft = Math.ceil((lockoutUntil - Date.now()) / 1000);
      toast.error(`Too many failed attempts. Try again in ${secsLeft}s`);
      return;
    }

    // Location is mandatory only while the shop fence is switched on.
    if (locationRequired && !coords) {
      toast.error(locationMessage || 'Waiting for your location. Tap Retry.');
      if (locationState !== 'requesting') checkLocation();
      return;
    }

    setIsLoading(true);
    const result = await login(formData.username.trim(), formData.password, formData.rememberMe, coords);

    if (result.success) {
      failedAttemptsRef.current = 0;
      setLockoutUntil(null);
      const user = result.user;
      setLoggedInUser(user);

      // Fresh login must always start in NJ firm — drop any stale IE1 state.
      // Only staff with the passcode can re-enter IE1 via the hidden triple-click flow.
      window.dispatchEvent(new CustomEvent('navrang:user-logged-in'));

      // If biometric supported and not yet enrolled on this device -> show enrollment prompt
      const hasBeenPrompted = localStorage.getItem('biometric_setup_prompted') === 'true';
      const alreadyRegistered = localStorage.getItem('device_lock_registered') === 'true';

      if (biometricSupported && !alreadyRegistered && !hasBeenPrompted) {
        // Show enrollment prompt (blocks redirect by keeping showEnrollPrompt = true)
        setShowEnrollPrompt(true);
      } else {
        toast.success(`Welcome back, ${user.full_name}!`);
      }
    } else {
      failedAttemptsRef.current += 1;
      const attempts = failedAttemptsRef.current;
      // Backoff: 0s, 0s, 5s, 15s, 30s, 60s, 120s...
      if (attempts >= 3) {
        const delaySec = Math.min(5 * Math.pow(2, attempts - 3), 120);
        setLockoutUntil(Date.now() + delaySec * 1000);
        toast.error(`Wrong credentials. Locked for ${delaySec}s`);
      } else {
        toast.error(result.error || 'Login failed');
      }
    }

    setIsLoading(false);
  };

  const handleDeviceLockLogin = async () => {
    setBiometricLoading(true);
    const result = await loginBiometricDiscoverable(coordsRef.current);

    if (result.success) {
      await loginWithBiometric(result.user);
      // Fresh login must always start in NJ — drop any stale IE1 state.
      window.dispatchEvent(new CustomEvent('navrang:user-logged-in'));
      toast.success(`Welcome back, ${result.user.full_name}!`);
    } else if (!result.cancelled) {
      toast.error(result.error || 'Device lock authentication failed. Please use password.');
    }

    setBiometricLoading(false);
  };

  const handleEnrollYes = async () => {
    setEnrollLoading(true);
    const result = await registerBiometric();
    if (result.success) {
      localStorage.setItem('device_lock_registered', 'true');
      toast.success(`${biometricName} enabled! You'll be signed in automatically next time.`);
    } else if (result.error && result.error !== 'Biometric registration was cancelled. Please try again when ready.') {
      toast.error(result.error);
    }
    localStorage.setItem('biometric_setup_prompted', 'true');
    setShowEnrollPrompt(false);
    setEnrollLoading(false);
  };

  const handleEnrollSkip = () => {
    localStorage.setItem('biometric_setup_prompted', 'true');
    setShowEnrollPrompt(false);
  };

  // -- CHECKING phase: auto-auth in progress (brief spinner) --
  if (phase === 'checking') {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center">
          <div className="w-20 h-20 bg-[#5C0E1B] rounded-3xl flex items-center justify-center mx-auto mb-6 border border-[#B58A3A] shadow-card">
            <Fingerprint className="w-10 h-10 text-[#EBDCB6]" />
          </div>
          <p className="text-muted-foreground text-sm">Checking device lock...</p>
        </div>
      </div>
    );
  }

  // -- ENROLLMENT PROMPT: shown after first password login --
  if (showEnrollPrompt) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-sm bg-card border border-border rounded-card-lg shadow-card-lg p-8 text-center m-enter">
          <div className="w-20 h-20 bg-[#5C0E1B] rounded-3xl flex items-center justify-center mx-auto mb-6 border border-[#B58A3A] shadow-card">
            <Fingerprint className="w-10 h-10 text-[#EBDCB6]" />
          </div>

          <h2 className="text-2xl font-semibold text-foreground mb-2">
            Enable {biometricName}?
          </h2>
          <p className="text-muted-foreground text-sm mb-8 leading-relaxed">
            Sign in instantly next time using {biometricName}. Your biometric data stays on your device and is never sent to our servers.
          </p>

          <button
            onClick={handleEnrollYes}
            disabled={enrollLoading}
            className="w-full py-4 px-6 bg-primary text-primary-foreground font-medium rounded-xl transition-colors hover:bg-[#7A1F2E] dark:hover:bg-[#D9C8AC] mb-3 flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {enrollLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Fingerprint className="w-5 h-5" />
            )}
            {enrollLoading ? 'Setting up...' : `Enable ${biometricName}`}
          </button>

          <button
            onClick={handleEnrollSkip}
            disabled={enrollLoading}
            className="w-full py-3 px-6 text-muted-foreground text-sm hover:text-foreground transition-colors"
          >
            Not now
          </button>
        </div>
      </div>
    );
  }

  // -- MAIN LOGIN FORM --
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4 relative overflow-hidden">
      {/* Boutique backdrop: warm paper with a faint gold aura, no blobs */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ background: 'radial-gradient(60% 42% at 50% 0%, rgba(181,138,58,0.10), rgba(181,138,58,0) 70%)' }} />
      <div className="w-full max-w-sm mx-auto m-enter relative">
        {/* Logo / Header */}
        <div className="text-center mb-8">
          <div
            className="inline-flex items-center justify-center w-16 h-16 rounded-card shadow-card-lg mb-4"
            style={{ background: 'linear-gradient(155deg,#6E1424,#5C0E1B 55%,#430A14)', border: '1px solid #B58A3A', boxShadow: '0 1px 0 rgba(255,240,210,.25) inset, 0 10px 24px rgba(92,14,27,.28)' }}
          >
            <span className="text-[#EBDCB6] font-bold text-xl font-display">NJ</span>
          </div>
          <h1 className="text-4xl font-display font-medium text-foreground tracking-tight">Navrang</h1>
          <div className="flex items-center justify-center gap-2 mt-2" aria-hidden="true">
            <span className="h-px w-10" style={{ background: 'linear-gradient(90deg, rgba(181,138,58,0), #B58A3A)' }} />
            <span className="text-[9px] text-[#B58A3A]">◆</span>
            <span className="h-px w-10" style={{ background: 'linear-gradient(90deg, #B58A3A, rgba(181,138,58,0))' }} />
          </div>
          <p className="text-muted-foreground mt-2 text-[11px] uppercase tracking-[0.22em] font-semibold">Jewellers · Est. Junagadh</p>
        </div>

        <div className="bg-card border border-border rounded-card-lg shadow-card-lg p-6 sm:p-8 relative overflow-hidden">
          <div aria-hidden="true" className="absolute top-0 left-6 right-6 h-[2px] rounded-b" style={{ background: 'linear-gradient(90deg, rgba(181,138,58,0), #B58A3A 30%, #D9B36A 50%, #B58A3A 70%, rgba(181,138,58,0))' }} />
          <h2 className="text-xl font-display font-semibold text-foreground mb-6">Sign in</h2>

          <form onSubmit={handlePasswordLogin} className="space-y-4">
            {/* Username */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">
                Username
              </label>
              <input
                type="text"
                name="username"
                value={formData.username}
                onChange={handleChange}
                required
                autoComplete="username"
                className="w-full px-4 py-3 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:border-ring transition-colors bg-card text-foreground placeholder:text-muted-foreground"
                placeholder="Enter your username"
              />
            </div>

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-foreground mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  required
                  autoComplete="current-password"
                  className="w-full px-4 py-3 pr-12 border border-input rounded-xl focus:ring-2 focus:ring-ring focus:border-ring transition-colors bg-card text-foreground placeholder:text-muted-foreground"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(prev => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            {/* Remember me */}
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="rememberMe"
                name="rememberMe"
                checked={formData.rememberMe}
                onChange={handleChange}
                className="w-4 h-4 accent-[#5C0E1B] border-input rounded focus:ring-ring"
              />
              <label htmlFor="rememberMe" className="text-sm text-muted-foreground">
                Remember me for 8 hours
              </label>
            </div>

            {/* Login location gate */}
            {locationRequired && (
              <div className={`rounded-xl border p-3 text-xs flex items-start gap-2 ${
                locationState === 'ready'
                  ? 'border-[hsl(var(--success)/0.3)] bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]'
                  : locationState === 'blocked'
                    ? 'border-[hsl(var(--warning)/0.4)] bg-[hsl(var(--warning)/0.08)] text-[hsl(var(--warning))]'
                    : 'border-border bg-muted text-muted-foreground'
              }`}>
                <MapPin className="w-4 h-4 mt-0.5 shrink-0" />
                <div className="flex-1">
                  <div className="font-semibold">
                    {locationState === 'ready' ? 'Location confirmed' : locationState === 'blocked' ? 'Location needed' : 'Checking location'}
                  </div>
                  <div className="mt-0.5">{locationMessage || 'Sign-in is only allowed inside the shop.'}</div>
                  {locationState === 'blocked' && (
                    <button
                      type="button"
                      onClick={checkLocation}
                      className="mt-1.5 inline-flex items-center gap-1 font-semibold underline underline-offset-2"
                    >
                      <RefreshCw className="w-3 h-3" /> Retry
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Sign in button */}
            <button
              type="submit"
              disabled={isLoading}
              className="w-full py-3.5 px-6 bg-primary text-primary-foreground font-semibold rounded-xl hover:bg-[#7A1F2E] dark:hover:bg-[#D9C8AC] transition-colors flex items-center justify-center gap-2 disabled:opacity-70 mt-2 shadow-card"
            >
              {isLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : null}
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          {/* Device lock separator + button */}
          {biometricSupported && (
            <>
              <div className="flex items-center gap-3 my-5">
                <div className="flex-1 h-px bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <div className="flex-1 h-px bg-border" />
              </div>

              <button
                type="button"
                onClick={handleDeviceLockLogin}
                disabled={biometricLoading}
                className="w-full py-3.5 px-6 border border-input text-primary font-medium rounded-xl hover:bg-muted transition-colors flex items-center justify-center gap-2 disabled:opacity-70"
              >
                {biometricLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  <Fingerprint className="w-5 h-5" />
                )}
                {biometricLoading ? 'Verifying...' : `Sign in with ${biometricName}`}
              </button>
            </>
          )}
        </div>

        <p className="text-center text-xs text-muted-foreground mt-6">
          🔒 Secured with end-to-end encryption
        </p>
      </div>
    </div>
  );
};

export default Login;
