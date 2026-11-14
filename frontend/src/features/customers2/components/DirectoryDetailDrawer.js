import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ExternalLink, Link2, MapPin, Merge, MessageCircle, Pencil,
  Phone, ReceiptText, ScanSearch, Trash2, Unlink, Users, X, Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { get, post } from '../../../utils/api';
import { useAuth } from '../../../contexts/AuthContext';
import TagChips from './TagChips';
import TagEditor from './TagEditor';
import MergeCustomerDialog from './MergeCustomerDialog';
import DeleteCustomerDialog from './DeleteCustomerDialog';
import MobileQuickActions from './MobileQuickActions';
import { cityLabel, fmtDate, fmtMoney, fmtPhone, initials, whatsappHref } from '../lib/format';
import { BTN_PRIMARY, BTN_SECONDARY } from '../theme';

function Section({ title, action, children }) {
  return (
    <section className="border-t border-[#EFE6D6] px-5 py-4 first:border-t-0">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function InfoRow({ label, value, mono = false, muted = false }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1 text-[11px]">
      <span className="shrink-0 text-[#7E6C5C]">{label}</span>
      <span className={`min-w-0 text-right ${mono ? 'font-mono' : ''} ${muted ? 'text-[#7E6C5C]' : 'font-medium text-[#1F1612]'}`}>
        {value || 'Not recorded'}
      </span>
    </div>
  );
}

export default function DirectoryDetailDrawer({
  open,
  customer,
  duplicateGroups = [],
  onOpenChange,
  onEdit,
  onAddHousehold,
  onReviewDuplicates,
  onManualMerge,
  onTagsChanged,
  onRefresh,
}) {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  const [full, setFull] = useState(null);
  const [loadedFor, setLoadedFor] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [memberLoading, setMemberLoading] = useState(false);
  const [error, setError] = useState('');
  const [tagBusy, setTagBusy] = useState(false);
  const [unlinking, setUnlinking] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);

  // Keep the directory row's computed fields (invoices, auto tags, family size)
  // while the full record fills in the editable identity fields.
  const customerId = customer?.id;
  const data = { ...(customer || {}), ...(loadedFor === customerId && full ? full : {}) };

  useEffect(() => {
    if (!open || !customerId) return undefined;
    const controller = new AbortController();
    setFull(null);
    setLoadedFor(null);
    setMembers([]);
    setError('');
    setLoading(true);
    get(`/customers/${customerId}`, { params: { firm_id: 'NJ' }, signal: controller.signal })
      .then((response) => {
        setFull(response.data);
        setLoadedFor(customerId);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err?.sanitizedMessage || 'Could not load the full profile');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, customerId]);

  useEffect(() => {
    if (!open || !customer?.family_id) {
      setMembers([]);
      return undefined;
    }
    const controller = new AbortController();
    setMemberLoading(true);
    get('/customers/families', {
      params: { family_id: customer.family_id, firm_id: 'NJ' },
      signal: controller.signal,
    })
      .then((response) => {
        const group = response.data?.families?.[0];
        setMembers(group?.members || []);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMembers([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setMemberLoading(false);
      });
    return () => controller.abort();
  }, [open, customer?.family_id]);

  if (!customer) return null;

  const autoTags = customer.auto_tags || [];
  const phone = data.contact || customer.contact;
  const phoneOk = Boolean(whatsappHref(phone));
  const mergedCount = customer.merged_count || data.merged_count || 0;
  const duplicateGroup = duplicateGroups.find((group) => group.members?.some((member) => member.id === customer.id));
  const otherMembers = members.filter((member) => member.id !== customer.id);
  const familySize = members.length || customer.family_size || 0;

  const changeTags = async ({ add = [], remove = [] }) => {
    setTagBusy(true);
    try {
      await post('/customers/tags', { customer_ids: [customer.id], add, remove });
      const current = data.tags || [];
      const next = current.filter((tag) => !remove.includes(tag));
      add.forEach((tag) => { if (!next.includes(tag)) next.push(tag); });
      setFull((previous) => ({ ...(previous || customer), tags: next }));
      toast.success('Tags updated');
      onTagsChanged?.();
    } catch (err) {
      toast.error(err?.sanitizedMessage || 'Could not update tags');
    } finally {
      setTagBusy(false);
    }
  };

  const unlink = async () => {
    if (unlinking) return;
    if (!window.confirm(`Remove ${data.name} from this household?\n\nThe person stays in the directory. The household link and its WhatsApp grouping are removed.`)) return;
    setUnlinking(true);
    try {
      await post('/customers/families/unlink', { customer_ids: [customer.id] });
      toast.success('Household link removed');
      setMembers([]);
      setFull((previous) => ({ ...(previous || customer), family_id: null }));
      onRefresh?.();
    } catch (err) {
      toast.error(err?.sanitizedMessage || 'Could not remove the household link');
    } finally {
      setUnlinking(false);
    }
  };

  // Hand the chosen pair to the existing review dialog. It already shows the
  // side-by-side comparison, the phone-conflict switch and the server's refusal
  // reasons, so a manual merge goes through exactly the same checks.
  const mergeWith = (candidate) => {
    if (!candidate) return;
    setMergeOpen(false);
    (onManualMerge || onReviewDuplicates)?.({
      members: [data, candidate],
      keeper_suggestion: data.id,
      manual: true,
      reasons: [],
    });
  };

  const afterDelete = () => {
    setDeleteOpen(false);
    onOpenChange?.(false);
    onRefresh?.();
  };

  return (
    <>
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#2B1B12]/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed inset-y-0 right-0 z-[65] flex h-full w-full max-w-[480px] flex-col border-l border-[#E7DCC6] bg-[#FFFDF8] shadow-[-24px_0_60px_-30px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:slide-in-from-right data-[state=closed]:slide-out-to-right data-[state=open]:duration-200 data-[state=closed]:duration-150">
          <div className="flex items-start justify-between gap-3 border-b border-[#E7DCC6] bg-[#FBF8F1] px-5 py-4">
            <div className="flex min-w-0 items-start gap-3">
              <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#F0E8D6] font-['Space_Grotesk'] text-[13px] font-semibold text-[#5C0E1B]">
                {initials(data.name)}
              </div>
              <div className="min-w-0">
                <Dialog.Title className="truncate font-['Space_Grotesk'] text-lg font-semibold tracking-[-0.02em] text-[#1F1612]">
                  {data.name}
                </Dialog.Title>
                <Dialog.Description className="sr-only">Customer profile details</Dialog.Description>
                <div className="mt-0.5 truncate text-[11px] text-[#7E6C5C]">
                  {[data.father_name ? `S/o ${data.father_name}` : '', cityLabel(data)].filter(Boolean).join(', ') || 'No father or city on file'}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                  <TagChips autoTags={autoTags} tags={[]} max={3} size="xs" />
                  {mergedCount > 0 && (
                    <span className="rounded-full border border-[#DCC3C3] bg-[#F8EEEE] px-1.5 py-0.5 text-[11px] font-semibold text-[#5C0E1B]">
                      {mergedCount} merged
                    </span>
                  )}
                </div>
              </div>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close customer details">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="flex-1 overflow-y-auto">
            {error && (
              <div role="alert" className="mx-5 mt-4 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}. Showing the directory row.
              </div>
            )}
            {loading && (
              <div className="mx-5 mt-4 space-y-2">
                <div className="h-3 w-40 animate-pulse rounded bg-[#F1E9D9]" />
                <div className="h-3 w-56 animate-pulse rounded bg-[#F1E9D9]" />
              </div>
            )}

            <Section title="Contact">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-mono text-[16px] font-semibold text-[#1F1612]">
                    {phoneOk ? fmtPhone(phone) : <span className="font-sans text-[12px] font-normal text-[#7E6C5C]">No usable phone number</span>}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#7E6C5C]">
                    {phoneOk ? 'WhatsApp-ready number' : 'Add a 10-digit mobile to message this customer'}
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {phoneOk && (
                    <>
                      <a href={`tel:${String(phone).replace(/\D/g, '').slice(-10)}`} className={BTN_SECONDARY} aria-label="Call customer">
                        <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                      <a href={whatsappHref(phone)} target="_blank" rel="noreferrer" className={BTN_SECONDARY} aria-label="Message customer on WhatsApp">
                        <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </>
                  )}
                </div>
              </div>
              <div className="mt-3 flex items-start gap-2 text-[11px] leading-5 text-[#5B4A3E]">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#7E6C5C]" aria-hidden="true" />
                <span>
                  {Array.from(new Set([data.address, data.village, data.city, data.state].filter(Boolean))).join(', ') || 'No address on file'}
                  {data.pincode ? ` - ${data.pincode}` : ''}
                </span>
              </div>
            </Section>

            <Section
              title="Household"
              action={(
                <div className="flex items-center gap-3">
                  {data.family_id && (
                    <Link to={`/households/${encodeURIComponent(data.family_id)}`} className="text-[11px] font-semibold text-[#5C0E1B] hover:underline">
                      Open 360
                    </Link>
                  )}
                  <Link to="/customer-families" className="text-[11px] font-medium text-[#5C0E1B] hover:underline">
                    Manage all
                  </Link>
                </div>
              )}
            >
              {memberLoading ? (
                <div className="space-y-1.5">
                  <div className="h-8 animate-pulse rounded-lg bg-[#F1E9D9]" />
                  <div className="h-8 animate-pulse rounded-lg bg-[#F1E9D9]" />
                </div>
              ) : otherMembers.length > 0 ? (
                <div className="space-y-1.5">
                  {otherMembers.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => {
                        onOpenChange(false);
                        navigate(`/customer/${member.id}`);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl border border-[#E7DCC6] bg-white px-2.5 py-2 text-left transition-colors hover:border-[#B58A3A]"
                    >
                      <div className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F0E8D6] text-[11px] font-semibold text-[#5C0E1B]">
                        {initials(member.name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold text-[#1F1612]">{member.name}</div>
                        <div className="truncate text-[11px] text-[#7E6C5C]">
                          {[member.contact ? fmtPhone(member.contact) : 'No number', member.city || 'Unknown'].join(', ')}
                        </div>
                      </div>
                    </button>
                  ))}
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#7E6C5C]">{familySize} people in this household</span>
                    <button type="button" onClick={unlink} disabled={unlinking} className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8A1414] hover:underline disabled:opacity-40">
                      <Unlink className="h-3 w-3" aria-hidden="true" />
                      Leave household
                    </button>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="flex items-center gap-2 rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2 text-[11px] text-[#5B4A3E]">
                    <Users className="h-3.5 w-3.5 text-[#B58A3A]" aria-hidden="true" />
                    Not linked to a household. One campaign message per household depends on this link.
                  </div>
                </div>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => onAddHousehold?.(customer)} className={`${BTN_SECONDARY} w-full`}>
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  {otherMembers.length > 0 ? 'Add person' : 'Join household'}
                </button>
                <button
                  type="button"
                  onClick={() => setMergeOpen(true)}
                  className={`${BTN_SECONDARY} w-full`}
                  aria-label={`Merge ${data.name} with another customer`}
                >
                  <Merge className="h-3.5 w-3.5" aria-hidden="true" />
                  Merge
                </button>
              </div>
            </Section>

            <Section title="Legacy mapping">
              <div className="grid grid-cols-2 gap-x-4">
                <InfoRow label="Omunim id" value={data.munim_user_id ? `#${data.munim_user_id}` : 'Not linked'} mono={Boolean(data.munim_user_id)} muted={!data.munim_user_id} />
                <InfoRow label="Old bills" value={String(data.legacy_invoice_count || 0)} mono />
                <InfoRow label="Last old bill" value={data.legacy_last_invoice_date ? fmtDate(data.legacy_last_invoice_date) : 'None'} mono />
                <InfoRow label="Navrang bills" value={String(data.total_invoices || 0)} mono />
                <InfoRow label="Navrang spend" value={fmtMoney(data.total_purchases)} mono />
                <InfoRow label="Created" value={data.created_at ? fmtDate(data.created_at, { long: true }) : 'Unknown'} />
                <InfoRow label="Firm" value={data.firm_id || 'NJ'} />
              </div>
              {data.source_note && (
                <div className="mt-2 rounded-xl border border-[#E7DCC6] bg-[#FBF8F1] px-3 py-2 text-[11px] leading-4 text-[#5B4A3E]">
                  {data.source_note}
                </div>
              )}
              {!data.munim_user_id && (
                <div className="mt-2 text-[11px] leading-4 text-[#7E6C5C]">
                  Created in Navrang. No Omunim customer id is linked to this profile.
                </div>
              )}
              {data.tags?.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1">
                  {data.tags.map((tag) => (
                    <span key={tag} className="rounded-full border border-[#E7DCC6] bg-white px-2 py-0.5 text-[11px] font-medium text-[#5B4A3E]">{tag}</span>
                  ))}
                </div>
              )}
            </Section>

            <Section title="Manual tags">
              <TagEditor
                tags={data.tags || []}
                busy={tagBusy}
                onAdd={(tag) => changeTags({ add: [tag] })}
                onRemove={(tag) => changeTags({ remove: [tag] })}
              />
            </Section>

            <Section title="Duplicate review">
              {duplicateGroup ? (
                <div className="rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] p-3">
                  <div className="flex items-start gap-2 text-[11px] leading-4 text-[#8A1414]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    This profile is in one candidate duplicate group. Review it before merging.
                  </div>
                  <div className="mt-1 text-[11px] text-[#7E6C5C]">
                    {duplicateGroup.reasons?.join(', ')}
                  </div>
                  <button type="button" onClick={() => onReviewDuplicates?.(duplicateGroup)} className={`${BTN_SECONDARY} mt-2 w-full`}>
                    <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
                    Review duplicate
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#7E6C5C]">
                  <span>No duplicate candidate found for this profile.</span>
                  <button type="button" onClick={() => onReviewDuplicates?.(null)} className="font-medium text-[#5C0E1B] hover:underline">Scan all</button>
                </div>
              )}
            </Section>

            <Section title="Recent activity">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 text-[#5B4A3E]">
                  <ReceiptText className="h-3.5 w-3.5 text-[#7E6C5C]" aria-hidden="true" />
                  <span>{data.total_invoices || 0} Navrang {data.total_invoices === 1 ? 'bill' : 'bills'}</span>
                </div>
                <span className="font-mono text-[11px] text-[#7E6C5C]">
                  {data.last_purchase_at ? fmtDate(data.last_purchase_at) : 'No purchase yet'}
                </span>
              </div>
            </Section>

            {isAdmin() && (
              <Section title="Danger zone">
                <p className="text-[11px] leading-4 text-[#7E6C5C]">
                  Erase this profile and the balances attached to it. Bills already issued stay in your books.
                </p>
                <button type="button" onClick={() => setDeleteOpen(true)} className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#DCC3C3] bg-[#F8EEEE] px-3 text-[12px] font-semibold text-[#8A1414] transition-colors hover:bg-[#F3E0E0]">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete permanently
                </button>
              </Section>
            )}
          </div>

          <div className="flex gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <button
              type="button"
              onClick={() => setQuickOpen(true)}
              className={`${BTN_SECONDARY} md:hidden`}
              aria-label="Open quick actions"
            >
              <Zap className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => onEdit?.(data)} className={`${BTN_PRIMARY} flex-1`}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Edit customer
            </button>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                navigate(`/customer/${customer.id}`);
              }}
              className={BTN_SECONDARY}
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              360
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    <MergeCustomerDialog
      open={mergeOpen}
      onOpenChange={setMergeOpen}
      customer={data}
      onChosen={mergeWith}
    />
    <DeleteCustomerDialog
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      customer={data}
      onDeleted={afterDelete}
    />
    {quickOpen && (
      <MobileQuickActions
        customer={{ ...data, phone: data.contact }}
        onAddAddress={() => {
          setQuickOpen(false);
          onOpenChange?.(false);
          navigate('/customers/address-queue');
        }}
        onMerge={() => {
          setQuickOpen(false);
          setMergeOpen(true);
        }}
        onClose={() => setQuickOpen(false)}
      />
    )}
    </>
  );
}
