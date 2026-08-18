import { getStockImageReferences, getStockImageUrls } from './stockImages';

jest.mock('./imageUtils', () => ({
  convertToApiUrl: (value) => value ? `api:${value}` : null,
}));

test('stock image helpers preserve every photo and remove thumbnail duplicates', () => {
  const item = {
    thumbnail_url: '/api/images/front.jpg',
    image_urls: [
      '/api/images/front.jpg',
      '/api/images/side.jpg',
      '/api/images/detail.jpg',
    ],
    jewellery_image: '/api/images/legacy.jpg',
  };

  expect(getStockImageReferences(item)).toEqual([
    '/api/images/front.jpg',
    '/api/images/side.jpg',
    '/api/images/detail.jpg',
    '/api/images/legacy.jpg',
  ]);
  expect(getStockImageUrls(item)).toEqual([
    'api:/api/images/front.jpg',
    'api:/api/images/side.jpg',
    'api:/api/images/detail.jpg',
    'api:/api/images/legacy.jpg',
  ]);
});

test('stock image helpers tolerate legacy single-image records', () => {
  expect(getStockImageReferences({ jewellery_image: '/api/images/legacy.jpg' })).toEqual([
    '/api/images/legacy.jpg',
  ]);
});
