import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import DatabaseBrowserScreen from './DatabaseBrowserScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({ api: {
  getDatasetIndex: jest.fn(),
  searchDatasetNutrition: jest.fn(),
  searchDatasetRecipes: jest.fn(),
  searchDatasetPrices: jest.fn(),
  searchDatasetHospitalDiets: jest.fn(),
} }));

const index = {
  version: 'local-test-v1',
  counts: { nutrition: 1024, recipes: 1024, prices: 1024, exactPriceMatches: 2, priceEstimates: 1022 },
  priceCategories: [{ name: 'Sữa tươi', parent: 'Sữa', slug: 'sua-tuoi' }],
  hospitalDietGroups: [{ key: 'diabetes', label: 'Đái tháo đường', count: 1 }],
  notice: 'Dữ liệu tham khảo trong prototype.',
  sources: [{ id: 'hospital-diet-guidelines', snapshot: 'hospitalindexhash123456' }],
};
const page = items => ({ items, pagination: { limit: 30, offset: 0, total: items.length, hasMore: false } });

beforeEach(() => {
  jest.clearAllMocks();
  api.getDatasetIndex.mockResolvedValue(index);
  api.searchDatasetNutrition.mockResolvedValue(page([{ id: 'nin-1', code: 'VPF-1', name: 'Chuối khô', sourceRow: 1, components: [{ key: 'nang-luong', name: 'Năng lượng', amount: 161, unit: 'Kcal' }], source: { name: 'Viện Dinh dưỡng', url: 'https://nutrition.example.test', snapshot: 'abc123456789' } }]));
  api.searchDatasetRecipes.mockResolvedValue(page([{ id: 'recipe-1', name: 'Mực hấp', nutritionFoodCode: 'VPF-000100', dishType: 'Gợi ý minh họa', servingSize: '1 phần mẫu', cookingTimeMinutes: 20, ingredients: [{ name: 'Mực hấp', amount: 200, unit: 'g' }], cookingMethod: 'Hấp chín.', nutritionUsage: 'Chỉ dùng để tra cứu.', status: 'draft', source: { name: 'Gợi ý công thức minh họa', createdOn: '2026-12-02', snapshot: 'def123456789' } }]));
  api.searchDatasetPrices.mockResolvedValue(page([{ id: 'price-1', sku: '10053939KG', name: 'Củ đậu', nutritionFoodCode: 'VPF-000201', category: 'Rau củ', priceKind: 'observed-exact-name-match', effectivePriceVnd: 29900, packageAmount: 1000, packageBaseUnit: 'g', pricePer100BaseUnitsVnd: 2990, sourceRow: 1, source: { name: 'WinMart', url: 'https://winmart.example.test', snapshot: 'ghi123456789' } }]));
  api.searchDatasetHospitalDiets.mockResolvedValue(page([{ id: 'dd01-x-diabetes', code: 'DD01-X', codeStatus: 'verified-code', name: 'Chế độ ăn đái tháo đường', diseaseGroupLabel: 'Đái tháo đường', feedingRoute: 'oral', dietConsistency: 'unspecified', review: { status: 'pending-source-verification' }, guidelines: { energyKcal: null, macros: { protein: { min: null, max: null, unit: 'g/kg/day' } }, sodiumMg: null, allowedFoods: ['Rau'], restrictedOrAvoidedFoods: ['Nước ngọt'] }, provenance: { documentNumber: '2879/QĐ-BYT', page: null, section: null, note: 'Đang chờ đối chiếu PDF.' } }]));
});

test('browses and filters hospital diet guidelines without rendering null nutrients as zero', async () => {
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  await screen.findByText('Chuối khô');
  fireEvent.press(screen.getByRole('tab', { name: /Chế độ ăn BV/ }));
  expect(await screen.findByText('Chế độ ăn đái tháo đường')).toBeTruthy();
  expect(screen.getByText(/Năng lượng \(E\): Chưa có dữ liệu đối chiếu/)).toBeTruthy();
  expect(screen.queryByText('0')).toBeNull();
  expect(screen.getByText(/QĐ 2879\/QĐ-BYT · 10\/08\/2006/)).toBeTruthy();
  expect(screen.getByText(/TT 18\/2020\/TT-BYT/)).toBeTruthy();
  expect(screen.getByText(/snapshot hospitalinde/)).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Đái tháo đường' }));
  await waitFor(() => expect(api.searchDatasetHospitalDiets).toHaveBeenLastCalledWith(expect.objectContaining({ category: 'diabetes' })));
  fireEvent.changeText(screen.getByLabelText('Tìm trong bộ dữ liệu'), 'DD01-X');
  fireEvent.press(screen.getByRole('button', { name: 'Tìm' }));
  await waitFor(() => expect(api.searchDatasetHospitalDiets).toHaveBeenLastCalledWith(expect.objectContaining({ q: 'DD01-X', category: 'diabetes' })));
}, 20000);

test('formats PDF range objects, optional minerals, source page, and hospital search hint', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue(page([{ id: 'dd01-x', code: 'DD01-X', codeStatus: 'verified-code', name: 'Chế độ ăn đái tháo đường', diseaseGroupLabel: 'Đái tháo đường', feedingRoute: 'oral', dietConsistency: 'unspecified', review: { status: 'source-verified-awaiting-clinical' }, guidelines: { energyKcal: { min: 1500, max: 1700, unit: 'kcal' }, sodiumMg: { max: 2000, unit: 'mg', comparator: '<=' }, kaliMg: { max: 2000, unit: 'mg', comparator: '<' }, phosphatMg: { min: 700, max: 1000, unit: 'mg' }, cholesterolMg: null, macros: {}, allowedFoods: [], restrictedOrAvoidedFoods: [] }, provenance: { page: 11, section: 'adult', note: '' } }]));
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  fireEvent.press(screen.getByRole('tab', { name: /Chế độ ăn BV/ }));
  expect(await screen.findByText('Chế độ ăn đái tháo đường')).toBeTruthy();
  expect(screen.getByPlaceholderText('Tìm mã chế độ ăn, bệnh hoặc mục nguồn')).toBeTruthy();
  expect(screen.getByText(/Năng lượng \(E\): 1\.500–1\.700 kcal/)).toBeTruthy();
  expect(screen.getByText(/Natri: ≤2\.000 mg/)).toBeTruthy();
  expect(screen.getByText(/Kali: <2\.000 mg · Phosphat: 700–1\.000 mg · Cholesterol: Chưa có dữ liệu đối chiếu/)).toBeTruthy();
  expect(screen.getByText(/trang 11/)).toBeTruthy();
});

test('shows full meal parameters, macro principles, comparator ranges, meals, and weight basis', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValue(page([{ id: 'tn10-x', code: 'TN10-X', codeStatus: 'verified-code', name: 'Chế độ ăn thận', diseaseGroupLabel: 'Bệnh thận', feedingRoute: 'oral', dietConsistency: 'unspecified', review: { status: 'source-verified-awaiting-clinical' }, guidelines: {
    energyKcal: { min: 1800, max: 1900, unit: 'kcal' }, macros: { protein: { min: 60, max: 70, unit: 'g/day' }, fat: { min: 40, max: 50, unit: 'g/day' }, carbohydrate: { min: null, max: 33, unit: 'g/day', comparator: '<' } }, fiberG: null, sodiumMg: { min: 2000, max: 4000, unit: 'mg' }, fluidMl: { min: 1000, max: 2000, unit: 'ml' }, kaliMg: { min: 2000, max: 3000, unit: 'mg' }, phosphatMg: { min: null, max: 1200, unit: 'mg', comparator: '<' }, cholesterolMg: null, mealsPerDay: 4, weightBasisNote: 'cân nặng khô', macroPrinciples: ['Protid: 1,2-1,3 g/kg cân nặng khô/ngày.', 'Lipid: 20-25% tổng năng lượng.'], allowedFoods: [], restrictedOrAvoidedFoods: ['các thực phẩm giàu phosphat'],
  }, provenance: { page: 7, section: 'adult', note: '' } }]));
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  fireEvent.press(screen.getByRole('tab', { name: /Chế độ ăn BV/ }));
  expect(await screen.findByText('Chế độ ăn thận')).toBeTruthy();
  expect(screen.getByText(/P \(g\): 60–70 g\/day · L \(g\): 40–50 g\/day · G \(g\): <33 g\/day/)).toBeTruthy();
  expect(screen.getByText(/Số bữa\/ngày: 4 · Cơ sở cân nặng: cân nặng khô/)).toBeTruthy();
  expect(screen.getByText(/Protid: 1,2-1,3 g\/kg/)).toBeTruthy();
  expect(screen.getByText(/Thực phẩm hạn chế\/tránh: các thực phẩm giàu phosphat/)).toBeTruthy();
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
  await waitFor(() => expect(api.searchDatasetRecipes).toHaveBeenLastCalledWith({ q: 'VPF-1', limit: 30, offset: 0 }));
  expect(await screen.findByText('Mực hấp')).toBeTruthy();

  fireEvent.press(screen.getByRole('button', { name: 'Xem bảng dinh dưỡng' }));
  await waitFor(() => expect(api.searchDatasetNutrition).toHaveBeenLastCalledWith({ q: 'VPF-000100', limit: 30, offset: 0 }));
});

test('renders pediatric age-specific guidelines when present on a hospital diet card', async () => {
  api.searchDatasetHospitalDiets.mockResolvedValueOnce({
    items: [{
      id: 'bt-x',
      code: 'BT-X',
      codeStatus: 'verified-code',
      name: 'Chế độ ăn thông thường',
      diseaseGroup: 'general',
      diseaseGroupLabel: 'Thông thường',
      feedingRoute: 'oral',
      dietConsistency: 'unspecified',
      review: { status: 'source-verified-awaiting-clinical' },
      provenance: { page: 34 },
      guidelines: {
        energyKcal: { min: 620, max: 620, unit: 'kcal' },
        macros: {
          protein: { min: 21, max: 21, unit: 'g/day' },
          fat: { min: 36, max: 40, unit: 'g/day' },
          carbohydrate: { min: 44, max: 53, unit: 'g/day' },
        },
        mealsPerDay: 8,
      },
      ageSpecificGuidelines: {
        1: { energyKcal: { min: 620, max: 620 }, macros: { protein: { min: 21, max: 21 }, fat: { min: 36, max: 40 }, carbohydrate: { min: 44, max: 53 } } },
        3: { energyKcal: { min: 1300, max: 1300 }, macros: { protein: { min: 35, max: 40 }, fat: { min: 35, max: 45 }, carbohydrate: { min: 190, max: 210 } }, sodiumMg: { min: 325, max: 650 } },
      },
    }],
    pagination: { limit: 30, offset: 0, total: 1, hasMore: false },
  });
  const screen = render(<DatabaseBrowserScreen onBack={jest.fn()} />);
  fireEvent.press(screen.getByRole('tab', { name: /Chế độ ăn BV/ }));
  expect(await screen.findByText(/Theo nhóm tuổi trẻ em \(2 nhóm\)/)).toBeTruthy();
  expect(screen.getByText(/Nhóm 1 \(<6 tháng\): E 620–620 kcal/)).toBeTruthy();
  expect(screen.getByText(/Nhóm 3 \(1–3 tuổi\): E 1\.300–1\.300 kcal.*Na 325–650 mg/)).toBeTruthy();
});
