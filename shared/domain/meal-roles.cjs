'use strict';

const MAX_FIXED_SERVING_GRAMS = 10000;

function normalize(value) {
  return String(value || '').replace(/bơ/giu, 'butter')
    .replace(/cà chua/giu, 'tomato')
    .replace(/cà rốt/giu, 'carrot')
    .replace(/cà tím/giu, 'eggplant')
    .replace(/cà phê/giu, 'coffee')
    .replace(/tào phớ/giu, 'tofu pudding')
    .replace(/cốm/giu, 'young rice')
    .replace(/phô mai/giu, 'cheese')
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
  'yến mạch', 'bột gạo', 'bánh đa',
  'bánh mì', 'bánh mỳ', 'bánh cuốn', 'bánh ướt', 'bánh bột lọc', 'bánh tẻ', 'bánh chưng', 'bánh giò',
]);
const PROTEIN_TERMS = Object.freeze([
  'thịt', 'bò', 'heo', 'lợn', 'gà', 'vịt', 'ngan', 'cừu', 'dê', 'cá', 'tôm', 'cua', 'mực', 'trạch', 'lươn', 'ốc', 'ngao', 'hải sản',
  'hến', 'sò', 'trứng', 'đậu phụ', 'đậu hũ', 'tàu hũ', 'đỗ xanh', 'đỗ đen', 'đỗ tương', 'đậu xanh', 'đậu đen', 'đậu nành', 'đậu tương',
  'lạc', 'đậu phộng', 'tofu', 'tempeh', 'lentil', 'chickpea', 'chả lụa', 'chả cá', 'chả mực', 'chả quế', 'chả bò',
  'giò lụa', 'giò thủ', 'giò sống', 'lạp xưởng', 'xúc xích', 'pa tê', 'pate', 'tim lợn', 'tim heo', 'tim bò', 'tim gà',
  'lòng lợn', 'lòng heo', 'lòng bò', 'lòng gà', 'chim câu', 'bầu dục',
]);
const VEGETABLE_TERMS = Object.freeze([
  'rau', 'cải', 'xà lách', 'rau nhút', 'rau muống', 'rau ngót', 'mồng tơi', 'rau dền', 'ngải cứu', 'giá đỗ',
  'rau thơm', 'ngò', 'rau mùi', 'cà chua', 'cà rốt', 'bắp cải', 'su hào', 'su su', 'bí', 'mướp', 'nấm',
  'măng', 'bầu', 'dưa chuột', 'dưa leo', 'củ cải', 'hành lá', 'cần tây', 'đậu đũa', 'khoai tây', 'cà tím', 'ớt', 'gỏi', 'nộm', 'salad', 'vegetable', 'greens', 'lettuce',
]);
const SOUP_TERMS = Object.freeze([
  'canh', 'súp', 'soup', 'phở', 'bún nước', 'miến nước', 'hủ tiếu nước', 'cháo', 'lẩu', 'nước dùng', 'broth',
]);
const NOODLE_MEAL_TERMS = Object.freeze(['bún', 'phở', 'miến', 'mì', 'mỳ', 'hủ tiếu', 'bánh canh', 'bánh đa']);
const DESSERT_TERMS = Object.freeze([
  'chè', 'kem', 'tào phớ', 'sữa chua', 'bánh ngọt', 'bánh bông lan', 'bánh chocopie', 'bánh ngũ cốc cao năng lượng',
  'bánh rán đường', 'bánh trôi', 'bánh chay', 'bánh chuối', 'kẹo', 'hoa quả dầm',
  'trái cây', 'fruit salad', 'pudding', 'sweet', 'dessert',
]);
const FRUIT_NAMES = Object.freeze([
  'xoài', 'chuối', 'táo', 'cam', 'quýt', 'nhãn', 'mít', 'ổi', 'nho', 'lê', 'na', 'bưởi', 'thanh long',
  'đu đủ', 'dưa hấu', 'đào', 'kiwi', 'măng cụt', 'hồng xiêm', 'sapochê', 'sapoche', 'sầu riêng', 'bơ vỏ xanh',
]);

// Product conventions for prepared dishes, not a nutritional completeness claim.
function isFixedServingDish(name) {
  const label = normalize(name);
  if (label === 'banh bot loc') return true;
  if (/^(bun|pho|mien|mi|my|hu tieu) (tuoi|kho|song|kho nguyen lieu)$/.test(label)) return false;
  if (/^(pho|bun|mien|mi|my|hu tieu|banh canh|banh da|banh bot loc|chao|xoi|banh mi|banh my|banh cuon|banh uot|lau|sushi)\s+/.test(label)) return true;
  return /^com\s+/.test(label) && !/^com (trang|gao|nep|te|nau|chin|hap)( |$)/.test(label);
}

function allowedMealSlots(name, roles) {
  const normalizedName = normalize(name);
  if (normalizedName === 'con hen') return [];
  if (roles.snack) return ['Bữa phụ'];
  if (/^(nom|goi)\s+/.test(normalizedName)) return ['Bữa trưa', 'Bữa tối'];
  if (/^com suat van phong( |$)/.test(normalizedName)) return ['Bữa trưa'];
  if (/^com nam( |$)/.test(normalizedName)) return ['Bữa trưa'];
  if (/^com rang( |$)/.test(normalizedName)) return ['Bữa trưa', 'Bữa tối'];
  if (/^xoi( |$)/.test(normalizedName)) return ['Bữa sáng', 'Bữa trưa'];
  if (!roles.completeMeal && /\b(kho|rim|om)\b/.test(normalizedName)) return ['Bữa trưa', 'Bữa tối'];
  return ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'];
}

function classifyMealPolicy(food = {}) {
  const roles = food.mealRoles || classifyRecipeRoles({
    name: food.name,
    ingredients: food.recipeIngredients || [],
  });
  const basis = food.nutrition?.basis;
  const hasPreparedServingBasis = basis?.unit === 'g'
    && ['estimated-prepared-mass', 'cooked-yield', 'measured-edible-portion'].includes(basis.kind)
    && Number.isSafeInteger(basis.amount) && basis.amount >= 20 && basis.amount <= MAX_FIXED_SERVING_GRAMS;
  const fixed = isFixedServingDish(food.name) || (roles.dessert && hasPreparedServingBasis);
  // A per-100-g normalization basis is not an original prepared serving.
  const fixedGrams = fixed && hasPreparedServingBasis
    ? basis.amount : null;
  const maxGrams = fixedGrams ?? (roles.snack || roles.dessert ? 150
    : roles.staple ? 500
      : roles.soup ? 300
        : roles.vegetable || roles.protein ? 200 : 200);
  const minGrams = fixedGrams ?? (roles.staple ? 30
    : roles.protein ? 70
      : roles.soup ? 100
        : roles.vegetable ? 50 : 50);
  return {
    allowedSlots: allowedMealSlots(food.name, roles),
    portionMode: fixed ? 'fixed' : 'scalable',
    fixedGrams,
    minGrams,
    maxGrams,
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
    .map(item => item?.name)].join(' ')), STAPLE_TERMS)
    || /^(khoai lang|khoai mì|ngô luộc|bắp luộc|ngô nếp|bắp nếp)( |$)/.test(name);
  const protein = includesAny(text, PROTEIN_TERMS)
    || (includesAny(text, ['chả']) && !includesAny(text, ['chả chay']));
  const fruitLabel = name.replace(/^(qua|trai) /, '').split(' (')[0];
  const fruit = FRUIT_NAMES.some(term => {
    const normalizedTerm = normalize(term);
    return fruitLabel === normalizedTerm || fruitLabel.startsWith(normalizedTerm + ' ');
  });
  const vegetable = includesAny(text, VEGETABLE_TERMS) && fruitLabel !== 'mang cut';
  const soup = includesAny(name, SOUP_TERMS)
    || ingredients.some(item => /(?:nước dùng|nước canh|broth|stock)/iu.test(String(item?.name || '')));
  const noodleBased = includesAny(name, NOODLE_MEAL_TERMS);
  const dessert = includesAny(name, DESSERT_TERMS);
  const fixedServingDish = isFixedServingDish(recipe.name);
  const plainStarch = /^(com nam|xoi trang mieng bat)( |$)/.test(name);
  const snack = dessert || (!fixedServingDish && fruit)
    || includesAny(name, ['ngô chiên', 'bữa phụ', 'đồ ăn vặt', 'snack']);
  // Draft ingredients can contain starch or garnishes without making a side dish
  // (e.g. squid stir-fry) a standalone meal. Dish identity decides this role.
  const completeMeal = !dessert && !sideSoup && !plainStarch && fixedServingDish;
  const roles = [
    ...(staple ? ['staple'] : []),
    ...(protein ? ['protein'] : []),
    ...(vegetable ? ['vegetable'] : []),
    ...(soup ? ['soup'] : []),
    ...(noodleBased ? ['noodle_based'] : []),
    ...(completeMeal ? ['complete_meal'] : []),
    ...(dessert ? ['dessert'] : []),
    ...(snack ? ['snack'] : []),
  ];
  return { staple, protein, vegetable, soup, noodleBased, completeMeal, dessert, snack, roles };
}

module.exports = { classifyRecipeRoles, classifyMealPolicy, MAX_FIXED_SERVING_GRAMS };
