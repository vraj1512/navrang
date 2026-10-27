import { convertToApiUrl } from './imageUtils';

export function getStockImageReferences(item) {
  return getStockImageEntries(item).map((entry) => entry.reference);
}

export function getStockImageEntries(item) {
  const entries = [];
  const seen = new Set();
  const add = (reference, rotation = 0) => {
    if (typeof reference !== 'string' || !reference.trim() || seen.has(reference)) return;
    seen.add(reference);
    const turn = Number(rotation);
    entries.push({
      reference,
      rotation: [0, 90, 180, 270].includes(turn) ? turn : 0,
    });
  };

  const imageUrls = Array.isArray(item?.image_urls) ? item.image_urls : [];
  const rotations = Array.isArray(item?.image_rotations) ? item.image_rotations : [];
  imageUrls.forEach((url, index) => add(url, rotations[index]));
  add(item?.thumbnail_url, 0);
  add(item?.jewellery_image, 0);

  const invoiceImages = [
    item?.item_image,
    ...(Array.isArray(item?.item_images) ? item.item_images : []),
  ];
  invoiceImages.forEach((url) => add(url, 0));

  const supplierImages = [
    item?.supplier_tag_image_url,
    ...(Array.isArray(item?.supplier_tag_image_urls) ? item.supplier_tag_image_urls : []),
  ];
  const supplierRotations = Array.isArray(item?.supplier_tag_image_rotations)
    ? item.supplier_tag_image_rotations
    : [];
  supplierImages.forEach((url, index) => add(url, supplierRotations[index]));

  return entries;
}

export function getStockImageUrls(item) {
  return getStockImageDisplayEntries(item).map((entry) => entry.url);
}

export function getStockImageDisplayEntries(item) {
  return getStockImageEntries(item)
    .map((entry) => ({ ...entry, url: convertToApiUrl(entry.reference) }))
    .filter((entry) => entry.url);
}
