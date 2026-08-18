import { convertToApiUrl } from './imageUtils';

function uniqueNonEmpty(values) {
  return Array.from(new Set(values.filter((value) => typeof value === 'string' && value.trim())));
}

export function getStockImageReferences(item) {
  const imageUrls = Array.isArray(item?.image_urls) ? item.image_urls : [];
  return uniqueNonEmpty([
    item?.thumbnail_url,
    ...imageUrls,
    item?.jewellery_image,
  ]);
}

export function getStockImageUrls(item) {
  return uniqueNonEmpty(getStockImageReferences(item).map(convertToApiUrl));
}
