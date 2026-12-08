const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const {
  MAX_CROP_DIAMETER_W,
  MIN_CROP_DIAMETER_W,
  buildAdjustedImageCrop,
  clampSafeBox,
  computeCircleAvatarLayout,
  computeHeuristicFoodCrop,
  isPointInsideSafeBox,
  isValidImageCrop,
  normalizeImageCrop,
  panImageCropByPixels,
  zoomImageCrop,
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

test('manual pan, zoom, and safe-mask helpers keep crop bounds valid and align with circular viewport gestures', () => {
  const base = {
    width: 800,
    height: 400,
    cx: 0.7,
    cy: 0.4,
    diameterW: 0.5,
    safe: [0.5, 0.1, 0.45, 0.6],
  };

  // Small drag right (+32px in 320px viewport -> imageWidth = 640 -> delta cx = -0.05) stays inside safe box
  const smallNudge = panImageCropByPixels(base, { deltaX: 32, deltaY: 16, viewportSize: 320 });
  assert.equal(isValidImageCrop(smallNudge), true);
  assert.equal(smallNudge.cx, 0.65);
  assert.equal(smallNudge.cy, 0.35);
  assert.deepEqual([...smallNudge.safe], [0.5, 0.1, 0.45, 0.6]);

  // Large drag right pulls left bowl into center (cx moves below safe[0]=0.5) and unlocks safe to full image
  const largeDrag = panImageCropByPixels(base, { deltaX: 256, deltaY: 0, viewportSize: 320 });
  assert.equal(largeDrag.cx, 0.3);
  assert.deepEqual([...largeDrag.safe], [0, 0, 1, 1]);

  // When autoUnlockSafe is false, safe box stays unchanged even when center leaves it
  const lockedDrag = panImageCropByPixels(base, { deltaX: 256, deltaY: 0, viewportSize: 320, autoUnlockSafe: false });
  assert.equal(lockedDrag.cx, 0.3);
  assert.deepEqual([...lockedDrag.safe], [0.5, 0.1, 0.45, 0.6]);

  // Drag clamping keeps cx/cy within [0, 1]
  const extremeDrag = panImageCropByPixels(base, { deltaX: -5000, deltaY: 5000, viewportSize: 320 });
  assert.equal(extremeDrag.cx, 1);
  assert.equal(extremeDrag.cy, 0);

  // Center zoom IN doubles visual magnification -> diameterW halves while keeping (cx, cy) fixed
  const zoomedIn = zoomImageCrop(base, 2, { viewportSize: 320 });
  assert.equal(zoomedIn.diameterW, 0.25);
  assert.equal(zoomedIn.cx, base.cx);
  assert.equal(zoomedIn.cy, base.cy);

  // Focal-point zoom preserves the image coordinate under the cursor offset
  const focalOffsetX = 64;
  const focalOffsetY = -32;
  const beforeWidth = 320 / base.diameterW;
  const beforeHeight = (base.height / base.width) * beforeWidth;
  const anchorBeforeX = base.cx + (focalOffsetX / beforeWidth);
  const anchorBeforeY = base.cy + (focalOffsetY / beforeHeight);
  const focalZoomed = zoomImageCrop(base, 2, { focalOffsetX, focalOffsetY, viewportSize: 320 });
  const afterWidth = 320 / focalZoomed.diameterW;
  const afterHeight = (focalZoomed.height / focalZoomed.width) * afterWidth;
  const anchorAfterX = focalZoomed.cx + (focalOffsetX / afterWidth);
  const anchorAfterY = focalZoomed.cy + (focalOffsetY / afterHeight);
  assert.ok(Math.abs(anchorAfterX - anchorBeforeX) < 0.001);
  assert.ok(Math.abs(anchorAfterY - anchorBeforeY) < 0.001);

  // Zoom limits clamp to [MIN_CROP_DIAMETER_W, MAX_CROP_DIAMETER_W]
  assert.equal(zoomImageCrop(base, 100, { viewportSize: 320 }).diameterW, MIN_CROP_DIAMETER_W);
  assert.equal(zoomImageCrop(base, 0.01, { viewportSize: 320 }).diameterW, MAX_CROP_DIAMETER_W);

  // clampSafeBox & buildAdjustedImageCrop sanitize invalid/overflowing safe masks
  assert.deepEqual([...clampSafeBox([-0.2, 0.85, 2, 0.5])], [0, 0.85, 1, 0.15]);
  assert.deepEqual([...clampSafeBox('invalid')], [0, 0, 1, 1]);
  assert.equal(isPointInsideSafeBox(0.6, 0.3, base.safe), true);
  assert.equal(isPointInsideSafeBox(0.2, 0.3, base.safe), false);

  const built = buildAdjustedImageCrop({ width: 500, height: 400 }, { cx: 1.4, cy: -0.2, diameterW: 0.01, safe: [0.1, 0.1, 0.95, 0.95] });
  assert.equal(isValidImageCrop(built), true);
  assert.equal(built.cx, 1);
  assert.equal(built.cy, 0);
  assert.equal(built.diameterW, MIN_CROP_DIAMETER_W);
  assert.ok(built.safe[0] + built.safe[2] <= 1);
  assert.ok(built.safe[1] + built.safe[3] <= 1);
});

test('compute-food-image-crops.py preserves manual:true overrides on --force unless --overwrite-manual is passed', t => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'food-crop-manual-test-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const manualPath = '/storage/app/uploads/public/2025/03/26/manual-dish.png';
  const autoPath = '/storage/app/uploads/public/2025/03/26/auto-dish.png';
  const nutritionPath = path.join(tmpDir, 'vdd_mon_an.json');
  const cropsPath = path.join(tmpDir, 'food_image_crops.json');

  const rows = [
    { code: 'VPF-M1', name_vi: 'Món chỉnh tay', image: manualPath },
    { code: 'VPF-A1', name_vi: 'Món tự động', image: autoPath },
  ];
  const nutritionText = `${JSON.stringify(rows, null, 2)}\n`;
  fs.writeFileSync(nutritionPath, nutritionText, 'utf8');

  const pyTest = `
import importlib.util, json, pathlib, sys
spec = importlib.util.spec_from_file_location("crop_mod", sys.argv[1])
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

nutrition = pathlib.Path(sys.argv[2])
crops_out = pathlib.Path(sys.argv[3])
snap = mod.sha256_normalized(nutrition)

initial = {
  "schemaVersion": 1,
  "nutritionSnapshot": snap,
  "crops": {
    "${manualPath}": {
      "width": 600, "height": 400, "cx": 0.2222, "cy": 0.3333, "diameterW": 0.4444,
      "safe": [0.0, 0.0, 1.0, 1.0], "manual": True
    },
    "${autoPath}": {
      "width": 600, "height": 400, "cx": 0.5, "cy": 0.5, "diameterW": 0.6,
      "safe": [0.1, 0.1, 0.8, 0.8]
    }
  }
}
crops_out.write_text(json.dumps(initial, indent=2) + "\\n", encoding="utf-8")

fetched = []
def fake_fetch(p):
    fetched.append(p)
    return p, {"width": 600, "height": 400, "cx": 0.5555, "cy": 0.4444, "diameterW": 0.5, "safe": [0.05, 0.05, 0.9, 0.9]}, None

mod.fetch_and_analyze_path = fake_fetch
mod.shutil.which = lambda name: "/usr/bin/ffmpeg"

# 1. --force without --overwrite-manual must preserve manual entry and only recompute auto entry
mod.run_batch(nutrition, crops_out, workers=1, force=True, overwrite_manual=False)
after_force = json.loads(crops_out.read_text(encoding="utf-8"))
assert fetched == ["${autoPath}"], f"unexpected fetched: {fetched}"
assert after_force["crops"]["${manualPath}"]["cx"] == 0.2222
assert after_force["crops"]["${manualPath}"]["manual"] is True
assert after_force["crops"]["${autoPath}"]["cx"] == 0.5555

# 2. --force with --overwrite-manual recomputes both entries
fetched.clear()
mod.run_batch(nutrition, crops_out, workers=1, force=True, overwrite_manual=True)
after_overwrite = json.loads(crops_out.read_text(encoding="utf-8"))
assert sorted(fetched) == sorted(["${manualPath}", "${autoPath}"]), f"unexpected fetched: {fetched}"
assert after_overwrite["crops"]["${manualPath}"]["cx"] == 0.5555
assert "manual" not in after_overwrite["crops"]["${manualPath}"]
print("OK")
`;

  const run = spawnSync('python3', ['-B', '-c', pyTest, CROP_SCRIPT, nutritionPath, cropsPath], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr || run.stdout);
  assert.match(run.stdout, /1 manual preserved/);
  assert.match(run.stdout, /OK/);
});
