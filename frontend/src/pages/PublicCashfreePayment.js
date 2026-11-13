import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Building2, CheckCircle2, CreditCard, ExternalLink, Loader2,
  LockKeyhole, QrCode, RefreshCw, ShieldAlert, Smartphone, WalletCards,
} from 'lucide-react';


const API_BASE = `${process.env.REACT_APP_BACKEND_URL}/api`;
const SDK_SRC = 'https://sdk.cashfree.com/js/v3/cashfree.js';
const CASHFREE_UI_ENABLED = process.env.REACT_APP_CASHFREE_ENABLED === 'true';

let sdkPromise;
function loadCashfreeSdk() {
  if (window.Cashfree) return Promise.resolve(window.Cashfree);
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${SDK_SRC}"]`);
      if (existing) {
        existing.addEventListener('load', () => resolve(window.Cashfree), { once: true });
        existing.addEventListener('error', () => reject(new Error('Cashfree checkout failed to load')), { once: true });
        return;
      }
      const script = document.createElement('script');
      script.src = SDK_SRC;
      script.async = true;
      script.onload = () => resolve(window.Cashfree);
      script.onerror = () => reject(new Error('Cashfree checkout failed to load'));
      document.head.appendChild(script);
    });
  }
  return sdkPromise;
}

async function publicApi(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.detail || 'Payment service is unavailable');
  return data;
}

const money = (value) => Number(value || 0).toLocaleString('en-IN', {
  style: 'currency', currency: 'INR', maximumFractionDigits: 2,
});


export default function PublicCashfreePayment() {
  const { token } = useParams();
  const [searchParams] = useSearchParams();
  const [details, setDetails] = useState(null);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [preparing, setPreparing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [method, setMethod] = useState('upiQr');
  const [elementReady, setElementReady] = useState(false);
  const cashfreeRef = useRef(null);
  const payableRef = useRef(null);
  const payingRef = useRef(false);
  const mountedRef = useRef([]);
  const pollRef = useRef(null);

  const loadDetails = useCallback(async () => {
    const result = await publicApi(`/cashfree/public/${encodeURIComponent(token)}`);
    setDetails(result);
    return result;
  }, [token]);

  const verify = useCallback(async () => {
    setVerifying(true);
    try {
      const result = await publicApi(`/cashfree/public/${encodeURIComponent(token)}/verify`, { method: 'POST' });
      setDetails(result);
      return result;
    } catch (verifyError) {
      setError(verifyError.message);
      return null;
    } finally {
      setVerifying(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    loadDetails()
      .then((result) => {
        if (!active) return;
        if (searchParams.get('returned') === '1' && result.status === 'ACTIVE') verify();
      })
      .catch((loadError) => { if (active) setError(loadError.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadDetails, searchParams, verify]);

  const stopPolling = useCallback(() => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const startPolling = useCallback(() => {
    stopPolling();
    pollRef.current = window.setInterval(async () => {
      const result = await verify();
      if (result && result.status !== 'ACTIVE') stopPolling();
    }, 3500);
  }, [stopPolling, verify]);

  useEffect(() => stopPolling, [stopPolling]);

  useEffect(() => {
    if (!details) return;
    const allowed = details.allowed_payment_methods || [];
    const upiAllowed = allowed.length === 0 || allowed.includes('upi');
    const cardAllowed = allowed.length === 0 || allowed.some((value) => ['cc', 'dc', 'ccc', 'ppc'].includes(value));
    if (!upiAllowed && cardAllowed) setMethod('card');
    if (upiAllowed && method === 'card' && !cardAllowed) setMethod('upiQr');
  }, [details, method]);

  const clearElements = useCallback(() => {
    mountedRef.current.forEach((component) => {
      try { component.unmount?.(); } catch { /* SDK cleanup is best effort */ }
    });
    mountedRef.current = [];
    payableRef.current = null;
    setElementReady(false);
    ['cf-card-number', 'cf-card-holder', 'cf-card-expiry', 'cf-card-cvv', 'cf-upi'].forEach((id) => {
      const node = document.getElementById(id);
      if (node) node.replaceChildren();
    });
  }, []);

  useEffect(() => {
    if (!session || !cashfreeRef.current) return undefined;
    clearElements();
    try {
      let readyCount = 0;
      const register = (component, total) => {
        component.on?.('ready', () => {
          readyCount += 1;
          if (readyCount === total) setElementReady(true);
        });
        component.on?.('loaderror', (event) => {
          setElementReady(false);
          setError(event?.error?.message || 'A secure Cashfree payment field failed to load');
        });
      };
      if (method === 'card') {
        const number = cashfreeRef.current.create('cardNumber');
        const holder = cashfreeRef.current.create('cardHolder');
        const expiry = cashfreeRef.current.create('cardExpiry');
        const cvv = cashfreeRef.current.create('cardCvv');
        [number, holder, expiry, cvv].forEach((component) => register(component, 4));
        number.mount('#cf-card-number'); holder.mount('#cf-card-holder');
        expiry.mount('#cf-card-expiry'); cvv.mount('#cf-card-cvv');
        mountedRef.current = [number, holder, expiry, cvv];
        payableRef.current = number;
      } else if (method === 'upiCollect') {
        const upi = cashfreeRef.current.create('upiCollect');
        register(upi, 1);
        upi.mount('#cf-upi');
        mountedRef.current = [upi];
        payableRef.current = upi;
      } else {
        const qr = cashfreeRef.current.create('upiQr', { values: { size: '220px' } });
        register(qr, 1);
        qr.mount('#cf-upi');
        mountedRef.current = [qr];
        payableRef.current = qr;
      }
    } catch (mountError) {
      setError(`Secure payment fields could not load: ${mountError.message}`);
    }
    return clearElements;
  }, [clearElements, method, session]);

  async function prepareSession() {
    setPreparing(true);
    setError('');
    try {
      const [Cashfree, prepared] = await Promise.all([
        loadCashfreeSdk(),
        publicApi(`/cashfree/public/${encodeURIComponent(token)}/session`, { method: 'POST' }),
      ]);
      cashfreeRef.current = Cashfree({ mode: prepared.cashfree_mode });
      setSession(prepared);
      return prepared;
    } catch (prepareError) {
      setError(prepareError.message);
      return null;
    } finally {
      setPreparing(false);
    }
  }

  async function payWithElement() {
    if (payingRef.current) return;
    if (!session || !elementReady || !payableRef.current) {
      setError('Wait for the secure payment field to finish loading');
      return;
    }
    if (method !== 'upiQr') {
      const incomplete = mountedRef.current.some((component) => component.data?.().complete !== true);
      if (incomplete) {
        setError('Complete the secure payment fields before continuing');
        return;
      }
    }
    payingRef.current = true;
    setPaying(true);
    setError('');
    let paymentStarted = false;
    try {
      const result = await cashfreeRef.current.pay({
        paymentMethod: payableRef.current,
        paymentSessionId: session.payment_session_id,
        returnUrl: session.return_url,
      });
      if (result?.error) throw new Error(result.error.message || 'Payment could not be started');
      paymentStarted = true;
      startPolling();
    } catch (payError) {
      setError(payError.message || 'Payment could not be started');
    } finally {
      if (!paymentStarted) {
        payingRef.current = false;
        setPaying(false);
      }
    }
  }

  async function openAllMethods() {
    if (payingRef.current) return;
    payingRef.current = true;
    setPaying(true);
    let checkoutStarted = false;
    try {
      const prepared = session || await prepareSession();
      if (!prepared) return;
      const result = await cashfreeRef.current.checkout({
        paymentSessionId: prepared.payment_session_id,
        redirectTarget: '_self',
        returnUrl: prepared.return_url,
      });
      if (result?.error) throw new Error(result.error.message || 'Checkout could not be opened');
      checkoutStarted = true;
    } catch (checkoutError) {
      setError(checkoutError.message || 'Checkout could not be opened');
    } finally {
      if (!checkoutStarted) {
        payingRef.current = false;
        setPaying(false);
      }
    }
  }

  if (loading) return <main className="grid min-h-[100dvh] place-items-center bg-[#F7F4EF]"><Loader2 className="animate-spin text-[#5C0E1B]" /></main>;
  if (!details) return <StatePage title="Payment link unavailable" message={error || 'Ask Navrang Jewellers for a fresh payment request.'} />;
  if (details.status === 'VERIFIED_PENDING_POST') {
    return <StatePage pending title="Payment submitted for verification" message={`Please wait at the counter while a Navrang admin verifies and posts ${details.invoice_number}. Do not take jewellery until the invoice is posted.`} />;
  }
  if (details.status === 'REVIEW_REQUIRED') {
    return <StatePage pending title="Owner review required" message={`Please remain at the counter. Navrang must review ${details.invoice_number} before any jewellery can be released.`} />;
  }
  if (['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(details.status)) {
    return <StatePage success title={details.status === 'REFUNDED' ? 'Payment refunded' : 'Payment confirmed by Navrang'} message={`${details.invoice_number} · ${money(details.amount)}`} />;
  }
  if (details.status !== 'ACTIVE') return <StatePage title={`Payment request ${details.status.toLowerCase()}`} message="Ask Navrang Jewellers for a fresh payment request." />;
  if (!CASHFREE_UI_ENABLED || !details.cashfree_enabled) return <StatePage title="Online payment is not enabled" message="Ask Navrang Jewellers for another payment method." />;

  const allowedMethods = details.allowed_payment_methods || [];
  const upiAllowed = allowedMethods.length === 0 || allowedMethods.includes('upi');
  const cardsAllowed = allowedMethods.length === 0 || allowedMethods.some((value) => ['cc', 'dc', 'ccc', 'ppc'].includes(value));
  const customMethodAvailable = upiAllowed || cardsAllowed;

  return (
    <main className="min-h-[100dvh] bg-[#F7F4EF] px-3 py-[max(1rem,env(safe-area-inset-top))] text-[#241813] sm:px-5 sm:py-8">
      <div className="mx-auto max-w-lg overflow-hidden rounded-lg bg-white shadow-[0_18px_55px_rgba(60,40,20,0.12)]">
        <header className="bg-[#5C0E1B] px-5 py-5 text-[#FFF8EC]">
          <div className="flex items-center gap-3">
            <img src="/logo192.png" alt="Navrang Jewellers" className="h-12 w-12 rounded-lg bg-white object-contain p-1" />
            <div><h1 className="text-lg font-semibold">Navrang Jewellers</h1><p className="text-xs text-[#E9D9B4]">Secure invoice payment</p></div>
          </div>
        </header>

        <section className="border-b border-[#ECE5DA] px-5 py-5">
          <p className="text-xs font-semibold uppercase text-[#8A7565]">Amount payable</p>
          <p className="mt-1 text-4xl font-semibold tabular-nums text-[#5C0E1B]">{money(details.amount)}</p>
          <div className="mt-3 flex items-center justify-between gap-3 text-sm text-[#5C4A3F]"><span>{details.invoice_number}</span><span className="truncate">{details.customer_name}</span></div>
        </section>

        <section className="px-5 py-5">
          <div className={`grid gap-2 ${upiAllowed && cardsAllowed ? 'grid-cols-3' : upiAllowed ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {upiAllowed && <MethodButton active={method === 'upiQr'} icon={QrCode} label="UPI QR" onClick={() => setMethod('upiQr')} />}
            {upiAllowed && <MethodButton active={method === 'upiCollect'} icon={Smartphone} label="UPI ID" onClick={() => setMethod('upiCollect')} />}
            {cardsAllowed && <MethodButton active={method === 'card'} icon={CreditCard} label="Card" onClick={() => setMethod('card')} />}
          </div>

          {customMethodAvailable && (!session ? (
            <button onClick={prepareSession} disabled={preparing} className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white disabled:opacity-50">
              {preparing ? <Loader2 size={17} className="animate-spin" /> : <LockKeyhole size={17} />}
              Load secure payment
            </button>
          ) : (
            <>
              {method === 'card' ? (
                <div className="mt-5 space-y-3">
                  <SecureField id="cf-card-number" label="Card number" />
                  <SecureField id="cf-card-holder" label="Name on card" />
                  <div className="grid grid-cols-2 gap-3"><SecureField id="cf-card-expiry" label="Expiry" /><SecureField id="cf-card-cvv" label="CVV" /></div>
                </div>
              ) : (
                <div className="mt-5 rounded-lg border border-[#E7D9BE] bg-[#FFFDF8] p-4">
                  <p className="mb-3 text-center text-xs text-[#7A685C]">{method === 'upiQr' ? 'Generate a secure QR and scan it with any UPI app.' : 'Enter your UPI ID in the secure Cashfree field.'}</p>
                  <div id="cf-upi" className="min-h-12" />
                </div>
              )}
              <button onClick={payWithElement} disabled={!elementReady || paying} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#5C0E1B] text-sm font-semibold text-white active:scale-[0.99] disabled:opacity-50">
                {!elementReady || paying ? <Loader2 size={17} className="animate-spin" /> : <LockKeyhole size={17} />} {paying ? 'Starting payment...' : `Pay ${money(details.amount)}`}
              </button>
            </>
          ))}

          {customMethodAvailable && <div className="my-4 flex items-center gap-3 text-[11px] text-[#9A8674]"><span className="h-px flex-1 bg-[#E7D9BE]" />OR<span className="h-px flex-1 bg-[#E7D9BE]" /></div>}
          <button onClick={openAllMethods} disabled={preparing || paying} className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-[#B58A3A] bg-[#FFFDF8] text-sm font-semibold text-[#6E5428] disabled:opacity-50">
            {preparing || paying ? <Loader2 size={17} className="animate-spin" /> : <WalletCards size={17} />} {paying ? 'Opening checkout...' : 'All payment options'} {!paying && <ExternalLink size={14} />}
          </button>
          <p className="mt-2 text-center text-[11px] leading-4 text-[#8A7565]">Cashfree will show only the payment methods approved for this invoice.</p>

          {error && <p className="mt-4 rounded-lg border border-[hsl(var(--destructive)/0.3)] bg-[hsl(var(--destructive)/0.08)] p-3 text-sm text-destructive">{error}</p>}
          <button onClick={verify} disabled={verifying} className="mt-4 flex w-full items-center justify-center gap-2 text-xs font-semibold text-[#5C4A3F] disabled:opacity-50">
            {verifying ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check payment status
          </button>
        </section>

        <footer className="flex items-center justify-center gap-2 border-t border-[#ECE5DA] bg-[#FFFDF8] px-5 py-4 text-[11px] text-[#7A685C]">
          <LockKeyhole size={13} /> Payments are securely processed by Cashfree Payments
        </footer>
      </div>
    </main>
  );
}

function MethodButton({ active, icon: Icon, label, onClick }) {
  return <button onClick={onClick} className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-lg border text-xs font-semibold ${active ? 'border-[#5C0E1B] bg-[#F8ECEE] text-[#5C0E1B]' : 'border-[#E7D9BE] bg-white text-[#6E5A4E]'}`}><Icon size={18} />{label}</button>;
}

function SecureField({ id, label }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-semibold text-[#5C4A3F]">{label}</span><div id={id} className="min-h-11 rounded-lg border border-[#D9CEBE] bg-white px-3 py-2" /></label>;
}

function StatePage({ success = false, pending = false, title, message }) {
  const tone = success ? 'bg-[hsl(var(--success)/0.08)] text-[hsl(var(--success))]' : pending ? 'bg-[#E9D9B4]/40 dark:bg-[#3A2F1D] text-[#9C7530] dark:text-[#C89B4B]' : 'bg-[#F1E6CE] text-[#7A5B22]';
  return <main className="grid min-h-[100dvh] place-items-center bg-[#F7F4EF] px-5 text-center"><div className="max-w-md"><div className={`mx-auto grid h-16 w-16 place-items-center rounded-full ${tone}`}>{success ? <CheckCircle2 size={34} /> : pending ? <ShieldAlert size={32} /> : <Building2 size={30} />}</div><h1 className="mt-4 text-xl font-semibold text-[#241813]">{title}</h1><p className="mt-2 text-sm leading-6 text-[#6E5A4E]">{message}</p><p className="mt-5 text-xs text-[#9A8674]">Navrang Jewellers · Junagadh</p></div></main>;
}
