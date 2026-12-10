'use strict';

const DEFAULT_FOOD_IMAGE_WIDTH = 668;
const DEFAULT_FOOD_IMAGE_HEIGHT = 536;
const WIDE_MULTI_BOWL_ASPECT_THRESHOLD = 1.55;
const SAFE_BOUND_EPSILON = 1.001;
const MIN_CROP_DIAMETER_W = 0.08;
const MAX_CROP_DIAMETER_W = 2.5;
const MIN_SAFE_SPAN = 0.02;
const FULL_IMAGE_SAFE_BOX = Object.freeze([0, 0, 1, 1]);

function isFinitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isUnitRange(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundCropMetric(value) {
  return Math.round(value * 10000) / 10000;
}

function isValidImageCrop(crop) {
  if (!crop || typeof crop !== 'object' || Array.isArray(crop)) return false;
  const { width, height, cx, cy, diameterW, safe } = crop;
  if (!isFinitePositive(width) || !isFinitePositive(height)) return false;
  if (!isUnitRange(cx) || !isUnitRange(cy)) return false;
  if (typeof diameterW !== 'number' || !Number.isFinite(diameterW) || diameterW < MIN_CROP_DIAMETER_W || diameterW > MAX_CROP_DIAMETER_W) return false;
  if (!Array.isArray(safe) || safe.length !== 4) return false;
  const [sx, sy, sw, sh] = safe;
  if (typeof sx !== 'number' || !Number.isFinite(sx) || sx < 0 || sx >= 1) return false;
  if (typeof sy !== 'number' || !Number.isFinite(sy) || sy < 0 || sy >= 1) return false;
  if (typeof sw !== 'number' || !Number.isFinite(sw) || sw <= 0 || sw > 1) return false;
  if (typeof sh !== 'number' || !Number.isFinite(sh) || sh <= 0 || sh > 1) return false;
  if (sx + sw > SAFE_BOUND_EPSILON || sy + sh > SAFE_BOUND_EPSILON) return false;
  return true;
}

function clampSafeBox(safe) {
  if (!Array.isArray(safe) || safe.length !== 4) return FULL_IMAGE_SAFE_BOX;
  const [rawSx, rawSy, rawSw, rawSh] = safe;
  if (![rawSx, rawSy, rawSw, rawSh].every(value => typeof value === 'number' && Number.isFinite(value))) {
    return FULL_IMAGE_SAFE_BOX;
  }
  const sx = roundCropMetric(clamp(rawSx, 0, 1 - MIN_SAFE_SPAN));
  const sy = roundCropMetric(clamp(rawSy, 0, 1 - MIN_SAFE_SPAN));
  const maxW = roundCropMetric(Math.max(MIN_SAFE_SPAN, 1 - sx));
  const maxH = roundCropMetric(Math.max(MIN_SAFE_SPAN, 1 - sy));
  let sw = roundCropMetric(clamp(rawSw, MIN_SAFE_SPAN, maxW));
  let sh = roundCropMetric(clamp(rawSh, MIN_SAFE_SPAN, maxH));
  if (sx + sw > 1) sw = roundCropMetric(Math.max(0.0001, 1 - sx));
  if (sy + sh > 1) sh = roundCropMetric(Math.max(0.0001, 1 - sy));
  return Object.freeze([sx, sy, sw, sh]);
}

function isPointInsideSafeBox(cx, cy, safe) {
  if (typeof cx !== 'number' || !Number.isFinite(cx) || typeof cy !== 'number' || !Number.isFinite(cy)) return false;
  if (!Array.isArray(safe) || safe.length !== 4) return false;
  const [sx, sy, sw, sh] = safe;
  return cx >= sx && cx <= (sx + sw) && cy >= sy && cy <= (sy + sh);
}

function normalizeImageCrop(crop) {
  if (!isValidImageCrop(crop)) return null;
  const [rawSx, rawSy, rawSw, rawSh] = crop.safe;
  const sx = Math.max(0, Math.min(1, rawSx));
  const sy = Math.max(0, Math.min(1, rawSy));
  const sw = Math.max(0.0001, Math.min(1 - sx, rawSw));
  const sh = Math.max(0.0001, Math.min(1 - sy, rawSh));
  return Object.freeze({
    width: Math.round(crop.width * 1000) / 1000,
    height: Math.round(crop.height * 1000) / 1000,
    cx: crop.cx,
    cy: crop.cy,
    diameterW: crop.diameterW,
    safe: Object.freeze([sx, sy, sw, sh]),
  });
}

function computeHeuristicFoodCrop(width = DEFAULT_FOOD_IMAGE_WIDTH, height = DEFAULT_FOOD_IMAGE_HEIGHT) {
  const w = isFinitePositive(width) ? width : DEFAULT_FOOD_IMAGE_WIDTH;
  const h = isFinitePositive(height) ? height : DEFAULT_FOOD_IMAGE_HEIGHT;
  if (w / h >= WIDE_MULTI_BOWL_ASPECT_THRESHOLD) {
    return Object.freeze({
      width: w,
      height: h,
      cx: 0.27,
      cy: 0.36,
      diameterW: 0.48,
      safe: Object.freeze([0.01, 0.03, 0.51, 0.65]),
    });
  }
  return Object.freeze({
    width: w,
    height: h,
    cx: 0.50,
    cy: 0.35,
    diameterW: 0.58,
    safe: Object.freeze([0.10, 0.02, 0.76, 0.65]),
  });
}

function buildAdjustedImageCrop(baseCrop, patch = {}) {
  const safePatch = patch && typeof patch === 'object' ? patch : {};
  const width = isFinitePositive(safePatch.width)
    ? safePatch.width
    : (isFinitePositive(baseCrop?.width) ? baseCrop.width : DEFAULT_FOOD_IMAGE_WIDTH);
  const height = isFinitePositive(safePatch.height)
    ? safePatch.height
    : (isFinitePositive(baseCrop?.height) ? baseCrop.height : DEFAULT_FOOD_IMAGE_HEIGHT);
  const active = normalizeImageCrop(baseCrop) || computeHeuristicFoodCrop(width, height);
  const rawCx = typeof safePatch.cx === 'number' && Number.isFinite(safePatch.cx) ? safePatch.cx : active.cx;
  const rawCy = typeof safePatch.cy === 'number' && Number.isFinite(safePatch.cy) ? safePatch.cy : active.cy;
  const rawDiameterW = typeof safePatch.diameterW === 'number' && Number.isFinite(safePatch.diameterW)
    ? safePatch.diameterW
    : active.diameterW;
  const safe = safePatch.safe !== undefined ? clampSafeBox(safePatch.safe) : clampSafeBox(active.safe);
  return normalizeImageCrop({
    width,
    height,
    cx: roundCropMetric(clamp(rawCx, 0, 1)),
    cy: roundCropMetric(clamp(rawCy, 0, 1)),
    diameterW: roundCropMetric(clamp(rawDiameterW, MIN_CROP_DIAMETER_W, MAX_CROP_DIAMETER_W)),
    safe,
  });
}

function computeCircleAvatarLayout(size, crop) {
  const diameter = isFinitePositive(size) ? size : 112;
  const active = normalizeImageCrop(crop) || computeHeuristicFoodCrop();
  const imageWidth = diameter / active.diameterW;
  const imageHeight = (active.height / active.width) * imageWidth;
  const fullLeft = (diameter / 2) - (active.cx * imageWidth);
  const fullTop = (diameter / 2) - (active.cy * imageHeight);
  const [sx, sy, sw, sh] = active.safe;
  const maskLeft = fullLeft + (sx * imageWidth);
  const maskTop = fullTop + (sy * imageHeight);
  const maskWidth = sw * imageWidth;
  const maskHeight = sh * imageHeight;
  const imageLeft = -(sx * imageWidth);
  const imageTop = -(sy * imageHeight);
  return {
    imageWidth,
    imageHeight,
    maskLeft,
    maskTop,
    maskWidth,
    maskHeight,
    imageLeft,
    imageTop,
    crop: active,
  };
}

function panImageCropByPixels(crop, { deltaX = 0, deltaY = 0, viewportSize = 320, autoUnlockSafe = true } = {}) {
  const diameter = isFinitePositive(viewportSize) ? viewportSize : 320;
  const layout = computeCircleAvatarLayout(diameter, crop);
  const dx = typeof deltaX === 'number' && Number.isFinite(deltaX) ? deltaX : 0;
  const dy = typeof deltaY === 'number' && Number.isFinite(deltaY) ? deltaY : 0;
  const nextCx = clamp(layout.crop.cx - (dx / layout.imageWidth), 0, 1);
  const nextCy = clamp(layout.crop.cy - (dy / layout.imageHeight), 0, 1);
  const nextSafe = autoUnlockSafe && !isPointInsideSafeBox(nextCx, nextCy, layout.crop.safe)
    ? FULL_IMAGE_SAFE_BOX
    : layout.crop.safe;
  return buildAdjustedImageCrop(layout.crop, {
    cx: nextCx,
    cy: nextCy,
    safe: nextSafe,
  });
}

function zoomImageCrop(crop, scaleFactor, { focalOffsetX = 0, focalOffsetY = 0, viewportSize = 320 } = {}) {
  const active = normalizeImageCrop(crop) || computeHeuristicFoodCrop();
  if (!isFinitePositive(scaleFactor)) return active;
  const diameter = isFinitePositive(viewportSize) ? viewportSize : 320;
  const nextDiameterW = clamp(active.diameterW / scaleFactor, MIN_CROP_DIAMETER_W, MAX_CROP_DIAMETER_W);
  const ox = typeof focalOffsetX === 'number' && Number.isFinite(focalOffsetX) ? focalOffsetX : 0;
  const oy = typeof focalOffsetY === 'number' && Number.isFinite(focalOffsetY) ? focalOffsetY : 0;
  const oldWidth = diameter / active.diameterW;
  const oldHeight = (active.height / active.width) * oldWidth;
  const newWidth = diameter / nextDiameterW;
  const newHeight = (active.height / active.width) * newWidth;
  const anchorX = active.cx + (ox / oldWidth);
  const anchorY = active.cy + (oy / oldHeight);
  const nextCx = clamp(anchorX - (ox / newWidth), 0, 1);
  const nextCy = clamp(anchorY - (oy / newHeight), 0, 1);
  return buildAdjustedImageCrop(active, {
    cx: nextCx,
    cy: nextCy,
    diameterW: nextDiameterW,
  });
}

module.exports = {
  DEFAULT_FOOD_IMAGE_HEIGHT,
  DEFAULT_FOOD_IMAGE_WIDTH,
  FULL_IMAGE_SAFE_BOX,
  MAX_CROP_DIAMETER_W,
  MIN_CROP_DIAMETER_W,
  WIDE_MULTI_BOWL_ASPECT_THRESHOLD,
  buildAdjustedImageCrop,
  clampSafeBox,
  computeCircleAvatarLayout,
  computeHeuristicFoodCrop,
  isPointInsideSafeBox,
  isValidImageCrop,
  normalizeImageCrop,
  panImageCropByPixels,
  roundCropMetric,
  zoomImageCrop,
};
