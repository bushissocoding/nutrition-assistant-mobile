'use strict';

const DEFAULT_FOOD_IMAGE_WIDTH = 668;
const DEFAULT_FOOD_IMAGE_HEIGHT = 536;
const WIDE_MULTI_BOWL_ASPECT_THRESHOLD = 1.55;
const SAFE_BOUND_EPSILON = 1.001;

function isFinitePositive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isUnitRange(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

function isValidImageCrop(crop) {
  if (!crop || typeof crop !== 'object' || Array.isArray(crop)) return false;
  const { width, height, cx, cy, diameterW, safe } = crop;
  if (!isFinitePositive(width) || !isFinitePositive(height)) return false;
  if (!isUnitRange(cx) || !isUnitRange(cy)) return false;
  if (typeof diameterW !== 'number' || !Number.isFinite(diameterW) || diameterW < 0.08 || diameterW > 2.5) return false;
  if (!Array.isArray(safe) || safe.length !== 4) return false;
  const [sx, sy, sw, sh] = safe;
  if (typeof sx !== 'number' || !Number.isFinite(sx) || sx < 0 || sx >= 1) return false;
  if (typeof sy !== 'number' || !Number.isFinite(sy) || sy < 0 || sy >= 1) return false;
  if (typeof sw !== 'number' || !Number.isFinite(sw) || sw <= 0 || sw > 1) return false;
  if (typeof sh !== 'number' || !Number.isFinite(sh) || sh <= 0 || sh > 1) return false;
  if (sx + sw > SAFE_BOUND_EPSILON || sy + sh > SAFE_BOUND_EPSILON) return false;
  return true;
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

module.exports = {
  DEFAULT_FOOD_IMAGE_HEIGHT,
  DEFAULT_FOOD_IMAGE_WIDTH,
  WIDE_MULTI_BOWL_ASPECT_THRESHOLD,
  computeCircleAvatarLayout,
  computeHeuristicFoodCrop,
  isValidImageCrop,
  normalizeImageCrop,
};
