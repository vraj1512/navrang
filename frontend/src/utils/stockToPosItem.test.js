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
