import React, { useRef, useState } from 'react';
import { Camera, FolderOpen, ImagePlus, Loader2, RotateCw, X } from 'lucide-react';
import { del, postFormData } from '../../utils/api';
import { compressImageFile } from '../../utils/imageCompress';
import { convertToApiUrl, getImageKey } from '../../utils/imageUtils';
import { toast } from 'sonner';
import StockPhotoPickerModal from './StockPhotoPickerModal';

export default function StockImageField({ label, value, onChange, rotations = [], onRotationsChange, multiple = false, max = multiple ? 5 : 1, required = false, showOptional = false, invalid = false, deleteOnRemove = false, capture = false }) {
  const inputRef = useRef(null);
  const replaceIndexRef = useRef(null);
  const [uploading, setUploading] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const urls = multiple ? (value || []) : (value ? [value] : []);
  const maxPhotos = Math.max(1, Number(max) || (multiple ? 5 : 1));
  const rotationAt = (index) => {
    const rotation = Number(rotations?.[index]);
    return [0, 90, 180, 270].includes(rotation) ? rotation : 0;
  };

  function openFilePicker(replaceIndex = null) {
    replaceIndexRef.current = replaceIndex;
    inputRef.current?.click();
  }

  async function upload(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    const replaceIndex = replaceIndexRef.current;
    replaceIndexRef.current = null;
    const replacing = Number.isInteger(replaceIndex);
    const availableSlots = replacing ? 1 : (multiple ? Math.max(0, maxPhotos - urls.length) : 1);
    const selectedFiles = files.slice(0, availableSlots);
    if (!selectedFiles.length) return;
    // No size rejection here: modern phones (S25 Ultra 200MP) shoot photos
    // well over 10MB. Compress FIRST, then check the compressed result.
    setUploading(true);
    const toastId = toast.loading('Compressing photo...');
    try {
      const uploaded = [];
      for (const file of selectedFiles) {
        // Shared app-wide compressor: never throws, returns the original on
        // failure. Keeps hallmark stamps readable at ~0.9MB / 1800px.
        const compressed = await compressImageFile(file);
        if (compressed.size > 10 * 1024 * 1024) {
          throw new Error('Photo is still over 10 MB after compression. Please retake it at a lower camera resolution.');
        }
        toast.loading('Uploading photo...', { id: toastId });
        const form = new FormData();
        // Use the compressed blob's own type: re-encoding may switch formats
        // (e.g. HEIC -> JPEG), and labeling it with the original type would
        // make the server reject or mis-store it.
        form.append('file', new File([compressed], file.name, {
          type: compressed.type || file.type,
          lastModified: Date.now(),
        }));
        const result = await postFormData('/upload', form);
        uploaded.push(result.url);
      }
      const nextUrls = replacing
        ? urls.map((url, index) => (index === replaceIndex ? uploaded[0] : url))
        : (multiple ? [...urls, ...uploaded].slice(0, maxPhotos) : uploaded);
      onChange(multiple ? nextUrls : nextUrls[0]);
      if (onRotationsChange) {
        onRotationsChange(Array.from({ length: nextUrls.length }, (_, index) => (
          replacing && index === replaceIndex ? 0 : rotationAt(index)
        )));
      }
      if (replacing) {
        const oldKey = getImageKey(urls[replaceIndex]);
        if (oldKey && oldKey !== getImageKey(uploaded[0])) {
          try { await del(`/upload/${encodeURIComponent(oldKey)}`); } catch { /* keep new photo even if old cleanup fails */ }
        }
      }
      toast.success(replacing ? 'Photo replaced' : (uploaded.length > 1 ? `${uploaded.length} photos uploaded` : 'Photo uploaded'), { id: toastId });
    } catch (error) {
      toast.error(error?.response?.data?.detail || error?.sanitizedMessage || error?.message || 'Photo upload failed', { id: toastId });
    } finally {
      setUploading(false);
    }
  }

  async function remove(index) {
    const removedUrl = urls[index];
    if (multiple) onChange(urls.filter((_, current) => current !== index));
    else onChange('');
    if (onRotationsChange) {
      onRotationsChange(multiple ? rotations.filter((_, current) => current !== index) : []);
    }
    if (!deleteOnRemove || !removedUrl) return;
    const imageKey = getImageKey(removedUrl);
    if (!imageKey) return;
    try {
      await del(`/upload/${encodeURIComponent(imageKey)}`);
    } catch {
      toast.error('Photo removed, but cloud cleanup failed');
    }
  }

  function rotate(index) {
    const next = Array.from({ length: urls.length }, (_, current) => rotationAt(current));
    next[index] = (next[index] + 90) % 360;
    onRotationsChange?.(next);
  }

  function handlePickerSelect(picked) {
    const pickedUrls = Array.isArray(picked) ? picked : [picked];
    if (multiple) {
      const merged = [...urls, ...pickedUrls].slice(0, maxPhotos);
      onChange(merged);
      if (onRotationsChange) {
        onRotationsChange(Array.from({ length: merged.length }, (_, index) => rotationAt(index)));
      }
      toast.success(pickedUrls.length > 1 ? `${pickedUrls.length} photos added` : 'Photo added');
    } else {
      onChange(pickedUrls[0]);
      if (onRotationsChange) onRotationsChange([]);
      toast.success('Photo added');
    }
  }

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#5C4A3F]">
          {label} {required && <span className="text-[#9B2C3D]">*</span>}
          {!required && showOptional && <span className="ml-1 font-normal text-[#9A8674]">Optional</span>}
        </span>
        {multiple && <span className="text-[10px] text-[#9A8674]">up to {maxPhotos}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        {urls.map((url, index) => (
          <div key={`${url}-${index}`} className="group relative h-20 w-20 overflow-hidden rounded-xl border border-[#E7D9BE] bg-[#FBF8F1]">
            <img src={convertToApiUrl(url)} alt={`${label} ${index + 1}`} className="h-full w-full object-cover transition-transform" style={{ transform: `rotate(${rotationAt(index)}deg)` }} />
            <button type="button" onClick={() => rotate(index)} className="absolute left-1 top-1 rounded-md bg-black/65 p-1 text-white shadow-sm hover:bg-black/80" aria-label={`Rotate ${label} ${index + 1}`} title={`Rotate image${rotationAt(index) ? ` · ${rotationAt(index)}°` : ''}`}>
              <RotateCw size={12} />
            </button>
            <button type="button" onClick={() => openFilePicker(index)} className="absolute left-1 bottom-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[9px] font-semibold text-white shadow-sm hover:bg-black/80" aria-label={`Retake ${label} ${index + 1}`}>
              Retake
            </button>
            <button type="button" onClick={() => remove(index)} className="absolute right-1 top-1 rounded-md bg-card p-1 text-[#5C0E1B] shadow-sm opacity-100 md:opacity-0 md:group-hover:opacity-100" aria-label={`Remove ${label}`}>
              <X size={13} />
            </button>
          </div>
        ))}
        {(multiple || urls.length === 0) && urls.length < maxPhotos && (
          <button
            type="button"
            onClick={() => openFilePicker()}
            disabled={uploading}
            className={`flex h-20 min-w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed bg-[#FFFDF8] px-3 transition hover:bg-[#F7EEDB] active:scale-[.98] disabled:opacity-50 ${invalid ? 'border-[#9B2C3D] text-[#9B2C3D] ring-2 ring-[#9B2C3D]/10' : 'border-[#B58A3A] text-[#7A5A24]'}`}
            aria-invalid={invalid || undefined}
          >
            {uploading ? <Loader2 size={19} className="animate-spin" /> : (urls.length ? <ImagePlus size={19} /> : <Camera size={19} />)}
            <span className="text-[10px] font-semibold">{uploading ? 'Uploading' : 'Add photo'}</span>
          </button>
        )}
        {(multiple || urls.length === 0) && urls.length < maxPhotos && (
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            disabled={uploading}
            className="flex h-20 min-w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#B58A3A] bg-[#FFFDF8] px-3 text-[#7A5A24] transition hover:bg-[#F7EEDB] active:scale-[.98] disabled:opacity-50"
          >
            <FolderOpen size={19} />
            <span className="text-[10px] font-semibold">Browse uploads</span>
          </button>
        )}
      </div>
      <input ref={inputRef} type="file" accept="image/*" capture={capture ? 'environment' : undefined} multiple={multiple} onChange={upload} className="sr-only" />
      <StockPhotoPickerModal
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={handlePickerSelect}
        multiple={multiple}
        maxSelectable={multiple ? Math.max(1, maxPhotos - urls.length) : 1}
      />
    </div>
  );
}
