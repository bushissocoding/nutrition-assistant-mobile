'use strict';

const MAX_FIXED_SERVING_GRAMS = 10000;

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
  'măng', 'bầu', 'dưa chuột', 'dưa leo', 'củ cải', 'hành lá', 'cần tây', 'vegetable', 'greens', 'lettuce',
]);
const SOUP_TERMS = Object.freeze([
  'canh', 'súp', 'soup', 'phở', 'bún nước', 'miến nước', 'hủ tiếu nước', 'cháo', 'lẩu', 'nước dùng', 'broth',
]);
const DESSERT_TERMS = Object.freeze([
  'chè', 'kem', 'tào phớ', 'sữa chua', 'bánh ngọt', 'bánh rán đường', 'bánh trôi', 'bánh chay', 'hoa quả dầm',
  'trái cây', 'fruit salad', 'pudding', 'sweet', 'dessert',
]);

// Product conventions for prepared dishes, not a nutritional completeness claim.
function isFixedServingDish(name) {
  const label = normalize(name);
  if (/^(bun|pho|mien|mi|my|hu tieu) (tuoi|kho|song|kho nguyen lieu)$/.test(label)) return false;
  if (/^(pho|bun|mien|mi|my|hu tieu|banh canh|chao|xoi|banh mi|banh my|banh cuon|banh uot|lau|sushi)\s+/.test(label)) return true;
  return /^com\s+/.test(label) && !/^com (trang|gao|nep|te|nau|chin|hap)( |$)/.test(label);
}

function classifyMealPolicy(food = {}) {
  const fixed = isFixedServingDish(food.name);
  const basis = food.nutrition?.basis;
  // A per-100-g normalization basis is not an original prepared serving.
  const fixedGrams = fixed && basis?.unit === 'g'
    && ['estimated-prepared-mass', 'cooked-yield', 'measured-edible-portion'].includes(basis.kind)
    && Number.isSafeInteger(basis.amount) && basis.amount >= 20 && basis.amount <= MAX_FIXED_SERVING_GRAMS
    ? basis.amount : null;
  return {
    allowedSlots: /^com suat van phong( |$)/.test(normalize(food.name))
      ? ['Bữa trưa'] : ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'],
    portionMode: fixed ? 'fixed' : 'scalable',
    fixedGrams,
  };
}

function classifyRecipeRoles(recipe = {}) {
  const ingredients = Array.isArray(recipe.ingredients) ? recipe.ingredients : [];
  const text = normalize([
    recipe.name,
    ...ingredients.map(item => item?.name),
  ].filter(Boolean).join(' '));
  const name = normalize(recipe.name);
  const sideSoup = /^(canh|sup|soup)( |$)/.test(name);
  const staple = !sideSoup && includesAny(normalize([recipe.name, ...ingredients
    .filter(item => !includesAny(normalize(item?.name), ['nước dùng', 'broth', 'stock', 'mì chính', 'mỳ chính']))
    .map(item => item?.name)].join(' ')), STAPLE_TERMS);
  const protein = includesAny(text, PROTEIN_TERMS);
  const vegetable = includesAny(text, VEGETABLE_TERMS);
  const soup = includesAny(name, SOUP_TERMS)
    || ingredients.some(item => /(?:nước dùng|nước canh|broth|stock)/iu.test(String(item?.name || '')));
  const dessert = includesAny(name, DESSERT_TERMS);
  const fruitText = name.replace(/\bthap cam\b/g, 'thap-composite');
  const fruit = includesAny(fruitText, ['xoài', 'chuối', 'táo', 'cam', 'quýt', 'nhãn', 'mít', 'ổi', 'nho', 'lê', 'na', 'bưởi', 'thanh long', 'đu đủ', 'dưa hấu']);
  const fixedServingDish = isFixedServingDish(recipe.name);
  const snack = dessert || (!fixedServingDish && fruit) || includesAny(name, ['bữa phụ', 'đồ ăn vặt', 'snack']);
  // Draft ingredients can contain starch or garnishes without making a side dish
  // (e.g. squid stir-fry) a standalone meal. Dish identity decides this role.
  const completeMeal = !dessert && !sideSoup && fixedServingDish;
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

module.exports = { classifyRecipeRoles, classifyMealPolicy, MAX_FIXED_SERVING_GRAMS };
