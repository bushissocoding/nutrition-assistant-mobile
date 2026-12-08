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

function hasTerm(text, terms) {
  return terms.some(term => (` ${text} `).includes(` ${normalize(term)} `));
}

function roundFive(value) {
  return Math.max(10, Math.min(90, Math.round(value / 5) * 5));
}

function isFreshFruitName(value) {
  const name = normalize(value);
  if (/\b(banh|che|dam|xao|chien|ran|nuong|goi|nom|kem|sinh to)\b/.test(name)) return false;
  return [
    'tao', 'sau rieng', 'kiwi', 'mang cut', 'hong xiem', 'chom chom', 'vai', 'nhan',
    'xoai', 'chuoi', 'cam', 'buoi', 'dua', 'mit', 'le', 'nho', 'oi', 'na', 'dau tay',
    'thanh long', 'du du', 'dua hau', 'man', 'dao', 'bo',
  ].some(term => name === term || name.startsWith(`${term} `))
    || /^qua (?:tao|kiwi|xoai|chuoi|cam|buoi|dua|mit|le|nho|oi|na|man|dao)\b/.test(name);
}

function cookingTechnique(recipe) {
  const name = normalize(`${recipe.name || ''} ${recipe.dishType || ''}`);
  if (isFreshFruitName(recipe.name)) return 'fresh';
  if (hasTerm(name, ['chè', 'kem', 'tào phớ', 'sữa chua'])) return 'dessert';
  if (hasTerm(name, ['canh', 'súp', 'soup', 'phở', 'bún nước', 'miến nước', 'hủ tiếu', 'cháo', 'lẩu'])) return 'soup';
  if (hasTerm(name, ['đóng hộp', 'hộp', 'ăn liền'])) return 'reheat';
  if (hasTerm(name, ['kho', 'om', 'rim', 'sốt vang'])) return 'braise';
  if (hasTerm(name, ['hấp', 'đồ'])) return 'steam';
  if (hasTerm(name, ['luộc', 'chần'])) return 'boil';
  if (hasTerm(name, ['nướng', 'quay'])) return 'roast';
  if (hasTerm(name, ['rán', 'chiên'])) return 'fry';
  if (hasTerm(name, ['xào', 'rang'])) return 'stirFry';
  if (hasTerm(name, ['nộm', 'gỏi', 'trộn', 'salad'])) return 'mix';
  if (hasTerm(name, ['xôi'])) return 'stickyRice';
  return 'cook';
}

function estimatedCookingTime(technique, ingredientCount) {
  const baseMinutes = {
    dessert: 25,
    fresh: 5,
    reheat: 10,
    soup: 30,
    braise: 35,
    steam: 25,
    boil: 20,
    roast: 35,
    fry: 20,
    stirFry: 20,
    mix: 10,
    stickyRice: 30,
    cook: 25,
  }[technique] || 25;
  const complexityMinutes = Math.max(0, Math.ceil(Math.max(0, ingredientCount - 4) / 3) * 5);
  return roundFive(baseMinutes + complexityMinutes);
}

function recipeSpecificInstructions(recipe) {
  const name = normalize(recipe.name);
  if (name === 'xoi dua') {
    return 'Bước 1: Vo Gạo nếp, ngâm cho mềm rồi để ráo. Bước 2: Hấp gạo đến khi chín dẻo. Bước 3: Trộn nhẹ Nước cốt dừa, Đường kính và Muối theo lượng trong công thức; thêm Cùi dừa và Vừng rồi dùng nóng.';
  }
  if (name.includes('xoi xeo')) {
    return 'Bước 1: Vo gạo nếp; ngâm đỗ xanh nếu dùng hạt khô rồi để ráo. Bước 2: Hấp nếp đến khi chín, nấu hoặc hấp riêng đỗ xanh đến mềm. Bước 3: Tán nhẹ đỗ xanh, xới lên xôi và thêm các thành phần đã liệt kê trong công thức.';
  }
  if (name.includes('xoi ngo')) {
    return 'Bước 1: Vo gạo nếp và sơ chế ngô, đỗ xanh theo trạng thái ghi trong công thức. Bước 2: Hấp nếp cùng ngô đến khi chín dẻo; nấu riêng đỗ xanh nếu nguyên liệu còn khô. Bước 3: Trộn hoặc xếp các thành phần đã chín theo công thức rồi dùng nóng.';
  }
  if (name.startsWith('xoi banh khuc')) {
    return 'Bước 1: Vo gạo nếp, sơ chế rau khúc và các thành phần nhân đã liệt kê. Bước 2: Hấp chín phần nhân nếu cần, bọc/xếp gạo nếp quanh phần nhân theo dạng món. Bước 3: Hấp đến khi nếp chín dẻo; dùng nóng.';
  }
  if (name === 'com nam') {
    return 'Bước 1: Vo gạo và nấu chín với lượng nước đã ghi hoặc ước tính trong công thức. Bước 2: Để cơm bớt nóng, xới tơi rồi dùng tay sạch nắm thành phần vừa ăn. Bước 3: Dùng ngay hoặc bảo quản kín nếu mang theo.';
  }
  if (name === 'canh muop lac') {
    return 'Bước 1: Rửa lạc hạt; nấu trong nước đến khi lạc mềm. Bước 2: Gọt, rửa và cắt mướp; cho mướp cùng hành lá vào nồi, nấu vừa chín. Bước 3: Nêm hạt nêm theo lượng trong công thức rồi tắt bếp.';
  }
  if (name === 'cu cai xao trung') {
    return 'Bước 1: Rửa, gọt và thái củ cải; đánh tan trứng vịt. Bước 2: Làm nóng dầu, xào củ cải đến khi mềm vừa. Bước 3: Cho trứng vào đảo chín, nêm bột canh và mì chính theo lượng trong công thức.';
  }
  if (name === 'com rang thap cam') {
    return 'Bước 1: Nấu chín gạo thành cơm rồi để nguội bớt. Sơ chế cà rốt, giò lụa và dưa cải bẹ; đánh tan trứng. Bước 2: Làm nóng mỡ, đảo trứng đến khi vừa se rồi cho cà rốt và giò lụa vào. Bước 3: Thêm cơm và dưa cải bẹ, đảo đều đến khi nóng; nêm nước mắm và bột canh theo lượng đã ghi.';
  }
  if (name.startsWith('dau phu kho nam')) {
    return 'Bước 1: Rửa nấm, cắt miếng vừa ăn; chuẩn bị đậu phụ và thịt nạc băm. Bước 2: Làm nóng nồi, nấu thịt băm đến khi chín rồi thêm nấm và đảo đều. Bước 3: Cho đậu phụ, bột canh và đường theo lượng công thức vào; kho nhỏ lửa đến khi nấm mềm và món nóng đều.';
  }
  if (name === 'rau cai chip xao nam') {
    return 'Bước 1: Rửa cải chíp và nấm, cắt phần to thành miếng vừa ăn. Bước 2: Làm nóng dầu, xào nấm trước đến khi gần chín. Bước 3: Thêm cải chíp, đảo đến khi vừa mềm; nêm gia vị đã liệt kê rồi dùng nóng.';
  }
  return null;
}

function cookingInstructions(technique, ingredients) {
  const names = ingredients.map(item => item.name);
  const water = ingredients.filter(item => /^(?:nước|nước dùng|nước hầm|nước luộc|nước cốt)/iu.test(item.name));
  const proteins = ingredients.filter(item => /thịt|bò|heo|lợn|gà|vịt|cá|tôm|cua|mực|trứng|đậu phụ|đậu hũ|đỗ|đậu xanh/iu.test(item.name));
  const vegetables = ingredients.filter(item => /rau|cải|cà chua|cà rốt|bí|mướp|nấm|giá|măng|su su/iu.test(item.name));
  const seasonings = ingredients.filter(item => /muối|đường|nước mắm|nước tương|tiêu|gia vị|hạt nêm|dầu ăn/iu.test(item.name));
  const list = names.join(', ');
  const seasoningText = seasonings.length ? ` Nêm bằng ${seasonings.map(item => item.name).join(', ')} theo lượng ghi trong công thức.` : '';
  const waterText = water.length ? ` Dùng ${water.map(item => item.name).join(', ')} đúng lượng trong công thức.` : '';
  const proteinText = proteins.length ? proteins.map(item => item.name).join(', ') : list;
  const vegetableText = vegetables.length ? vegetables.map(item => item.name).join(', ') : list;
  const method = {
    fresh: `Rửa sạch ${list}; gọt vỏ, bỏ hạt nếu cần và cắt miếng vừa ăn. Dùng tươi ngay sau khi sơ chế.`,
    dessert: `Sơ chế các nguyên liệu ${list} theo trạng thái ghi trong công thức. Nấu hoặc làm lạnh chúng theo dạng món ${list} được mô tả; khuấy đều để nguyên liệu hòa quyện và kiểm tra độ chín trước khi dùng.`,
    reheat: `Mở hộp và chuyển ${list} sang nồi hoặc dụng cụ phù hợp; hâm nóng đến khi phần ăn nóng đều. Không hâm nóng hộp còn kín.${seasoningText} Dùng ngay sau khi hâm.`,
    soup: `Rửa và sơ chế ${list}. Đun nóng ${water.length ? water.map(item => item.name).join(', ') : 'phần chất lỏng đã liệt kê trong công thức'}; cho ${proteinText} vào nấu chín, sau đó thêm ${vegetableText} và nấu vừa mềm.${seasoningText} Dùng nóng.`,
    braise: `Sơ chế ${list}. Làm nóng nồi; cho ${proteinText} vào đảo săn, sau đó thêm ${water.length ? water.map(item => item.name).join(', ') : 'phần nước hoặc sốt đã có trong công thức'} và đun nhỏ lửa đến khi nguyên liệu chín mềm.${seasoningText} Dùng món khi đã chín.`,
    steam: `Sơ chế ${list} theo lượng ghi trong công thức. Xếp nguyên liệu vào xửng hoặc nồi hấp, đậy nắp và hấp đến khi phần dày nhất chín.${seasoningText} Dùng nóng.`,
    boil: `Sơ chế ${list}. Đun sôi ${water.length ? water.map(item => item.name).join(', ') : 'nước nếu công thức có ghi'}; cho nguyên liệu cần luộc vào nấu đến khi chín, rồi vớt ra để ráo.${seasoningText} Dùng nóng hoặc để nguội theo món.`,
    roast: `Sơ chế ${list} và làm nóng thiết bị nướng. Xếp nguyên liệu thành lớp đều, nướng đến khi phần dày nhất chín; trở mặt khi cần.${seasoningText} Dùng khi còn nóng.`,
    fry: `Sơ chế ${list}. Làm nóng chảo; dùng dầu ăn nếu công thức có liệt kê, rồi chiên hoặc rán nguyên liệu đến khi chín đều hai mặt.${seasoningText} Để ráo phần dầu thừa nếu có và dùng nóng.`,
    stirFry: `Sơ chế ${list}. Làm nóng chảo; dùng dầu ăn nếu công thức có liệt kê, cho ${proteinText} vào đảo chín rồi thêm ${vegetableText} và đảo vừa chín tới.${seasoningText} Dọn món ngay khi còn nóng.`,
    mix: `Sơ chế ${list} đến trạng thái có thể dùng trực tiếp hoặc đã nấu chín theo công thức. Trộn đều các nguyên liệu; chỉ dùng phần nước sốt hoặc gia vị đã liệt kê.${seasoningText} Dùng ngay sau khi trộn.`,
    stickyRice: `Sơ chế ${list}. Hấp hoặc làm nóng phần nếp/xôi và nấu chín riêng các nguyên liệu còn lại theo cách phù hợp với tên món.${waterText}${seasoningText} Ghép các thành phần đã chín thành món ${list} và dùng nóng.`,
    cook: `Sơ chế ${list}. Nấu các nguyên liệu trong nồi hoặc chảo phù hợp, cho nguyên liệu lâu chín vào trước và nấu đến khi tất cả chín.${waterText}${seasoningText} Dọn món sau khi kiểm tra độ chín.`,
  }[technique];
  return method.replace(/\s+/g, ' ').trim();
}

function generateRecipeCookingDraft(recipe = {}) {
  const ingredients = (Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
    .filter(item => typeof item?.name === 'string' && item.name.trim());
  const technique = cookingTechnique(recipe);
  return {
    cookingMethod: recipeSpecificInstructions(recipe) || cookingInstructions(technique, ingredients),
    cookingTimeMinutes: estimatedCookingTime(technique, ingredients.length),
    cookingTimeEstimate: {
      status: 'estimated',
      confidence: 'low',
      method: 'dish-technique-base-plus-ingredient-complexity-demo-v1',
      technique,
      ingredientCount: ingredients.length,
      note: 'Thời gian là ước tính minh họa theo kiểu nấu và số nguyên liệu, không phải thời gian đã được thử nghiệm.',
    },
  };
}

module.exports = { cookingTechnique, estimatedCookingTime, generateRecipeCookingDraft };
