import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { post, put } from '../../../utils/api';
import TagEditor from './TagEditor';
import { BTN_PRIMARY, BTN_SECONDARY, FIELD, FIELD_LABEL } from '../theme';

const PREFIXES = ['', 'Mr.', 'Mrs.', 'Ms.', 'Shri', 'Smt.', 'Dr.'];
const RELIGIONS = ['', 'Hindu', 'Muslim', 'Jain', 'Christian', 'Sikh', 'Buddhist', 'Parsi', 'Other'];
const STATES = ['Gujarat', 'Maharashtra', 'Rajasthan', 'Delhi', 'Uttar Pradesh', 'Madhya Pradesh', 'Karnataka', 'Tamil Nadu', 'Telangana', 'Andhra Pradesh', 'Kerala', 'Punjab', 'Haryana', 'Bihar', 'West Bengal', 'Odisha', 'Assam', 'Jharkhand', 'Chhattisgarh', 'Goa', 'Himachal Pradesh', 'Uttarakhand', 'Jammu & Kashmir', 'Other'];
const CASTES = ['Patel', 'Patidar', 'Leuva Patel', 'Kadva Patel', 'Brahmin', 'Vania', 'Lohana', 'Darbar', 'Rajput', 'Koli', 'Vaghela', 'Rathod', 'Solanki', 'Parmar', 'Momin', 'Sheikh', 'Saiyed', 'Vora', 'Soni', 'Suthar'];

function blankForm() {
  return {
    prefix: '',
    name: '',
    father_name: '',
    contact: '',
    birthday: '',
    anniversary: '',
    address: '',
    village: '',
    city: '',
    state: 'Gujarat',
    pincode: '',
    religion: '',
    caste: '',
    business_name: '',
    gstin: '',
    aadhar: '',
    pan: '',
    tags: [],
  };
}

function fromCustomer(customer) {
  if (!customer) return blankForm();
  return {
    prefix: customer.prefix || '',
    name: customer.name || '',
    father_name: customer.father_name || '',
    contact: String(customer.contact || '').replace(/\D/g, '').slice(-10),
    birthday: customer.birthday || '',
    anniversary: customer.anniversary || '',
    address: customer.address || '',
    village: customer.village || '',
    city: customer.city || '',
    state: customer.state || 'Gujarat',
    pincode: customer.pincode || '',
    religion: customer.religion || customer.community || '',
    caste: customer.caste || '',
    business_name: customer.business_name || '',
    gstin: customer.gstin || '',
    aadhar: customer.aadhar || '',
    pan: customer.pan || '',
    tags: customer.tags || [],
  };
}

function Field({ label, required, children, hint }) {
  return (
    <label className="block min-w-0">
      <span className={FIELD_LABEL}>{label}{required ? ' *' : ''}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[#7E6C5C]">{hint}</span>}
    </label>
  );
}

export default function CustomerEditorDialog({ open, onOpenChange, customer, onSaved }) {
  const editing = Boolean(customer?.id);
  const [form, setForm] = useState(blankForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setForm(fromCustomer(customer));
      setError('');
    }
  }, [open, customer]);

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }));

  const save = async () => {
    if (!form.name.trim()) {
      setError('Name is required');
      return;
    }
    const phoneValid = !form.contact || /^[6-9]\d{9}$/.test(form.contact);
    const originalPhone = editing ? String(customer.contact || '').replace(/\D/g, '').slice(-10) : '';
    const keepingInvalidLegacyPhone = editing && form.contact && form.contact === originalPhone && !phoneValid;
    if (!phoneValid && !keepingInvalidLegacyPhone) {
      setError('Enter a 10-digit Indian mobile number, or leave it empty');
      return;
    }
    setSaving(true);
    setError('');
    const payload = {
      prefix: form.prefix || null,
      name: form.name.trim(),
      father_name: form.father_name.trim() || null,
      contact: form.contact || null,
      birthday: form.birthday || null,
      anniversary: form.anniversary || null,
      address: form.address.trim() || null,
      village: form.village.trim() || null,
      city: form.city.trim() || null,
      state: form.state || null,
      pincode: form.pincode.trim() || null,
      religion: form.religion.trim() || null,
      caste: form.caste.trim() || null,
      business_name: form.business_name.trim() || null,
      gstin: form.gstin.trim() || null,
      aadhar: form.aadhar.trim() || null,
      pan: form.pan.trim() || null,
      tags: form.tags,
    };
    // Non-admins see masked values. Omitting the key keeps the stored KYC value
    // instead of replacing it with null.
    if (/X/i.test(form.aadhar)) delete payload.aadhar;
    if (/X/i.test(form.pan)) delete payload.pan;
    if (keepingInvalidLegacyPhone) delete payload.contact;
    try {
      if (editing) await put(`/customers/${customer.id}`, payload);
      else await post('/customers', payload);
      toast.success(editing ? 'Customer updated' : 'Customer created');
      onOpenChange(false);
      onSaved?.();
    } catch (err) {
      const message = err?.sanitizedMessage || err?.response?.data?.detail || 'Could not save the customer';
      setError(typeof message === 'string' ? message : 'Could not save the customer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#2B1B12]/40 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-1.5rem)] max-w-[760px] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[20px] border border-[#E7DCC6] bg-[#FFFDF8] shadow-[0_30px_80px_-24px_rgba(43,27,18,0.55)] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0 data-[state=open]:zoom-in-95 data-[state=closed]:zoom-out-95">
          <div className="flex items-start justify-between gap-4 border-b border-[#E7DCC6] px-5 py-4">
            <div>
              <Dialog.Title className="font-['Space_Grotesk'] text-xl font-semibold tracking-[-0.02em] text-[#1F1612]">
                {editing ? 'Edit customer' : 'New customer'}
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-[11px] leading-5 text-[#7E6C5C]">
                {editing ? 'Changes are saved to the live customer record.' : 'Create one profile. A phone number can belong to only one active customer.'}
              </Dialog.Description>
            </div>
            <Dialog.Close className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#7E6C5C] hover:bg-[#F0E8D6]" aria-label="Close editor">
              <X className="h-4 w-4" aria-hidden="true" />
            </Dialog.Close>
          </div>

          <div className="overflow-y-auto px-5 py-4">
            {error && (
              <div role="alert" className="mb-3 rounded-xl border border-[#DCC3C3] bg-[#FBF1F1] px-3 py-2 text-[11px] font-medium text-[#8A1414]">
                {error}
              </div>
            )}

            <section>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[88px_1fr]">
                <Field label="Prefix">
                  <select value={form.prefix} onChange={(event) => set('prefix', event.target.value)} className={FIELD}>
                    {PREFIXES.map((value) => <option key={value} value={value}>{value || 'None'}</option>)}
                  </select>
                </Field>
                <Field label="Full name" required>
                  <input value={form.name} onChange={(event) => set('name', event.target.value)} className={FIELD} placeholder="e.g. Manishaben Basiya" autoFocus />
                </Field>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Father name">
                  <input value={form.father_name} onChange={(event) => set('father_name', event.target.value)} className={FIELD} placeholder="S/o name" />
                </Field>
                <Field label="Phone / WhatsApp" hint="10 digits, starts with 6-9">
                  <input
                    value={form.contact}
                    onChange={(event) => set('contact', event.target.value.replace(/\D/g, '').slice(0, 10))}
                    className={`${FIELD} font-mono`}
                    inputMode="numeric"
                    maxLength={10}
                    placeholder="98257 86760"
                  />
                </Field>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Birthday"><input type="date" value={form.birthday} onChange={(event) => set('birthday', event.target.value)} className={FIELD} /></Field>
                <Field label="Anniversary"><input type="date" value={form.anniversary} onChange={(event) => set('anniversary', event.target.value)} className={FIELD} /></Field>
              </div>
            </section>

            <section className="mt-4 border-t border-[#EFE6D6] pt-4">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Address</div>
              <Field label="Street or area">
                <input value={form.address} onChange={(event) => set('address', event.target.value)} className={FIELD} placeholder="House, street, area" />
              </Field>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Field label="Village / town">
                  <input value={form.village} onChange={(event) => set('village', event.target.value)} className={FIELD} />
                </Field>
                <Field label="City / district">
                  <input value={form.city} onChange={(event) => set('city', event.target.value)} className={FIELD} />
                </Field>
                <Field label="State">
                  <select value={form.state} onChange={(event) => set('state', event.target.value)} className={FIELD}>
                    {STATES.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </Field>
                <Field label="PIN code">
                  <input
                    value={form.pincode}
                    onChange={(event) => set('pincode', event.target.value.replace(/\D/g, '').slice(0, 6))}
                    className={`${FIELD} font-mono`}
                    inputMode="numeric"
                    maxLength={6}
                  />
                </Field>
              </div>
            </section>

            <section className="mt-4 border-t border-[#EFE6D6] pt-4">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7E6C5C]">Community and tags</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Religion">
                  <select value={form.religion} onChange={(event) => set('religion', event.target.value)} className={FIELD}>
                    {RELIGIONS.map((value) => <option key={value} value={value}>{value || 'Not recorded'}</option>)}
                    {form.religion && !RELIGIONS.includes(form.religion) && <option value={form.religion}>{form.religion}</option>}
                  </select>
                </Field>
                <Field label="Caste / community">
                  <input value={form.caste} onChange={(event) => set('caste', event.target.value)} className={FIELD} list="customer-caste-options" placeholder="Only when known" />
                  <datalist id="customer-caste-options">
                    {CASTES.map((value) => <option key={value} value={value} />)}
                  </datalist>
                </Field>
              </div>
              <div className="mt-3">
                <span className={FIELD_LABEL}>Manual tags</span>
                <TagEditor
                  tags={form.tags}
                  busy={saving}
                  onAdd={(tag) => set('tags', [...form.tags, tag])}
                  onRemove={(tag) => set('tags', form.tags.filter((value) => value !== tag))}
                />
              </div>
            </section>

            <details className="mt-4 border-t border-[#EFE6D6] pt-4">
              <summary className="cursor-pointer text-[11px] font-semibold text-[#5C0E1B]">Business and KYC details</summary>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Business name">
                  <input value={form.business_name} onChange={(event) => set('business_name', event.target.value)} className={FIELD} />
                </Field>
                <Field label="GSTIN">
                  <input
                    value={form.gstin}
                    onChange={(event) => set('gstin', event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15))}
                    className={`${FIELD} font-mono`}
                    maxLength={15}
                    placeholder="22AAAAA0000A1Z5"
                  />
                </Field>
                <Field label="Aadhar" hint="Non-admins see only the last 4 digits">
                  <input
                    value={form.aadhar}
                    onChange={(event) => set('aadhar', event.target.value.replace(/\D/g, '').slice(0, 12))}
                    className={`${FIELD} font-mono`}
                    inputMode="numeric"
                    maxLength={12}
                  />
                </Field>
                <Field label="PAN">
                  <input
                    value={form.pan}
                    onChange={(event) => set('pan', event.target.value.toUpperCase().slice(0, 10))}
                    className={`${FIELD} font-mono`}
                    maxLength={10}
                  />
                </Field>
              </div>
            </details>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E7DCC6] bg-[#FBF8F1] px-5 py-3">
            <Dialog.Close asChild>
              <button type="button" className={BTN_SECONDARY} disabled={saving}>Cancel</button>
            </Dialog.Close>
            <button type="button" onClick={save} disabled={saving} className={BTN_PRIMARY}>
              {saving ? 'Saving...' : editing ? 'Save changes' : 'Create customer'}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
