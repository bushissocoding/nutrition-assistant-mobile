'use strict';

const MONTHLY_BUDGET_MIN_VND = 100000;
const MAX_SPECIAL_DIETS = 1;
const BUDGET_PRESETS_VND = Object.freeze([3000000, 5000000, 8000000, 10000000]);

const SPECIAL_DIETS = Object.freeze([
  Object.freeze({
    id: 'dairy_free',
    title: 'Dairy Free',
    subtitle: 'Ăn theo chế độ không dùng sữa',
    keywords: Object.freeze([
      'sữa', 'sữa chua', 'phô mai', 'phomai', 'váng sữa', 'kem sữa', 'bơ sữa', 'bơ lạt', 'bơ mặn',
      'milk', 'dairy', 'cheese', 'yogurt', 'butter', 'cream', 'whey', 'casein',
    ]),
  }),
  Object.freeze({
    id: 'gluten_free',
    title: 'Gluten Free',
    subtitle: 'Ăn theo chế độ không dùng gluten',
    keywords: Object.freeze([
      'bánh mì', 'bánh mỳ', 'bột mì', 'bột mỳ', 'lúa mì', 'mì sợi', 'mỳ sợi', 'mì gói', 'mỳ gói',
      'mì ý', 'mỳ ý', 'mì tôm', 'lúa mạch', 'gluten',
      'bread', 'wheat', 'barley', 'rye', 'pasta', 'spaghetti', 'macaroni', 'flour',
    ]),
  }),
  // NIN lists Xôi chả as 130 g glutinous rice + 47 g chả quế (pork sausage).
  // Source: https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=2
  Object.freeze({
    id: 'vegan',
    title: 'Vegan',
    subtitle: 'Ăn thuần chay (không trứng, không sữa)',
    keywords: Object.freeze([
      'thịt', 'sườn', 'bò', 'heo', 'lợn', 'gà', 'vịt', 'ngan', 'ngỗng', 'cừu', 'dê', 'ếch', 'lẩu ếch', 'chim câu', 'chim cút', 'bồ câu', 'pigeon', 'quail', 'lạp xưởng', 'xúc xích', 'giò', 'chả lụa', 'chả quế', 'xôi chả', 'xôi giò', 'bánh mỳ kẹp chả', 'bánh mì kẹp chả', 'sốt vang', 'pate', 'ruốc', 'chà bông', 'tim cật', 'tim bầu dục xào cần tỏi', 'bầu dục', 'bầu dục lợn', 'bầu dục heo', 'tim lợn', 'tim heo', 'tim bò', 'tim gà', 'cật lợn', 'cật heo', 'cật bò', 'lòng lợn', 'lòng heo', 'lòng bò', 'lòng gà', 'gan lợn', 'gan heo', 'gan bò', 'gan gà', 'dạ dày', 'giả cầy', 'bún nem', 'bún thang', 'bún chả', 'bún dọc mùng mọc', 'hủ tiếu nước', 'bánh đa trộn', 'bánh đa cuốn thập cẩm', 'cơm rang thập cẩm', 'mỳ xào thập cẩm', 'mỳ quảng', 'mỳ vằn thắn', 'lẩu thập cẩm',
      'cá', 'lươn', 'eel', 'tôm', 'cua', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'hải sản', 'nước mắm', 'mắm tôm',
      'trứng', 'ốp la', 'hột vịt', 'hột gà',
      'sữa', 'sữa chua', 'phô mai', 'phomai', 'váng sữa', 'kem sữa', 'bơ sữa', 'mật ong',
      'meat', 'beef', 'pork', 'chicken', 'duck', 'fish', 'shrimp', 'prawn', 'crab', 'squid', 'clam', 'seafood', 'egg', 'milk', 'dairy', 'cheese', 'yogurt', 'butter', 'honey',
    ]),
  }),
  Object.freeze({
    id: 'vegetarian',
    title: 'Vegetarian',
    subtitle: 'Ăn chay thường',
    keywords: Object.freeze([
      'thịt', 'sườn', 'bò', 'heo', 'lợn', 'gà', 'vịt', 'ngan', 'ngỗng', 'cừu', 'dê', 'ếch', 'lẩu ếch', 'chim câu', 'chim cút', 'bồ câu', 'pigeon', 'quail', 'lạp xưởng', 'xúc xích', 'giò', 'chả lụa', 'chả quế', 'xôi chả', 'xôi giò', 'bánh mỳ kẹp chả', 'bánh mì kẹp chả', 'sốt vang', 'pate', 'ruốc', 'chà bông', 'tim cật', 'tim bầu dục xào cần tỏi', 'bầu dục', 'tim lợn', 'tim heo', 'tim bò', 'tim gà', 'cật lợn', 'cật heo', 'cật bò', 'lòng lợn', 'lòng heo', 'lòng bò', 'lòng gà', 'gan lợn', 'gan heo', 'gan bò', 'gan gà', 'dạ dày', 'giả cầy', 'bún nem', 'bún thang', 'bún chả', 'bún dọc mùng mọc', 'hủ tiếu nước', 'bánh đa trộn', 'bánh đa cuốn thập cẩm', 'cơm rang thập cẩm', 'mỳ xào thập cẩm', 'mỳ quảng', 'mỳ vằn thắn', 'lẩu thập cẩm',
      'cá', 'lươn', 'eel', 'tôm', 'cua', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'hải sản', 'nước mắm', 'mắm tôm',
      'meat', 'beef', 'pork', 'chicken', 'duck', 'fish', 'shrimp', 'prawn', 'crab', 'squid', 'clam', 'seafood',
    ]),
  }),
]);

const AVOIDED_INGREDIENTS = Object.freeze([
  Object.freeze({ id: 'alcohol', label: 'Rượu', badgeBg: '#F4D8DF', emoji: '🍷', keywords: Object.freeze(['rượu', 'bia', 'alcohol', 'wine', 'beer']) }),
  Object.freeze({ id: 'beef', label: 'Thịt bò', badgeBg: '#F5C4BE', emoji: '🥩', keywords: Object.freeze(['thịt bò', 'bò', 'beef', 'sốt vang']) }),
  Object.freeze({ id: 'caffeine', label: 'Caffeine', badgeBg: '#DFC7B6', emoji: '☕', keywords: Object.freeze(['caffeine', 'cà phê', 'cafe', 'trà đặc', 'coffee', 'espresso']) }),
  Object.freeze({ id: 'celery', label: 'Cần tây', badgeBg: '#CBE6D3', emoji: '🥬', keywords: Object.freeze(['cần tây', 'celery']) }),
  Object.freeze({ id: 'chicken', label: 'Thịt gà', badgeBg: '#F6E6A9', emoji: '🍗', keywords: Object.freeze(['thịt gà', 'gà', 'chicken']) }),
  Object.freeze({ id: 'chili', label: 'Ớt', badgeBg: '#F6B8B0', emoji: '🌶️', keywords: Object.freeze(['ớt', 'sa tế', 'chili', 'chilli', 'cay']) }),
  Object.freeze({ id: 'cilantro', label: 'Rau mùi', badgeBg: '#CBE4D0', emoji: '🌿', keywords: Object.freeze(['rau mùi', 'ngò rí', 'ngò', 'cilantro', 'coriander']) }),
  Object.freeze({ id: 'crustaceans', label: 'Giáp xác (tôm, cua)', badgeBg: '#F6C6B8', emoji: '🦐', keywords: Object.freeze(['tôm', 'tép', 'cua', 'shrimp', 'prawn', 'crab', 'crustacean']) }),
  Object.freeze({ id: 'egg', label: 'Trứng', badgeBg: '#F3DFAC', emoji: '🥚', keywords: Object.freeze(['trứng', 'ốp la', 'hột gà', 'hột vịt', 'egg']) }),
  Object.freeze({ id: 'eggplant', label: 'Cà tím', badgeBg: '#E4CBEA', emoji: '🍆', keywords: Object.freeze(['cà tím', 'eggplant', 'aubergine']) }),
  Object.freeze({ id: 'fish', label: 'Cá', badgeBg: '#BFE4EE', emoji: '🐟', keywords: Object.freeze(['cá', 'lươn', 'fish', 'eel', 'salmon', 'tuna', 'mackerel']) }),
  Object.freeze({ id: 'garlic', label: 'Tỏi', badgeBg: '#E7D5BC', emoji: '🧄', keywords: Object.freeze(['tỏi', 'garlic']) }),
  Object.freeze({ id: 'gluten', label: 'Gluten', badgeBg: '#E6D6B8', emoji: '🌾', keywords: Object.freeze(['gluten', 'bánh mì', 'bánh mỳ', 'bột mì', 'bột mỳ', 'lúa mì', 'mì sợi', 'mỳ sợi', 'bread', 'wheat', 'pasta']) }),
  Object.freeze({ id: 'milk', label: 'Sữa', badgeBg: '#E8DBD4', emoji: '🥛', keywords: Object.freeze(['sữa', 'sữa chua', 'phô mai', 'phomai', 'milk', 'dairy', 'yogurt', 'cheese']) }),
  Object.freeze({ id: 'mushroom', label: 'Nấm', badgeBg: '#E5D3BE', emoji: '🍄', keywords: Object.freeze(['nấm', 'mushroom']) }),
  Object.freeze({ id: 'molluscs', label: 'Nhuyễn thể (mực, sò, ốc)', badgeBg: '#C5DDEA', emoji: '🐚', keywords: Object.freeze(['mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'squid', 'clam', 'mollusc']) }),
  Object.freeze({ id: 'nuts', label: 'Các loại hạt', badgeBg: '#E3D5C3', emoji: '🥜', keywords: Object.freeze(['hạt điều', 'hạnh nhân', 'óc chó', 'lạc', 'đậu phộng', 'hạt dẻ', 'macca', 'hạt chia', 'hạt bí', 'hạt hướng dương', 'nuts', 'peanut', 'almond', 'walnut', 'cashew']) }),
  Object.freeze({ id: 'onion', label: 'Hành', badgeBg: '#DFCBE8', emoji: '🧅', keywords: Object.freeze(['hành', 'hành tây', 'hành lá', 'hành tím', 'onion', 'shallot', 'scallion']) }),
  Object.freeze({ id: 'pork', label: 'Thịt lợn', badgeBg: '#F4C9CE', emoji: '🥓', keywords: Object.freeze(['thịt lợn', 'thịt heo', 'sườn', 'ba chỉ', 'nạc vai', 'giò lụa', 'chả lụa', 'chả quế', 'xôi chả', 'xôi giò', 'bánh mỳ kẹp chả', 'bánh mì kẹp chả', 'bánh mỳ ruốc', 'xôi bánh khúc', 'lạp xưởng', 'xúc xích', 'pate', 'pa tê', 'bánh mỳ pate', 'bánh mì pate', 'tim cật', 'tim bầu dục xào cần tỏi', 'bầu dục', 'tim lợn', 'tim heo', 'bầu dục lợn', 'bầu dục heo', 'cật lợn', 'cật heo', 'lòng lợn', 'lòng heo', 'gan lợn', 'gan heo', 'giả cầy', 'bún nem', 'bún thang', 'bún chả', 'bún dọc mùng mọc', 'hủ tiếu nước', 'bánh đa trộn', 'bánh đa cuốn thập cẩm', 'cơm rang thập cẩm', 'mỳ xào thập cẩm', 'mỳ quảng', 'mỳ vằn thắn', 'lẩu thập cẩm', 'bún dọc mùng sườn', 'bún dọc mùng mọc', 'pork', 'bacon', 'ham']) }),
  Object.freeze({ id: 'sesame', label: 'Mè', badgeBg: '#ECE0C6', emoji: '🌱', keywords: Object.freeze(['mè', 'vừng', 'sesame']) }),
  Object.freeze({ id: 'seafood', label: 'Hải sản', badgeBg: '#BFE4EE', emoji: '🦐', keywords: Object.freeze(['hải sản', 'cá', 'tôm', 'tép', 'cua', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'seafood', 'fish', 'shrimp', 'prawn', 'crab', 'squid', 'clam', 'mollusc']) }),
  Object.freeze({ id: 'shrimp', label: 'Tôm', badgeBg: '#F6C6B8', emoji: '🦐', keywords: Object.freeze(['tôm', 'tép', 'shrimp', 'prawn']) }),
  Object.freeze({ id: 'soy', label: 'Đậu nành', badgeBg: '#C6DFD2', emoji: '🫘', keywords: Object.freeze(['đậu nành', 'đậu tương', 'tương đậu', 'nước tương', 'xì dầu', 'đậu phụ', 'tàu hũ', 'soy', 'soya', 'tofu']) }),
  Object.freeze({ id: 'tofu', label: 'Đậu phụ', badgeBg: '#E5DBC8', emoji: '🧈', keywords: Object.freeze(['đậu phụ', 'đậu hũ', 'tàu hũ', 'tofu']) }),
]);

const SPECIAL_DIET_IDS = Object.freeze(SPECIAL_DIETS.map(item => item.id));
const AVOIDED_INGREDIENT_IDS = Object.freeze(AVOIDED_INGREDIENTS.map(item => item.id));
const SPECIAL_DIET_SET = new Set(SPECIAL_DIET_IDS);
const AVOIDED_INGREDIENT_SET = new Set(AVOIDED_INGREDIENT_IDS);
const SPECIAL_DIET_BY_ID = Object.freeze(Object.fromEntries(SPECIAL_DIETS.map(item => [item.id, item])));
const AVOIDED_INGREDIENT_BY_ID = Object.freeze(Object.fromEntries(AVOIDED_INGREDIENTS.map(item => [item.id, item])));
const ALLERGEN_TO_AVOIDED_INGREDIENT = Object.freeze({
  alcohol: 'alcohol', beef: 'beef', caffeine: 'caffeine', celery: 'celery', chicken: 'chicken',
  chili: 'chili', cilantro: 'cilantro', fish: 'fish', crustaceans: 'crustaceans', molluscs: 'molluscs', seafood: 'seafood',
  eggs: 'egg', eggplant: 'eggplant', garlic: 'garlic', soy: 'soy', peanuts: 'nuts', milk: 'milk', wheat: 'gluten',
  mushroom: 'mushroom', nuts: 'nuts', onion: 'onion', pork: 'pork', sesame: 'sesame', shrimp: 'shrimp', tofu: 'tofu', tree_nuts: 'nuts',
});

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeVietnameseText(value) {
  return String(value || '')
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function containsKeyword(normalizedText, keyword) {
  if (!normalizedText || !keyword) return false;
  const normalizedKeyword = normalizeVietnameseText(keyword);
  if (!normalizedKeyword) return false;
  const pattern = new RegExp(`(?:^| )${escapeRegex(normalizedKeyword)}(?: |$)`, 'u');
  return pattern.test(normalizedText);
}

function mealSearchableText(meal) {
  const parts = [];
  if (typeof meal?.name === 'string') parts.push(meal.name);
  if (Array.isArray(meal?.tags)) parts.push(...meal.tags.filter(tag => typeof tag === 'string'));
  if (Array.isArray(meal?.portions)) {
    for (const portion of meal.portions) {
      if (typeof portion?.food === 'string') parts.push(portion.food);
      if (Array.isArray(portion?.aliases)) parts.push(...portion.aliases.filter(alias => typeof alias === 'string'));
      if (Array.isArray(portion?.recipeIngredients)) {
        parts.push(...portion.recipeIngredients.map(ingredient => ingredient?.name || ingredient?.food)
          .filter(value => typeof value === 'string'));
      }
    }
  }
  if (Array.isArray(meal?.recipeIngredients)) {
    parts.push(...meal.recipeIngredients.map(ingredient => ingredient?.name || ingredient?.food)
      .filter(value => typeof value === 'string'));
  }
  return normalizeVietnameseText(parts.join(' '));
}

function evaluateMealPersonalization(meal, { specialDiets = [], avoidedIngredients = [] } = {}) {
  const text = mealSearchableText(meal);
  const violatedDiets = [];
  const violatedIngredients = [];

  for (const dietId of Array.isArray(specialDiets) ? specialDiets : []) {
    const diet = SPECIAL_DIET_BY_ID[dietId];
    if (diet && diet.keywords.some(keyword => containsKeyword(text, keyword))) {
      violatedDiets.push(dietId);
    }
  }

  for (const ingredientId of Array.isArray(avoidedIngredients) ? avoidedIngredients : []) {
    const ingredient = AVOIDED_INGREDIENT_BY_ID[ingredientId];
    if (ingredient && ingredient.keywords.some(keyword => containsKeyword(text, keyword))) {
      violatedIngredients.push(ingredientId);
    }
  }

  return {
    violatedDiets,
    violatedIngredients,
    compatible: violatedDiets.length === 0 && violatedIngredients.length === 0,
  };
}

function evaluatePlanPersonalization(meals, { specialDiets = [], avoidedIngredients = [] } = {}) {
  const safeMeals = Array.isArray(meals) ? meals : [];
  const violatedDietIds = new Set();
  const violatedIngredientIds = new Set();
  let dietViolationMeals = 0;
  let avoidedViolationMeals = 0;

  for (const meal of safeMeals) {
    const evaluation = evaluateMealPersonalization(meal, { specialDiets, avoidedIngredients });
    if (evaluation.violatedDiets.length) {
      dietViolationMeals += 1;
      for (const id of evaluation.violatedDiets) violatedDietIds.add(id);
    }
    if (evaluation.violatedIngredients.length) {
      avoidedViolationMeals += 1;
      for (const id of evaluation.violatedIngredients) violatedIngredientIds.add(id);
    }
  }

  return {
    dietViolationMeals,
    avoidedViolationMeals,
    violatedDietIds: [...violatedDietIds],
    violatedIngredientIds: [...violatedIngredientIds],
    compatible: dietViolationMeals === 0 && avoidedViolationMeals === 0,
  };
}

function isValidMonthlyBudget(value) {
  if (value === null) return true;
  return Number.isSafeInteger(value) && value >= MONTHLY_BUDGET_MIN_VND;
}

module.exports = {
  AVOIDED_INGREDIENTS,
  AVOIDED_INGREDIENT_BY_ID,
  AVOIDED_INGREDIENT_IDS,
  ALLERGEN_TO_AVOIDED_INGREDIENT,
  AVOIDED_INGREDIENT_SET,
  BUDGET_PRESETS_VND,
  MAX_SPECIAL_DIETS,
  MONTHLY_BUDGET_MIN_VND,
  SPECIAL_DIETS,
  SPECIAL_DIET_BY_ID,
  SPECIAL_DIET_IDS,
  SPECIAL_DIET_SET,
  containsKeyword,
  evaluateMealPersonalization,
  evaluatePlanPersonalization,
  isValidMonthlyBudget,
  mealSearchableText,
  normalizeVietnameseText,
};
