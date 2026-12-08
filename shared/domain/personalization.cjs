'use strict';

const MONTHLY_BUDGET_MIN_VND = 100000;
const MAX_SPECIAL_DIETS = 1;
const BUDGET_PRESETS_VND = Object.freeze([3000000, 5000000, 8000000, 10000000]);

const MILK_FALSE_POSITIVE_PHRASES = Object.freeze([
  'vú sữa', 'sữa đậu nành', 'sữa đậu tương', 'sữa hạt', 'sữa ngô', 'sữa dừa', 'bơ thực vật', 'quả bơ', 'bơ sáp',
]);

const CHICKEN_FALSE_POSITIVE_PHRASES = Object.freeze([
  'trứng gà ta', 'trứng gà công nghiệp', 'trứng gà non', 'lòng đỏ trứng gà', 'bánh cuốn trứng gà', 'trứng gà rán', 'trứng gà luộc', 'trứng gà kho', 'trứng gà ốp', 'trứng gà',
]);

const POULTRY_EGG_FALSE_POSITIVE_PHRASES = Object.freeze([
  ...CHICKEN_FALSE_POSITIVE_PHRASES,
  'trứng vịt lộn', 'trứng vịt', 'trứng chim cút', 'trứng cút', 'hột vịt', 'mỳ trứng', 'mì trứng',
]);

const NON_MEAT_FALSE_POSITIVES = Object.freeze([
  'thịt quả gấc', 'thịt quả',
]);

const MEAT_AND_SEAFOOD_KEYWORDS = Object.freeze([
  'thịt', 'sườn', 'bò', 'heo', 'lợn', 'gà', 'vịt', 'ngan', 'ngỗng', 'cừu', 'dê', 'ếch', 'lẩu ếch', 'chim câu', 'chim cút', 'bồ câu', 'pigeon', 'quail',
  'lạp xưởng', 'xúc xích', 'giò', 'chả lụa', 'chả quế', 'chả cốm', 'chả lá lốt', 'chả mỡ', 'chả viên', 'chả ram', 'chả lợn', 'xôi chả', 'xôi giò', 'xôi xíu', 'xôi thịt', 'bánh mỳ kẹp chả', 'bánh mì kẹp chả', 'sốt vang', 'pate', 'pa tê', 'ruốc', 'chà bông',
  'tim cật', 'tim bầu dục xào cần tỏi', 'bầu dục', 'tim lợn', 'tim heo', 'tim bò', 'tim gà', 'cật lợn', 'cật heo', 'cật bò', 'lòng lợn', 'lòng heo', 'lòng bò', 'lòng gà', 'gan lợn', 'gan heo', 'gan bò', 'gan gà', 'dạ dày', 'giả cầy',
  'móng giò', 'chân giò', 'thịt dải', 'khấu đuôi', 'nõn đuôi', 'tiết lợn', 'tiết ngan', 'tiết luộc', 'dồi lợn', 'dồi sụn', 'bì lợn', 'bì bò', 'bóng bì', 'bóng lợn', 'bóng cá', 'lưỡi lợn', 'tai lợn', 'đuôi lợn', 'gân lợn', 'tóp mỡ', 'mỡ lợn', 'nạm bò', 'gầu bò', 'bắp bò', 'diềm thăn', 'mọc', 'xá xíu', 'óc lợn', 'mề gà', 'tràng gà', 'phèo lợn', 'cuống họng', 'cổ hũ', 'lá lách', 'sách bò', 'tổ ong bò', 'khăn lông bò', 'nem chua', 'nem rán', 'bánh cuốn nóng nhân thịt', 'bánh giò', 'cháo sườn', 'cháo huyết', 'cháo tim', 'cháo lòng', 'bún nem', 'bún thang', 'bún chả', 'bún mọc', 'bún dọc mùng mọc', 'bún dọc mùng sườn', 'hủ tiếu nước', 'bánh đa trộn', 'bánh đa cuốn thập cẩm', 'cơm rang thập cẩm', 'mỳ xào thập cẩm', 'mỳ quảng', 'mỳ vằn thắn', 'lẩu thập cẩm',
  'nước dùng xương', 'nước dùng bò', 'nước dùng gà', 'nước dùng vịt', 'nước dùng ngan', 'nước dùng cá', 'nước dùng ốc', 'nước dùng giả cầy', 'nước dùng riêu cua', 'nước dùng lẩu', 'nước thịt',
  'cá', 'lươn', 'trạch', 'chả cá', 'cá viên', 'thanh cua', 'ruốc cá', 'eel', 'tôm', 'tép', 'cua', 'ghẹ', 'bề bề', 'riêu cua', 'bỏng cua', 'gạch cua', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'rươi', 'chả rươi', 'nhộng', 'phồng tôm', 'hải sản', 'nước mắm', 'mắm cá', 'mắm tôm', 'mắm tép', 'mắm',
  'meat', 'beef', 'pork', 'chicken', 'duck', 'fish', 'shrimp', 'prawn', 'crab', 'squid', 'clam', 'seafood',
]);

const DAIRY_KEYWORDS = Object.freeze([
  'sữa', 'sữa bò', 'sữa tươi', 'sữa đặc', 'sữa bột', 'sữa chua', 'sữa béo', 'sữa kem', 'sữa hộp', 'sữa dê', 'váng sữa', 'kem sữa', 'kem tươi', 'kem socola', 'kem cốm', 'kem khoai môn', 'kem sầu riêng', 'kem đậu xanh', 'kem ốc quế', 'nhân kem', 'bơ', 'bơ sữa', 'bơ lạt', 'bơ mặn', 'phô mai', 'phomai', 'caramen', 'bánh flan', 'bánh su kem', 'yakult', 'milo', 'monte', 'vinamilk', 'dutch lady', 'ritz', 'chocopie', 'socola',
  'milk', 'dairy', 'cheese', 'yogurt', 'butter', 'cream', 'whey', 'casein',
]);

const GLUTEN_KEYWORDS = Object.freeze([
  'bánh mì', 'bánh mỳ', 'bột mì', 'bột mỳ', 'lúa mì', 'mì sợi', 'mỳ sợi', 'mì gói', 'mỳ gói',
  'mì ý', 'mỳ ý', 'mì tôm', 'mỳ tôm', 'mì ăn liền', 'mỳ ăn liền', 'mì trứng', 'mỳ trứng', 'mỳ khô', 'mì khô', 'mỳ quảng', 'mì quảng', 'mỳ vằn thắn', 'mì vằn thắn',
  'quẩy', 'bánh quẩy', 'bột chiên', 'bột chiên giòn', 'bột chiên xù', 'tẩm bột', 'lăn bột', 'bánh quy', 'bánh bông lan', 'bánh su kem', 'bánh chocopie', 'chocopie', 'bánh kem xốp', 'bánh gối', 'há cảo', 'sủi cảo', 'bánh bao', 'chả cốm', 'lúa mạch', 'gluten',
  'bread', 'wheat', 'barley', 'rye', 'pasta', 'spaghetti', 'macaroni', 'flour',
]);

const EGG_KEYWORDS = Object.freeze([
  'trứng', 'ốp la', 'ốp lết', 'hột gà', 'hột vịt', 'caramen', 'bánh flan', 'bánh bông lan', 'bánh su kem', 'mayonnaise', 'mỳ trứng', 'mì trứng', 'egg',
]);

const SPECIAL_DIETS = Object.freeze([
  Object.freeze({
    id: 'dairy_free',
    title: 'Dairy Free',
    subtitle: 'Ăn theo chế độ không dùng sữa',
    ignorePhrases: MILK_FALSE_POSITIVE_PHRASES,
    keywords: DAIRY_KEYWORDS,
  }),
  Object.freeze({
    id: 'gluten_free',
    title: 'Gluten Free',
    subtitle: 'Ăn theo chế độ không dùng gluten',
    keywords: GLUTEN_KEYWORDS,
  }),
  // NIN lists Xôi chả as 130 g glutinous rice + 47 g chả quế (pork sausage).
  // Source: https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=2
  Object.freeze({
    id: 'vegan',
    title: 'Vegan',
    subtitle: 'Ăn thuần chay (không trứng, không sữa)',
    ignorePhrases: Object.freeze([...MILK_FALSE_POSITIVE_PHRASES, ...NON_MEAT_FALSE_POSITIVES]),
    keywords: Object.freeze([
      ...MEAT_AND_SEAFOOD_KEYWORDS,
      ...EGG_KEYWORDS,
      ...DAIRY_KEYWORDS,
      'mật ong',
      'egg', 'honey',
    ]),
  }),
  Object.freeze({
    id: 'vegetarian',
    title: 'Vegetarian',
    subtitle: 'Ăn chay thường',
    ignorePhrases: Object.freeze([...POULTRY_EGG_FALSE_POSITIVE_PHRASES, ...NON_MEAT_FALSE_POSITIVES]),
    keywords: MEAT_AND_SEAFOOD_KEYWORDS,
  }),
]);

const AVOIDED_INGREDIENTS = Object.freeze([
  Object.freeze({ id: 'alcohol', label: 'Rượu', badgeBg: '#F4D8DF', emoji: '🍷', keywords: Object.freeze(['rượu', 'rượu vang', 'bia', 'alcohol', 'wine', 'beer']) }),
  Object.freeze({ id: 'beef', label: 'Thịt bò', badgeBg: '#F5C4BE', emoji: '🥩', keywords: Object.freeze(['thịt bò', 'bò', 'nạm bò', 'gầu bò', 'bắp bò', 'diềm thăn', 'nước dùng bò', 'bò viên', 'bì bò', 'lách bò', 'gân bò', 'sách bò', 'tổ ong bò', 'khăn lông bò', 'thịt bê', 'bê', 'beef', 'sốt vang']) }),
  Object.freeze({ id: 'caffeine', label: 'Caffeine', badgeBg: '#DFC7B6', emoji: '☕', keywords: Object.freeze(['caffeine', 'cà phê', 'cafe', 'trà đặc', 'coffee', 'espresso']) }),
  Object.freeze({ id: 'celery', label: 'Cần tây', badgeBg: '#CBE6D3', emoji: '🥬', keywords: Object.freeze(['cần tây', 'celery']) }),
  Object.freeze({ id: 'chicken', label: 'Thịt gà', badgeBg: '#F6E6A9', emoji: '🍗', ignorePhrases: CHICKEN_FALSE_POSITIVE_PHRASES, keywords: Object.freeze(['thịt gà', 'gà', 'cánh gà', 'đùi gà', 'chân gà', 'lườn gà', 'ức gà', 'mề gà', 'tim gà', 'gan gà', 'tràng gà', 'nước dùng gà', 'nước gà', 'gà tần', 'chicken']) }),
  Object.freeze({ id: 'chili', label: 'Ớt', badgeBg: '#F6B8B0', emoji: '🌶️', keywords: Object.freeze(['ớt', 'tương ớt', 'sa tế', 'chili', 'chilli', 'cay']) }),
  Object.freeze({ id: 'cilantro', label: 'Rau mùi', badgeBg: '#CBE4D0', emoji: '🌿', keywords: Object.freeze(['rau mùi', 'rau mùi tàu', 'ngò rí', 'ngò', 'cilantro', 'coriander']) }),
  Object.freeze({ id: 'crustaceans', label: 'Giáp xác (tôm, cua)', badgeBg: '#F6C6B8', emoji: '🦐', keywords: Object.freeze(['tôm', 'tép', 'cua', 'ghẹ', 'bề bề', 'riêu cua', 'bỏng cua', 'gạch cua', 'thanh cua', 'mắm tôm', 'mắm tép', 'ruốc tôm', 'phồng tôm', 'bún riêu', 'shrimp', 'prawn', 'crab', 'crustacean']) }),
  Object.freeze({ id: 'egg', label: 'Trứng', badgeBg: '#F3DFAC', emoji: '🥚', keywords: EGG_KEYWORDS }),
  Object.freeze({ id: 'eggplant', label: 'Cà tím', badgeBg: '#E4CBEA', emoji: '🍆', keywords: Object.freeze(['cà tím', 'eggplant', 'aubergine']) }),
  Object.freeze({ id: 'fish', label: 'Cá', badgeBg: '#BFE4EE', emoji: '🐟', keywords: Object.freeze(['cá', 'chả cá', 'cá viên', 'ruốc cá', 'thanh cua', 'lươn', 'trạch', 'chạch', 'bóng cá', 'nước dùng cá', 'fish', 'eel', 'salmon', 'tuna', 'mackerel']) }),
  Object.freeze({ id: 'garlic', label: 'Tỏi', badgeBg: '#E7D5BC', emoji: '🧄', keywords: Object.freeze(['tỏi', 'tỏi tây', 'garlic']) }),
  Object.freeze({ id: 'gluten', label: 'Gluten', badgeBg: '#E6D6B8', emoji: '🌾', keywords: GLUTEN_KEYWORDS }),
  Object.freeze({ id: 'milk', label: 'Sữa', badgeBg: '#E8DBD4', emoji: '🥛', ignorePhrases: MILK_FALSE_POSITIVE_PHRASES, keywords: DAIRY_KEYWORDS }),
  Object.freeze({ id: 'mushroom', label: 'Nấm', badgeBg: '#E5D3BE', emoji: '🍄', keywords: Object.freeze(['nấm', 'nấm hương', 'mộc nhĩ', 'nấm mèo', 'mushroom']) }),
  Object.freeze({ id: 'molluscs', label: 'Nhuyễn thể (mực, sò, ốc)', badgeBg: '#C5DDEA', emoji: '🐚', keywords: Object.freeze(['mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'squid', 'clam', 'mollusc']) }),
  Object.freeze({ id: 'nuts', label: 'Các loại hạt', badgeBg: '#E3D5C3', emoji: '🥜', keywords: Object.freeze(['hạt điều', 'hạnh nhân', 'óc chó', 'lạc', 'lạc rang', 'lạc hạt', 'lạc đồ', 'muối vừng lạc', 'đậu phộng', 'hạt dẻ', 'macca', 'mắc ca', 'hạt chia', 'hạt bí', 'hạt hướng dương', 'nuts', 'peanut', 'almond', 'walnut', 'cashew']) }),
  Object.freeze({ id: 'onion', label: 'Hành', badgeBg: '#DFCBE8', emoji: '🧅', keywords: Object.freeze(['hành', 'hành tây', 'hành lá', 'hành tím', 'hành khô', 'hành phi', 'hành củ', 'onion', 'shallot', 'scallion']) }),
  Object.freeze({
    id: 'pork',
    label: 'Thịt lợn',
    badgeBg: '#F4C9CE',
    emoji: '🥓',
    ignorePhrases: Object.freeze(['thịt nạc bò', 'thịt nạc gà', 'thịt nạc vịt', 'nạc gà', 'nạc bò', 'thịt gà băm', 'thịt bò băm', 'xương bò', 'xương gà', 'xương cá']),
    keywords: Object.freeze([
      'thịt lợn', 'thịt heo', 'thịt lợn nạc', 'thịt nạc', 'thịt nạc băm', 'thịt nạc vai', 'thịt nạc thăn', 'thịt băm', 'thịt xay', 'xương lợn', 'xương ống', 'sườn', 'sườn lợn', 'ba chỉ', 'nạc vai', 'thịt mông', 'thịt dải', 'móng giò', 'chân giò', 'tai lợn', 'lưỡi lợn', 'đuôi lợn', 'khấu đuôi', 'nõn đuôi', 'gân lợn', 'tiết lợn', 'dồi lợn', 'dồi sụn', 'bì lợn', 'bóng bì lợn', 'bóng lợn', 'mỡ lợn', 'tóp mỡ', 'xá xíu', 'mọc',
      'giò lụa', 'giò tai', 'giò thủ', 'giò xào', 'chả lụa', 'chả quế', 'chả cốm', 'chả lá lốt', 'chả mỡ', 'chả ram', 'chả lợn', 'xôi chả', 'xôi giò', 'xôi xíu', 'xôi thịt', 'bánh mỳ kẹp chả', 'bánh mì kẹp chả', 'bánh mỳ ruốc', 'ruốc thịt lợn', 'xôi bánh khúc', 'bánh cuốn nóng nhân thịt', 'bánh giò', 'cháo sườn', 'cháo huyết', 'cháo lòng', 'lạp xưởng', 'xúc xích', 'pate', 'pa tê', 'bánh mỳ pate', 'bánh mì pate',
      'canh đậu, thịt, cà chua', 'canh bí đỏ thịt nạt', 'canh bí đỏ thịt nạc',
      'tim cật', 'tim bầu dục xào cần tỏi', 'bầu dục', 'tim lợn', 'tim heo', 'bầu dục lợn', 'bầu dục heo', 'cật lợn', 'cật heo', 'lòng lợn', 'lòng heo', 'lòng non', 'lòng già', 'gan lợn', 'gan heo', 'dạ dày lợn', 'phèo lợn', 'cuống họng lợn', 'óc lợn', 'giả cầy', 'nem rán', 'nem chua', 'bún nem', 'bún thang', 'bún chả', 'bún mọc', 'bún dọc mùng mọc', 'hủ tiếu nước', 'bánh đa trộn', 'bánh đa cuốn thập cẩm', 'cơm rang thập cẩm', 'mỳ xào thập cẩm', 'mỳ quảng', 'mỳ vằn thắn', 'lẩu thập cẩm', 'bún dọc mùng sườn',
      'pork', 'bacon', 'ham',
    ]),
  }),
  Object.freeze({ id: 'sesame', label: 'Mè', badgeBg: '#ECE0C6', emoji: '🌱', keywords: Object.freeze(['mè', 'mè đen', 'vừng', 'vừng đen', 'vừng trắng', 'muối vừng', 'sesame']) }),
  Object.freeze({ id: 'seafood', label: 'Hải sản', badgeBg: '#BFE4EE', emoji: '🦐', keywords: Object.freeze(['hải sản', 'cá', 'chả cá', 'cá viên', 'ruốc cá', 'lươn', 'trạch', 'bóng cá', 'tôm', 'tép', 'cua', 'ghẹ', 'bề bề', 'riêu cua', 'bỏng cua', 'gạch cua', 'thanh cua', 'mắm tôm', 'mắm tép', 'ruốc tôm', 'phồng tôm', 'mực', 'trai', 'hến', 'ngao', 'nghêu', 'sò', 'ốc', 'hàu', 'bạch tuộc', 'rươi', 'chả rươi', 'seafood', 'fish', 'shrimp', 'prawn', 'crab', 'squid', 'clam', 'mollusc']) }),
  Object.freeze({ id: 'shrimp', label: 'Tôm', badgeBg: '#F6C6B8', emoji: '🦐', keywords: Object.freeze(['tôm', 'tép', 'ruốc tôm', 'mắm tôm', 'mắm tép', 'phồng tôm', 'shrimp', 'prawn']) }),
  Object.freeze({ id: 'soy', label: 'Đậu nành', badgeBg: '#C6DFD2', emoji: '🫘', keywords: Object.freeze(['đậu nành', 'đậu tương', 'sữa đậu nành', 'dầu đậu tương', 'tương đậu', 'tương bần', 'nước tương', 'xì dầu', 'đậu phụ', 'đậu hũ', 'tàu hũ', 'tào phớ', 'soy', 'soya', 'tofu']) }),
  Object.freeze({ id: 'tofu', label: 'Đậu phụ', badgeBg: '#E5DBC8', emoji: '🧈', keywords: Object.freeze(['đậu phụ', 'đậu hũ', 'tàu hũ', 'tào phớ', 'tofu']) }),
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

function scrubIgnoredPhrases(normalizedText, ignorePhrases = []) {
  if (!normalizedText || !Array.isArray(ignorePhrases) || !ignorePhrases.length) return normalizedText;
  let cleaned = ` ${normalizedText} `;
  for (const phrase of ignorePhrases) {
    const normalizedPhrase = normalizeVietnameseText(phrase);
    if (!normalizedPhrase) continue;
    const pattern = new RegExp(`(?<= )${escapeRegex(normalizedPhrase)}(?= )`, 'gu');
    cleaned = cleaned.replace(pattern, '').replace(/\s+/g, ' ');
  }
  return cleaned.trim();
}

function textMatchesKeywords(normalizedText, keywords, { ignorePhrases = [] } = {}) {
  const effectiveText = scrubIgnoredPhrases(normalizedText, ignorePhrases);
  if (!effectiveText) return false;
  return keywords.some(keyword => containsKeyword(effectiveText, keyword));
}

function mealSearchableText(meal) {
  const parts = [];
  if (typeof meal?.name === 'string') parts.push(meal.name);
  if (Array.isArray(meal?.aliases)) parts.push(...meal.aliases.filter(alias => typeof alias === 'string'));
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
    if (diet && textMatchesKeywords(text, diet.keywords, { ignorePhrases: diet.ignorePhrases })) {
      violatedDiets.push(dietId);
    }
  }

  for (const ingredientId of Array.isArray(avoidedIngredients) ? avoidedIngredients : []) {
    const ingredient = AVOIDED_INGREDIENT_BY_ID[ingredientId];
    if (ingredient && textMatchesKeywords(text, ingredient.keywords, { ignorePhrases: ingredient.ignorePhrases })) {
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
  scrubIgnoredPhrases,
  textMatchesKeywords,
};
