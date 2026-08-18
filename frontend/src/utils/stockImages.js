import { convertToApiUrl } from './imageUtils';

function uniqueNonEmpty(values) {
  return Array.from(new Set(values.filter((value) => typeof value === 'string' && value.trim())));
}

export function getStockImageReferences(item) {
  return getStockImageEntries(item).map((entry) => entry.reference);
}

export function getStockImageEntries(item) {
  const imageUrls = Array.isArray(item?.image_urls) ? item.image_urls : [];
  const rotations = Array.isArray(item?.image_rotations) ? item.image_rotations : [];
  const references = [
    item?.thumbnail_url,
    ...imageUrls,
    item?.jewellery_image,
  ];
  const seen = new Set();
  return uniqueNonEmpty(references).map((reference) => {
    if (seen.has(reference)) return null;
    seen.add(reference);
    const imageIndex = imageUrls.indexOf(reference);
    const rotation = Number(rotations[imageIndex]);
    return {
      reference,
      rotation: [0, 90, 180, 270].includes(rotation) ? rotation : 0,
    };
  }).filter(Boolean);
}

export function getStockImageUrls(item) {
  return getStockImageDisplayEntries(item).map((entry) => entry.url);
}

export function getStockImageDisplayEntries(item) {
  return getStockImageEntries(item)
    .map((entry) => ({ ...entry, url: convertToApiUrl(entry.reference) }))
    .filter((entry) => entry.url);
}
