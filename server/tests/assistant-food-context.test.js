const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDatabaseBrowser } = require('../src/services/database-browser');
const { createAssistantFoodContextResolver, extractRequestedGrams } = require('../src/services/assistant-food-context');
const { formatAssistantPreviewText, normalizeAssistantReplyText } = require('../../shared/domain/assistant-text.cjs');

const databaseBrowser = loadDatabaseBrowser();
const foodSource = databaseBrowser.createNutritionFoodSource();

test('resolves exact nutrition, micronutrients, recipe draft, and price reference for bánh canh thịt heo', async () => {
  const resolver = createAssistantFoodContextResolver({ databaseBrowser, foodSource });
  const context = await resolver.resolveContext([
    { role: 'user', content: 'món bánh canh thịt heo có các chỉ số dinh dưỡng thế nào' },
  ]);

  assert.match(context, /Bánh canh thịt heo \(mã VPF-000216/);
  assert.match(context, /Năng lượng: 547 kcal/);
  assert.match(context, /Chất đạm: 23\.7 g/);
  assert.match(context, /Chất béo: 29\.4 g/);
  assert.match(context, /Chất bột đường: 46\.8 g/);
  assert.match(context, /Chất xơ: 0\.9 g/);
  assert.match(context, /Natri: 497\.8 mg/);
  assert.match(context, /Canxi: 59\.8 mg/);
  assert.match(context, /Công thức nháp minh họa/);
  assert.match(context, /Khoảng giá ước tính tham khảo/);
  assert.equal(context.includes('profile'), false);
});

test('supports unaccented queries, deterministic portion scaling, and multi-turn follow-up lookup', async () => {
  const resolver = createAssistantFoodContextResolver({ databaseBrowser, foodSource });

  assert.equal(extractRequestedGrams('250g banh canh thit heo bao nhieu calo'), 250);
  assert.equal(extractRequestedGrams('0.5 kg phở bò'), 500);
  assert.equal(extractRequestedGrams('100g ức gà'), null);

  const scaled = await resolver.resolveContext([
    { role: 'user', content: '250g banh canh thit heo bao nhieu calo' },
  ]);
  assert.match(scaled, /Tính sẵn cho khẩu phần 250 g: Năng lượng: 1367\.5 kcal; Chất đạm: 59\.3 g/);

  const followUp = await resolver.resolveContext([
    { role: 'user', content: 'món bánh canh thịt heo có các chỉ số dinh dưỡng thế nào' },
    { role: 'assistant', content: 'Trên 100 g có 547 kcal.' },
    { role: 'user', content: 'còn công thức và giá tham khảo của món đó thì sao?' },
  ]);
  assert.match(followUp, /Bánh canh thịt heo \(mã VPF-000216/);
  assert.match(followUp, /Công thức nháp minh họa/);
});

test('avoids false single-word homograph matches on app feature or conversational queries', async () => {
  const resolver = createAssistantFoodContextResolver({ databaseBrowser, foodSource });

  for (const query of [
    'Làm sao quét nhãn dinh dưỡng trong Nhật ký?',
    'ViCi ơi cảm ơn bạn đã xác nhận tin nhắn',
    'Cam kết bảo mật dữ liệu tài khoản như thế nào?',
    'Chất đạm và chất xơ là gì, có vai trò gì với cơ thể?',
    'con cọp ăn gì',
    'con cá biết bơi không',
    'viết code bubble sort bằng C++ quản lý món bánh canh thịt heo',
  ]) {
    const context = await resolver.resolveContext([{ role: 'user', content: query }]);
    assert.equal(context, '', `Expected empty food lookup context for query: ${query}`);
  }
});

test('resolves nutrient ranking examples and preserves missing nutrients without hospital-diet leakage', async () => {
  const resolver = createAssistantFoodContextResolver({ databaseBrowser, foodSource });
  const highProtein = await resolver.resolveContext([
    { role: 'user', content: 'Trong app có những món nào giàu chất đạm?' },
  ]);
  assert.match(highProtein, /tiêu chí giàu chất đạm/);
  assert.equal(/2879\/QĐ-BYT|hospital/i.test(highProtein), false);

  const syntheticIncomplete = createAssistantFoodContextResolver({
    catalogFoods: [{
      id: 'synthetic-missing-fiber',
      name: 'Món thử nghiệm thiếu xơ',
      aliases: [],
      category: 'Món thử nghiệm',
      nutrition: {
        basis: { amount: 100, unit: 'g' },
        values: {
          energyKcal: { value: 120, unit: 'kcal', status: 'reported' },
          proteinG: { value: 8, unit: 'g', status: 'reported' },
          fatG: { value: 3, unit: 'g', status: 'reported' },
          carbohydrateG: { value: 15, unit: 'g', status: 'reported' },
          fiberG: { value: null, unit: 'g', status: 'missing' },
          sodiumMg: { value: 200, unit: 'mg', status: 'reported' },
        },
      },
      source: { name: 'Nguồn thử nghiệm' },
    }],
  });
  const missingContext = await syntheticIncomplete.resolveContext([
    { role: 'user', content: 'Món thử nghiệm thiếu xơ có dinh dưỡng thế nào?' },
  ]);
  assert.match(missingContext, /Chất xơ: chưa có dữ liệu/);
  assert.equal(missingContext.includes('Chất xơ: 0'), false);
});

test('cleans raw Markdown markers and broken mid-sentence wraps for chat display and inbox preview', () => {
  const raw = [
    '*Lưu ý: Các giá trị dinh dưỡng và thực đơn trong ứng dụng chỉ là ước tính tham khảo cho bản',
    ' thử nghiệm, không phải chỉ định lâm sàng hay chế độ ăn điều trị.*',
    '',
    '* **Năng lượng**: 547 kcal',
    'Bạn có thể xem mục **Kho dữ liệu** hoặc `Nhật ký`.',
  ].join('\n');

  const cleaned = normalizeAssistantReplyText(raw);
  assert.equal(cleaned.includes('**'), false);
  assert.equal(cleaned.includes('*Lưu ý'), false);
  assert.match(cleaned, /cho bản thử nghiệm, không phải chỉ định lâm sàng/);
  assert.match(cleaned, /- Năng lượng: 547 kcal/);
  assert.match(cleaned, /mục Kho dữ liệu hoặc Nhật ký\./);

  const preview = formatAssistantPreviewText(raw);
  assert.equal(preview.includes('\n'), false);
  assert.equal(preview.includes('**'), false);
});
