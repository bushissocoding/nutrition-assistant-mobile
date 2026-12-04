import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import DatabaseBrowserScreen from './DatabaseBrowserScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({ api: {
  getDatasetIndex: jest.fn(),
  searchDatasetNutrition: jest.fn(),
  searchDatasetRecipes: jest.fn(),
  searchDatasetPrices: jest.fn(),
} }));

const index = {
  version: 'local-test-v1',
  counts: { nutrition: 1024, recipes: 1024, prices: 1024, exactPriceMatches: 2, priceEstimates: 1022 },
  priceCategories: [{ name: 'Sữa tươi', parent: 'Sữa', slug: 'sua-tuoi' }],
  notice: 'Dữ liệu tham khảo trong prototype.',
};
const page = items => ({ items, pagination: { limit: 30, offset: 0, total: items.length, hasMore: false } });

beforeEach(() => {
  jest.clearAllMocks();
  api.getDatasetIndex.mockResolvedValue(index);
  api.searchDatasetNutrition.mockResolvedValue(page([{ id: 'nin-1', code: 'VPF-1', name: 'Chuối khô', sourceRow: 1, components: [{ key: 'nang-luong', name: 'Năng lượng', amount: 161, unit: 'Kcal' }], source: { name: 'Viện Dinh dưỡng', url: 'https://nutrition.example.test', snapshot: 'abc123456789' } }]));
  api.searchDatasetRecipes.mockResolvedValue(page([{ id: 'recipe-1', name: 'Mực hấp', nutritionFoodCode: 'VPF-000100', dishType: 'Gợi ý minh họa', servingSize: '1 phần mẫu', cookingTimeMinutes: 20, ingredients: [{ name: 'Mực hấp', amount: 200, unit: 'g' }], cookingMethod: 'Hấp chín.', nutritionUsage: 'Chỉ dùng để tra cứu.', status: 'draft', source: { name: 'Gợi ý công thức minh họa', createdOn: '2026-12-02', snapshot: 'def123456789' } }]));
  api.searchDatasetPrices.mockResolvedValue(page([{ id: 'price-1', sku: '10053939KG', name: 'Củ đậu', nutritionFoodCode: 'VPF-000201', category: 'Rau củ', priceKind: 'observed-exact-name-match', effectivePriceVnd: 29900, packageAmount: 1000, packageBaseUnit: 'g', pricePer100BaseUnitsVnd: 2990, sourceRow: 1, source: { name: 'WinMart', url: 'https://winmart.example.test', snapshot: 'ghi123456789' } }]));
});

test('browses nutrition records, recipe records, and retail price snapshots from the API', async () => {
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  expect(await screen.findByText('Chuối khô')).toBeTruthy();
  expect(screen.getByText('Năng lượng: 161 Kcal')).toBeTruthy();
  expect(screen.getByText(/https:\/\/nutrition\.example\.test/)).toBeTruthy();
  expect(screen.getByText(/không được dùng để tạo thực đơn, tính dinh dưỡng/)).toBeTruthy();

  fireEvent.press(screen.getByRole('tab', { name: /Công thức/ }));
  expect(await screen.findByText('Mực hấp')).toBeTruthy();
  expect(screen.getByText(/Thực phẩm liên kết: VPF-000100/)).toBeTruthy();
  expect(screen.getByText(/Bản nháp minh họa/)).toBeTruthy();
  expect(screen.getByText('Hấp chín.')).toBeTruthy();

  fireEvent.press(screen.getByRole('tab', { name: /Giá tham khảo/ }));
  expect(await screen.findByText('Củ đậu')).toBeTruthy();
  expect(screen.getByText('29.900 ₫')).toBeTruthy();
  expect(screen.getByText(/Mã dinh dưỡng VPF-000201/)).toBeTruthy();
  expect(api.searchDatasetPrices).toHaveBeenLastCalledWith({ q: '', limit: 30, offset: 0, category: '' });
});

test('searches the selected table and exposes the price category filter', async () => {
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  await screen.findByText('Chuối khô');
  fireEvent.press(screen.getByRole('tab', { name: /Giá tham khảo/ }));
  await screen.findByText('Củ đậu');
  fireEvent.press(screen.getByRole('button', { name: 'Sữa tươi' }));
  await waitFor(() => expect(api.searchDatasetPrices).toHaveBeenLastCalledWith({ q: '', limit: 30, offset: 0, category: 'Sữa tươi' }));
  fireEvent.changeText(screen.getByLabelText('Tìm trong bộ dữ liệu'), 'meiji');
  fireEvent.press(screen.getByRole('button', { name: 'Tìm' }));
  await waitFor(() => expect(api.searchDatasetPrices).toHaveBeenLastCalledWith({ q: 'meiji', limit: 30, offset: 0, category: 'Sữa tươi' }));
});

test('ignores a late load-more response after switching datasets', async () => {
  api.searchDatasetNutrition.mockResolvedValueOnce({
    items: [{ id: 'nin-first', name: 'Chuối khô', code: 'VPF-1', sourceRow: 1, components: [], source: { name: 'Viện Dinh dưỡng', url: 'https://nutrition.example.test', snapshot: 'abc123456789' } }],
    pagination: { limit: 30, offset: 0, total: 31, hasMore: true },
  });
  let resolveMore;
  api.searchDatasetNutrition.mockImplementationOnce(() => new Promise(resolve => { resolveMore = resolve; }));
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  await screen.findByText('Chuối khô');

  fireEvent.press(screen.getByRole('button', { name: /Tải thêm/ }));
  fireEvent.press(screen.getByRole('tab', { name: /Công thức/ }));
  await screen.findByText('Mực hấp');
  await act(async () => resolveMore({
    items: [{ id: 'nin-stale', name: 'Dữ liệu cũ', code: 'VPF-2', sourceRow: 2, components: [], source: { name: 'Viện Dinh dưỡng', url: 'https://nutrition.example.test', snapshot: 'abc123456789' } }],
    pagination: { limit: 30, offset: 30, total: 31, hasMore: false },
  }));

  expect(screen.queryByText('Dữ liệu cũ')).toBeNull();
  expect(screen.getByText('Mực hấp')).toBeTruthy();
});

test('jumps between linked nutrition, recipe draft, and reference price tabs from cards', async () => {
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  await screen.findByText('Chuối khô');

  fireEvent.press(screen.getByRole('button', { name: 'Xem công thức nháp' }));
  await waitFor(() => expect(api.searchDatasetRecipes).toHaveBeenLastCalledWith({ q: 'VPF-1', limit: 30, offset: 0, category: '' }));
  expect(await screen.findByText('Mực hấp')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Xem bảng dinh dưỡng' }));
  await waitFor(() => expect(api.searchDatasetNutrition).toHaveBeenLastCalledWith({ q: 'VPF-000100', limit: 30, offset: 0, category: '' }));
});
