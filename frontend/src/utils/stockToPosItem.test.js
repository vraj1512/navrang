import {
  appendPosItemImage,
  normalizePosItemImages,
  removePosItemImage,
  stockToPosFields,
} from './stockToPosItem';

describe('stockToPosFields images', () => {
  test('prefills all stock photos and keeps the first as the invoice thumbnail', () => {
    const fields = stockToPosFields({
      tag_number: 14077,
      item_name: 'Ladies Ring',
      image_urls: ['/api/images/front.jpg', '/api/images/side.jpg'],
      thumbnail_url: '/api/images/front.jpg',
    }, '14077', null);

    expect(fields.item_images).toEqual([
      '/api/images/front.jpg',
      '/api/images/side.jpg',
    ]);
    expect(fields.item_image).toBe('/api/images/front.jpg');
  });

  test('keeps the stock identity when a scanned item becomes a POS line', () => {
    const fields = stockToPosFields({
      id: '14052',
      tag_number: 14052,
      item_name: 'Gents Ring',
    }, '14052', null);

    expect(fields).toMatchObject({
      item_id: '14052',
      barcode: '14052',
      is_unstock: false,
    });
  });

  test('imports tops and earrings as a pair quantity', () => {
    expect(stockToPosFields({ tag_number: 14060, item_name: 'Gold Tops' }, '14060', null).qty).toBe(2);
    expect(stockToPosFields({ tag_number: 14061, item_name: 'Gold Ring' }, '14061', null).qty).toBe(1);
  });

  test('prices scanned legacy 21K stock at 87.5% of the live 24K rate', () => {
    const fields = stockToPosFields({
      tag_number: 14054,
      item_name: 'Legacy 21K Ring',
      purity: '21K',
    }, '14054', { rate_24k: 14426.70, rate_20k: 12839.76 });

    expect(fields).toMatchObject({ purity: '21K', metal_rate: '12623.36' });
  });

  test('passes Gold making as a per-gram POS rate', () => {
    const fields = stockToPosFields({
      tag_number: 14053,
      item_name: 'Gold Ring',
      making_charge_type: '/g',
      making_charge_rate: 1550,
      making_charges: 1550,
    }, '14053', null);

    expect(fields).toMatchObject({
      making_charge_type: '/g',
      making_charge_rate: '1550',
    });
  });

  test('appends and removes photos without losing the original stock image', () => {
    const item = appendPosItemImage({
      item_image: '/api/images/stock.jpg',
      item_images: ['/api/images/stock.jpg'],
    }, '/api/images/invoice.jpg');

    expect(normalizePosItemImages(item)).toEqual([
      '/api/images/stock.jpg',
      '/api/images/invoice.jpg',
    ]);
    expect(item.item_image).toBe('/api/images/stock.jpg');

    expect(removePosItemImage(item, 0)).toMatchObject({
      item_images: ['/api/images/invoice.jpg'],
      item_image: '/api/images/invoice.jpg',
    });
  });
});
