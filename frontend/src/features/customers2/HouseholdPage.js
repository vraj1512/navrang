import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Clock,
  Home,
  IndianRupee,
  LogOut,
  MessageCircle,
  Pencil,
  Phone,
  Receipt,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import AppLayout from '../../components/AppLayout';
import { get, post } from '../../utils/api';
import { RELIGIONS, casteSuggestions } from '../../data/community';
import { cityLabel, fmtDate, fmtMoney, fmtNumber, fmtPhone, initials, whatsappHref } from './lib/format';
import {
  BTN_GHOST,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CHIP,
  FIELD,
  FIELD_LABEL,
  FOCUS,
  SURFACE,
  SURFACE_SOFT,
} from './theme';

function groupLabel(data) {
  if (data.group_mixed) return 'Mixed group';
  const parts = [data.religion, data.caste].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Group not set';
}

function GroupBadge({ data }) {
  const unset = !data.group_mixed && !data.religion && !data.caste;
  const tone = data.group_mixed
    ? 'border-[#B58A3A]/50 bg-[#F0E8D6] text-[#5B4A3E]'
    : unset
      ? 'border-[#D8CDBB] bg-[#FFFDF8] text-[#7E6C5C]'
      : 'border-[#B58A3A]/40 bg-[#FFFDF8] text-[#5C0E1B]';
  return (
    <span className={`${CHIP} ${tone}`} title={data.group_mixed ? 'Members disagree on religion or caste' : undefined}>
      {groupLabel(data)}
    </span>
  );
}

function MoneyCard({ icon: Icon, label, value, hint, emphasis = false }) {
  return (
    <div className={`${SURFACE} p-3.5 sm:p-4`}>
      <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#7E6C5C]">
        <Icon size={13} aria-hidden="true" />
        {label}
      </div>
      <div className={`mt-1.5 font-['Space_Grotesk'] text-[20px] font-semibold leading-none tracking-[-0.02em] sm:text-[24px] ${emphasis ? 'text-[#5C0E1B]' : 'text-[#1F1612]'}`}>
        {value}
      </div>
      {hint ? <div className="mt-1.5 text-[11px] leading-snug text-[#7E6C5C]">{hint}</div> : null}
    </div>
  );
}

function MemberCard({ member, onLeave, busy }) {
  const location = [member.village, member.city, member.state, member.pincode]
    .map((part) => String(part || '').trim())
    .filter((part) => part && part.toUpperCase() !== 'NA')
    .filter((part, index, all) => all.indexOf(part) === index)
    .join(', ');
  const wa = whatsappHref(member.contact);
  return (
    <div className={`${SURFACE} flex flex-col gap-3 p-3.5 sm:p-4`}>
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F0E8D6] font-['Space_Grotesk'] text-[13px] font-semibold text-[#5C0E1B]">
          {initials(member.name)}
        </div>
        <div className="min-w-0 flex-1">
          <Link
            to={`/customer/${encodeURIComponent(member.id)}`}
            className={`block truncate font-['Space_Grotesk'] text-[15px] font-semibold text-[#1F1612] underline-offset-4 hover:text-[#5C0E1B] hover:underline ${FOCUS}`}
          >
            {member.name || 'Unnamed customer'}
          </Link>
          <div className="mt-0.5 truncate text-xs text-[#7E6C5C]">
            {member.father_name ? `S/o ${member.father_name}` : 'Father name not recorded'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onLeave(member)}
          disabled={busy}
          className={`${BTN_GHOST} shrink-0 !text-[#8A1414] hover:!bg-[#F8EEEE] ${FOCUS}`}
          title={`Remove ${member.name || 'this member'} from the household`}
          aria-label={`Leave household: ${member.name || member.id}`}
        >
          <LogOut size={14} />
          Leave
        </button>
      </div>

      <div className="grid gap-1.5 text-xs text-[#5B4A3E]">
        <div className="flex items-center gap-1.5">
          <Home size={13} className="shrink-0 text-[#B58A3A]" aria-hidden="true" />
          <span className="truncate">{location || 'No address'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <IndianRupee size={13} className="shrink-0 text-[#B58A3A]" aria-hidden="true" />
          <span>Legacy spend {fmtMoney(member.legacy_total_spend)}</span>
          {member.munim_user_id ? (
            <span className="ml-auto shrink-0 rounded-full border border-[#D8CDBB] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] text-[#7E6C5C]">
              Omunim
            </span>
          ) : null}
        </div>
      </div>

      {member.contact ? (
        <div className="flex items-center gap-1.5 border-t border-[#EFE6D6] pt-2.5">
          <span className="font-['Space_Grotesk'] text-xs text-[#2B1B12]">{fmtPhone(member.contact)}</span>
          <a
            href={`tel:${member.contact}`}
            className={`${BTN_GHOST} ml-auto ${FOCUS}`}
            aria-label={`Call ${member.name || member.contact}`}
          >
            <Phone size={13} /> Call
          </a>
          {wa ? (
            <a
              href={wa}
              target="_blank"
              rel="noreferrer"
              className={`${BTN_GHOST} ${FOCUS}`}
              aria-label={`WhatsApp ${member.name || member.contact}`}
            >
              <MessageCircle size={13} /> WhatsApp
            </a>
          ) : null}
        </div>
      ) : (
        <div className="border-t border-[#EFE6D6] pt-2.5 text-[11px] text-[#7E6C5C]">No phone number</div>
      )}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading household">
      <div className={`${SURFACE} h-24 animate-pulse bg-[#FFFDF8]`} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => <div key={key} className={`${SURFACE} h-24 animate-pulse bg-[#FFFDF8]`} />)}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {[0, 1].map((key) => <div key={key} className={`${SURFACE} h-36 animate-pulse bg-[#FFFDF8]`} />)}
      </div>
    </div>
  );
}

export default function HouseholdPage() {
  const { familyId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ religion: '', caste: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!familyId) {
      setError('Household not found');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await get(`/customers/families/${encodeURIComponent(familyId)}`);
      const payload = response?.data || response;
      setData(payload || null);
      if (!payload) setError('Household not found');
    } catch (requestError) {
      if (requestError?.response?.status === 404) {
        setError('This household has no active members.');
      } else {
        setError(requestError?.sanitizedMessage || 'Could not load this household.');
      }
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [familyId]);

  useEffect(() => { load(); }, [load]);

  const contacts = useMemo(() => {
    const seen = new Set();
    return (data?.contacts || []).filter((contact) => {
      const key = String(contact || '').replace(/\D/g, '');
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [data]);

  const openEditor = () => {
    setForm({ religion: data?.religion || '', caste: data?.caste || '' });
    setEditing(true);
  };

  const saveGroup = async (event) => {
    event.preventDefault();
    if (!data) return;
    if (data.group_mixed && !window.confirm(
      'This household has members with different religion or caste. Saving will make every member match this one group. Continue?',
    )) return;
    setBusy(true);
    try {
      await post('/customers/families/group', {
        family_id: data.family_id,
        religion: form.religion || '',
        caste: form.caste || '',
      });
      toast.success('Household group updated');
      setEditing(false);
      await load();
    } catch (requestError) {
      toast.error(requestError?.response?.data?.detail || requestError?.sanitizedMessage || 'Could not save the household group');
    } finally {
      setBusy(false);
    }
  };

  const leaveHousehold = async (member) => {
    if (!data || busy) return;
    if (!window.confirm(`Remove ${member.name || 'this customer'} from this household?`)) return;
    setBusy(true);
    try {
      await post('/customers/families/unlink', { customer_ids: [member.id] });
      toast.success(`${member.name || 'Customer'} left the household`);
      if (data.member_count <= 1) {
        navigate('/customer-families');
        return;
      }
      await load();
    } catch (requestError) {
      toast.error(requestError?.response?.data?.detail || requestError?.sanitizedMessage || 'Could not remove this member');
    } finally {
      setBusy(false);
    }
  };

  const religionOptions = useMemo(() => {
    const options = [...RELIGIONS];
    if (form.religion && !options.includes(form.religion)) options.push(form.religion);
    return options;
  }, [form.religion]);

  const casteOptions = useMemo(() => {
    const options = casteSuggestions(form.religion);
    if (form.caste && !options.includes(form.caste)) options.push(form.caste);
    return options;
  }, [form.religion, form.caste]);

  return (
    <AppLayout>
      <div className="min-h-full bg-[#F7F4EF]">
        <div className="mx-auto w-full max-w-6xl px-4 py-5 pb-24 md:px-8 md:py-7 md:pb-10">
          <nav className="flex items-center gap-2 text-xs text-[#7E6C5C]" aria-label="Breadcrumb">
            <Link to="/customers" className={`rounded hover:text-[#5C0E1B] hover:underline ${FOCUS}`}>Customers</Link>
            <span aria-hidden="true">/</span>
            <Link to="/customer-families" className={`rounded hover:text-[#5C0E1B] hover:underline ${FOCUS}`}>
              Families &amp; Communities
            </Link>
            <span aria-hidden="true">/</span>
            <span className="truncate text-[#2B1B12]">{data?.name || 'Household'}</span>
          </nav>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Link to="/customer-families" className={`${BTN_SECONDARY} ${FOCUS}`}>
              <ArrowLeft size={15} /> Back to households
            </Link>
          </div>

          {loading ? <div className="mt-5"><LoadingState /></div> : null}

          {!loading && error ? (
            <div className={`${SURFACE} mt-5 p-6 text-center`} role="alert">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#F8EEEE] text-[#8A1414]">
                <AlertTriangle size={22} />
              </div>
              <h1 className="mt-3 font-['Space_Grotesk'] text-lg font-semibold text-[#1F1612]">Household unavailable</h1>
              <p className="mt-1 text-sm text-[#7E6C5C]">{error}</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={load} className={`${BTN_SECONDARY} ${FOCUS}`}>Try again</button>
                <Link to="/customer-families" className={`${BTN_PRIMARY} ${FOCUS}`}>All households</Link>
              </div>
            </div>
          ) : null}

          {!loading && !error && data ? (
            <>
              <header className={`${SURFACE} mt-5 p-4 sm:p-5`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="font-['Space_Grotesk'] text-[22px] font-semibold leading-tight tracking-[-0.02em] text-[#1F1612] sm:text-[26px]">
                        {data.name || 'Unnamed household'}
                      </h1>
                      <GroupBadge data={data} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5B4A3E]">
                      <span className="inline-flex items-center gap-1">
                        <Users size={13} className="text-[#B58A3A]" aria-hidden="true" />
                        {data.member_count} {data.member_count === 1 ? 'member' : 'members'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Home size={13} className="text-[#B58A3A]" aria-hidden="true" />
                        {cityLabel(data.members?.[0] || {})}
                      </span>
                      <span className="font-mono text-[11px] text-[#7E6C5C]">ID {data.family_id}</span>
                    </div>
                  </div>
                  <button type="button" onClick={openEditor} className={`${BTN_SECONDARY} shrink-0 ${FOCUS}`}>
                    <Pencil size={14} /> Edit group
                  </button>
                </div>

                {!data.has_address ? (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#B58A3A]/50 bg-[#F0E8D6] px-3 py-2 text-xs text-[#5B4A3E]" role="status">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0 text-[#B58A3A]" aria-hidden="true" />
                    <span>No address recorded for this household. Delivery and WhatsApp campaigns may not reach them reliably.</span>
                  </div>
                ) : null}

                {data.group_mixed ? (
                  <div className="mt-2 flex items-start gap-2 rounded-xl border border-[#DCC3C3] bg-[#F8EEEE] px-3 py-2 text-xs text-[#8A1414]" role="status">
                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span>Members disagree on religion or caste. Edit the group only if the household truly shares one.</span>
                  </div>
                ) : null}

                {editing ? (
                  <form onSubmit={saveGroup} className={`${SURFACE_SOFT} mt-4 p-3 sm:p-4`}>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className={FIELD_LABEL}>Religion</span>
                        <select
                          className={FIELD}
                          value={form.religion}
                          onChange={(event) => setForm((previous) => ({ ...previous, religion: event.target.value }))}
                        >
                          {religionOptions.map((option) => (
                            <option key={option || 'blank'} value={option}>{option || 'Not set'}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className={FIELD_LABEL}>Caste</span>
                        <input
                          className={FIELD}
                          value={form.caste}
                          onChange={(event) => setForm((previous) => ({ ...previous, caste: event.target.value }))}
                          list="household-caste-suggestions"
                          placeholder="e.g. Patel"
                          maxLength={100}
                        />
                        <datalist id="household-caste-suggestions">
                          {casteOptions.filter(Boolean).map((option) => <option key={option} value={option} />)}
                        </datalist>
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="submit" disabled={busy} className={`${BTN_PRIMARY} ${FOCUS}`}>
                        <Check size={15} /> {busy ? 'Saving…' : 'Save group'}
                      </button>
                      <button type="button" onClick={() => setEditing(false)} disabled={busy} className={`${BTN_SECONDARY} ${FOCUS}`}>
                        <X size={15} /> Cancel
                      </button>
                    </div>
                    <p className="mt-2 text-[11px] leading-snug text-[#7E6C5C]">
                      Saving replaces the group on every member. A blank field clears it.
                    </p>
                  </form>
                ) : null}
              </header>

              <section aria-label="Household money" className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <MoneyCard
                  icon={IndianRupee}
                  label="Spend"
                  value={fmtMoney(data.total_purchases)}
                  hint={data.total_legacy_spend ? `+ ${fmtMoney(data.total_legacy_spend)} legacy` : 'Finalized invoices'}
                  emphasis
                />
                <MoneyCard
                  icon={Receipt}
                  label="Udhar"
                  value={fmtMoney(data.udhar_balance)}
                  hint={data.udhar_balance > 0 ? 'Outstanding balance' : 'Nothing pending'}
                />
                <MoneyCard
                  icon={Receipt}
                  label="Invoices"
                  value={fmtNumber(data.total_invoices)}
                  hint="Finalized"
                />
                <MoneyCard
                  icon={Clock}
                  label="Last purchase"
                  value={data.last_purchase_at ? fmtDate(data.last_purchase_at, { long: true }) : 'Never'}
                  hint={data.last_purchase_at ? 'Most recent invoice' : 'No purchase recorded'}
                />
              </section>

              <section aria-label="Household members" className="mt-6">
                <div className="flex items-end justify-between gap-2">
                  <h2 className="font-['Space_Grotesk'] text-[15px] font-semibold text-[#1F1612]">
                    Members <span className="text-[#7E6C5C]">({data.member_count})</span>
                  </h2>
                  <span className="text-[11px] text-[#7E6C5C]">One WhatsApp message per household</span>
                </div>
                <div className="mt-2 grid gap-3 md:grid-cols-2">
                  {data.members.map((member) => (
                    <MemberCard key={member.id} member={member} onLeave={leaveHousehold} busy={busy} />
                  ))}
                </div>
              </section>

              <section aria-label="Household contacts" className={`${SURFACE} mt-6 p-3.5 sm:p-4`}>
                <h2 className="font-['Space_Grotesk'] text-[15px] font-semibold text-[#1F1612]">Contacts</h2>
                {contacts.length === 0 ? (
                  <p className="mt-2 text-sm text-[#7E6C5C]">No phone number recorded for this household.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-[#EFE6D6]">
                    {contacts.map((contact) => {
                      const wa = whatsappHref(contact);
                      return (
                        <li key={contact} className="flex flex-wrap items-center gap-2 py-2.5">
                          <span className="font-['Space_Grotesk'] text-sm text-[#2B1B12]">{fmtPhone(contact)}</span>
                          <div className="ml-auto flex items-center gap-1.5">
                            <a href={`tel:${contact}`} className={`${BTN_GHOST} ${FOCUS}`} aria-label={`Call ${fmtPhone(contact)}`}>
                              <Phone size={13} /> Call
                            </a>
                            {wa ? (
                              <a
                                href={wa}
                                target="_blank"
                                rel="noreferrer"
                                className={`${BTN_GHOST} ${FOCUS}`}
                                aria-label={`WhatsApp ${fmtPhone(contact)}`}
                              >
                                <MessageCircle size={13} /> WhatsApp
                              </a>
                            ) : (
                              <span className="px-1 text-[11px] text-[#7E6C5C]">Not a mobile number</span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <div className="mt-6 flex flex-wrap gap-2">
                <Link to="/customer-families" className={`${BTN_SECONDARY} ${FOCUS}`}>
                  <ArrowLeft size={15} /> Back to /customer-families
                </Link>
                {busy ? <span className="self-center text-[11px] text-[#7E6C5C]">Working…</span> : null}
              </div>
            </>
          ) : null}

          {!loading && !error && !data ? (
            <div className={`${SURFACE} mt-5 p-6 text-center`}>
              <h1 className="font-['Space_Grotesk'] text-lg font-semibold text-[#1F1612]">No household data</h1>
              <p className="mt-1 text-sm text-[#7E6C5C]">This household has no active members.</p>
              <Link to="/customer-families" className={`${BTN_PRIMARY} mt-4 ${FOCUS}`}>All households</Link>
            </div>
          ) : null}
        </div>
      </div>
    </AppLayout>
  );
}