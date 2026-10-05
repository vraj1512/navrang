import { compute21KRate } from './goldRates';
import { inferPhysicalPieceCount } from '../features/stock/stockBatchUtils';
const RATE_FIELDS = {
  '24K': 'rate_24k',
  '22K': 'rate_22k',
  '20K': 'rate_20k',
  '18K': 'rate_18k',
  '14K': 'rate_14k',
};

const num = value => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const MAX_POS_ITEM_IMAGES = 5;

export function normalizePosItemImages(item = {}) {
  const candidates = [
    ...(Array.isArray(item.item_images) ? item.item_images : []),
    ...(Array.isArray(item.image_urls) ? item.image_urls : []),
    item.item_image,
    item.thumbnail_url,
  ];
  const seen = new Set();
  return candidates
    .map(value => String(value || '').trim())
    .filter(value => value && !seen.has(value) && seen.add(value))
    .slice(0, MAX_POS_ITEM_IMAGES);
}

export function appendPosItemImage(item, imageUrl) {
  const images = normalizePosItemImages({
    item_images: [...normalizePosItemImages(item), imageUrl],
  });
  return { ...item, item_images: images, item_image: images[0] || null };
}

export function removePosItemImage(item, index) {
  const images = normalizePosItemImages(item).filter((_, current) => current !== index);
  return { ...item, item_images: images, item_image: images[0] || null };
}

function aggregateAddons(stock) {
  if (Array.isArray(stock.addons) && stock.addons.length) {
    return stock.addons.map(addon => ({
      addon_type: addon.addon_type || 'Other',
      label: addon.label || addon.addon_type || 'Other',
      quantity: Number.parseInt(addon.quantity, 10) || 1,
      weight: num(addon.weight),
      rate: num(addon.rate),
      amount: num(addon.amount),
    }));
  }

  return [
    ['Diamond', stock.diamond_charges],
    ['Rhodium', stock.rhodium_charges],
    ['Hallmark', stock.hallmark_charges],
    ['Other', stock.other_charges],
  ].filter(([, amount]) => num(amount) > 0).map(([addonType, amount]) => ({
    addon_type: addonType,
    label: addonType === 'Other' ? (stock.other_charges_desc || addonType) : addonType,
    quantity: 1,
    weight: 0,
    rate: num(amount),
    amount: num(amount),
  }));
}

export function stockToPosFields(stock, scannedTag, goldRates) {
  const purity = stock.purity || '22K';
  const rateField = RATE_FIELDS[purity];
  const liveRate = purity === '21K' && goldRates?.rate_24k != null
    ? compute21KRate(goldRates.rate_24k)
    : rateField && goldRates ? goldRates[rateField] : null;
  const newMakingRate = num(stock.making_charge_rate);
  const makingRate = newMakingRate > 0 ? newMakingRate : num(stock.making_charges);
  const itemImages = normalizePosItemImages(stock);

  return {
    description: stock.item_name || stock.product_name || '',
    sub_description: stock.subcategory || '',
    qty: inferPhysicalPieceCount(stock),
    purity,
    gross_weight: stock.gross_weight_grams ?? stock.gross_weight ?? '',
    less_weight: stock.less_weight_grams ?? stock.stone_weight_grams ?? stock.less_weight ?? '',
    net_weight: stock.net_weight_grams ?? stock.net_weight ?? '',
    huid: stock.huid || '',
    item_id: String(stock.id ?? stock.tag_number ?? scannedTag),
    barcode: String(stock.tag_number ?? stock.id ?? scannedTag),
    is_unstock: false,
    metal_rate: liveRate != null ? String(liveRate) : '',
    making_charge_type: stock.making_charge_type || 'Fixed',
    making_charge_rate: makingRate > 0 ? String(makingRate) : '',
    addons: aggregateAddons(stock),
    item_images: itemImages,
    item_image: itemImages[0] || null,
  };
}
