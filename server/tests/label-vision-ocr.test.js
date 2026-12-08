const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const {
  MAX_LABEL_IMAGE_BYTES,
  createLocalVisionLabelOcr,
  detectImageFormat,
} = require('../src/services/label-vision-ocr');
const { createAccountMealEntryRouter } = require('../src/routes/account-meal-entries');

const FAKE_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const FAKE_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const FAKE_WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);

async function withServer(router, fn) {
  const app = express();
  app.use((req, _res, next) => {
    req.auth = { user: { id: 'synthetic-user-1' } };
    req.userDatabase = {};
    next();
  });
  app.use('/api/v1/me/meal-entries', router);
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('detectImageFormat validates JPEG, PNG, and WebP magic bytes and rejects invalid payloads', () => {
  assert.deepEqual(detectImageFormat(FAKE_JPEG), { mimeType: 'image/jpeg', extension: 'jpg' });
  assert.deepEqual(detectImageFormat(FAKE_PNG), { mimeType: 'image/png', extension: 'png' });
  assert.deepEqual(detectImageFormat(FAKE_WEBP), { mimeType: 'image/webp', extension: 'webp' });
  assert.equal(detectImageFormat(Buffer.from('not an image payload')), null);
  assert.equal(detectImageFormat(Buffer.alloc(4)), null);
  assert.equal(MAX_LABEL_IMAGE_BYTES, 8 * 1024 * 1024);
});

test('createLocalVisionLabelOcr stays disabled in production and on unsupported platforms', async () => {
  const prodOcr = createLocalVisionLabelOcr({ environment: 'production', platform: 'darwin' });
  assert.equal(prodOcr.configured, false);
  await assert.rejects(() => prodOcr.recognizeImage(FAKE_JPEG), error => error.status === 503 && error.code === 'OCR_UNAVAILABLE');

  const linuxOcr = createLocalVisionLabelOcr({ environment: 'development', platform: 'linux' });
  assert.equal(linuxOcr.configured, false);
  await assert.rejects(() => linuxOcr.recognizeImage(FAKE_JPEG), error => error.status === 503 && error.code === 'OCR_UNAVAILABLE');
});

test('POST /api/v1/me/meal-entries/recognize-label validates binary images, enforces concurrency, and returns OCR blocks', async () => {
  let releaseFirst;
  let callCount = 0;
  const labelOcr = createLocalVisionLabelOcr({
    environment: 'test',
    runVision: async () => {
      callCount += 1;
      if (callCount === 1) {
        await new Promise(resolve => { releaseFirst = resolve; });
      }
      return {
        text: 'BÁNH GẠO\nCalories 120',
        blocks: [{ text: 'Calories 120', bounds: { x: 0.1, y: 0.2, width: 0.5, height: 0.04 }, lines: [] }],
      };
    },
  });
  const router = createAccountMealEntryRouter({
    requireCurrentConsent: (_req, _res, next) => next(),
    labelOcr,
    maxConcurrentOcr: 1,
  });

  await withServer(router, async baseUrl => {
    const invalidRes = await fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from('plain text not an image'),
    });
    assert.equal(invalidRes.status, 400);
    const invalidBody = await invalidRes.json();
    assert.equal(invalidBody.code, 'INVALID_LABEL_IMAGE');

    const firstPromise = fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: FAKE_JPEG,
    });
    await new Promise(resolve => setTimeout(resolve, 40));

    const busyRes = await fetch(`${baseUrl}/api/v1/me/meal-entries/recognize-label`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: FAKE_PNG,
    });
    assert.equal(busyRes.status, 503);
    assert.equal((await busyRes.json()).code, 'LABEL_OCR_BUSY');

    releaseFirst();
    const okRes = await firstPromise;
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.text, 'BÁNH GẠO\nCalories 120');
    assert.equal(okBody.blocks.length, 1);
    assert.equal(typeof okBody.extractedAt, 'string');
    assert.equal(typeof okBody.disclaimer, 'string');
  });
});

test('local macOS Apple Vision OCR extracts Vietnamese text and normalized top-left bounds from a PNG image', { skip: process.platform !== 'darwin' }, async () => {
  const sampleImagePath = path.resolve(__dirname, '../../assets/design/ui-reference/UI/18. Nhật kí/18.1.png');
  const bytes = fs.readFileSync(sampleImagePath);
  const ocr = createLocalVisionLabelOcr({ environment: 'test' });
  const result = await ocr.recognizeImage(bytes);

  assert.match(result.text, /245/);
  assert.match(result.text, /36\.0|36,0/);
  assert.match(result.text, /Protein/i);
  assert.ok(result.blocks.length >= 5);
  for (const block of result.blocks) {
    assert.ok(block.bounds.x >= 0 && block.bounds.x <= 1);
    assert.ok(block.bounds.y >= 0 && block.bounds.y <= 1);
    assert.ok(block.bounds.width >= 0 && block.bounds.width <= 1);
    assert.ok(block.bounds.height >= 0 && block.bounds.height <= 1);
  }
});

test('local macOS Apple Vision OCR + parseNutritionLabel parses a rendered Vietnamese dual-column packaging label end-to-end', { skip: process.platform !== 'darwin' }, async () => {
  const { execFileSync } = require('node:child_process');
  const { parseNutritionLabel } = require('../../app/src/services/nutrition-label-ocr.cjs');
  const swiftScript = `
import AppKit
let text = """
BÁNH GẠO LỨT RONG BIỂN
Thông tin dinh dưỡng (Trên 100 g | Mỗi khẩu phần 30 g)
Khối lượng tịnh: 200 g
Năng lượng: 420 kcal | 126 kcal (6%)
Chất đạm: 7,5 g | 2,25 g
Chất béo: 12,4 g | 3,7 g
  Chất béo bão hòa: 2,1 g | 0,6 g
Carbohydrate: 68,2 g | 20,5 g
Chất xơ: 3,8 g | 1,1 g
Natri: 280 mg | 84 mg
Thành phần: Gạo lứt (75%), dầu thực vật, đường mía,
chất xơ hòa tan (inulin), rong biển khô (3%), muối i-ốt.
Bảo quản nơi khô ráo, thoáng mát.
"""
let rep = NSBitmapImageRep(
  bitmapDataPlanes: nil, pixelsWide: 950, pixelsHigh: 760,
  bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
  colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
)!
NSGraphicsContext.saveGraphicsState()
NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
NSColor.white.setFill()
NSBezierPath.fill(NSRect(x: 0, y: 0, width: 950, height: 760))
(text as NSString).draw(
  in: NSRect(x: 40, y: 40, width: 870, height: 680),
  withAttributes: [.font: NSFont.systemFont(ofSize: 26), .foregroundColor: NSColor.black]
)
NSGraphicsContext.restoreGraphicsState()
print(rep.representation(using: .jpeg, properties: [.compressionFactor: 0.85])!.base64EncodedString())
`;
  const jpegBytes = Buffer.from(execFileSync('swift', ['-e', swiftScript], { encoding: 'utf8', timeout: 15_000 }).trim(), 'base64');
  const ocr = createLocalVisionLabelOcr({ environment: 'test' });
  const recognized = await ocr.recognizeImage(jpegBytes);
  const parsed = parseNutritionLabel(recognized.text, { blocks: recognized.blocks });

  assert.match(parsed.name, /BANH GAO|BÁNH GẠO/i);
  assert.equal(parsed.netWeightG, 200);
  assert.equal(parsed.basisAmountG, 100);
  assert.match(parsed.ingredients, /inulin/i);
  assert.match(parsed.ingredients, /rong bien|rong biển/i);
  assert.doesNotMatch(parsed.ingredients, /Bao quan|Bảo quản/i);
  assert.deepEqual(parsed.nutrients, {
    energyKcal: 420,
    proteinG: 7.5,
    carbohydrateG: 68.2,
    fatG: 12.4,
    fiberG: 3.8,
    sodiumMg: 280,
  });
});
