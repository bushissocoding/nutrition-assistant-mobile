#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { estimateRecipeMass, liquidDensityEstimate } = require('../src/services/recipe-mass-estimator');
const { mapSnapshotNutrition } = require('../src/services/database-browser');
const { normalizeIngredientName } = require('../src/services/ingredient-catalog');
const { expandCompositeRecipeIngredients } = require('../src/services/recipe-composition');
const { generateRecipeCookingDraft } = require('../src/services/recipe-cooking-generator');
const { auditRecipeDocument, reviewRecipeDocument } = require('./review-recipe-ingredient-names');
const { normalizeNutrientsToPer100gForDemo, sumSourceIngredientMass } = require('../src/services/nutrition-basis');
const { validateNutritionEvidenceDataset } = require('../src/services/nutrition-evidence');

const ROOT = path.resolve(__dirname, '../..');
const FILES = {
  nutrition: path.join(ROOT, 'database/data/Nutrition/vdd_mon_an.json'),
  recipes: path.join(ROOT, 'database/data/recipe/food_recipes.json'),
  recipesCsv: path.join(ROOT, 'database/data/recipe/food_recipes.csv'),
  prices: path.join(ROOT, 'database/data/price/food_prices.json'),
  ingredients: path.join(ROOT, 'tasks/nutrition-data-pilot.json'),
  estimates: path.join(ROOT, 'tasks/nutrition-recipe-mass-estimates.json'),
  imageEvidence: path.join(ROOT, 'tasks/nutrition-recipe-image-ocr.json'),
};
const PILOT_RECIPE_CODES = new Set(['VPF-000432', 'VPF-000013', 'VPF-000178', 'VPF-000150', 'VPF-000034']);
const NUTRIENT_KEYS = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
const MASS_METHOD = 'recipe-ingredient-mass-with-class-specific-water-v1';
const MAX_OCR_INPUT_MASS_GRAMS = 3000;
const NIN_RECIPE_TRANSCRIPTIONS = new Map([
  ['VPF-000288', {
    documentTitle: 'Tài liệu Viện Dinh dưỡng về bánh hấp, luộc',
    sourceReference: 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2816%29%20Banh%20hap%20luoc.PDF#page=3',
    page: 3,
    ingredients: [
      { name: 'Bột năng', amount: 60, unit: 'g', sourceText: 'Bột năng: 60g' },
      { name: 'Tôm', amount: 46, unit: 'g', sourceText: 'Tôm: 46g' },
      { name: 'Thịt lợn mỡ', amount: 10, unit: 'g', sourceText: 'Thịt lợn mỡ: 10g' },
    ],
  }],
  ['VPF-000348', {
    documentTitle: 'Tài liệu Viện Dinh dưỡng về món xôi',
    sourceReference: 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=1',
    page: 1,
    ingredients: [
      { name: 'Gạo nếp', amount: 70, unit: 'g', sourceText: 'Gạo nếp: 70g' },
      { name: 'Đỗ xanh', amount: 17, unit: 'g', sourceText: 'Đỗ xanh: 17g' },
      { name: 'Thịt lợn mỡ', amount: 4, unit: 'g', sourceText: 'Thịt lợn mỡ: 4g' },
      { name: 'Bột gạo nếp', amount: 5, unit: 'g', sourceText: 'Bột gạo nếp: 5g' },
      { name: 'Rau khúc', amount: 5, unit: 'g', sourceText: 'Rau khúc: 5g' },
      { name: 'Bột canh', amount: 1, unit: 'g', sourceText: 'Bột canh: 1g' },
    ],
  }],
  ['VPF-000251', {
    documentTitle: '500 món ăn thông dụng · Cháo, súp',
    sourceReference: 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2812%29%20Chao%2C%20sup.PDF#page=15',
    page: 15,
    ingredients: [
      { name: 'Gạo tẻ', amount: 45, unit: 'g', sourceText: 'Gạo tẻ: 45g' },
      { name: 'Thịt vịt', amount: 35, unit: 'g', sourceText: 'Thịt vịt: 35g' },
      { name: 'Hành lá', amount: 3, unit: 'g', sourceText: 'Hành lá: 3g' },
      { name: 'Rau thơm', amount: 3, unit: 'g', sourceText: 'Rau thơm: 3g' },
    ],
  }],
  ['VPF-000349', {
    documentTitle: 'Tài liệu Viện Dinh dưỡng về món xôi',
    sourceReference: 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=2',
    page: 2,
    ingredients: [
      { name: 'Gạo nếp', amount: 130, unit: 'g', sourceText: 'Gạo nếp: 130g' },
      { name: 'Chả quế', amount: 47, unit: 'g', sourceText: 'Chả quế: 47g' },
    ],
  }],
  ['VPF-000300', {
    documentTitle: 'Tài liệu Viện Dinh dưỡng về bánh hấp, luộc',
    sourceReference: 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2816%29%20Banh%20hap%20luoc.PDF#page=16',
    page: 16,
    ingredients: [
      { name: 'Bánh tẻ', amount: 40, unit: 'g', sourceText: 'Bánh tẻ: 40g' },
    ],
    plannerExclusionReason: 'Nguồn liệt kê riêng 40 g bánh tẻ nhưng ghi 251 kcal cho món; thành phần và mẫu số khối lượng chưa giải thích được số liệu, nên tạm không dùng món này để lập thực đơn cho đến khi được rà soát chuyên môn.',
  }],
  ['VPF-000255', {
    documentTitle: '500 món ăn thông dụng · Hủ tiếu, miến, mỳ',
    sourceReference: 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2813%29%20Hu%20tieu%2C%20mien%2C%20my.PDF#page=1',
    page: 1,
    ingredients: [
      { name: 'Hành lá', amount: 4, unit: 'g', sourceText: 'Hành lá: 4g' },
      { name: 'Bột canh', amount: 2, unit: 'g', sourceText: 'Bột canh: 2g' },
      { name: 'Gan heo', amount: 20, unit: 'g', sourceText: 'Gan heo: 20g' },
      { name: 'Trứng cút', amount: 7, unit: 'g', sourceText: 'Trứng cút: 7g' },
      { name: 'Tôm biển', amount: 18, unit: 'g', sourceText: 'Tôm biển: 18g' },
      { name: 'Hủ tiếu', amount: 100, unit: 'g', sourceText: 'Hủ tiếu: 100g' },
      { name: 'Thịt lợn nạc', amount: 108, unit: 'g', sourceText: 'Thịt lợn nạc: 108g' },
      { name: 'Tiết lợn', amount: 20, unit: 'g', sourceText: 'Tiết lợn: 20g' },
      { name: 'Tim lợn', amount: 5, unit: 'g', sourceText: 'Tim lợn: 5g' },
    ],
  }],
  ['VPF-000261', {
    documentTitle: '500 món ăn thông dụng · Hủ tiếu, miến, mỳ',
    sourceReference: 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2813%29%20Hu%20tieu%2C%20mien%2C%20my.PDF#page=7',
    page: 7,
    ingredients: [
      { name: 'Mỳ quảng', amount: 190, unit: 'g', sourceText: 'Mỳ quảng: 190g' },
      { name: 'Trứng gà', amount: 23, unit: 'g', sourceText: 'Trứng gà: 23g' },
      { name: 'Thịt lợn nạc', amount: 22, unit: 'g', sourceText: 'Thịt lợn nạc: 22g' },
      { name: 'Sườn lợn bỏ xương', amount: 10, unit: 'g', sourceText: 'Sườn lợn bỏ xương: 10g' },
      { name: 'Tôm biển', amount: 5, unit: 'g', sourceText: 'Tôm biển: 5g' },
      { name: 'Lạc hạt', amount: 5, unit: 'g', sourceText: 'Lạc hạt: 5g' },
      { name: 'Bánh đa vừng', amount: 20, unit: 'g', sourceText: 'Bánh đa vừng: 20g' },
      { name: 'Hành lá', amount: 2, unit: 'g', sourceText: 'Hành lá: 2g' },
      { name: 'Bột canh', amount: 2, unit: 'g', sourceText: 'Bột canh: 2g' },
    ],
  }],
  ['VPF-000266', {
    documentTitle: '500 món ăn thông dụng · Hủ tiếu, miến, mỳ',
    sourceReference: 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2813%29%20Hu%20tieu%2C%20mien%2C%20my.PDF#page=12',
    page: 12,
    ingredients: [
      { name: 'Bột mỳ', amount: 36, unit: 'g', sourceText: 'Bột mỳ: 36g' },
      { name: 'Dầu TV', amount: 5, unit: 'g', sourceText: 'Dầu TV: 5g' },
      { name: 'Muối', amount: 2, unit: 'g', sourceText: 'Muối: 2g' },
      { name: 'Mỳ trứng', amount: 32, unit: 'g', sourceText: 'Mỳ trứng: 32g' },
      { name: 'Gan lợn', amount: 9, unit: 'g', sourceText: 'Gan lợn: 9g' },
      { name: 'Trứng vịt', amount: 15, unit: 'g', sourceText: 'Trứng vịt: 15g' },
      { name: 'Thịt lợn nạc', amount: 47, unit: 'g', sourceText: 'Thịt lợn nạc: 47g' },
      { name: 'Tôm biển', amount: 15, unit: 'g', sourceText: 'Tôm biển: 15g' },
      { name: 'Bì lợn', amount: 7, unit: 'g', sourceText: 'Bì lợn: 7g' },
      { name: 'Hẹ', amount: 17, unit: 'g', sourceText: 'Hẹ: 17g' },
      { name: 'Nấm hương', amount: 11, unit: 'g', sourceText: 'Nấm hương: 11g' },
    ],
  }],
  ['VPF-000268', {
    documentTitle: '500 món ăn thông dụng · Hủ tiếu, miến, mỳ',
    sourceReference: 'https://chuyentrang.viendinhduong.vn/FileUpload/Documents/500%20mon%20an%20thong%20dung/%2813%29%20Hu%20tieu%2C%20mien%2C%20my.PDF#page=14',
    page: 14,
    ingredients: [
      { name: 'Nấm hương', amount: 3, unit: 'g', sourceText: 'Nấm hương: 3g' },
      { name: 'Dầu thực vật', amount: 10, unit: 'g', sourceText: 'Dầu TV: 10g' },
      { name: 'Bột canh', amount: 2, unit: 'g', sourceText: 'Bột canh: 2g' },
      { name: 'Mỳ khô', amount: 40, unit: 'g', sourceText: 'Mỳ khô: 40g' },
      { name: 'Tim lợn', amount: 30, unit: 'g', sourceText: 'Tim lợn: 30g' },
      { name: 'Bầu dục lợn', amount: 30, unit: 'g', sourceText: 'Bầu dục lợn: 30g' },
      { name: 'Cần tây', amount: 10, unit: 'g', sourceText: 'Cần tây: 10g' },
      { name: 'Tỏi tây', amount: 25, unit: 'g', sourceText: 'Tỏi tây: 25g' },
      { name: 'Hành tây', amount: 30, unit: 'g', sourceText: 'Hành tây: 30g' },
      { name: 'Cà rốt', amount: 30, unit: 'g', sourceText: 'Cà rốt: 30g' },
      { name: 'Mộc nhĩ', amount: 3, unit: 'g', sourceText: 'Mộc nhĩ: 3g' },
    ],
    estimatedIngredients: [
      { name: 'Nước hấp thụ khi luộc mì (ước tính)', amount: 60, unit: 'g', role: 'estimated-noodle-hydration' },
    ],
  }],
  ['VPF-000350', {
    documentTitle: 'Tài liệu Viện Dinh dưỡng về món xôi',
    sourceReference: 'https://viendinhduong.vn/FileUpload/Documents/TLTT%20BKLN/%2821%29%20Xoi.PDF#page=3',
    page: 3,
    ingredients: [
      { name: 'Gạo nếp', amount: 120, unit: 'g', sourceText: 'Gạo nếp: 120g' },
      { name: 'Cùi dừa', amount: 10, unit: 'g', sourceText: 'Cùi dừa: 10g' },
      { name: 'Nước cốt dừa', amount: 2.5, unit: 'g', sourceText: 'Nước cốt dừa: 2,5g' },
      { name: 'Đường kính', amount: 15, unit: 'g', sourceText: 'Đường kính: 15g' },
      { name: 'Vừng', amount: 2, unit: 'g', sourceText: 'Vừng: 2g' },
      { name: 'Muối', amount: 0.1, unit: 'g', sourceText: 'Muối: 0,1g' },
    ],
  }],
  ['HAP-211043', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Gà tần',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/08/screenshot_27.webp',
    page: 1,
    ingredients: [
      { name: 'Thịt gà ta đùi hầm', amount: 119, unit: 'g', sourceText: 'Thịt gà ta đùi hầm: 62g + 57g' },
      { name: 'Ngải cứu nấu', amount: 199, unit: 'g', sourceText: 'Ngải cứu nấu: 199g' },
      { name: 'Nước dùng', amount: 99, unit: 'g', sourceText: 'Nước dùng: 99g' },
      { name: 'Quất', amount: 14, unit: 'g', sourceText: 'Quất: 14g' },
      { name: 'Gừng tươi', amount: 8, unit: 'g', sourceText: 'Gừng tươi: 8g' },
      { name: 'Bột canh', amount: 3, unit: 'g', sourceText: 'Bột canh: 3g' },
      { name: 'Ớt đỏ', amount: 3, unit: 'g', sourceText: 'Ớt đỏ: 3g' },
      { name: 'Táo tàu', amount: 5, unit: 'g', sourceText: 'Táo tàu: 5g' },
    ],
  }],
  ['HAP-213077', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Bánh bèo 2 cái',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/11/10/banh_beo_2_cai_hp.webp',
    page: 1,
    ingredients: [
      { name: 'Bánh bèo Hải Phòng', amount: 212.8, unit: 'g', sourceText: 'Bánh bèo Hải phòng: 212,8g' },
      { name: 'Thịt lợn viên', amount: 13, unit: 'g', sourceText: 'Thịt lợn viên: 13g' },
      { name: 'Hành phi', amount: 10, unit: 'g', sourceText: 'Hành phi: 10g' },
      { name: 'Nước chấm pha', amount: 120, unit: 'g', sourceText: 'Nước chấm pha: 120g' },
      { name: 'Chả lợn', amount: 25, unit: 'g', sourceText: 'Chả lợn: 25g' },
    ],
  }],
  ['HAP-213078', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Bánh giò',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/12/09/screenshot_113.webp',
    page: 1,
    ingredients: [
      { name: 'Bánh giò', amount: 218, unit: 'g', sourceText: 'Bánh giò (1 cái): 218g' },
      { name: 'Giò lụa', amount: 48, unit: 'g', sourceText: 'Giò lụa (2 miếng): 48g' },
    ],
  }],
  ['SFF-111004', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Bánh mỳ bít tết',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/03/31/68.PNG',
    page: 1,
    ingredients: [
      { name: 'Bánh mỳ', amount: 108, unit: 'g', sourceText: 'Bánh mỳ: 108g' },
      { name: 'Nước sốt', amount: 240, unit: 'g', sourceText: 'Nước sốt: 240g' },
      { name: 'Thịt bò loại 1', amount: 100, unit: 'g', sourceText: 'Thịt bò loại I sống: 100g' },
      { name: 'Dưa chuột muối', amount: 194, unit: 'g', sourceText: 'Dưa chuột muối: 194g' },
      { name: 'Pate', amount: 50, unit: 'g', sourceText: 'Pate: 50g' },
      { name: 'Khoai tây rán', amount: 82, unit: 'g', sourceText: 'Khoai tây rán: 82g' },
      { name: 'Trứng gà ốp', amount: 38, unit: 'g', sourceText: 'Trứng gà ốp: 38g' },
      { name: 'Hành lá', amount: 0.5, unit: 'g', sourceText: 'Hành lá: 0,5g' },
      { name: 'Tương ớt', amount: 10, unit: 'g', sourceText: 'Tương ớt: 10g' },
      { name: 'Cà chua', amount: 4, unit: 'g', sourceText: 'Cà chua: 4g' },
      { name: 'Xì dầu', amount: 7, unit: 'g', sourceText: 'Xì dầu: 7g' },
    ],
  }],
  ['SFF-113013', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Bún riêu cua, giò, bò',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/03/26/35-1742979826.PNG',
    page: 1,
    ingredients: [
      { name: 'Bún tươi', amount: 150, unit: 'g', sourceText: 'Bún tươi: 150g' },
      { name: 'Thịt bò loại 1', amount: 43, unit: 'g', sourceText: 'Thịt bò loại I: 43g' },
      { name: 'Giò tai', amount: 20, unit: 'g', sourceText: 'Giò tai: 20g' },
      { name: 'Đậu phụ rán', amount: 19, unit: 'g', sourceText: 'Đậu phụ rán: 19g' },
      { name: 'Cà chua', amount: 30, unit: 'g', sourceText: 'Cà chua: 30g' },
      { name: 'Hành lá', amount: 4, unit: 'g', sourceText: 'Hành lá: 4g' },
      { name: 'Nước riêu cua', amount: 221, unit: 'g', sourceText: 'Nước riêu cua: 221g' },
    ],
  }],
  ['SFF-113050', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Miến riêu cua (nước)',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/03/31/54.PNG',
    page: 1,
    ingredients: [
      { name: 'Miến dong', amount: 53, unit: 'g', sourceText: 'Miến dong: 53g' },
      { name: 'Rau muống luộc', amount: 74, unit: 'g', sourceText: 'Rau muống luộc: 74g' },
      { name: 'Cần ta', amount: 37, unit: 'g', sourceText: 'Cần ta: 37g' },
      { name: 'Giá đậu xanh', amount: 42, unit: 'g', sourceText: 'Giá đậu xanh: 42g' },
      { name: 'Giò tai', amount: 15, unit: 'g', sourceText: 'Giò tai: 15g' },
      { name: 'Chả cá', amount: 14, unit: 'g', sourceText: 'Chả cá: 14g' },
      { name: 'Thịt bò loại 1', amount: 31, unit: 'g', sourceText: 'Thịt bò loại I: 31g' },
      { name: 'Đậu phụ rán', amount: 14, unit: 'g', sourceText: 'Đậu phụ rán: 14g' },
      { name: 'Gạch cua', amount: 14, unit: 'g', sourceText: 'Gạch cua: 14g' },
      { name: 'Hành lá', amount: 9, unit: 'g', sourceText: 'Hành lá: 9g' },
    ],
  }],
  ['SFF-111032', {
    documentTitle: 'Dữ liệu thành phần món ăn Viện Dinh dưỡng · Cốm làng vòng',
    sourceReference: 'https://viendinhduong.vn/storage/app/uploads/public/2025/03/31/116-1.PNG',
    page: 1,
    ingredients: [
      { name: 'Cốm làng vòng', amount: 1000, unit: 'g', sourceText: 'Cốm làng vòng: 1000g (2992 Kcal)' },
    ],
    plannerExclusionReason: 'Bản ghi tính cho 1 kg cốm làng vòng (2992 kcal) chứ không phải 1 suất ăn đơn lẻ.',
  }],
]);
const OCR_INGREDIENT_ALIASES = new Map([
  ['dauiv', 'Dầu thực vật'],
  ['hatnem', 'Hạt nêm'],
  ['mchinh', 'Mì chính'],
  ['midiinh', 'Mì chính'],
  ['botanh', 'Bột canh'],
  ['bebeluoc', 'Bề bề luộc'],
  ['quatchin', 'Quất chín'],
  ['nuocdungcachua', 'Nước dùng + cà chua'],
  ['hanhphi', 'Hành phi'],
]);
const RECIPE_DISPLAY_NAMES = new Map([
  ['VPF-000048', 'Đậu phụ kho nấm thịt băm'],
  ['VPF-000003', 'Cơm hến'],
  ['VPF-000005', 'Cơm suất văn phòng (Thịt nạc vai, đậu phụ)'],
  ['VPF-000020', 'Canh bí đỏ thịt nạc'],
  ['VPF-000021', 'Canh cá lóc (cá quả) nấu chua'],
  ['VPF-000307', 'Bánh mỳ kẹp thập cẩm'],
  ['VPF-000408', 'Roi (mận)'],
  ['HAN-123019', 'Bánh mỳ pate trứng'],
  ['HAP-213055', 'Mỳ trộn bò'],
  ['SFF-123024', 'Phô mai que chiên 2 cái'],
  ['SFF-213009', 'Sữa chua trân châu'],
  ['SFF-112057', 'Bún ốc nguội'],
  ['SFF-221022', 'Bắp xào tép'],
  ['SFF-223010', 'Trứng gà rán ngải cứu'],
  ['SFF-223019', 'Chả lợn mỡ'],
  ['SFF-223025', 'Tiết luộc'],
]);
const RECIPE_PLANNER_EXCLUSIONS = new Map([
  ...['VPF-000305', 'VPF-000306', 'VPF-000309', 'VPF-000310', 'VPF-000312'].map(code => [code,
    'Bản ghi chỉ có một nguyên liệu dự thảo trùng tên món với khẩu phần ước tính 50 g; chưa đủ dữ liệu công thức để dùng làm khẩu phần của món ăn hoàn chỉnh.']),
  ['VPF-000148', 'Tên và số liệu dinh dưỡng ghi "Cua đồng rang" nhưng ảnh thành phần trên trang nguồn là món "Thịt gà ta" (150 g gà, 20 g gừng), không nhất quán để lập thực đơn.'],
  ['VPF-000207', 'Bản ghi tính cho một mẹt lớn nhiều người ăn (2460 kcal), không phải một suất ăn cá nhân.'],
]);

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJson(file, value) {
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function csvCell(value) {
  const text = value !== null && typeof value === 'object' ? JSON.stringify(value)
    : value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function serializeRecipesCsv(records) {
  const headers = Object.keys(records[0] || {});
  return `${headers.join(',')}\n${records.map(record => headers.map(header => csvCell(record[header])).join(',')).join('\n')}\n`;
}

function preparePilotIngredients(pilot, recipe, nutritionRow) {
  const sourceImageUrl = nutritionRow.image_url ?? nutritionRow.image;
  if (typeof sourceImageUrl !== 'string' || !sourceImageUrl.trim()) throw new Error(`${pilot.sourceCode}: linked source image is missing.`);
  if (pilot.sourceRecordId !== nutritionRow._id || pilot.sourceImageUrl !== `https://viendinhduong.vn${sourceImageUrl}`) {
    throw new Error(`${pilot.sourceCode}: pilot source identity or image link does not match the nutrition row.`);
  }
  const sourceComponentsSha = sha256(Buffer.from(JSON.stringify(nutritionRow.nutritional_components ?? null)));
  if (pilot.sourceNutrientComponentsSha256 !== sourceComponentsSha) {
    throw new Error(`${pilot.sourceCode}: pilot nutrient component hash does not match the unchanged source row.`);
  }
  if (!Array.isArray(pilot.manuallyReviewedTranscription) || !pilot.manuallyReviewedTranscription.length) {
    throw new Error(`${pilot.sourceCode}: manually transcribed ingredient lines are missing.`);
  }
  return pilot.manuallyReviewedTranscription.map(item => {
    if (item.unit !== 'g' || !Number.isFinite(item.amount) || item.amount <= 0 || !item.sourceText) {
      throw new Error(`${pilot.sourceCode}: source transcription requires positive gram quantities and original text.`);
    }
    return {
      name: item.name,
      amount: item.amount,
      unit: 'g',
      role: 'source-image-listed-ingredient',
      sourceText: item.sourceText,
      sourceImageUrl: pilot.sourceImageUrl,
      sourceImageSha256: pilot.sourceImageSha256,
      sourceRecordId: pilot.sourceRecordId,
      sourceRow: pilot.sourceRow,
      sourceCode: pilot.sourceCode,
      ingredientEvidenceStatus: 'manual-transcription-awaiting-independent-review',
    };
  });
}

function buildIngredientNameIndex(recipeRecords) {
  const index = new Map();
  if (!Array.isArray(recipeRecords)) return index;
  for (const recipe of recipeRecords) {
    if (!Array.isArray(recipe?.ingredients)) continue;
    for (const ingredient of recipe.ingredients) {
      const name = typeof ingredient?.name === 'string' ? ingredient.name.trim().replace(/\s+/g, ' ') : '';
      const key = normalizeIngredientName(name).replace(/\s/g, '');
      if (!key || !name) continue;
      const names = index.get(key) || new Set();
      names.add(name);
      index.set(key, names);
    }
  }
  return index;
}

function canonicalImageIngredientName(name, ingredientNameIndex) {
  const compactName = normalizeIngredientName(name).replace(/\s/g, '').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
  if (OCR_INGREDIENT_ALIASES.has(compactName)) return OCR_INGREDIENT_ALIASES.get(compactName);
  const matches = ingredientNameIndex.get(compactName);
  return matches?.size === 1 ? [...matches][0] : name;
}

function prepareImageOcrIngredients(evidence, nutritionRow, recipeRecordsOrIndex) {
  if (!Array.isArray(evidence?.ingredientCandidates) || evidence.ingredientCandidates.length === 0) return null;
  const summedMass = sumSourceIngredientMass(evidence.ingredientCandidates);
  const hasCompleteMassOrVolumeRows = evidence.unparsedQuantityLines?.length === 0
    && evidence.ingredientCandidates.every(candidate => ['mg', 'g', 'kg', 'ml', 'l'].includes(String(candidate.unit || '').toLocaleLowerCase('vi')));
  if (summedMass.status !== 'resolved' && !hasCompleteMassOrVolumeRows) return null;

  const inputMassMatches = Number.isFinite(evidence.candidateInputMassGrams)
    && Math.abs(summedMass.amount - evidence.candidateInputMassGrams) <= 0.01;
  const tableEnergyValues = evidence.ingredientCandidates.map(candidate => candidate.sourceEnergyKcal)
    .filter(value => Number.isFinite(value) && value > 0);
  const hasTableEnergy = tableEnergyValues.length > 0;
  const sourceEnergy = Number(nutritionRow.total_energy);
  const parsedEnergy = hasTableEnergy ? tableEnergyValues.reduce((total, value) => total + value, 0) : null;
  const energyMatchRatio = hasTableEnergy && Number.isFinite(sourceEnergy) && sourceEnergy > 0
    ? Math.abs(parsedEnergy - sourceEnergy) / sourceEnergy : null;
  const energySupportsPartialRows = energyMatchRatio !== null && energyMatchRatio <= 0.05;
  if (hasTableEnergy && energyMatchRatio !== null && energyMatchRatio > 0.1) return null;
  if (Number.isFinite(evidence.candidateInputMassGrams) && !inputMassMatches) {
    throw new Error(`${nutritionRow.code}: OCR candidate total does not match its explicit ingredient lines.`);
  }
  if (!inputMassMatches && !energySupportsPartialRows && !hasCompleteMassOrVolumeRows) return null;
  const candidateMassGrams = evidence.ingredientCandidates.reduce((total, candidate) => {
    const unit = String(candidate.unit || '').toLocaleLowerCase('vi');
    const massFactor = { mg: 0.001, g: 1, kg: 1000 }[unit];
    const volumeFactor = { ml: 1, l: 1000 }[unit];
    if (massFactor) return total + candidate.amount * massFactor;
    if (volumeFactor) return total + candidate.amount * volumeFactor * liquidDensityEstimate(candidate.name).gramsPerMl;
    return total;
  }, 0);
  const sourceEnergyKcal = Number(nutritionRow.total_energy);
  if (candidateMassGrams > MAX_OCR_INPUT_MASS_GRAMS) return null;
  if (candidateMassGrams > 0 && sourceEnergyKcal > 0 && sourceEnergyKcal * 100 / candidateMassGrams > 950) return null;
  const sourceImageUrl = evidence.sourceImageUrl;
  if (typeof sourceImageUrl !== 'string' || !sourceImageUrl.startsWith('https://viendinhduong.vn/storage/app/uploads/public/')) {
    throw new Error(`${nutritionRow.code}: OCR image reference is missing or outside the registered source path.`);
  }
  const ingredientNameIndex = recipeRecordsOrIndex instanceof Map
    ? recipeRecordsOrIndex : buildIngredientNameIndex(recipeRecordsOrIndex);
  return evidence.ingredientCandidates.map(candidate => {
    const unit = typeof candidate.unit === 'string' ? candidate.unit.toLocaleLowerCase('vi') : '';
    const massFactor = { mg: 0.001, g: 1, kg: 1000 }[unit];
    const volumeFactor = { ml: 1, l: 1000 }[unit];
    if ((!massFactor && !volumeFactor) || !Number.isFinite(candidate.amount) || candidate.amount <= 0) {
      throw new Error(`${nutritionRow.code}: OCR ingredient has unsupported mass units.`);
    }
    const amount = Math.round((candidate.amount * (massFactor ?? volumeFactor) + Number.EPSILON) * 1000) / 1000;
    const rawGrainCandidate = /^(?:gạo(?:\s+(?:tẻ|nếp|lứt))?|miến|bún khô|mỳ khô|phở khô|bột\s+m[yì]|bột\s+gạo)$/iu.test(String(candidate.name || '').trim());
    const useSourceName = evidence.ingredientCandidates.length === 1 && !rawGrainCandidate;
    return {
      name: useSourceName ? nutritionRow.name_vi : canonicalImageIngredientName(candidate.name, ingredientNameIndex),
      amount,
      unit: massFactor ? 'g' : 'ml',
      role: 'source-image-ocr-ingredient-candidate',
      sourceText: candidate.sourceText,
      ocrCandidateName: candidate.ocrCandidateName || candidate.name,
      sourceImageUrl,
      sourceImageSha256: evidence.sourceImageSha256,
      sourceRecordId: evidence.sourceRecordId,
      sourceRow: evidence.sourceRow,
      sourceCode: evidence.sourceCode,
      ingredientEvidenceStatus: 'source-image-ocr-demo-estimate',
      ...(Number.isFinite(candidate.sourceEnergyKcal) ? { sourceImageEnergyKcal: candidate.sourceEnergyKcal } : {}),
      ...(typeof candidate.sourceAmountText === 'string' ? { sourceAmountText: candidate.sourceAmountText } : {}),
      ...(Number.isFinite(candidate.amountScale) ? { sourceAmountScale: candidate.amountScale } : {}),
      ...(typeof candidate.amountScaleReason === 'string' ? { sourceAmountScaleReason: candidate.amountScaleReason } : {}),
      ...(candidate.unitInferred === true ? { sourceUnitInferred: true } : {}),
      ...(typeof candidate.sourceEnergyKcalText === 'string' ? { sourceEnergyKcalText: candidate.sourceEnergyKcalText } : {}),
    };
  });
}

function makeEstimatedBasis(amount) {
  return {
    status: 'estimated',
    amount,
    unit: 'g',
    kind: 'estimated-prepared-mass',
    method: MASS_METHOD,
    confidence: 'low',
    environmentScope: 'development-and-test-only',
  };
}

function makeMassAccounting(estimate, sourceType) {
  return {
    status: 'estimated',
    kind: 'estimated-prepared-mass',
    method: MASS_METHOD,
    confidence: 'low',
    environmentScope: 'development-and-test-only',
    sourceType,
    explicitIngredientMassGrams: estimate.explicitIngredientMassGrams,
    existingWaterMl: estimate.existingWaterMl,
    estimatedAddedWaterMl: estimate.estimatedAddedWaterMl,
    estimatedWaterTargetMl: estimate.estimatedWaterTargetMl,
    waterTargetReason: estimate.waterTargetReason,
    liquidMassGrams: estimate.liquidMassGrams,
    estimatedPreparedMassGrams: estimate.estimatedPreparedMassGrams,
    densityMethods: estimate.densityMethods,
    methodDetails: estimate.methodDetails,
    basis: makeEstimatedBasis(estimate.estimatedPreparedMassGrams),
  };
}

function restoreSourceRecipeIngredients(recipe) {
  const restored = [];
  const restoredComposites = new Set();
  for (const ingredient of Array.isArray(recipe?.ingredients) ? recipe.ingredients : []) {
    const evidence = ingredient?.derivedFromComposite;
    if (evidence?.parentRecipeId === recipe.id && typeof evidence.compositeName === 'string'
      && Number.isFinite(evidence.originalAmount) && typeof evidence.originalUnit === 'string') {
      const key = `${evidence.parentRecipeId}:${evidence.compositeName}:${evidence.originalAmount}:${evidence.originalUnit}`;
      if (!restoredComposites.has(key)) {
        restoredComposites.add(key);
        restored.push({
          name: evidence.compositeName,
          amount: evidence.originalAmount,
          unit: evidence.originalUnit,
          ...(evidence.compositeSourceEvidence || {}),
        });
      }
      continue;
    }
    if (ingredient?.role !== 'estimated-cooking-water') restored.push(ingredient);
  }
  return restored;
}

function applyNinRecipeTranscription(recipe, transcription) {
  recipe.ingredients = transcription.ingredients.map(ingredient => ({
    ...ingredient,
    role: 'source-document-transcribed-ingredient',
    ingredientEvidenceStatus: 'source-document-transcribed-awaiting-independent-review',
    sourceReference: transcription.sourceReference,
    sourcePage: transcription.page,
  }));
  recipe.ingredients.push(...(transcription.estimatedIngredients || []).map(ingredient => ({
    ...ingredient,
    ingredientEvidenceStatus: 'project-estimated-awaiting-independent-review',
  })));
  recipe.ingredientSource = {
    sourceId: 'vietnam-nin-recipe-book',
    sourceName: 'Viện Dinh dưỡng Quốc gia',
    documentTitle: transcription.documentTitle,
    sourceReference: transcription.sourceReference,
    page: transcription.page,
    accessedOn: '2026-12-08',
    reviewStatus: 'transcribed-awaiting-independent-review',
    note: 'Tên và lượng được chép từ thành phần trong tài liệu; không hàm ý đã được chuyên gia độc lập rà soát. Nước nấu và khối lượng thành phẩm được ước tính riêng cho bản demo.',
  };
  recipe.source = {
    id: 'vietnam-nin-recipe-book',
    name: 'Viện Dinh dưỡng Quốc gia',
    url: transcription.sourceReference,
    createdOn: '2026-12-08',
  };
  recipe.creationMethod = 'source-document-manual-transcription-v1';
  if (transcription.plannerExclusionReason) {
    recipe.plannerEligibility = 'excluded';
    recipe.plannerExclusion = {
      reason: transcription.plannerExclusionReason,
      sourceReference: transcription.sourceReference,
      status: 'needs-source-basis-review',
    };
  } else {
    recipe.plannerEligibility = 'eligible';
    delete recipe.plannerExclusion;
  }
}

function prepareDataset({ nutritionRows, recipeDocument, pilotDocument, imageEvidenceDocument, nutritionBytes, sourceIngredientSnapshot = null }) {
  const sourceIngredientsByRecipeId = new Map((Array.isArray(sourceIngredientSnapshot) ? sourceIngredientSnapshot : [])
    .filter(item => typeof item?.recipeId === 'string' && Array.isArray(item.ingredients))
    .map(item => [item.recipeId, item.ingredients]));
  const sourceRecipeRecords = recipeDocument.records.map(record => {
    const sourceRecipe = structuredClone(record);
    sourceRecipe.ingredients = sourceIngredientsByRecipeId.has(sourceRecipe.id)
      ? structuredClone(sourceIngredientsByRecipeId.get(sourceRecipe.id))
      : restoreSourceRecipeIngredients(sourceRecipe);
    return sourceRecipe;
  });
  const sourceRecipeIngredientSnapshot = sourceRecipeRecords.map(recipe => ({
    recipeId: recipe.id,
    ingredients: structuredClone(recipe.ingredients),
  }));
  const recipeBySourceRow = new Map(sourceRecipeRecords.map(record => [record.nutritionSourceRow, record]));
  const pilotByCode = new Map(pilotDocument.records.map(record => [record.sourceCode, record]));
  if (recipeBySourceRow.size !== nutritionRows.length || recipeDocument.records.length !== nutritionRows.length) {
    throw new Error('Nutrition and recipe rows must have unique, one-to-one source-row links.');
  }
  if (PILOT_RECIPE_CODES.size !== pilotByCode.size || [...PILOT_RECIPE_CODES].some(code => !pilotByCode.has(code))) {
    throw new Error('The five expected pilot records are required to apply image-transcribed ingredient masses.');
  }
  const evidenceValidation = validateNutritionEvidenceDataset(nutritionRows, imageEvidenceDocument, {
    sourceBytes: nutritionBytes,
    requireComplete: true,
  });
  if (!evidenceValidation.valid) throw new Error(`OCR evidence must match every nutrition source row: ${evidenceValidation.errors.join(' ')}`);
  const evidenceBySourceRow = new Map(imageEvidenceDocument.records.map(record => [record.sourceRow, record]));
  const ingredientNameIndex = buildIngredientNameIndex(sourceRecipeRecords);
  let expandedCompositeIngredientCount = 0;
  let skippedAmbiguousCompositeCount = 0;

  const recordsByCode = new Map();
  const recordsByRow = new Map();
  for (const [rowIndex, nutritionRow] of nutritionRows.entries()) {
    const recipe = recipeBySourceRow.get(rowIndex + 1);
    if (!recipe || recipe.nutritionSourceRow !== rowIndex + 1 || recipe.nutritionFoodCode !== nutritionRow.code
      || recipe.nutritionFoodId !== `vietnam-nin:${nutritionRow.code}-${rowIndex + 1}`) {
      throw new Error(`${nutritionRow.code}: recipe does not match the nutrition source row link.`);
    }
    const pilot = pilotByCode.get(nutritionRow.code);
    const imageEvidence = evidenceBySourceRow.get(rowIndex + 1);
    const imageOcrIngredients = !pilot ? prepareImageOcrIngredients(imageEvidence, nutritionRow, ingredientNameIndex) : null;
    const ninRecipeTranscription = !pilot ? NIN_RECIPE_TRANSCRIPTIONS.get(nutritionRow.code) : null;
    const sourceIngredients = structuredClone(recipe.ingredients);
    const sourceType = pilot ? 'source-image-manual-transcription-plus-estimated-prepared-mass'
      : ninRecipeTranscription ? 'source-document-manual-transcription-plus-estimated-prepared-mass'
        : imageOcrIngredients ? 'source-image-ocr-candidate-plus-estimated-prepared-mass'
        : 'project-generated-recipe-draft-plus-estimated-prepared-mass';
    if (pilot) recipe.ingredients = preparePilotIngredients(pilot, recipe, nutritionRow);
    else if (ninRecipeTranscription) applyNinRecipeTranscription(recipe, ninRecipeTranscription);
    else if (imageOcrIngredients) recipe.ingredients = imageOcrIngredients;
    else recipe.ingredients = recipe.ingredients.filter(ingredient => ingredient.role !== 'estimated-cooking-water'
      && !/trà ấm không đường dùng kèm/i.test(String(ingredient.name || '')));
    const composition = expandCompositeRecipeIngredients({
      ingredients: recipe.ingredients,
      parentRecipe: recipe,
      recipeRecords: sourceRecipeRecords,
    });
    recipe.ingredients = composition.ingredients;
    expandedCompositeIngredientCount += composition.expandedCompositeCount;
    skippedAmbiguousCompositeCount += composition.skippedAmbiguousCount;
    recipe.ingredients = reviewRecipeDocument({ records: [recipe] }).document.records[0].ingredients;
    const estimate = estimateRecipeMass(recipe);
    recipe.ingredients = [...recipe.ingredients, ...estimate.additions];
    Object.assign(recipe, generateRecipeCookingDraft(recipe));
    const displayName = RECIPE_DISPLAY_NAMES.get(nutritionRow.code);
    if (displayName) recipe.displayName = displayName;
    else delete recipe.displayName;
    const plannerExclusionReason = RECIPE_PLANNER_EXCLUSIONS.get(nutritionRow.code);
    if (plannerExclusionReason) {
      recipe.plannerEligibility = 'excluded';
      recipe.plannerExclusion = { reason: plannerExclusionReason, status: 'needs-recipe-review' };
    }
    recipe.ingredientReviewStatus = pilot ? 'source-image-transcribed-demo-estimate'
      : ninRecipeTranscription ? 'source-document-transcribed-demo-estimate'
      : imageOcrIngredients ? 'source-image-ocr-demo-estimate' : 'generated-demo-estimate';
    recipe.massAccounting = makeMassAccounting(estimate, sourceType);
    recipe.servingSize = `1 phần minh họa · khối lượng thành phẩm ước tính ${estimate.estimatedPreparedMassGrams} g`;
    recipe.nutritionUsage = 'Giữ nguyên số liệu dinh dưỡng nguồn; giá trị trên 100 g được tính từ khối lượng thành phẩm ước tính trong massAccounting. Bản nháp và lượng nước chưa được thẩm định độc lập; chỉ dùng cho demo, không dùng làm tư vấn y tế.';
    recipe.ingredientUsage = pilot
      ? 'Nguyên liệu ghi nguồn ảnh được chép tay cho pilot; lượng nước nấu và khối lượng thành phẩm là ước tính demo.'
      : imageOcrIngredients
        ? `Tên và lượng nguyên liệu là ứng viên OCR từ ảnh nguồn, chờ rà soát thủ công${imageEvidence.unparsedQuantityLines?.length ? `; còn ${imageEvidence.unparsedQuantityLines.length} dòng OCR chưa ghép được` : ''}; nước nấu và khối lượng thành phẩm là ước tính demo.`
        : ninRecipeTranscription
          ? 'Tên và lượng thành phần được chép từ tài liệu nguồn và chưa được rà soát độc lập; nước nấu/khối lượng thành phẩm là ước tính demo.'
        : 'Nguyên liệu kế thừa bản nháp công thức do dự án tạo; lượng nước và khối lượng thành phẩm là ước tính demo.';

    const sourceValues = mapSnapshotNutrition(nutritionRow.nutritional_components, `sha256:source-row-${rowIndex + 1}`).values;
    const candidateNutrientsPer100g = normalizeNutrientsToPer100gForDemo(
      Object.fromEntries(NUTRIENT_KEYS.map(key => [key, sourceValues[key]?.value ?? null])),
      recipe.massAccounting.basis,
    );
    const record = {
      nutritionRow,
      recipe,
      sourceIngredients,
      pilot,
      imageOcrIngredients,
      sourceRow: rowIndex + 1,
      sourceNutrients: Object.fromEntries(NUTRIENT_KEYS.map(key => [key, sourceValues[key]?.value ?? null])),
      candidateNutrientsPer100g,
      estimate,
      sourceType,
    };
    recordsByCode.set(nutritionRow.code, record);
    recordsByRow.set(rowIndex + 1, record);
  }

  recipeDocument.records = nutritionRows.map((row, index) => recordsByRow.get(index + 1).recipe);
  const ingredientAudit = auditRecipeDocument(recipeDocument);
  if (ingredientAudit.unreviewedRecipeCount > 0 || ingredientAudit.unresolvedNames.length > 0) {
    throw new Error(`Recipe ingredient names remain unresolved after canonicalization: ${ingredientAudit.unresolvedNames.slice(0, 10).map(item => `${item.sourceCode}: ${item.ingredientName}`).join(', ')}`);
  }
  recipeDocument.counts = {
    ...recipeDocument.counts,
    nutritionFoods: nutritionRows.length,
    draftRecipes: recipeDocument.records.length,
    estimatedMassBases: recipeDocument.records.filter(recipe => recipe.massAccounting?.status === 'estimated').length,
    sourceImageTranscribedPilots: recipeDocument.records.filter(recipe => recipe.ingredientReviewStatus === 'source-image-transcribed-demo-estimate').length,
    sourceImageOcrCandidates: recipeDocument.records.filter(recipe => recipe.ingredientReviewStatus === 'source-image-ocr-demo-estimate').length,
    generatedRecipeMassEstimates: recipeDocument.records.filter(recipe => recipe.ingredientReviewStatus === 'generated-demo-estimate').length,
    expandedCompositeIngredientCount,
    skippedAmbiguousCompositeCount,
  };

  pilotDocument.status = 'estimated-demo-pilot-applied-in-full-dataset';
  pilotDocument.purpose = 'Record the five source-image transcriptions and their demo estimated-prepared-mass calculations, with unchanged source nutrient amounts.';
  pilotDocument.interpretation = 'Source nutrient amounts remain unchanged. The five transcribed source-image ingredient lists use estimated prepared mass for the demo: ingredient gram totals plus explicit class-specific water/density estimates. This is distinct from a measured cooked yield and is not independently verified.';
  pilotDocument.records = pilotDocument.records.map(pilot => {
    const result = [...recordsByRow.values()].find(item => item.nutritionRow.code === pilot.sourceCode);
    const mass = result.recipe.massAccounting;
    const listedMass = result.estimate.explicitIngredientMassGrams;
    const candidateBasis = mass.basis;
    return {
      ...pilot,
      proposedNutritionBasis: {
        amount: mass.estimatedPreparedMassGrams,
        unit: 'g',
        kind: 'estimated-prepared-mass',
        status: 'estimated',
        confidence: 'low',
        environmentScope: 'development-and-test-only',
      },
      listedIngredientMassGrams: listedMass,
      inputMassGrams: listedMass,
      candidateNutritionBasis: candidateBasis,
      estimatedAddedWaterMl: mass.estimatedAddedWaterMl,
      estimatedPreparedMassGrams: mass.estimatedPreparedMassGrams,
      candidateNutrientsPer100g: result.candidateNutrientsPer100g,
      estimatedEnergyPer100gIfSourceEnergyCoversListedIngredients: result.candidateNutrientsPer100g.energyKcal,
      basisStatus: 'estimated-demo-prepared-mass',
      reviewStatus: 'needs-manual-review',
      note: 'Ảnh và số liệu nguyên liệu đã được chép tay cho pilot; nước và khối lượng thành phẩm là ước tính. Thành phần dinh dưỡng nguồn không đổi; không gọi đây là khẩu phần đã được đo hoặc duyệt chuyên môn.',
    };
  });

  const records = nutritionRows.map((row, index) => {
    const item = recordsByRow.get(index + 1);
    return {
      sourceCode: row.code,
      sourceRecordId: row._id,
      sourceRow: item.sourceRow,
      recipeId: item.recipe.id,
      name: row.name_vi,
      sourceType: item.sourceType,
      ingredientReviewStatus: item.recipe.ingredientReviewStatus,
      sourceImageUrl: item.imageOcrIngredients?.[0]?.sourceImageUrl || item.pilot?.sourceImageUrl || null,
      sourceImageSha256: item.imageOcrIngredients?.[0]?.sourceImageSha256 || item.pilot?.sourceImageSha256 || null,
      sourceIngredients: item.sourceIngredients,
      sourceNutrientComponentsSha256: sha256(Buffer.from(JSON.stringify(row.nutritional_components ?? null))),
      explicitIngredientMassGrams: item.estimate.explicitIngredientMassGrams,
      existingWaterMl: item.estimate.existingWaterMl,
      estimatedAddedWaterMl: item.recipe.massAccounting.estimatedAddedWaterMl,
      estimatedPreparedMassGrams: item.estimate.estimatedPreparedMassGrams,
      nutritionBasis: item.recipe.massAccounting.basis,
      sourceNutrientsUnchanged: item.sourceNutrients,
      candidateNutrientsPer100g: item.candidateNutrientsPer100g,
      reviewStatus: 'demo-estimate-needs-manual-review',
    };
  });
  const estimateDocument = {
    schemaVersion: 1,
    createdOn: new Date().toISOString().slice(0, 10),
    status: 'development-and-test-demo-estimates',
    source: {
      nutritionFile: 'database/data/Nutrition/vdd_mon_an.json',
      nutritionSnapshotSha256: sha256(nutritionBytes),
      recipeFile: 'database/data/recipe/food_recipes.json',
      massMethod: MASS_METHOD,
      reuseScope: 'course-project-demo-only',
    },
    notice: 'Source nutrient amounts are retained. Per-100-g candidates divide those values by estimated prepared mass. Generated recipe quantities, water, and volume density conversions are low-confidence demo estimates; none is marked as clinically reviewed or source-verified.',
    counts: {
      sourceRows: nutritionRows.length,
      estimatedMassBases: records.length,
      sourceImageTranscribedPilots: records.filter(record => record.sourceType === 'source-image-manual-transcription-plus-estimated-prepared-mass').length,
      sourceImageOcrCandidates: records.filter(record => record.sourceType.startsWith('source-image-ocr-')).length,
      generatedRecipeEstimates: records.filter(record => record.sourceType.startsWith('project-generated-')).length,
      recordsNeedingReview: records.length,
      sourceNutrientHashes: records.length,
    },
    records,
  };
  return {
    recipeDocument,
    pilotDocument,
    estimateDocument,
    recordsByCode,
    recordsByRow,
    sourceIngredientSnapshot: sourceRecipeIngredientSnapshot,
    expandedCompositeIngredientCount,
    skippedAmbiguousCompositeCount,
  };
}

function parseArgs(argv) {
  const args = { apply: false };
  for (const argument of argv) {
    if (argument === '--apply') args.apply = true;
    else throw new Error(`Unknown argument: ${argument}`);
  }
  return args;
}

function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const nutritionBytes = fs.readFileSync(FILES.nutrition);
  const nutritionRows = JSON.parse(nutritionBytes.toString('utf8'));
  const recipeDocument = readJson(FILES.recipes);
  const pilotDocument = readJson(FILES.ingredients);
  const imageEvidenceDocument = readJson(FILES.imageEvidence);
  const priceDocument = readJson(FILES.prices);
  const existingEstimateDocument = fs.existsSync(FILES.estimates) ? readJson(FILES.estimates) : null;
  const sourceIngredientSnapshot = Array.isArray(existingEstimateDocument?.records)
    && existingEstimateDocument.records.length === recipeDocument.records.length
    && existingEstimateDocument.records.every(record => typeof record.recipeId === 'string' && Array.isArray(record.sourceIngredients))
    ? existingEstimateDocument.records.map(record => ({ recipeId: record.recipeId, ingredients: record.sourceIngredients }))
    : null;
  const result = prepareDataset({ nutritionRows, recipeDocument, pilotDocument, imageEvidenceDocument, nutritionBytes, sourceIngredientSnapshot });
  const sourceCodes = new Set(nutritionRows.map(row => row.code));
  if (priceDocument.records.length !== nutritionRows.length
    || priceDocument.records.some((record, index) => record.nutritionFoodCode !== nutritionRows[index].code
      || record.nutritionFoodId !== `vietnam-nin:${nutritionRows[index].code}-${index + 1}`)) {
    throw new Error('Price rows are not aligned to the unchanged nutrition source links.');
  }
  if ([...result.recordsByRow.values()].some(item => !sourceCodes.has(item.nutritionRow.code))) throw new Error('Unexpected source code in recipe mass estimates.');
  const masses = [...result.recordsByRow.values()].map(item => item.estimate.estimatedPreparedMassGrams).sort((a, b) => a - b);
  const summary = {
    mode: args.apply ? 'apply' : 'dry-run',
    sourceRows: nutritionRows.length,
    estimatedMassBases: result.recipeDocument.counts.estimatedMassBases,
    sourceImageTranscribedPilots: result.recipeDocument.counts.sourceImageTranscribedPilots,
    sourceImageOcrCandidates: result.recipeDocument.counts.sourceImageOcrCandidates,
    generatedRecipeMassEstimates: result.recipeDocument.counts.generatedRecipeMassEstimates,
    expandedCompositeIngredientCount: result.expandedCompositeIngredientCount,
    skippedAmbiguousCompositeCount: result.skippedAmbiguousCompositeCount,
    massGrams: {
      minimum: masses[0], median: masses[Math.floor(masses.length / 2)], maximum: masses.at(-1),
      below100: masses.filter(value => value < 100).length,
      above1000: masses.filter(value => value > 1000).length,
    },
    pilotExamples: ['VPF-000432', 'VPF-000013', 'VPF-000178', 'VPF-000150', 'VPF-000034'].map(code => {
      const item = result.recordsByCode.get(code);
      return {
        sourceCode: code,
        name: item.recipe.name,
        explicitIngredientMassGrams: item.recipe.massAccounting.explicitIngredientMassGrams,
        estimatedAddedWaterMl: item.recipe.massAccounting.estimatedAddedWaterMl,
        estimatedPreparedMassGrams: item.recipe.massAccounting.estimatedPreparedMassGrams,
        sourceEnergyKcalUnchanged: item.sourceNutrients.energyKcal,
        candidateEnergyKcalPer100g: item.candidateNutrientsPer100g.energyKcal,
      };
    }),
  };

  if (args.apply) {
    const recipeBytes = Buffer.from(`${JSON.stringify(result.recipeDocument, null, 2)}\n`);
    result.estimateDocument.source.recipeSnapshotSha256 = sha256(recipeBytes);
    fs.writeFileSync(FILES.recipes, recipeBytes);
    fs.writeFileSync(FILES.recipesCsv, serializeRecipesCsv(result.recipeDocument.records), 'utf8');
    writeJson(FILES.ingredients, result.pilotDocument);
    writeJson(FILES.estimates, result.estimateDocument);
  }
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

module.exports = { makeEstimatedBasis, parseArgs, prepareDataset, prepareImageOcrIngredients, restoreSourceRecipeIngredients, serializeRecipesCsv };
