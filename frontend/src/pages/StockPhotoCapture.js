import React, { useState } from 'react';
import { Camera, ChevronLeft, Search, Tag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import AppLayout from '../components/AppLayout';
import StockImageField from '../features/stock/StockImageField';
import { supplierTagFieldsFromUrls, supplierTagUrlsFromItem } from '../features/stock/stockBatchUtils';
import { get, patch } from '../utils/api';

const inputCls = 'h-12 w-full rounded-xl border border-[#E7D9BE] bg-white px-3 text-base text-[#1F1612] outline-none transition focus:border-[#B58A3A] focus:ring-2 focus:ring-[#B58A3A]/15';

function fmtWeight(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(3)}g` : '—';
}

export default function StockPhotoCapture() {
  const navigate = useNavigate();
  const [tagInput, setTagInput] = useState('');
  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [imageUrls, setImageUrls] = useState([]);
  const [imageRotations, setImageRotations] = useState([]);
  const [supplierTagImages, setSupplierTagImages] = useState([]);
  const [supplierTagRotations, setSupplierTagRotations] = useState([]);

  async function findProduct(event) {
    event?.preventDefault();
    const tagNumber = Number(tagInput);
    if (!Number.isInteger(tagNumber) || tagNumber <= 0) {
      toast.error('Enter a valid tag number');
      return;
    }
    setLoading(true);
    try {
      const response = await get(`/stock/${tagNumber}`);
      const found = response.data || response;
      setItem(found);
      setImageUrls(found.image_urls || []);
      setImageRotations(found.image_rotations || []);
      setSupplierTagImages(supplierTagUrlsFromItem(found));
      setSupplierTagRotations(found.supplier_tag_image_rotations || []);
    } catch (error) {
      setItem(null);
      toast.error(error?.response?.data?.detail || `Tag #${tagNumber} was not found`);
    } finally {
      setLoading(false);
    }
  }

  async function savePhotos() {
    if (!item) return;
    setSaving(true);
    try {
      const tagFields = supplierTagFieldsFromUrls(supplierTagImages);
      const response = await patch(`/stock/${item.tag_number}`, {
        image_urls: imageUrls,
        image_rotations: imageRotations.slice(0, imageUrls.length),
        thumbnail_url: imageUrls[0] || null,
        supplier_tag_image_url: tagFields.supplier_tag_image_url || null,
        supplier_tag_image_urls: tagFields.supplier_tag_image_urls,
        supplier_tag_image_rotations: supplierTagRotations.slice(0, supplierTagImages.length),
      });
      const updated = response.data || response;
      setItem(updated);
      setImageUrls(updated.image_urls || []);
      setImageRotations(updated.image_rotations || []);
      setSupplierTagImages(supplierTagUrlsFromItem(updated));
      setSupplierTagRotations(updated.supplier_tag_image_rotations || []);
      toast.success(`Photos saved to tag #${updated.tag_number}`);
    } catch (error) {
      toast.error(error?.response?.data?.detail || 'Could not save photos');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout hideBottomNavigation>
      <div className="min-h-screen bg-[#FBF8F1] pb-28">
        <header className="sticky top-0 z-30 border-b border-[#E7D9BE] bg-[#5C0E1B] text-white">
          <div className="mx-auto flex max-w-xl items-center gap-3 px-4 py-3.5">
            <button type="button" onClick={() => navigate('/stock')} className="grid h-10 w-10 place-items-center rounded-full hover:bg-white/10" aria-label="Back to stock">
              <ChevronLeft size={20} />
            </button>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#D8BB7B]">Phone camera</p>
              <h1 className="text-lg font-semibold">Add stock photos</h1>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-xl px-4 py-5">
          <form onSubmit={findProduct} className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-[0_10px_28px_rgba(73,43,18,.05)]">
            <label className="mb-2 block text-xs font-semibold text-[#5C4A3F]">Navrang tag number</label>
            <div className="flex gap-2">
              <input
                className={`${inputCls} font-mono`}
                inputMode="numeric"
                pattern="[0-9]*"
                value={tagInput}
                onChange={(event) => setTagInput(event.target.value.replace(/\D/g, ''))}
                placeholder="e.g. 14301"
                autoFocus
              />
              <button type="submit" disabled={loading} className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#5C0E1B] text-white disabled:opacity-60" aria-label="Find product">
                <Search size={19} />
              </button>
            </div>
          </form>

          {item && (
            <section className="mt-4 space-y-4">
              <div className="rounded-card border border-[#E7D9BE] bg-card p-4 shadow-card">
                <div className="flex items-start gap-3">
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#F5EEDC] text-[#5C0E1B]"><Tag size={20} /></div>
                  <div className="min-w-0">
                    <h2 className="truncate text-base font-semibold text-[#1F1612]">{item.item_name}</h2>
                    <p className="mt-1 text-sm text-[#7A685C]">Tag #{item.tag_number} · {item.category || 'No category'}</p>
                    <p className="mt-1 text-xs text-[#9A8674]">Gross {fmtWeight(item.gross_weight_grams)} · Net {fmtWeight(item.net_weight_grams)} · {item.piece_count || 1} piece{item.piece_count === 1 ? '' : 's'}</p>
                  </div>
                </div>
              </div>

              <div className="space-y-5 rounded-card border border-[#E7D9BE] bg-card p-4 shadow-card">
                <StockImageField
                  label="Jewellery photos"
                  value={imageUrls}
                  rotations={imageRotations}
                  multiple
                  capture
                  onChange={setImageUrls}
                  onRotationsChange={setImageRotations}
                />
                <StockImageField
                  label="Supplier tag photo"
                  value={supplierTagImages}
                  rotations={supplierTagRotations}
                  showOptional
                  multiple
                  max={2}
                  capture
                  onChange={setSupplierTagImages}
                  onRotationsChange={setSupplierTagRotations}
                />
              </div>
            </section>
          )}
        </main>

        {item && (
          <div className="fixed bottom-0 left-0 right-0 z-[180] border-t border-[#E7D9BE] bg-[#FFFDF8]/95 px-4 pt-3 backdrop-blur-md" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}>
            <div className="mx-auto max-w-xl">
              <button type="button" onClick={savePhotos} disabled={saving} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#5C0E1B] px-4 py-3 text-sm font-semibold text-white disabled:opacity-50">
                <Camera size={18} /> {saving ? 'Saving photos...' : 'Save photos'}
              </button>
            </div>
          </div>
        )}
      </div>
    </AppLayout>
  );
}
