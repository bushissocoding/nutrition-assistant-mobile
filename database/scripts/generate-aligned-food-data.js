const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const ROOT = path.resolve(__dirname, '../..');
const DATA = path.join(ROOT, 'database/data');
const CREATED_ON = '2026-12-04';
const nutritionPath = path.join(DATA, 'Nutrition/vdd_mon_an.json');
const foodPricesPath = path.join(DATA, 'price/food_prices.json');
const foodPricesCsvPath = path.join(DATA, 'price/food_prices.csv');
const foodRecipesPath = path.join(DATA, 'recipe/food_recipes.json');
const foodRecipesCsvPath = path.join(DATA, 'recipe/food_recipes.csv');

const WINMART_SNAPSHOT_SHA256 = '02bdaa924041d5c5dd0f3baaf332f6eb7efd13a56b8d42ebfd32af7b7f505e42';
const RETAINED_WINMART_OBSERVATIONS = Object.freeze([
  {
    name: 'Củ đậu',
    sku: '10053939KG',
    packageAmount: 1000,
    packageBaseUnit: 'g',
    effectivePriceVnd: 29900,
    pricePer100BaseUnitsVnd: 2990,
    url: 'https://winmart.vn/products/cu-dau--s10053939',
    sourceRow: 1,
  },
  {
    name: 'Chôm chôm',
    sku: '10054822KG',
    packageAmount: 1000,
    packageBaseUnit: 'g',
    effectivePriceVnd: 79900,
    pricePer100BaseUnitsVnd: 7990,
    url: 'https://winmart.vn/products/chom-chom--s10054822',
    sourceRow: 2,
  },
]);

const PRICE_BASELINES_VND_PER_100 = Object.freeze({
  cannedAndInstant: 13800,
  drinks: 13300,
  dairy: 8500,
  desserts: 16500,
  snacks: 32700,
  noodlesAndSoups: 21500,
  bakery: 18600,
  riceAndPorridge: 16800,
  fruit: 7600,
  eggsAndTofu: 6500,
  produce: 7500,
  seafood: 30900,
  meatAndSavory: 22300,
});

const CATEGORY_LABELS = Object.freeze({
  cannedAndInstant: 'Thực phẩm đóng hộp và ăn liền',
  drinks: 'Đồ uống',
  dairy: 'Sữa và chế phẩm',
  desserts: 'Chè, kem và tráng miệng',
  snacks: 'Bánh kẹo',
  noodlesAndSoups: 'Phở, bún, miến và canh',
  bakery: 'Bánh mỳ và bánh bột',
  riceAndPorridge: 'Cơm, xôi và cháo',
  fruit: 'Trái cây',
  eggsAndTofu: 'Trứng và đậu phụ',
  produce: 'Rau củ',
  seafood: 'Hải sản',
  meatAndSavory: 'Thịt và món mặn',
});

const PRICE_REFERENCES = Object.freeze([
  { name: 'Bắp cải trắng', priceVnd: 27000, packageAmount: null, packageUnit: 'unit not stated', url: 'https://winmart.vn/products/bap-cai-trang--s10054020' },
  { name: 'Cải bó xôi gói 300g', priceVnd: 22500, packageAmount: 300, packageUnit: 'g', url: 'https://winmart.vn/products/cai-bo-xoi-300g--s10281704' },
  { name: 'Nấm kim châm 150g', priceVnd: 14900, packageAmount: 150, packageUnit: 'g', url: 'https://winmart.vn/products/nam-kim-cham-150g--s10053991' },
  { name: 'Giá đỗ 300g', priceVnd: 9000, packageAmount: 300, packageUnit: 'g', url: 'https://winmart.vn/products/gia-do-300g--s10281716' },
  { name: 'Cần tây lớn WinEco', priceVnd: 47900, packageAmount: null, packageUnit: 'unit not stated', url: 'https://winmart.vn/products/wineco-can-tay-lon-l1--s10054767' },
]);

function sha256(bytes) {
  const text = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes);
  return createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizedVietnameseLower(value) {
  return String(value || '').trim().normalize('NFC').toLocaleLowerCase('vi-VN');
}

function classifyFood(food) {
  const lower = normalizedVietnameseLower(food.name_vi || food.name_en);
  const cid = food.category_id;

  if (cid === '6960cd340d785b5b9b096b23' || /cá hộp|hộp sốt|cá ngừ hộp/.test(lower)) {
    return 'cannedAndInstant';
  }
  if (/^(nước ép|nước mía|nước trà|nước cam|nước chanh|nước dừa|sinh tố|trà |cà phê )/.test(lower)) {
    return 'drinks';
  }
  if (cid === '6951042411656994ae051673'
    || (/^(sữa |sữa chua|váng sữa|phô mai)/.test(lower) && !/(chiên|rán|sữa chua mít)/.test(lower))) {
    return 'dairy';
  }
  if (cid === '694e0ba833b9141877035c73'
    || cid === '69042a7bd96ee1f60a01394a'
    || /^(chè |tào phớ|kem |sữa chua mít|caramen|thạch |hoa quả dầm|sủi dìn|bánh trôi|bánh chay|nha đam)/.test(lower)) {
    return 'desserts';
  }
  if (cid === '6948cdd43d56d2ec5501e203'
    || /^(kẹo |socola|bim bim|bỏng ngô|bánh quy|bánh quế|bánh kem xốp|bánh gấu|bánh chocopie|bánh trứng custas|bánh sữa|bánh đậu xanh|bánh cốm|bánh pía|bánh dẻo|bánh nướng|bánh su kem|mứt|hạt dẻ|lạc chiên|cốm |phồng tôm|phô mai chiên|pho mai que)/.test(lower)) {
    return 'snacks';
  }
  if (/^(phở|bún|miến|mỳ|mì|hủ tiếu|bánh đa cua|bánh đa bò|bánh đa cá|bánh đa trộn|bánh đa nấu|bánh đa ngan|bánh canh|lẩu|súp|canh )/.test(lower)) {
    return 'noodlesAndSoups';
  }
  if (cid === '67e39a99ab34d0b66a08bd32' || /^(bánh |burger|hamburger|pizza|quẩy)/.test(lower)) {
    return 'bakery';
  }
  if (/^(cơm |cơm$|cơn hến|xôi |xôi$|cháo |sushi)/.test(lower)) {
    return 'riceAndPorridge';
  }
  if (cid === '69512ee4ea942b05c00be6f9'
    || /^(vú sữa|mận |đào$|đào |xoài|chuối|cam |cam$|bưởi|dứa|táo |vải |nhãn|mít|lê |lê$|nho |ổi|sầu riêng|quýt|quả |na$|na |hồng |chôm chôm|thanh long|măng cụt|đu đủ|dưa hấu|dưa lê|dưa bở|dâu tây|lựu|nhót|me )/.test(lower)) {
    return 'fruit';
  }
  if (/^(trứng |đậu phụ|đậu hũ)/.test(lower)) {
    return 'eggsAndTofu';
  }
  if (/^(rau |cải |bắp cải|su hào|su su|ngọn su su|mướp|bí |bầu |cà chua|dưa chuột|củ |cà rốt|khoai |sắn |ngô |đậu cove|đậu đũa|giá đỗ|măng |kiệu muối|hành củ muối|cà pháo muối|ớt đỏ|salad rau củ|nộm rau muống)/.test(lower)) {
    return 'produce';
  }
  if (/^(cá |chả cá|chả rươi|tôm |mực |cua |ghẹ |ốc |ngao |nghêu |sò |hàu |hến |trai |lươn |trạch |giá bể)/.test(lower)) {
    return 'seafood';
  }
  if (/^(thịt |sườn |bò |bê |trâu |lợn |heo |gà |cánh gà|đùi gà|chân gà|set cánh|vịt |ngan |chim |dê |ếch |tim |gan |lòng |dạ dày|lưỡi |tai |đuôi |bì |tiết |dồi |giò |chả |nem |xúc xích|phá lấu|nộm |gỏi |cuốn bỗng|nhộng |bắp xào)/.test(lower)) {
    return 'meatAndSavory';
  }
  throw new Error(`Unclassified nutrition food record: ${food.code} (${food.name_vi || food.name_en})`);
}

function categoryLabel(group) {
  return CATEGORY_LABELS[group] || 'Thịt và món mặn';
}

function baseUnitFor(food, group) {
  const lower = normalizedVietnameseLower(food.name_vi || food.name_en);
  if (group === 'drinks') return 'ml';
  if (group === 'dairy' && /^(sữa tươi|sữa bò|sữa dê|sữa tiệt trùng|sữa thanh trùng|sữa đậu nành|sữa ngô|sữa milo|sữa chua uống)/.test(lower)) {
    return 'ml';
  }
  return 'g';
}

function estimateFor(group, foodCode) {
  const base = PRICE_BASELINES_VND_PER_100[group];
  if (!base) throw new Error(`Missing price baseline for category group: ${group}`);
  const suffix = Number.parseInt(sha256(Buffer.from(foodCode)).slice(0, 4), 16) % 25;
  const center = Math.round(base * (0.88 + suffix / 100) / 100) * 100;
  const low = Math.max(100, Math.floor(center * 0.75 / 100) * 100);
  const high = Math.ceil(center * 1.25 / 100) * 100;
  return { lowVnd: low, typicalVnd: center, highVnd: high };
}

function buildCulinaryDraft(name, lower, group, baseUnit) {
  if (group === 'cannedAndInstant') {
    return {
      mainAmount: 150,
      cookingTimeMinutes: 10,
      support: [
        { name: 'Hành tím băm', amount: 10, unit: 'g' },
        { name: 'Cà chua tươi (tùy chọn)', amount: 50, unit: 'g' },
        { name: 'Hành lá, tiêu xay', amount: 5, unit: 'g' },
      ],
      steps: [
        `Mở hộp ${name} cẩn thận, giữ lại phần sốt đi kèm.`,
        'Phi thơm hành tím, cho cà chua bổ múi (nếu dùng) vào đảo mềm rồi trút phần cá hộp và sốt vào hâm nóng lửa nhỏ 3–5 phút để cá không bị nát.',
        'Rắc hành lá và tiêu xay, dùng nóng với cơm trắng hoặc bánh mỳ.',
      ],
    };
  }

  if (group === 'noodlesAndSoups') {
    if (/^lẩu/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 35,
        support: [
          { name: 'Nước dùng lẩu', amount: 500, unit: 'ml' },
          { name: 'Rau nhúng lẩu và nấm', amount: 120, unit: 'g' },
          { name: 'Bún tươi hoặc mỳ ăn kèm', amount: 100, unit: 'g' },
          { name: 'Sả, gừng, gia vị lẩu', amount: 15, unit: 'g' },
        ],
        steps: [
          `Sơ chế các nguyên liệu cho món ${name}, rửa sạch rau nhúng và nấm để ráo nước.`,
          'Đun sôi nước dùng cùng sả, gừng và gia vị lẩu cho dậy mùi thơm.',
          'Nhúng lần lượt nguyên liệu chính và rau ăn kèm khi nước sôi, dùng nóng cùng bún hoặc mỳ.',
        ],
      };
    }
    if (/^(canh |súp)/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 20,
        support: [
          { name: 'Nước hoặc nước dùng nhạt', amount: 300, unit: 'ml' },
          { name: 'Hành tím, hành lá, rau thơm', amount: 15, unit: 'g' },
          { name: 'Muối, nước mắm vừa ăn', amount: 4, unit: 'g' },
        ],
        steps: [
          `Sơ chế các thành phần của ${name} thành miếng vừa ăn.`,
          'Đun sôi nước dùng, thả nguyên liệu theo thứ tự chín lâu trước rồi hạ nhỏ lửa nấu đến khi mềm ngọt.',
          'Nêm gia vị vừa miệng, thêm hành lá và rau thơm, tắt bếp và múc ra bát dùng nóng.',
        ],
      };
    }
    if (/(xào|trộn|cuốn|chiên|chấm|bún chả|bún đậu|bún nem)/.test(lower)) {
      return {
        mainAmount: 220,
        cookingTimeMinutes: 20,
        support: [
          { name: 'Rau cải, giá đỗ hoặc rau sống ăn kèm', amount: 80, unit: 'g' },
          { name: 'Hành tỏi phi', amount: 10, unit: 'g' },
          { name: 'Nước sốt trộn hoặc nước chấm pha nhạt', amount: 15, unit: 'ml' },
          { name: 'Rau thơm, lạc rang (tùy món)', amount: 10, unit: 'g' },
        ],
        steps: [
          `Chuẩn bị sợi và phần nhân cho ${name}, rửa sạch rau ăn kèm để ráo.`,
          'Chế biến nhanh phần nhân và sợi trên lửa vừa hoặc bày gọn ra đĩa kèm rau sống.',
          'Rưới nước sốt trộn hoặc chấm kèm nước chấm pha hài hòa, thêm hành phi và rau thơm trước khi dùng.',
        ],
      };
    }
    return {
      mainAmount: 250,
      cookingTimeMinutes: 25,
      support: [
        { name: 'Nước dùng ninh xương hoặc rau củ', amount: 350, unit: 'ml' },
        { name: 'Hành lá, rau mùi, giá trần', amount: 30, unit: 'g' },
        { name: 'Chanh, ớt, gia vị', amount: 8, unit: 'g' },
      ],
      steps: [
        `Trần nhanh sợi của món ${name} qua nước sôi rồi cho vào bát tô.`,
        'Xếp phần nhân và hành lá, rau mùi lên trên, chan ngập nước dùng đang sôi nóng.',
        'Dùng nóng kèm chanh, ớt và rau sống tùy khẩu vị.',
      ],
    };
  }

  if (group === 'riceAndPorridge') {
    if (/^cháo/.test(lower)) {
      return {
        mainAmount: 250,
        cookingTimeMinutes: 30,
        support: [
          { name: 'Nước dùng ninh gạo', amount: 300, unit: 'ml' },
          { name: 'Hành lá, tía tô, gừng thái chỉ', amount: 15, unit: 'g' },
          { name: 'Tiêu xay, nước mắm', amount: 3, unit: 'g' },
        ],
        steps: [
          `Vo sạch gạo và sơ chế phần nhân cho món ${name}.`,
          'Ninh gạo với nước dùng ở lửa nhỏ đến khi hạt gạo nở sánh, cho nhân vào nấu chín đều và nêm vừa miệng.',
          'Múc cháo ra bát, thêm hành lá, tía tô, gừng và tiêu xay rồi thưởng thức khi còn nóng.',
        ],
      };
    }
    if (/^xôi/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 25,
        support: [
          { name: 'Hành phi giòn', amount: 8, unit: 'g' },
          { name: 'Đỗ xanh, vừng hoặc dưa góp ăn kèm', amount: 25, unit: 'g' },
        ],
        steps: [
          `Đồ hoặc hâm nóng phần nếp của món ${name} bằng xửng hấp để hạt xôi dẻo tơi.`,
          'Bày xôi ra bát hoặc đĩa cùng phần nhân đặc trưng của món.',
          'Rắc hành phi và đồ ăn kèm lên trên, dùng khi xôi còn ấm.',
        ],
      };
    }
    if (/(rang|chiên)/.test(lower)) {
      return {
        mainAmount: 220,
        cookingTimeMinutes: 15,
        support: [
          { name: 'Trứng gà', amount: 30, unit: 'g' },
          { name: 'Cà rốt hạt lựu, đậu Hà Lan, hành lá', amount: 40, unit: 'g' },
          { name: 'Dầu ăn, nước tương', amount: 8, unit: 'ml' },
        ],
        steps: [
          `Đánh tơi cơm nguội và chuẩn bị phần nhân cho món ${name}.`,
          'Làm nóng chảo với ít dầu ăn, đảo đều cơm với trứng và rau củ trên lửa lớn cho hạt cơm săn ráo.',
          'Nêm nước tương vừa vị, thêm hành lá đảo nhanh rồi bày ra đĩa dùng nóng.',
        ],
      };
    }
    if (/^(sushi|cơm nắm)/.test(lower)) {
      return {
        mainAmount: 180,
        cookingTimeMinutes: 15,
        support: [
          { name: 'Rong biển hoặc vừng rang', amount: 5, unit: 'g' },
          { name: 'Nước tương, gừng hồng (tùy chọn)', amount: 10, unit: 'ml' },
        ],
        steps: [
          `Chuẩn bị cơm chín dẻo và nhân cho món ${name}.`,
          'Cuộn hoặc nắm chắc tay thành miếng vừa ăn cùng rong biển hoặc vừng rang.',
          'Cắt miếng gọn gàng, bày ra đĩa và dùng kèm nước tương nếu thích.',
        ],
      };
    }
    return {
      mainAmount: 250,
      cookingTimeMinutes: 25,
      support: [
        { name: 'Rau luộc hoặc dưa góp ăn kèm', amount: 80, unit: 'g' },
        { name: 'Canh rau nhạt ăn kèm', amount: 150, unit: 'ml' },
      ],
      steps: [
        `Nấu chín cơm trắng và chuẩn bị phần thức ăn mặn cho ${name}.`,
        'Bày cơm nóng ra đĩa cùng phần món chính và rau luộc hoặc dưa góp để cân bằng vị.',
        'Dùng nóng kèm một bát canh rau thanh nhẹ.',
      ],
    };
  }

  if (group === 'bakery') {
    if (/^(bánh mỳ|bánh mì|burger|hamburger)/.test(lower)) {
      return {
        mainAmount: 180,
        cookingTimeMinutes: 10,
        support: [
          { name: 'Dưa chuột, đồ chua, rau mùi', amount: 35, unit: 'g' },
          { name: 'Tương ớt hoặc nước sốt vừa đủ', amount: 10, unit: 'g' },
        ],
        steps: [
          `Nướng nóng giòn vỏ bánh cho món ${name} và chuẩn bị phần nhân nóng.`,
          'Xếp nhân, dưa chuột, đồ chua và rau mùi vào giữa bánh, thêm lượng sốt vừa đủ.',
          'Thưởng thức ngay khi vỏ bánh còn giòn ấm.',
        ],
      };
    }
    if (/^pizza/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 15,
        support: [
          { name: 'Tương cà, lá oregano (tùy chọn)', amount: 10, unit: 'g' },
          { name: 'Salad rau xanh ăn kèm', amount: 50, unit: 'g' },
        ],
        steps: [
          `Làm nóng lò hoặc nồi chiên không dầu và nướng ${name} đến khi đế vàng giòn, phô mai chảy đều.`,
          'Cắt thành lát tam giác vừa ăn, rắc nhẹ lá thơm nếu thích.',
          'Dùng nóng kèm salad rau xanh cho đỡ ngấy.',
        ],
      };
    }
    if (/^(bánh cuốn|bánh bèo|bánh bột lọc|bánh giò|bánh bao|bánh tẻ|bánh chưng|bánh dày|bánh gai|bánh tro|bánh khúc|bánh đúc|bánh gio)/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 15,
        support: [
          { name: 'Nước chấm pha nhạt (tùy món)', amount: 25, unit: 'ml' },
          { name: 'Hành phi, rau thơm hoặc dưa góp', amount: 20, unit: 'g' },
        ],
        steps: [
          `Hấp nóng ${name} trên xửng khoảng 5–10 phút đến khi bánh mềm dẻo và nóng đều.`,
          'Bày bánh ra đĩa, rắc hành phi và rau thơm hoặc đồ ăn kèm phù hợp.',
          'Chấm kèm nước chấm pha hài hòa hoặc dùng trực tiếp tùy loại bánh.',
        ],
      };
    }
    if (/^(bánh xèo|bánh tôm|bánh gối|bánh rán|bánh tiêu|quẩy|bánh ngô|bánh khoai|bánh chuối|bánh gà|bánh tráng|bánh đa)/.test(lower)) {
      return {
        mainAmount: 180,
        cookingTimeMinutes: 20,
        support: [
          { name: 'Rau sống, xà lách, rau thơm (tùy món)', amount: 50, unit: 'g' },
          { name: 'Nước chấm chua ngọt hoặc tương ớt', amount: 25, unit: 'ml' },
        ],
        steps: [
          `Chế biến hoặc làm nóng giòn ${name}, sau đó đặt lên giấy thấm dầu cho ráo bề mặt.`,
          'Bày bánh ra đĩa cùng rau sống và đồ chua nếu là bánh mặn.',
          'Dùng nóng cùng nước chấm pha vừa vị hoặc thưởng thức trực tiếp.',
        ],
      };
    }
    return {
      mainAmount: 150,
      cookingTimeMinutes: 10,
      support: [
        { name: 'Trái cây tươi hoặc sốt kèm vừa đủ', amount: 30, unit: 'g' },
      ],
      steps: [
        `Chuẩn bị hoặc làm ấm nhẹ ${name} theo đúng kết cấu của bánh.`,
        'Bày phần bánh ra đĩa gọn gàng, thêm trái cây hoặc sốt kèm vừa phải nếu phù hợp.',
        'Dùng ngay khi bánh còn thơm ngon.',
      ],
    };
  }

  if (group === 'desserts') {
    if (/^(chè |sủi dìn|bánh trôi|bánh chay)/.test(lower)) {
      return {
        mainAmount: 200,
        cookingTimeMinutes: 20,
        support: [
          { name: 'Nước cốt dừa hoặc nước đường gừng nhẹ', amount: 30, unit: 'ml' },
          { name: 'Dừa nạo, vừng rang hoặc đá viên (tùy chọn)', amount: 20, unit: 'g' },
        ],
        steps: [
          `Nấu chín mềm các nguyên liệu của món ${name} trong nước đường thanh nhẹ, thơm gừng hoặc lá dứa.`,
          'Múc ra bát hoặc cốc, rưới thêm ít nước cốt dừa và rắc vừng rang hoặc dừa nạo.',
          'Dùng nóng hay thêm đá lạnh tùy đặc trưng của từng món chè.',
        ],
      };
    }
    return {
      mainAmount: 150,
      cookingTimeMinutes: 5,
      support: [
        { name: 'Trái cây tươi cắt hạt lựu hoặc lá bạc hà (tùy chọn)', amount: 30, unit: 'g' },
      ],
      steps: [
        `Giữ lạnh ${name} ở nhiệt độ phù hợp để giữ độ mịn và mát.`,
        'Múc một phần vừa ăn ra bát hoặc ly, có thể thêm ít trái cây tươi hoặc đá bào nếu thích.',
        'Dùng ngay sau khi chuẩn bị để giữ trọn hương vị.',
      ],
    };
  }

  if (group === 'snacks') {
    if (/(chiên|rán|nướng|luộc)/.test(lower)) {
      return {
        mainAmount: 100,
        cookingTimeMinutes: 15,
        support: [
          { name: 'Tương ớt hoặc muối tiêu (tùy món)', amount: 10, unit: 'g' },
        ],
        steps: [
          `Chế biến nóng ${name} đến khi chín thơm và đạt độ giòn hoặc bùi phù hợp.`,
          'Để ráo dầu hoặc bóc vỏ nếu cần, chia thành một phần ăn nhẹ.',
          'Dùng khi còn ấm kèm gia vị chấm nhẹ nếu thích.',
        ],
      };
    }
    return {
      mainAmount: 50,
      cookingTimeMinutes: 5,
      support: [
        { name: 'Trà ấm không đường dùng kèm (tùy chọn)', amount: 150, unit: 'ml' },
      ],
      steps: [
        `Kiểm tra hạn sử dụng và hướng dẫn bảo quản của ${name}.`,
        'Chia ra một khẩu phần nhỏ vừa ăn, đậy kín phần còn lại để tránh ỉu.',
        'Có thể thưởng thức cùng một tách trà ấm không đường.',
      ],
    };
  }

  if (group === 'drinks') {
    return {
      mainAmount: 200,
      cookingTimeMinutes: 5,
      support: [
        { name: 'Đá viên hoặc lát chanh, lá bạc hà (tùy chọn)', amount: 30, unit: 'g' },
      ],
      steps: [
        `Pha chế hoặc rót ${name} từ nguyên liệu tươi sạch theo khẩu vị thanh nhẹ.`,
        'Khuấy đều, thêm đá viên hoặc lát chanh, lá bạc hà tùy chọn.',
        'Thưởng thức ngay khi còn mát hoặc ấm tùy loại đồ uống.',
      ],
    };
  }

  if (group === 'dairy') {
    const isLiquid = baseUnit === 'ml';
    return {
      mainAmount: isLiquid ? 200 : 100,
      cookingTimeMinutes: 5,
      support: [],
      steps: [
        `Kiểm tra hạn sử dụng và nhiệt độ bảo quản của ${name} trước khi dùng.`,
        isLiquid
          ? 'Lắc nhẹ hộp nếu cần rồi rót một phần vào ly sạch, có thể uống mát hoặc hâm ấm nhẹ.'
          : 'Mở nắp hoặc cắt một phần vừa ăn, dùng trực tiếp hoặc kết hợp cùng trái cây tươi theo sở thích.',
        'Bảo quản lạnh phần chưa dùng hết theo hướng dẫn trên bao bì.',
      ],
    };
  }

  if (group === 'fruit') {
    if (/(khô|sấy)/.test(lower)) {
      return {
        mainAmount: 50,
        cookingTimeMinutes: 5,
        support: [],
        steps: [
          `Chia một phần ${name} vừa đủ ra đĩa nhỏ.`,
          'Dùng trực tiếp như món ăn nhẹ hoặc kết hợp cùng sữa chua không đường.',
          'Đóng kín túi hoặc hộp phần còn lại để giữ độ giòn dẻo.',
        ],
      };
    }
    if (/dầm/.test(lower)) {
      return {
        mainAmount: 150,
        cookingTimeMinutes: 10,
        support: [
          { name: 'Muối ớt, đường (lượng nhỏ)', amount: 5, unit: 'g' },
        ],
        steps: [
          `Rửa sạch, gọt vỏ và cắt miếng vừa ăn nguyên liệu cho món ${name}.`,
          'Trộn đều với lượng nhỏ muối ớt và đường, để thấm khoảng 5 phút.',
          'Dùng trực tiếp khi còn giòn mát.',
        ],
      };
    }
    return {
      mainAmount: 150,
      cookingTimeMinutes: 5,
      support: [],
      steps: [
        `Rửa sạch ${name} dưới vòi nước chảy và để ráo.`,
        'Gọt vỏ, bỏ hạt nếu cần rồi cắt thành miếng vừa ăn.',
        'Dùng tươi ngay sau khi sơ chế để giữ độ ngọt và giòn tự nhiên.',
      ],
    };
  }

  if (/(muối|nộm|gỏi|salad|tái chanh|cuốn)/.test(lower)) {
    return {
      mainAmount: 180,
      cookingTimeMinutes: 15,
      support: [
        { name: 'Rau thơm, tỏi ớt, nước cốt chanh', amount: 20, unit: 'g' },
        { name: 'Lạc rang giã dập (tùy món)', amount: 10, unit: 'g' },
      ],
      steps: [
        `Rửa sạch và sơ chế kỹ các nguyên liệu của món ${name}, để thật ráo nước.`,
        'Pha hỗn hợp nước trộn chua ngọt hài hòa từ chanh, tỏi ớt và gia vị rồi trộn đều tay.',
        'Bày ra đĩa, thêm rau thơm và lạc rang giã dập trước khi thưởng thức.',
      ],
    };
  }
  if (/(luộc|hấp)/.test(lower)) {
    const isSteam = /hấp/.test(lower);
    return {
      mainAmount: 200,
      cookingTimeMinutes: 15,
      support: [
        { name: 'Nước sạch', amount: 400, unit: 'ml' },
        { name: 'Gừng lát, sả hoặc hành lá', amount: 10, unit: 'g' },
        { name: 'Muối hoặc gia vị chấm nhẹ', amount: 3, unit: 'g' },
      ],
      steps: [
        `Rửa sạch và sơ chế ${name} cho hết mùi và ráo nước.`,
        `Đun sôi nước cùng gừng hoặc sả rồi ${isSteam ? 'hấp cách thủy' : 'luộc'} đến khi chín tới, giữ được độ ngọt tự nhiên.`,
        'Vớt ra để ráo, thái miếng vừa ăn nếu cần và dùng nóng kèm gia vị chấm nhẹ.',
      ],
    };
  }
  if (/(xào|lúc lắc)/.test(lower)) {
    return {
      mainAmount: 200,
      cookingTimeMinutes: 15,
      support: [
        { name: 'Dầu thực vật', amount: 8, unit: 'ml' },
        { name: 'Tỏi băm, hành tím', amount: 8, unit: 'g' },
        { name: 'Hành lá, tiêu, gia vị vừa ăn', amount: 4, unit: 'g' },
      ],
      steps: [
        `Sơ chế và thái miếng vừa ăn nguyên liệu cho món ${name}.`,
        'Làm nóng chảo với ít dầu thực vật, phi thơm hành tỏi rồi đảo nhanh tay trên lửa lớn cho chín đều và không ra nhiều nước.',
        'Nêm gia vị vừa miệng, thêm hành lá và tiêu rồi trút ra đĩa dùng nóng.',
      ],
    };
  }
  if (/(kho|om|rim|sốt vang|tần|nấu đông|nấu dưa|nấu chua|phá lấu|sốt cà chua)/.test(lower)) {
    return {
      mainAmount: 200,
      cookingTimeMinutes: 30,
      support: [
        { name: 'Nước sôi hoặc nước dừa tươi', amount: 120, unit: 'ml' },
        { name: 'Hành tím, tỏi, gừng hoặc nghệ', amount: 12, unit: 'g' },
        { name: 'Nước mắm, tiêu, gia vị kho', amount: 8, unit: 'g' },
      ],
      steps: [
        `Sơ chế sạch nguyên liệu cho món ${name} và ướp sơ với hành tỏi, gia vị khoảng 10–15 phút.`,
        'Xào săn bề mặt rồi thêm nước sôi hoặc nước sốt, hạ nhỏ lửa đun liu riu đến khi chín mềm và sánh đậm vị.',
        'Nêm lại cho hài hòa, rắc thêm tiêu hoặc hành lá rồi dùng nóng với cơm.',
      ],
    };
  }
  if (/(nướng|quay|xá xíu)/.test(lower)) {
    return {
      mainAmount: 200,
      cookingTimeMinutes: 25,
      support: [
        { name: 'Sả băm, tỏi, mật ong hoặc ngũ vị', amount: 12, unit: 'g' },
        { name: 'Dầu ăn phết bề mặt', amount: 5, unit: 'ml' },
        { name: 'Rau sống, dưa chuột ăn kèm', amount: 50, unit: 'g' },
      ],
      steps: [
        `Sơ chế ${name}, thấm khô bề mặt và ướp đều gia vị cho ngấm.`,
        'Nướng hoặc quay ở nhiệt độ vừa, lật đều mặt và phết mỏng lớp dầu để bề mặt vàng thơm mà không bị cháy xém.',
        'Để nghỉ vài phút, cắt miếng vừa ăn và dùng nóng kèm rau sống, dưa chuột.',
      ],
    };
  }
  if (/(rán|chiên|rang)/.test(lower)) {
    return {
      mainAmount: 180,
      cookingTimeMinutes: 20,
      support: [
        { name: 'Dầu thực vật', amount: 15, unit: 'ml' },
        { name: 'Hành tỏi hoặc sả ớt (tùy món)', amount: 8, unit: 'g' },
        { name: 'Xà lách, dưa chuột ăn kèm', amount: 40, unit: 'g' },
      ],
      steps: [
        `Sơ chế ${name} và thấm ráo bề mặt để hạn chế bắn dầu.`,
        'Làm nóng chảo với lượng dầu vừa đủ, áp chảo hoặc rang chín vàng đều các mặt trên lửa vừa.',
        'Đặt lên giấy thấm dầu cho ráo rồi bày ra đĩa dùng nóng cùng rau củ ăn kèm.',
      ],
    };
  }
  if (/^(cà chua|dưa chuột|củ đậu)$/.test(lower)) {
    return {
      mainAmount: 150,
      cookingTimeMinutes: 5,
      support: [],
      steps: [
        `Rửa sạch ${name} dưới vòi nước chảy, ngâm rửa kỹ rồi để ráo.`,
        'Gọt vỏ nếu cần và thái lát vừa ăn.',
        'Dùng tươi trực tiếp hoặc ăn kèm bữa cơm gia đình.',
      ],
    };
  }
  if (/^(giò|chả|nem chua|nem tai|nem thính|bì bò)/.test(lower)) {
    return {
      mainAmount: 150,
      cookingTimeMinutes: 10,
      support: [
        { name: 'Rau thơm, tỏi thái lát, tương ớt', amount: 20, unit: 'g' },
      ],
      steps: [
        `Kiểm tra độ tươi sạch và cắt hoặc bày ${name} thành từng miếng vừa ăn.`,
        'Xếp gọn ra đĩa cùng rau thơm, lá sung hoặc tỏi lát tùy món.',
        'Chấm kèm tương ớt hoặc nước mắm tỏi ớt pha nhạt.',
      ],
    };
  }
  return {
    mainAmount: 180,
    cookingTimeMinutes: 15,
    support: [
      { name: 'Rau thơm, gia vị vừa ăn', amount: 15, unit: 'g' },
    ],
    steps: [
      `Sơ chế sạch và chuẩn bị phần nguyên liệu cho món ${name}.`,
      'Chế biến hoặc làm nóng đúng độ chín phù hợp với đặc trưng món ăn.',
      'Bày ra đĩa cùng rau thơm, nêm vừa khẩu vị và dùng khi còn ngon.',
    ],
  };
}

function recipeDraft(food, group, rowIndex) {
  const name = String(food.name_vi || food.name_en || 'Thực phẩm mẫu').trim();
  const lower = normalizedVietnameseLower(name);
  const baseUnit = baseUnitFor(food, group);
  const nutritionFoodId = `vietnam-nin:${String(food.code).replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`;
  const draft = buildCulinaryDraft(name, lower, group, baseUnit);
  const main = {
    name,
    amount: draft.mainAmount,
    unit: baseUnit,
    nutritionFoodCode: food.code,
    nutritionFoodId,
    role: 'linked-demo-food',
  };
  return {
    id: `recipe-${food.code}-${rowIndex + 1}`,
    nutritionFoodCode: food.code,
    nutritionFoodId,
    nutritionSourceRow: rowIndex + 1,
    name,
    description: 'Bản nháp gợi ý theo tên thực phẩm; công thức và khẩu phần chưa được kiểm tra.',
    dishType: `Gợi ý minh họa · ${categoryLabel(group)}`,
    servingSize: '1 phần minh họa; khối lượng chưa được thẩm định',
    cookingTimeMinutes: draft.cookingTimeMinutes,
    ingredients: [main, ...draft.support],
    cookingMethod: draft.steps.join(' '),
    tags: ['draft', group],
    nutritionUsage: 'Chỉ liên kết tới mã thực phẩm để tra cứu; thành phần và cách làm chưa được kiểm chứng nên không dùng để tính dinh dưỡng.',
    budgetUsage: 'Không dùng để tính ngân sách; các nguyên liệu phụ chưa có ánh xạ giá đầy đủ.',
    status: 'draft',
    creationMethod: 'nutrition-assistant-template-v2',
    source: { id: 'project-recipe-drafts', name: 'Gợi ý công thức minh họa do dự án', url: null, createdOn: CREATED_ON },
  };
}

function serializeCsv(rows, headers = [...new Set(rows.flatMap(row => Object.keys(row)))]) {
  const escape = value => {
    const text = value === null || value === undefined
      ? ''
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `${headers.join(',')}\n${rows.map(row => headers.map(header => escape(row[header])).join(',')).join('\n')}${rows.length ? '\n' : ''}`;
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
  const nutritionBytes = fs.readFileSync(nutritionPath);
  const nutrition = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutrition) || nutrition.length === 0) throw new Error('Nutrition input must be a non-empty JSON array.');

  const nutritionByName = new Map();
  const seenNutritionIds = new Set();
  for (const [rowIndex, food] of nutrition.entries()) {
    const name = normalize(food.name_vi || food.name_en);
    const code = String(food.code || '').trim();
    if (!name || !code) throw new Error(`Nutrition name/code is missing: ${name} (${code}).`);
    const sourceIdentity = `${code}-${rowIndex + 1}`;
    if (seenNutritionIds.has(sourceIdentity)) throw new Error(`Nutrition source identity is duplicated: ${sourceIdentity}.`);
    seenNutritionIds.add(sourceIdentity);
    const matches = nutritionByName.get(name) || [];
    matches.push({ food, rowIndex });
    nutritionByName.set(name, matches);
  }

  const exactPricesByCode = new Map();
  const matchedObservations = [];
  for (const observation of RETAINED_WINMART_OBSERVATIONS) {
    const nameMatches = nutritionByName.get(normalize(observation.name)) || [];
    if (nameMatches.length !== 1) {
      throw new Error(`Retained WinMart observation "${observation.name}" must match exactly one nutrition row (found ${nameMatches.length}).`);
    }
    const [{ food, rowIndex }] = nameMatches;
    const key = `${food.code}-${rowIndex + 1}`;
    const list = exactPricesByCode.get(key) || [];
    list.push(observation);
    exactPricesByCode.set(key, list);
    matchedObservations.push(observation);
  }

  const priceRecords = [];
  const recipeRecords = [];
  const categoryCounts = {};

  for (const [rowIndex, food] of nutrition.entries()) {
    const code = String(food.code).trim();
    const nutritionFoodId = `vietnam-nin:${code.replace(/[^A-Za-z0-9._-]/g, '-')}-${rowIndex + 1}`;
    const group = classifyFood(food);
    const label = categoryLabel(group);
    categoryCounts[label] = (categoryCounts[label] || 0) + 1;
    recipeRecords.push(recipeDraft(food, group, rowIndex));

    const exactMatches = exactPricesByCode.get(`${code}-${rowIndex + 1}`) || [];
    if (exactMatches.length) {
      for (const row of exactMatches) {
        priceRecords.push({
          id: `winmart-${String(row.sku || code).replace(/[^A-Za-z0-9._-]/g, '-')}`,
          nutritionFoodCode: code,
          nutritionFoodId,
          nutritionSourceRow: rowIndex + 1,
          name: String(row.name || food.name_vi),
          category: label,
          priceKind: 'observed-exact-name-match',
          priceStatus: 'observed-undated',
          sku: String(row.sku || ''),
          packageAmount: row.packageAmount,
          packageBaseUnit: row.packageBaseUnit,
          effectivePriceVnd: row.effectivePriceVnd,
          pricePer100BaseUnitsVnd: row.pricePer100BaseUnitsVnd,
          priceEstimateRangeVnd: null,
          url: row.url,
          sourceRow: row.sourceRow,
          source: {
            id: 'winmart-price-scrape',
            name: 'WinMart price snapshot supplied with the project',
            snapshot: WINMART_SNAPSHOT_SHA256,
            capturedOn: null,
            note: 'Exact normalized product-name match. Snapshot date is not recorded; this is not a current quote.',
          },
        });
      }
      continue;
    }

    const estimate = estimateFor(group, code);
    const packageBaseUnit = baseUnitFor(food, group);
    priceRecords.push({
      id: `price-estimate-${code}-${rowIndex + 1}`,
      nutritionFoodCode: code,
      nutritionFoodId,
      nutritionSourceRow: rowIndex + 1,
      name: String(food.name_vi || food.name_en || 'Thực phẩm mẫu'),
      category: label,
      priceKind: 'category-estimate',
      priceStatus: 'estimate-not-a-retail-quote',
      sku: null,
      packageAmount: 100,
      packageBaseUnit,
      effectivePriceVnd: null,
      pricePer100BaseUnitsVnd: null,
      priceEstimateRangeVnd: estimate,
      estimateMethod: 'Deterministic category range based on single-item price bands from the supplied WinMart snapshot; not a product quote.',
      estimateConfidence: 'low',
      budgetEligible: false,
      url: null,
      source: { id: 'project-price-estimates', name: 'Prototype category price estimate', createdOn: CREATED_ON },
    });
  }

  writeJson(foodPricesPath, {
    schemaVersion: 1,
    createdOn: CREATED_ON,
    nutritionSnapshot: sha256(nutritionBytes),
    counts: {
      nutritionFoods: nutrition.length,
      exactObservedMatches: matchedObservations.length,
      priceEstimates: priceRecords.length - matchedObservations.length,
    },
    references: PRICE_REFERENCES,
    notice: 'Only exact normalized name matches retain a supplied retailer observation. Every other value is a low-confidence category estimate, not a current store quote, and is disabled for budget calculations.',
    records: priceRecords,
  });
  fs.writeFileSync(foodPricesCsvPath, serializeCsv(priceRecords));
  writeJson(foodRecipesPath, {
    schemaVersion: 1,
    createdOn: CREATED_ON,
    nutritionSnapshot: sha256(nutritionBytes),
    counts: { nutritionFoods: nutrition.length, draftRecipes: recipeRecords.length },
    notice: 'Original recipe suggestions based on nutrition-record names and culinary draft templates. They have not been reviewed and are not used for nutrient or budget calculations.',
    records: recipeRecords,
  });
  fs.writeFileSync(foodRecipesCsvPath, serializeCsv(recipeRecords));

  console.log(JSON.stringify({
    nutritionFoods: nutrition.length,
    draftRecipes: recipeRecords.length,
    exactPriceMatchesRetained: matchedObservations.length,
    priceEstimates: priceRecords.length - matchedObservations.length,
    priceCategories: Object.keys(categoryCounts).length,
    categoryCounts,
    retainedPriceRows: matchedObservations.map(row => ({ name: row.name, sku: row.sku, sourceRow: row.sourceRow })),
  }, null, 2));
}

main();
