'use strict';

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLocaleLowerCase('vi')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function includesAny(text, terms) {
  return terms.some(term => (` ${text} `).includes(` ${normalize(term)} `));
}

const STAPLE_TERMS = Object.freeze([
  'cơm', 'gạo', 'xôi', 'nếp', 'bún', 'phở', 'miến', 'mì', 'mỳ', 'hủ tiếu', 'bánh canh', 'cháo',
  'ngô', 'bắp', 'khoai', 'sắn', 'yến mạch', 'bột gạo', 'bánh mì', 'bánh mỳ', 'bánh cuốn', 'bánh ướt',
]);
const PROTEIN_TERMS = Object.freeze([
  'thịt', 'bò', 'heo', 'lợn', 'gà', 'vịt', 'ngan', 'cừu', 'dê', 'cá', 'tôm', 'cua', 'mực', 'ốc', 'ngao',
  'hến', 'sò', 'trứng', 'đậu phụ', 'đậu hũ', 'tàu hũ', 'đỗ', 'đậu xanh', 'đậu đen', 'đậu nành', 'đậu tương',
  'lạc', 'đậu phộng', 'tofu', 'tempeh', 'lentil', 'chickpea',
]);
const VEGETABLE_TERMS = Object.freeze([
  'rau', 'cải', 'xà lách', 'rau nhút', 'rau muống', 'rau ngót', 'mồng tơi', 'rau dền', 'ngải cứu', 'giá đỗ',
  'rau thơm', 'ngò', 'rau mùi', 'cà chua', 'cà rốt', 'bắp cải', 'su hào', 'su su', 'bí', 'mướp', 'nấm',
  'măng', 'dưa chuột', 'dưa leo', 'củ cải', 'hành lá', 'cần tây', 'vegetable', 'greens', 'lettuce',
]);
const SOUP_TERMS = Object.freeze([
  'canh', 'súp', 'soup', 'phở', 'bún nước', 'miến nước', 'hủ tiếu nước', 'cháo', 'lẩu', 'nước dùng', 'broth',
]);
const DESSERT_TERMS = Object.freeze([
  'chè', 'kem', 'tào phớ', 'sữa chua', 'bánh ngọt', 'bánh rán đường', 'bánh trôi', 'bánh chay', 'hoa quả dầm',
  'trái cây', 'fruit salad', 'pudding', 'sweet', 'dessert',
]);

function classifyRecipeRoles(recipe = {}) {
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
  const text = normalize([
    recipe.name,
    recipe.dishType,
    ...ingredients.map(item => item?.name),
  ].filter(Boolean).join(' '));
  const staple = includesAny(text, STAPLE_TERMS);
  const protein = includesAny(text, PROTEIN_TERMS);
  const vegetable = includesAny(text, VEGETABLE_TERMS);
  const soup = includesAny(normalize(`${recipe.name || ''} ${recipe.dishType || ''}`), SOUP_TERMS)
    || ingredients.some(item => /(?:nước dùng|nước canh|broth|stock)/iu.test(String(item?.name || '')));
  const dessert = includesAny(text, DESSERT_TERMS);
  const fruitText = text.replace(/\bthap cam\b/g, 'thap-composite');
  const fruit = includesAny(fruitText, ['xoài', 'chuối', 'táo', 'cam', 'quýt', 'nhãn', 'mít', 'ổi', 'nho', 'lê', 'na', 'bưởi', 'thanh long', 'đu đủ', 'dưa hấu']);
  const snack = dessert || fruit || includesAny(normalize(`${recipe.name || ''} ${recipe.dishType || ''}`), ['bữa phụ', 'đồ ăn vặt', 'snack']);
  const completeMeal = !dessert && staple && protein && (vegetable || soup);
  const roles = [
    ...(staple ? ['staple'] : []),
    ...(protein ? ['protein'] : []),
    ...(vegetable ? ['vegetable'] : []),
    ...(soup ? ['soup'] : []),
    ...(completeMeal ? ['complete_meal'] : []),
    ...(dessert ? ['dessert'] : []),
    ...(snack ? ['snack'] : []),
  ];
  return { staple, protein, vegetable, soup, completeMeal, dessert, snack, roles };
}

module.exports = { classifyRecipeRoles };
