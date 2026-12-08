const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {
  createFoodCropStudioServer,
  sha256Normalized,
} = require('../../database/scripts/food-crop-studio');
const { isValidImageCrop, normalizeImageCrop } = require('../src/services/food-image-crop');
const { DEFAULT_DATA_DIRECTORY, loadDatabaseBrowser } = require('../src/services/database-browser');

async function startStudio(options) {
  const { server, dataset } = createFoodCropStudioServer({ host: '127.0.0.1', ...options });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    server,
    dataset,
    baseUrl,
    close: () => new Promise(resolve => server.close(resolve)),
  };
}

function createSyntheticFixture(tmpDir) {
  const img1 = '/storage/app/uploads/public/2025/03/26/xi-dau.png';
  const img2 = '/storage/app/uploads/public/2025/03/26/com-suon.png';
  const rows = [
    { code: 'VPF-000101', name_vi: 'Xì dầu', name_en: 'Soy sauce', total_energy: 3, image: img1 },
    { code: 'VPF-000102', name_vi: 'Xì dầu chấm', name_en: 'Dipping soy sauce', total_energy: 3, image: img1 },
    { code: 'VPF-000201', name_vi: 'Cơm sườn', name_en: 'Pork chop rice', total_energy: 520, image: img2 },
  ];

  // Deliberately write CRLF line endings to verify cross-platform LF-normalized snapshot hashing.
  const nutritionText = `${JSON.stringify(rows, null, 2).replace(/\n/g, '\r\n')}\r\n`;
  const nutritionPath = path.join(tmpDir, 'vdd_mon_an.json');
  const cropsPath = path.join(tmpDir, 'food_image_crops.json');
  fs.writeFileSync(nutritionPath, nutritionText, 'utf8');

  const snapshot = sha256Normalized(nutritionText);
  const initialCrops = {
    schemaVersion: 1,
    nutritionSnapshot: snapshot,
    crops: {
      [img1]: {
        width: 668,
        height: 536,
        cx: 0.5,
        cy: 0.35,
        diameterW: 0.58,
        safe: [0.1, 0.02, 0.76, 0.65],
      },
      [img2]: {
        width: 900,
        height: 500,
        cx: 0.28,
        cy: 0.4,
        diameterW: 0.46,
        safe: [0, 0.05, 0.52, 0.65],
        manual: true,
      },
    },
  };
  fs.writeFileSync(cropsPath, `${JSON.stringify(initialCrops, null, 2)}\n`, 'utf8');
  return { img1, img2, nutritionPath, cropsPath, snapshot };
}

test('food-crop-studio refuses non-loopback host binding unless allowRemote is true', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-crop-studio-bind-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const fixture = createSyntheticFixture(tmpDir);

  assert.throws(
    () => createFoodCropStudioServer({
      nutritionPath: fixture.nutritionPath,
      cropsPath: fixture.cropsPath,
      host: '0.0.0.0',
    }),
    /non-loopback/i,
  );
});

test('food-crop-studio serves UI, allowlisted images, persists manual crops atomically, and enforces local security boundaries', async t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-crop-studio-http-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
  const fixture = createSyntheticFixture(tmpDir);

  const fetchedUrls = [];
  const fakeImageBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 3]);
  const studio = await startStudio({
    nutritionPath: fixture.nutritionPath,
    cropsPath: fixture.cropsPath,
    imageFetcher: async remoteUrl => {
      fetchedUrls.push(remoteUrl);
      return { buffer: fakeImageBytes, contentType: 'image/png' };
    },
    autoCropRunner: async () => ({
      crop: { width: 900, height: 500, cx: 0.31, cy: 0.41, diameterW: 0.5, safe: [0.02, 0.04, 0.5, 0.66] },
      source: 'detector',
    }),
  });
  t.after(() => studio.close());

  // 1. Serves HTML studio (valid inline script) and browser-wrapped shared crop math
  const htmlRes = await fetch(`${studio.baseUrl}/`);
  assert.equal(htmlRes.status, 200);
  const html = await htmlRes.text();
  assert.match(html, /Food Crop Studio/);
  assert.match(html, /\/shared\/food-image-crop\.js/);
  const inlineScriptMatch = html.match(/<script>\s*([\s\S]*?)<\/script>\s*<\/body>/);
  assert.ok(inlineScriptMatch, 'expected inline studio script in HTML');
  assert.doesNotThrow(() => new vm.Script(inlineScriptMatch[1]));

  const sharedRes = await fetch(`${studio.baseUrl}/shared/food-image-crop.js`);
  assert.equal(sharedRes.status, 200);
  const sharedJs = await sharedRes.text();
  const browserWindow = {};
  vm.runInNewContext(sharedJs, { window: browserWindow });
  assert.equal(typeof browserWindow.FoodImageCrop?.panImageCropByPixels, 'function');
  assert.equal(typeof browserWindow.FoodImageCrop?.zoomImageCrop, 'function');
  assert.equal(typeof browserWindow.FoodImageCrop?.computeCircleAvatarLayout, 'function');

  // 2. Lists grouped unique images with accurate manual/auto counts and LF-normalized snapshot
  const itemsRes = await fetch(`${studio.baseUrl}/api/items`);
  assert.equal(itemsRes.status, 200);
  const itemsData = await itemsRes.json();
  assert.equal(itemsData.nutritionSnapshot, fixture.snapshot);
  assert.deepEqual(itemsData.stats, { totalImages: 2, manualCount: 1, autoCount: 1, missingCount: 0 });
  const soyItem = itemsData.items.find(item => item.imagePath === fixture.img1);
  assert.equal(soyItem.foods.length, 2);
  assert.equal(soyItem.manual, false);

  // 3. Proxies allowlisted image (and caches in memory) while rejecting traversal/external/unknown paths
  const imgRes1 = await fetch(`${studio.baseUrl}/api/image?path=${encodeURIComponent(fixture.img1)}`);
  assert.equal(imgRes1.status, 200);
  assert.equal(imgRes1.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await imgRes1.arrayBuffer()), fakeImageBytes);

  const imgRes2 = await fetch(`${studio.baseUrl}/api/image?path=${encodeURIComponent(fixture.img1)}`);
  assert.equal(imgRes2.status, 200);
  assert.equal(fetchedUrls.length, 1);

  for (const badPath of [
    '/storage/app/uploads/public/not-in-dataset.png',
    '/storage/app/uploads/public/../../etc/passwd',
    'https://evil.example.com/storage/app/uploads/public/xi-dau.png',
    '//evil.example.com/a.png',
  ]) {
    const badRes = await fetch(`${studio.baseUrl}/api/image?path=${encodeURIComponent(badPath)}`);
    assert.equal(badRes.status, 404, `expected 404 for ${badPath}`);
  }
  assert.equal(fetchedUrls.length, 1);

  // 4. Rejects cross-origin PUT requests (CSRF guard) and invalid crop payloads
  const csrfRes = await fetch(`${studio.baseUrl}/api/crops`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example.com' },
    body: JSON.stringify({
      imagePath: fixture.img1,
      crop: { width: 668, height: 536, cx: 0.48, cy: 0.32, diameterW: 0.55, safe: [0, 0, 1, 1] },
    }),
  });
  assert.equal(csrfRes.status, 403);

  const invalidCropRes = await fetch(`${studio.baseUrl}/api/crops`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: studio.baseUrl },
    body: JSON.stringify({
      imagePath: fixture.img1,
      crop: { width: 668, height: 536, cx: 1.8, cy: 0.3, diameterW: 0.5, safe: [0, 0, 1, 1] },
    }),
  });
  assert.equal(invalidCropRes.status, 400);

  // 5. Persists valid manual crop atomically to food_image_crops.json with manual: true
  const saveRes = await fetch(`${studio.baseUrl}/api/crops`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: studio.baseUrl },
    body: JSON.stringify({
      imagePath: fixture.img1,
      crop: { width: 668, height: 536, cx: 0.48126, cy: 0.31994, diameterW: 0.54321, safe: [0.05, 0.02, 0.72, 0.68] },
      manual: true,
    }),
  });
  assert.equal(saveRes.status, 200);
  const saveData = await saveRes.json();
  assert.equal(saveData.ok, true);
  assert.equal(saveData.manual, true);
  assert.deepEqual(saveData.stats, { totalImages: 2, manualCount: 2, autoCount: 0, missingCount: 0 });
  assert.equal(saveData.crop.cx, 0.4813);
  assert.equal(saveData.crop.cy, 0.3199);
  assert.equal(saveData.crop.diameterW, 0.5432);

  const writtenDoc = JSON.parse(fs.readFileSync(fixture.cropsPath, 'utf8'));
  assert.equal(writtenDoc.schemaVersion, 1);
  assert.equal(writtenDoc.nutritionSnapshot, fixture.snapshot);
  assert.equal(writtenDoc.crops[fixture.img1].manual, true);
  assert.equal(isValidImageCrop(writtenDoc.crops[fixture.img1]), true);
  assert.deepEqual(normalizeImageCrop(writtenDoc.crops[fixture.img1]), saveData.crop);

  // 6. Auto-crop endpoint returns detector output and clears manual flag when save: true
  const autoPreviewRes = await fetch(`${studio.baseUrl}/api/crops/auto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: studio.baseUrl },
    body: JSON.stringify({ imagePath: fixture.img2, save: false }),
  });
  assert.equal(autoPreviewRes.status, 200);
  const autoPreview = await autoPreviewRes.json();
  assert.equal(autoPreview.saved, false);
  assert.equal(autoPreview.source, 'detector');
  assert.equal(autoPreview.crop.cx, 0.31);

  const autoSaveRes = await fetch(`${studio.baseUrl}/api/crops/auto`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: studio.baseUrl },
    body: JSON.stringify({ imagePath: fixture.img2, save: true }),
  });
  assert.equal(autoSaveRes.status, 200);
  const autoSave = await autoSaveRes.json();
  assert.equal(autoSave.saved, true);
  assert.equal(autoSave.manual, false);
  assert.deepEqual(autoSave.stats, { totalImages: 2, manualCount: 1, autoCount: 1, missingCount: 0 });

  const afterAutoDoc = JSON.parse(fs.readFileSync(fixture.cropsPath, 'utf8'));
  assert.equal(afterAutoDoc.crops[fixture.img2].cx, 0.31);
  assert.equal('manual' in afterAutoDoc.crops[fixture.img2], false);
  assert.equal(afterAutoDoc.crops[fixture.img1].manual, true);
});

test('database-browser live-reloads food_image_crops.json changes and refreshes saved meal plans without restart', async t => {
  const tmpDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-crop-live-reload-'));
  t.after(() => fs.rmSync(tmpDataDir, { recursive: true, force: true }));

  for (const subdir of ['recipe', 'price', 'ingredients', 'hospital-diets', 'fixtures']) {
    fs.symlinkSync(path.join(DEFAULT_DATA_DIRECTORY, subdir), path.join(tmpDataDir, subdir), 'dir');
  }
  const tmpNutritionDir = path.join(tmpDataDir, 'Nutrition');
  fs.mkdirSync(tmpNutritionDir, { recursive: true });
  for (const name of ['vdd_mon_an.json', 'vdd_recipe_image_evidence.json']) {
    const src = path.join(DEFAULT_DATA_DIRECTORY, 'Nutrition', name);
    if (fs.existsSync(src)) {
      fs.symlinkSync(src, path.join(tmpNutritionDir, name), 'file');
    }
  }
  const writableCropsPath = path.join(tmpNutritionDir, 'food_image_crops.json');
  fs.copyFileSync(path.join(DEFAULT_DATA_DIRECTORY, 'Nutrition', 'food_image_crops.json'), writableCropsPath);

  const browser = loadDatabaseBrowser({ dataDirectory: tmpDataDir });
  const targetId = 'vietnam-nin:VPF-000428-5';
  const beforeRef = browser.getFoodReference(targetId);
  assert.ok(beforeRef?.imageUrl);
  const targetImagePath = new URL(beforeRef.imageUrl).pathname;

  const studio = await startStudio({
    nutritionPath: path.join(tmpNutritionDir, 'vdd_mon_an.json'),
    cropsPath: writableCropsPath,
  });
  t.after(() => studio.close());

  const updatedCrop = {
    width: beforeRef.imageCrop.width,
    height: beforeRef.imageCrop.height,
    cx: 0.4123,
    cy: 0.3789,
    diameterW: 0.4567,
    safe: [0, 0, 1, 1],
  };

  const saveRes = await fetch(`${studio.baseUrl}/api/crops`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: studio.baseUrl },
    body: JSON.stringify({ imagePath: targetImagePath, crop: updatedCrop, manual: true }),
  });
  assert.equal(saveRes.status, 200);

  // Ensure mtime advances even on coarse filesystem timestamps.
  const futureTime = (Date.now() / 1000) + 5;
  fs.utimesSync(writableCropsPath, futureTime, futureTime);

  const afterRef = browser.getFoodReference(targetId);
  assert.equal(afterRef.imageCrop.cx, 0.4123);
  assert.equal(afterRef.imageCrop.cy, 0.3789);
  assert.equal(afterRef.imageCrop.diameterW, 0.4567);

  const plannerContext = browser.createMealPlanningContext();
  const staleSavedPlan = {
    status: 'feasible',
    planFeasible: true,
    plan: [{
      id: 'saved-meal-1',
      slot: 'Bữa phụ',
      name: 'Chuối khô',
      imageUrl: beforeRef.imageUrl,
      imageCrop: beforeRef.imageCrop,
      portions: [{
        foodId: targetId,
        food: 'Chuối khô',
        grams: 50,
        imageUrl: beforeRef.imageUrl,
        imageCrop: beforeRef.imageCrop,
        recipeIngredients: [{
          name: 'Chuối khô',
          imageUrl: beforeRef.imageUrl,
          imageCrop: beforeRef.imageCrop,
        }],
      }],
    }],
  };
  const refreshed = plannerContext.refreshPlanImageCrops(staleSavedPlan);
  assert.equal(refreshed.plan[0].imageCrop.cx, 0.4123);
  assert.equal(refreshed.plan[0].portions[0].imageCrop.cx, 0.4123);
  assert.equal(refreshed.plan[0].portions[0].recipeIngredients[0].imageCrop.cx, 0.4123);
});
