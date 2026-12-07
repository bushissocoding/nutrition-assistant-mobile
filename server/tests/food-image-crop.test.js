const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  computeCircleAvatarLayout,
  computeHeuristicFoodCrop,
  isValidImageCrop,
  normalizeImageCrop,
} = require('../src/services/food-image-crop');

const CROP_SCRIPT = path.resolve(__dirname, '../../database/scripts/compute-food-image-crops.py');

function createPpmBuffer(width, height, fillRgb = [255, 255, 255]) {
  const header = Buffer.from(`P6\n${width} ${height}\n255\n`, 'ascii');
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    pixels[i * 3] = fillRgb[0];
    pixels[i * 3 + 1] = fillRgb[1];
    pixels[i * 3 + 2] = fillRgb[2];
  }
  return { header, pixels, width, height };
}

function paintRect(img, x0, y0, x1, y1, rgb) {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y += 1) {
    for (let x = Math.max(0, x0); x < Math.min(img.width, x1); x += 1) {
      const idx = (y * img.width + x) * 3;
      img.pixels[idx] = rgb[0];
      img.pixels[idx + 1] = rgb[1];
      img.pixels[idx + 2] = rgb[2];
    }
  }
}

function paintEllipse(img, cx, cy, rx, ry, rgb) {
  for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(img.height - 1, Math.ceil(cy + ry)); y += 1) {
    for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(img.width - 1, Math.ceil(cx + rx)); x += 1) {
      const nx = (x - cx) / rx;
      const ny = (y - cy) / ry;
      if ((nx * nx) + (ny * ny) <= 1) {
        const idx = (y * img.width + x) * 3;
        img.pixels[idx] = rgb[0];
        img.pixels[idx + 1] = rgb[1];
        img.pixels[idx + 2] = rgb[2];
      }
    }
  }
}

function writePpm(filePath, img) {
  fs.writeFileSync(filePath, Buffer.concat([img.header, img.pixels]));
}

test('validates, normalizes, and computes aspect-aware heuristic food crops', () => {
  const valid = { width: 668, height: 536, cx: 0.5188, cy: 0.3281, diameterW: 0.5875, safe: [0.2062, 0.0312, 0.625, 0.5938] };
  assert.equal(isValidImageCrop(valid), true);
  assert.deepEqual(normalizeImageCrop(valid), valid);

  assert.equal(isValidImageCrop(null), false);
  assert.equal(isValidImageCrop({ ...valid, width: 0 }), false);
  assert.equal(isValidImageCrop({ ...valid, diameterW: 0.01 }), false);
  assert.equal(isValidImageCrop({ ...valid, safe: [0.5, 0.2, 0.6, 0.3] }), false);
  assert.equal(normalizeImageCrop({ ...valid, safe: [0.2, 0.2, 0.8005, 0.5] }).safe[2], 0.8);

  const singleDish = computeHeuristicFoodCrop(668, 536);
  assert.equal(singleDish.cx, 0.5);
  assert.equal(singleDish.safe[1] + singleDish.safe[3] < 0.7, true);

  const multiBowl = computeHeuristicFoodCrop(938, 533);
  assert.equal(multiBowl.cx < 0.35, true);
  assert.equal(multiBowl.safe[0] + multiBowl.safe[2] < 0.55, true);
  assert.equal(multiBowl.safe[1] + multiBowl.safe[3] < 0.72, true);
});

test('computeCircleAvatarLayout maps the dish center to the circle center and masks to the safe box', () => {
  const crop = { width: 938, height: 533, cx: 0.2562, cy: 0.4286, diameterW: 0.4817, safe: [0, 0.1099, 0.5125, 0.6374] };
  const size = 112;
  const layout = computeCircleAvatarLayout(size, crop);

  // Image point (cx, cy) expressed in outer circle coordinates = maskTop/Left + (cx - sx)*imageWidth
  const renderedCenterX = layout.maskLeft + ((crop.cx - crop.safe[0]) * layout.imageWidth);
  const renderedCenterY = layout.maskTop + ((crop.cy - crop.safe[1]) * layout.imageHeight);
  assert.ok(Math.abs(renderedCenterX - (size / 2)) < 0.001);
  assert.ok(Math.abs(renderedCenterY - (size / 2)) < 0.001);

  // Safe mask stops at the exact bottom and right edges of the safe box
  assert.ok(Math.abs(layout.maskWidth - (crop.safe[2] * layout.imageWidth)) < 0.001);
  assert.ok(Math.abs(layout.maskHeight - (crop.safe[3] * layout.imageHeight)) < 0.001);
  assert.ok(Math.abs(layout.imageLeft + (crop.safe[0] * layout.imageWidth)) < 0.001);
  assert.ok(Math.abs(layout.imageTop + (crop.safe[1] * layout.imageHeight)) < 0.001);
});

test('compute-food-image-crops.py isolates single dishes and left primary bowls while excluding pills, text, borders, and footers', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-crop-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  // Fixture 1: Single-bowl NIN card (668x536) with bowl in upper-center, cyan kcal pill at lower-right, orange text at bottom-left
  const singlePath = path.join(tmpDir, 'single.ppm');
  const singleImg = createPpmBuffer(668, 536, [255, 255, 255]);
  paintEllipse(singleImg, 334, 175, 165, 130, [95, 55, 35]); // primary bowl
  paintEllipse(singleImg, 565, 360, 80, 35, [0, 168, 232]); // cyan kcal pill
  paintRect(singleImg, 55, 425, 210, 495, [225, 130, 30]); // bottom-left Thành phần text
  writePpm(singlePath, singleImg);

  const singleRun = spawnSync('python3', [CROP_SCRIPT, '--single-image', singlePath], { encoding: 'utf8' });
  assert.equal(singleRun.status, 0, singleRun.stderr);
  const singleCrop = JSON.parse(singleRun.stdout);
  assert.equal(isValidImageCrop(singleCrop), true);
  assert.equal(singleCrop.width, 668);
  assert.equal(singleCrop.height, 536);
  assert.ok(singleCrop.cx > 0.42 && singleCrop.cx < 0.58, `unexpected cx=${singleCrop.cx}`);
  assert.ok(singleCrop.cy > 0.22 && singleCrop.cy < 0.44, `unexpected cy=${singleCrop.cy}`);
  assert.ok(singleCrop.safe[1] + singleCrop.safe[3] < 0.68, `safe box leaked into text/pill: ${JSON.stringify(singleCrop.safe)}`);

  // Fixture 2: Wide 900x500 multi-bowl card with black right border, large left bowl, two right side bowls, and pale-green footer box
  const multiPath = path.join(tmpDir, 'multi.ppm');
  const multiImg = createPpmBuffer(900, 500, [255, 255, 255]);
  paintEllipse(multiImg, 230, 190, 190, 130, [160, 110, 75]); // large left main bowl
  paintEllipse(multiImg, 600, 150, 75, 60, [130, 120, 90]); // small side bowl 1
  paintEllipse(multiImg, 770, 155, 70, 55, [120, 95, 70]); // small side bowl 2
  paintRect(multiImg, 0, 375, 900, 500, [226, 239, 197]); // pale-green footer table
  paintRect(multiImg, 888, 0, 900, 500, [0, 0, 0]); // dark screenshot right border
  writePpm(multiPath, multiImg);

  const multiRun = spawnSync('python3', [CROP_SCRIPT, '--single-image', multiPath], { encoding: 'utf8' });
  assert.equal(multiRun.status, 0, multiRun.stderr);
  const multiCrop = JSON.parse(multiRun.stdout);
  assert.equal(isValidImageCrop(multiCrop), true);
  assert.ok(multiCrop.cx < 0.35, `expected left main bowl center, got cx=${multiCrop.cx}`);
  assert.ok(multiCrop.safe[0] + multiCrop.safe[2] < 0.54, `safe box included side bowls: ${JSON.stringify(multiCrop.safe)}`);
  assert.ok(multiCrop.safe[1] + multiCrop.safe[3] <= 0.78, `safe box leaked into green footer: ${JSON.stringify(multiCrop.safe)}`);
});
