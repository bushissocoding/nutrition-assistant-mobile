#!/usr/bin/env node
'use strict';

/**
 * Local desktop Food Image Crop Studio (`npm run crops:studio`).
 *
 * Serves a browser-based circular avatar cropper (drag, zoom, optional badge/text
 * mask trim, live 190px/58px/36px app previews) backed strictly by Node built-ins
 * and shared/domain/food-image-crop.cjs. Reads database/data/Nutrition/vdd_mon_an.json
 * read-only and saves manual adjustments atomically into
 * database/data/Nutrition/food_image_crops.json with `"manual": true`.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const {
  buildAdjustedImageCrop,
  computeHeuristicFoodCrop,
  isValidImageCrop,
  normalizeImageCrop,
} = require('../../shared/domain/food-image-crop.cjs');

const NIN_ORIGIN = 'https://viendinhduong.vn';
const NIN_IMAGE_PREFIX = '/storage/app/uploads/public/';
const DEFAULT_NUTRITION_PATH = path.resolve(__dirname, '../data/Nutrition/vdd_mon_an.json');
const DEFAULT_CROPS_PATH = path.resolve(__dirname, '../data/Nutrition/food_image_crops.json');
const SHARED_CROP_DOMAIN_PATH = path.resolve(__dirname, '../../shared/domain/food-image-crop.cjs');
const AUTO_CROP_SCRIPT_PATH = path.resolve(__dirname, 'compute-food-image-crops.py');
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4410;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_IMAGE_CACHE_ENTRIES = 80;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

const NIN_REQUEST_HEADERS = Object.freeze({
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
  Referer: `${NIN_ORIGIN}/vi/cong-cu-va-tien-ich/gia-tri-dinh-duong-thuc-pham`,
  Accept: 'image/webp,image/png,image/jpeg,*/*',
});

function sha256Normalized(bytesOrText) {
  const text = Buffer.isBuffer(bytesOrText) ? bytesOrText.toString('utf8') : String(bytesOrText);
  return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n'), 'utf8').digest('hex');
}

function safeNinImagePath(value) {
  if (typeof value !== 'string') return null;
  let raw = value.trim();
  if (raw.startsWith(NIN_ORIGIN + NIN_IMAGE_PREFIX)) {
    raw = raw.slice(NIN_ORIGIN.length);
  }
  if (
    !raw.startsWith(NIN_IMAGE_PREFIX)
    || raw.startsWith('//')
    || raw.includes('\\')
    || raw.includes('..')
    || raw.includes('?')
    || raw.includes('#')
  ) {
    return null;
  }
  try {
    const parsed = new URL(raw, NIN_ORIGIN);
    if (parsed.origin !== NIN_ORIGIN || !parsed.pathname.startsWith(NIN_IMAGE_PREFIX)) return null;
    return parsed.pathname;
  } catch {
    return null;
  }
}

function guessImageContentType(imagePath) {
  const ext = path.extname(String(imagePath || '')).toLowerCase();
  if (ext === '.webp') return 'image/webp';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.gif') return 'image/gif';
  return 'application/octet-stream';
}

function loadStudioDataset({ nutritionPath = DEFAULT_NUTRITION_PATH, cropsPath = DEFAULT_CROPS_PATH } = {}) {
  const nutritionBytes = fs.readFileSync(nutritionPath);
  const nutritionSnapshot = sha256Normalized(nutritionBytes);
  const nutritionRows = JSON.parse(nutritionBytes.toString('utf8'));
  if (!Array.isArray(nutritionRows)) {
    throw new Error('Nutrition snapshot must contain a top-level JSON array.');
  }

  const foodsByImagePath = new Map();
  nutritionRows.forEach((row, rowIndex) => {
    if (!row || typeof row !== 'object') return;
    const imagePath = safeNinImagePath(row.image_url || row.image);
    if (!imagePath) return;
    if (!foodsByImagePath.has(imagePath)) {
      foodsByImagePath.set(imagePath, []);
    }
    foodsByImagePath.get(imagePath).push({
      rowIndex,
      code: typeof row.code === 'string' ? row.code : '',
      nameVi: typeof row.name_vi === 'string' ? row.name_vi : (typeof row.name === 'string' ? row.name : ''),
      nameEn: typeof row.name_en === 'string' ? row.name_en : '',
      totalEnergy: typeof row.total_energy === 'number' && Number.isFinite(row.total_energy) ? row.total_energy : null,
    });
  });

  const persistedCrops = new Map();
  if (fs.existsSync(cropsPath)) {
    const cropBytes = fs.readFileSync(cropsPath);
    const cropDoc = JSON.parse(cropBytes.toString('utf8'));
    if (cropDoc?.schemaVersion !== 1 || !cropDoc.crops || typeof cropDoc.crops !== 'object' || Array.isArray(cropDoc.crops)) {
      throw new Error('food_image_crops.json must be a version 1 manifest with a crops object.');
    }
    if (cropDoc.nutritionSnapshot !== nutritionSnapshot) {
      throw new Error('food_image_crops.json uses a different nutrition snapshot. Rebuild food image crops first.');
    }
    for (const [imagePath, rawCrop] of Object.entries(cropDoc.crops)) {
      const normalized = normalizeImageCrop(rawCrop);
      if (normalized) {
        persistedCrops.set(imagePath, {
          crop: normalized,
          manual: rawCrop?.manual === true,
        });
      }
    }
  }

  const itemsByPath = new Map();
  const orderedPaths = [...foodsByImagePath.keys()].sort((leftPath, rightPath) => {
    const leftName = foodsByImagePath.get(leftPath)?.[0]?.nameVi || leftPath;
    const rightName = foodsByImagePath.get(rightPath)?.[0]?.nameVi || rightPath;
    const byName = leftName.localeCompare(rightName, 'vi');
    if (byName !== 0) return byName;
    return leftPath < rightPath ? -1 : (leftPath > rightPath ? 1 : 0);
  });

  for (const imagePath of orderedPaths) {
    const entry = persistedCrops.get(imagePath) || null;
    itemsByPath.set(imagePath, {
      imagePath,
      remoteUrl: `${NIN_ORIGIN}${imagePath}`,
      proxyUrl: `/api/image?path=${encodeURIComponent(imagePath)}`,
      foods: foodsByImagePath.get(imagePath),
      crop: entry ? entry.crop : null,
      manual: entry ? entry.manual : false,
    });
  }

  return {
    nutritionPath,
    cropsPath,
    nutritionSnapshot,
    itemsByPath,
    persistedCrops,
  };
}

function computeStats(itemsByPath) {
  let manualCount = 0;
  let autoCount = 0;
  let missingCount = 0;
  for (const item of itemsByPath.values()) {
    if (!item.crop) {
      missingCount += 1;
    } else if (item.manual) {
      manualCount += 1;
    } else {
      autoCount += 1;
    }
  }
  return {
    totalImages: itemsByPath.size,
    manualCount,
    autoCount,
    missingCount,
  };
}

function serializePersistedCropEntry(entry) {
  const out = {
    width: entry.crop.width,
    height: entry.crop.height,
    cx: entry.crop.cx,
    cy: entry.crop.cy,
    diameterW: entry.crop.diameterW,
    safe: [...entry.crop.safe],
  };
  if (entry.manual) {
    out.manual = true;
  }
  return out;
}

async function defaultImageFetcher(remoteUrl, imagePath) {
  const response = await fetch(remoteUrl, {
    headers: NIN_REQUEST_HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const error = new Error(`Upstream image request failed with HTTP ${response.status}.`);
    error.statusCode = 502;
    throw error;
  }
  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const upstreamType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const contentType = upstreamType.startsWith('image/') ? upstreamType : guessImageContentType(imagePath);
  return { buffer, contentType };
}

async function defaultAutoCropRunner({ imagePath, width, height, fetchImage }) {
  let tmpFile = null;
  try {
    const { buffer } = await fetchImage(imagePath);
    const ext = path.extname(imagePath).replace(/[^a-zA-Z0-9.]/g, '') || '.img';
    tmpFile = path.join(os.tmpdir(), `food-crop-auto-${process.pid}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    fs.writeFileSync(tmpFile, buffer);
    const result = spawnSync('python3', [AUTO_CROP_SCRIPT_PATH, '--single-image', tmpFile], {
      encoding: 'utf8',
      timeout: 20000,
    });
    if (result.status === 0 && result.stdout) {
      const parsed = JSON.parse(result.stdout.trim());
      if (isValidImageCrop(parsed)) {
        return { crop: buildAdjustedImageCrop(parsed, parsed), source: 'detector' };
      }
    }
  } catch {
    // Fall through to deterministic heuristic fallback below.
  } finally {
    if (tmpFile) {
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // Ignore cleanup failure on temp file.
      }
    }
  }
  return {
    crop: buildAdjustedImageCrop(computeHeuristicFoodCrop(width, height)),
    source: 'heuristic',
  };
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function isAllowedOrigin(req, allowRemote) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (req.headers.host && parsed.host !== req.headers.host) return false;
    if (!allowRemote && !LOOPBACK_HOSTS.has(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentType.startsWith('application/json')) {
      const err = new Error('Content-Type must be application/json.');
      err.statusCode = 415;
      err.code = 'UNSUPPORTED_MEDIA_TYPE';
      reject(err);
      return;
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        settled = true;
        const err = new Error('Request payload too large.');
        err.statusCode = 413;
        err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Invalid JSON payload.');
        err.statusCode = 400;
        err.code = 'INVALID_JSON';
        reject(err);
      }
    });

    req.on('error', error => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

function buildBrowserSharedModuleSource() {
  const source = fs.readFileSync(SHARED_CROP_DOMAIN_PATH, 'utf8');
  return `(function (global) {\n  var module = { exports: {} };\n  var exports = module.exports;\n${source}\n  global.FoodImageCrop = module.exports;\n})(window);\n`;
}

function renderStudioHtml() {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Food Image Crop Studio · Dev Tool</title>
  <style>
    :root {
      --bg: #0b1120;
      --panel: #111827;
      --panel-elev: #1e293b;
      --border: rgba(148, 163, 184, 0.18);
      --text: #f8fafc;
      --muted: #94a3b8;
      --accent: #22c55e;
      --accent-strong: #16a34a;
      --warn: #f59e0b;
      --danger: #ef4444;
      --circle-size: 320px;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      height: 100%;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      font-size: 13px;
      overflow: hidden;
    }
    .app {
      display: grid;
      grid-template-columns: 320px minmax(460px, 1fr) 280px;
      height: 100vh;
    }
    /* Sidebar */
    .sidebar {
      background: var(--panel);
      border-right: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      min-height: 0;
    }
    .sidebar-header {
      padding: 14px 14px 10px;
      border-bottom: 1px solid var(--border);
    }
    .brand {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 8px;
    }
    .brand h1 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .badge-dev {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(34, 197, 94, 0.16);
      color: #86efac;
      border: 1px solid rgba(34, 197, 94, 0.35);
    }
    .stats-bar {
      font-size: 12px;
      color: var(--muted);
      margin-bottom: 10px;
    }
    .progress-track {
      height: 5px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.18);
      overflow: hidden;
      margin-bottom: 10px;
    }
    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, #22c55e, #38bdf8);
      width: 0%;
      transition: width 160ms ease;
    }
    .search-input {
      width: 100%;
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 13px;
      outline: none;
      margin-bottom: 8px;
    }
    .search-input:focus {
      border-color: rgba(56, 189, 248, 0.7);
    }
    .filter-tabs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }
    .filter-tab {
      background: transparent;
      color: var(--muted);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 5px 6px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .filter-tab.active {
      background: var(--panel-elev);
      color: var(--text);
      border-color: rgba(56, 189, 248, 0.55);
    }
    .item-list {
      flex: 1;
      overflow-y: auto;
      padding: 6px;
    }
    .item-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 8px;
      border-radius: 10px;
      border: 1px solid transparent;
      background: transparent;
      color: inherit;
      text-align: left;
      cursor: pointer;
      margin-bottom: 3px;
    }
    .item-row:hover {
      background: rgba(148, 163, 184, 0.08);
    }
    .item-row.active {
      background: rgba(56, 189, 248, 0.14);
      border-color: rgba(56, 189, 248, 0.45);
    }
    .mini-avatar {
      position: relative;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      overflow: hidden;
      background: #ffffff;
      flex: 0 0 40px;
      border: 1px solid rgba(148, 163, 184, 0.35);
    }
    .avatar-mask {
      position: absolute;
      overflow: hidden;
    }
    .avatar-img {
      position: absolute;
      max-width: none;
      max-height: none;
      user-select: none;
      -webkit-user-drag: none;
      pointer-events: none;
    }
    .item-meta {
      min-width: 0;
      flex: 1;
    }
    .item-name {
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-size: 13px;
    }
    .item-sub {
      font-size: 11px;
      color: var(--muted);
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: 2px;
    }
    .pill-manual {
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 999px;
      background: rgba(34, 197, 94, 0.18);
      color: #86efac;
    }
    .pill-dirty {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--warn);
      display: inline-block;
      flex: 0 0 auto;
    }

    /* Center Stage */
    .workspace {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      background: radial-gradient(circle at 50% 45%, #162033 0%, #0b1120 75%);
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 18px;
      border-bottom: 1px solid var(--border);
      background: rgba(17, 24, 39, 0.72);
    }
    .topbar-title {
      min-width: 0;
    }
    .topbar-title h2 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .topbar-sub {
      font-size: 12px;
      color: var(--muted);
      margin-top: 2px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .topbar-nav {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }
    .stage-wrap {
      flex: 1;
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      cursor: grab;
      touch-action: none;
      user-select: none;
    }
    .stage-wrap.dragging {
      cursor: grabbing;
    }
    .stage-anchor {
      position: relative;
      width: var(--circle-size);
      height: var(--circle-size);
    }
    .backdrop-img {
      position: absolute;
      max-width: none;
      max-height: none;
      opacity: 0.32;
      pointer-events: none;
      user-select: none;
      -webkit-user-drag: none;
    }
    .circle-frame {
      position: absolute;
      inset: 0;
      width: var(--circle-size);
      height: var(--circle-size);
      border-radius: 50%;
      overflow: hidden;
      background: #ffffff;
      box-shadow: 0 0 0 2.5px rgba(255, 255, 255, 0.94), 0 0 0 9999px rgba(11, 17, 32, 0.56);
      pointer-events: none;
    }
    .circle-guides {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      pointer-events: none;
      opacity: 0;
      transition: opacity 140ms ease;
      background-image:
        linear-gradient(to right, transparent calc(33.33% - 0.5px), rgba(15, 23, 42, 0.25) 33.33%, transparent calc(33.33% + 0.5px)),
        linear-gradient(to right, transparent calc(66.66% - 0.5px), rgba(15, 23, 42, 0.25) 66.66%, transparent calc(66.66% + 0.5px)),
        linear-gradient(to bottom, transparent calc(33.33% - 0.5px), rgba(15, 23, 42, 0.25) 33.33%, transparent calc(33.33% + 0.5px)),
        linear-gradient(to bottom, transparent calc(66.66% - 0.5px), rgba(15, 23, 42, 0.25) 66.66%, transparent calc(66.66% + 0.5px));
    }
    .stage-wrap.dragging .circle-guides,
    .stage-wrap.show-guides .circle-guides {
      opacity: 1;
    }
    .circle-crosshair {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 18px;
      height: 18px;
      transform: translate(-50%, -50%);
      pointer-events: none;
    }
    .circle-crosshair::before,
    .circle-crosshair::after {
      content: "";
      position: absolute;
      background: rgba(15, 23, 42, 0.45);
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.65);
    }
    .circle-crosshair::before {
      left: 8px; top: 0; width: 2px; height: 18px;
    }
    .circle-crosshair::after {
      top: 8px; left: 0; height: 2px; width: 18px;
    }
    .safe-overlay {
      position: absolute;
      border: 1.5px dashed rgba(245, 158, 11, 0.85);
      pointer-events: none;
      display: none;
      z-index: 4;
    }
    .safe-overlay.visible {
      display: block;
    }
    .safe-overlay.editable {
      border-color: #fbbf24;
      background: rgba(245, 158, 11, 0.06);
    }
    .safe-handle {
      position: absolute;
      background: #fbbf24;
      border: 2px solid #0b1120;
      border-radius: 999px;
      pointer-events: auto;
      display: none;
    }
    .safe-overlay.editable .safe-handle {
      display: block;
    }
    .safe-handle[data-edge="n"] { top: -7px; left: 50%; width: 34px; height: 12px; transform: translateX(-50%); cursor: ns-resize; }
    .safe-handle[data-edge="s"] { bottom: -7px; left: 50%; width: 34px; height: 12px; transform: translateX(-50%); cursor: ns-resize; }
    .safe-handle[data-edge="w"] { left: -7px; top: 50%; width: 12px; height: 34px; transform: translateY(-50%); cursor: ew-resize; }
    .safe-handle[data-edge="e"] { right: -7px; top: 50%; width: 12px; height: 34px; transform: translateY(-50%); cursor: ew-resize; }

    .stage-hint {
      position: absolute;
      bottom: 12px;
      left: 50%;
      transform: translateX(-50%);
      background: rgba(15, 23, 42, 0.86);
      border: 1px solid var(--border);
      color: var(--muted);
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      pointer-events: none;
      white-space: nowrap;
    }
    .stage-status-overlay {
      position: absolute;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 600;
      background: rgba(15, 23, 42, 0.9);
      border: 1px solid var(--border);
      display: none;
      z-index: 6;
    }
    .stage-status-overlay.visible { display: block; }
    .stage-status-overlay.ok { color: #86efac; border-color: rgba(34, 197, 94, 0.45); }
    .stage-status-overlay.err { color: #fca5a5; border-color: rgba(239, 68, 68, 0.45); }

    /* Controls Dock */
    .controls-dock {
      border-top: 1px solid var(--border);
      background: var(--panel);
      padding: 12px 18px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .zoom-row {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .zoom-row label {
      font-size: 12px;
      color: var(--muted);
      min-width: 44px;
    }
    .zoom-slider {
      flex: 1;
      accent-color: #38bdf8;
      cursor: pointer;
    }
    .zoom-value {
      font-variant-numeric: tabular-nums;
      font-size: 12px;
      min-width: 52px;
      text-align: right;
      color: var(--text);
    }
    .actions-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .btn-group {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .btn {
      background: var(--panel-elev);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 11px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }
    .btn:hover:not(:disabled) {
      border-color: rgba(148, 163, 184, 0.48);
      background: #26354d;
    }
    .btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .btn.primary {
      background: var(--accent);
      color: #052e16;
      border-color: var(--accent);
    }
    .btn.primary:hover:not(:disabled) {
      background: #4ade80;
    }
    .btn.secondary-accent {
      background: rgba(56, 189, 248, 0.16);
      color: #bae6fd;
      border-color: rgba(56, 189, 248, 0.42);
    }
    .btn.toggle-on {
      background: rgba(245, 158, 11, 0.2);
      color: #fde68a;
      border-color: rgba(245, 158, 11, 0.65);
    }
    .btn-icon {
      padding: 6px 10px;
      min-width: 32px;
      justify-content: center;
    }

    /* Right Preview Panel */
    .preview-panel {
      background: var(--panel);
      border-left: 1px solid var(--border);
      padding: 14px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .panel-section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
      margin: 0 0 8px;
    }
    .preview-hero-wrap {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 14px 10px;
    }
    .preview-circle {
      position: relative;
      border-radius: 50%;
      overflow: hidden;
      background: #ffffff;
      border: 1px solid rgba(148, 163, 184, 0.3);
      flex: 0 0 auto;
    }
    .mock-card {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #f8fafc;
      color: #0f172a;
      border-radius: 12px;
      padding: 10px;
    }
    .mock-card-text {
      min-width: 0;
    }
    .mock-card-title {
      font-weight: 700;
      font-size: 13px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .mock-card-sub {
      font-size: 11px;
      color: #475569;
      margin-top: 2px;
    }
    .mock-ingredient {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #f8fafc;
      color: #0f172a;
      border-radius: 10px;
      padding: 8px 10px;
    }
    .meta-box {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px;
      font-size: 11px;
      color: var(--muted);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .json-pre {
      margin: 0;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 11px;
      color: #e2e8f0;
      white-space: pre-wrap;
      word-break: break-all;
    }
    .note-tip {
      font-size: 11px;
      line-height: 1.45;
      color: var(--muted);
      border-top: 1px solid var(--border);
      padding-top: 10px;
    }
    .kbd {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 4px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      font-size: 10px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    }
  </style>
</head>
<body>
  <div class="app">
    <aside class="sidebar">
      <div class="sidebar-header">
        <div class="brand">
          <h1>Food Crop Studio</h1>
          <span class="badge-dev">Local Dev</span>
        </div>
        <div id="statsBar" class="stats-bar">Loading dataset…</div>
        <div class="progress-track"><div id="progressFill" class="progress-fill"></div></div>
        <input id="searchInput" class="search-input" type="search" placeholder="Search food name, code, filename…" autocomplete="off" />
        <div class="filter-tabs">
          <button class="filter-tab active" data-filter="all" type="button">All</button>
          <button class="filter-tab" data-filter="auto" type="button">Auto</button>
          <button class="filter-tab" data-filter="manual" type="button">Manual</button>
        </div>
      </div>
      <div id="itemList" class="item-list" role="listbox" aria-label="Food images"></div>
    </aside>

    <main class="workspace">
      <header class="topbar">
        <div class="topbar-title">
          <h2 id="dishTitle">Select a dish</h2>
          <div id="dishSubtitle" class="topbar-sub"></div>
        </div>
        <div class="topbar-nav">
          <button id="prevBtn" class="btn" type="button" title="Previous ([)">← Prev</button>
          <button id="nextBtn" class="btn" type="button" title="Next (])">Next →</button>
        </div>
      </header>

      <section id="stageWrap" class="stage-wrap" aria-label="Circular avatar crop frame">
        <div id="statusToast" class="stage-status-overlay"></div>
        <div class="stage-anchor">
          <img id="backdropImg" class="backdrop-img" alt="" />
          <div class="circle-frame">
            <div id="circleMask" class="avatar-mask">
              <img id="circleImg" class="avatar-img" alt="Selected dish preview" />
            </div>
            <div class="circle-guides">
              <div class="circle-crosshair"></div>
            </div>
          </div>
          <div id="safeOverlay" class="safe-overlay">
            <div class="safe-handle" data-edge="n" title="Trim top mask edge"></div>
            <div class="safe-handle" data-edge="s" title="Trim bottom mask edge"></div>
            <div class="safe-handle" data-edge="w" title="Trim left mask edge"></div>
            <div class="safe-handle" data-edge="e" title="Trim right mask edge"></div>
          </div>
        </div>
        <div class="stage-hint">
          Drag image to position · Scroll to zoom · <span class="kbd">Arrows</span> nudge · <span class="kbd">Enter</span> Save &amp; Next · <span class="kbd">M</span> Mask
        </div>
      </section>

      <footer class="controls-dock">
        <div class="zoom-row">
          <label for="zoomSlider">Zoom</label>
          <button id="zoomOutBtn" class="btn btn-icon" type="button" title="Zoom out (-)">−</button>
          <input id="zoomSlider" class="zoom-slider" type="range" min="0" max="1000" step="1" value="500" />
          <button id="zoomInBtn" class="btn btn-icon" type="button" title="Zoom in (+)">+</button>
          <span id="zoomReadout" class="zoom-value">1.00×</span>
        </div>
        <div class="actions-row">
          <div class="btn-group">
            <button id="maskToggleBtn" class="btn" type="button" title="Toggle draggable whiteout mask handles to hide 3kcal badges or text (M)">Trim Badge/Text Mask</button>
            <button id="clearMaskBtn" class="btn" type="button" title="Reset safe mask to full image (0)">Full Image</button>
            <button id="autoDetectBtn" class="btn secondary-accent" type="button" title="Re-run automatic dish detection">Auto Detect</button>
            <button id="revertBtn" class="btn" type="button" title="Discard unsaved edits on this dish">Revert</button>
          </div>
          <div class="btn-group">
            <button id="saveBtn" class="btn" type="button" title="Save crop (Cmd/Ctrl+S)">Save</button>
            <button id="saveNextBtn" class="btn primary" type="button" title="Save and go to next dish (Enter)">Save &amp; Next</button>
          </div>
        </div>
      </footer>
    </main>

    <aside class="preview-panel">
      <div>
        <h3 class="panel-section-title">Mobile App Previews</h3>
        <div class="preview-hero-wrap">
          <div class="preview-circle" style="width: 190px; height: 190px;">
            <div id="previewHeroMask" class="avatar-mask">
              <img id="previewHeroImg" class="avatar-img" alt="" />
            </div>
          </div>
          <span style="font-size: 11px; color: var(--muted);">Recipe Hero · 190 × 190</span>
        </div>
      </div>

      <div>
        <div class="mock-card">
          <div class="preview-circle" style="width: 58px; height: 58px;">
            <div id="previewCardMask" class="avatar-mask">
              <img id="previewCardImg" class="avatar-img" alt="" />
            </div>
          </div>
          <div class="mock-card-text">
            <div id="previewCardTitle" class="mock-card-title">Bữa trưa</div>
            <div class="mock-card-sub">MealCard · 58 × 58</div>
          </div>
        </div>
      </div>

      <div>
        <div class="mock-ingredient">
          <div class="preview-circle" style="width: 36px; height: 36px;">
            <div id="previewIngMask" class="avatar-mask">
              <img id="previewIngImg" class="avatar-img" alt="" />
            </div>
          </div>
          <div class="mock-card-text">
            <div id="previewIngTitle" class="mock-card-title">Nguyên liệu</div>
            <div class="mock-card-sub">Ingredient Row · 36 × 36</div>
          </div>
        </div>
      </div>

      <div class="meta-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <strong style="color:var(--text);">Crop JSON</strong>
          <button id="copyJsonBtn" class="btn" style="padding:3px 8px;font-size:11px;" type="button">Copy JSON</button>
        </div>
        <div id="linkedFoodsMeta"></div>
        <pre id="cropJsonPre" class="json-pre">{}</pre>
      </div>

      <div class="note-tip">
        Saves directly to <code>database/data/Nutrition/food_image_crops.json</code> with <code>"manual": true</code> so <code>compute-food-image-crops.py --force</code> preserves your edits. Restart <code>npm run api</code> (or run <code>npm run api:dev</code>) to see updated crops in the mobile app.
      </div>
    </aside>
  </div>

  <script src="/shared/food-image-crop.js"></script>
  <script>
    (function () {
      const Crop = window.FoodImageCrop;
      const VIEWPORT_SIZE = 320;
      const MIN_DIAM = Crop.MIN_CROP_DIAMETER_W;
      const MAX_DIAM = Crop.MAX_CROP_DIAMETER_W;

      const state = {
        items: [],
        itemsByPath: new Map(),
        filteredPaths: [],
        selectedPath: null,
        filter: 'all',
        search: '',
        stats: { totalImages: 0, manualCount: 0, autoCount: 0, missingCount: 0 },
        draftsByPath: new Map(),
        maskMode: false,
        saving: false,
        toastTimer: null,
      };

      const el = {
        statsBar: document.getElementById('statsBar'),
        progressFill: document.getElementById('progressFill'),
        searchInput: document.getElementById('searchInput'),
        filterTabs: Array.from(document.querySelectorAll('.filter-tab')),
        itemList: document.getElementById('itemList'),
        dishTitle: document.getElementById('dishTitle'),
        dishSubtitle: document.getElementById('dishSubtitle'),
        prevBtn: document.getElementById('prevBtn'),
        nextBtn: document.getElementById('nextBtn'),
        stageWrap: document.getElementById('stageWrap'),
        statusToast: document.getElementById('statusToast'),
        backdropImg: document.getElementById('backdropImg'),
        circleMask: document.getElementById('circleMask'),
        circleImg: document.getElementById('circleImg'),
        safeOverlay: document.getElementById('safeOverlay'),
        zoomSlider: document.getElementById('zoomSlider'),
        zoomOutBtn: document.getElementById('zoomOutBtn'),
        zoomInBtn: document.getElementById('zoomInBtn'),
        zoomReadout: document.getElementById('zoomReadout'),
        maskToggleBtn: document.getElementById('maskToggleBtn'),
        clearMaskBtn: document.getElementById('clearMaskBtn'),
        autoDetectBtn: document.getElementById('autoDetectBtn'),
        revertBtn: document.getElementById('revertBtn'),
        saveBtn: document.getElementById('saveBtn'),
        saveNextBtn: document.getElementById('saveNextBtn'),
        previewHeroMask: document.getElementById('previewHeroMask'),
        previewHeroImg: document.getElementById('previewHeroImg'),
        previewCardMask: document.getElementById('previewCardMask'),
        previewCardImg: document.getElementById('previewCardImg'),
        previewCardTitle: document.getElementById('previewCardTitle'),
        previewIngMask: document.getElementById('previewIngMask'),
        previewIngImg: document.getElementById('previewIngImg'),
        previewIngTitle: document.getElementById('previewIngTitle'),
        linkedFoodsMeta: document.getElementById('linkedFoodsMeta'),
        cropJsonPre: document.getElementById('cropJsonPre'),
        copyJsonBtn: document.getElementById('copyJsonBtn'),
      };

      function normalizeSearchText(value) {
        return String(value || '')
          .normalize('NFD')
          .replace(/[\\u0300-\\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/Đ/g, 'D')
          .toLowerCase()
          .trim();
      }

      function showToast(message, kind = 'ok') {
        if (state.toastTimer) clearTimeout(state.toastTimer);
        el.statusToast.textContent = message;
        el.statusToast.className = 'stage-status-overlay visible ' + kind;
        state.toastTimer = setTimeout(() => {
          el.statusToast.className = 'stage-status-overlay';
        }, 2200);
      }

      function diameterToSlider(diameterW) {
        const clamped = Math.max(MIN_DIAM, Math.min(MAX_DIAM, diameterW));
        const ratio = Math.log(clamped / MAX_DIAM) / Math.log(MIN_DIAM / MAX_DIAM);
        return Math.round(Math.max(0, Math.min(1, ratio)) * 1000);
      }

      function sliderToDiameter(sliderVal) {
        const t = Math.max(0, Math.min(1000, Number(sliderVal) || 0)) / 1000;
        return MAX_DIAM * Math.pow(MIN_DIAM / MAX_DIAM, t);
      }

      function isFullSafeBox(safe) {
        return Array.isArray(safe)
          && Math.abs(safe[0]) < 0.001
          && Math.abs(safe[1]) < 0.001
          && Math.abs(safe[2] - 1) < 0.001
          && Math.abs(safe[3] - 1) < 0.001;
      }

      function cropsEqual(a, b) {
        if (!a || !b) return false;
        return a.width === b.width
          && a.height === b.height
          && a.cx === b.cx
          && a.cy === b.cy
          && a.diameterW === b.diameterW
          && a.safe[0] === b.safe[0]
          && a.safe[1] === b.safe[1]
          && a.safe[2] === b.safe[2]
          && a.safe[3] === b.safe[3];
      }

      function getActiveItem() {
        return state.selectedPath ? state.itemsByPath.get(state.selectedPath) || null : null;
      }

      function getCurrentDraft(item) {
        if (!item) return null;
        if (state.draftsByPath.has(item.imagePath)) {
          return state.draftsByPath.get(item.imagePath);
        }
        return item.crop || Crop.computeHeuristicFoodCrop();
      }

      function setDraft(item, nextCrop) {
        if (!item || !nextCrop) return;
        const normalized = Crop.buildAdjustedImageCrop(nextCrop, nextCrop);
        if (item.crop && cropsEqual(normalized, item.crop)) {
          state.draftsByPath.delete(item.imagePath);
        } else {
          state.draftsByPath.set(item.imagePath, normalized);
        }
        renderActiveCrop();
        updateSidebarRow(item.imagePath);
      }

      function applyAvatarLayout(maskEl, imgEl, size, crop) {
        const layout = Crop.computeCircleAvatarLayout(size, crop);
        maskEl.style.left = layout.maskLeft + 'px';
        maskEl.style.top = layout.maskTop + 'px';
        maskEl.style.width = layout.maskWidth + 'px';
        maskEl.style.height = layout.maskHeight + 'px';
        imgEl.style.left = layout.imageLeft + 'px';
        imgEl.style.top = layout.imageTop + 'px';
        imgEl.style.width = layout.imageWidth + 'px';
        imgEl.style.height = layout.imageHeight + 'px';
        return layout;
      }

      function renderStats() {
        const { totalImages, manualCount, autoCount } = state.stats;
        const pct = totalImages ? Math.round((manualCount / totalImages) * 100) : 0;
        el.statsBar.textContent = totalImages + ' images · ' + manualCount + ' manual · ' + autoCount + ' auto (' + pct + '%)';
        el.progressFill.style.width = pct + '%';
        for (const tab of el.filterTabs) {
          const kind = tab.dataset.filter;
          if (kind === 'all') tab.textContent = 'All (' + totalImages + ')';
          if (kind === 'auto') tab.textContent = 'Auto (' + (totalImages - manualCount) + ')';
          if (kind === 'manual') tab.textContent = 'Manual (' + manualCount + ')';
          tab.classList.toggle('active', kind === state.filter);
        }
      }

      function rebuildFilteredList() {
        const query = normalizeSearchText(state.search);
        state.filteredPaths = [];
        for (const item of state.items) {
          if (state.filter === 'manual' && !item.manual) continue;
          if (state.filter === 'auto' && item.manual) continue;
          if (query && !item._searchIndex.includes(query)) continue;
          state.filteredPaths.push(item.imagePath);
        }
        renderSidebarList();
        if (state.filteredPaths.length && !state.filteredPaths.includes(state.selectedPath)) {
          selectItem(state.filteredPaths[0]);
        }
      }

      function createSidebarRow(item) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'item-row' + (item.imagePath === state.selectedPath ? ' active' : '');
        btn.dataset.path = item.imagePath;
        btn.setAttribute('role', 'option');

        const avatar = document.createElement('div');
        avatar.className = 'mini-avatar';
        const mask = document.createElement('div');
        mask.className = 'avatar-mask';
        const img = document.createElement('img');
        img.className = 'avatar-img';
        img.loading = 'lazy';
        img.alt = '';
        img.src = item.proxyUrl;
        mask.appendChild(img);
        avatar.appendChild(mask);

        const crop = getCurrentDraft(item);
        applyAvatarLayout(mask, img, 40, crop);

        const meta = document.createElement('div');
        meta.className = 'item-meta';
        const primary = item.foods[0] || {};
        const nameEl = document.createElement('div');
        nameEl.className = 'item-name';
        nameEl.textContent = primary.nameVi || item.imagePath.split('/').pop();

        const subEl = document.createElement('div');
        subEl.className = 'item-sub';
        const codeSpan = document.createElement('span');
        codeSpan.textContent = item.foods.map(f => f.code).filter(Boolean).join(', ') || item.imagePath.split('/').pop();
        subEl.appendChild(codeSpan);
        if (item.manual) {
          const pill = document.createElement('span');
          pill.className = 'pill-manual';
          pill.textContent = 'Manual';
          subEl.appendChild(pill);
        }
        if (state.draftsByPath.has(item.imagePath)) {
          const dirty = document.createElement('span');
          dirty.className = 'pill-dirty';
          dirty.title = 'Unsaved edits';
          subEl.appendChild(dirty);
        }

        meta.appendChild(nameEl);
        meta.appendChild(subEl);
        btn.appendChild(avatar);
        btn.appendChild(meta);
        btn.addEventListener('click', () => selectItem(item.imagePath));
        return btn;
      }

      function renderSidebarList() {
        const frag = document.createDocumentFragment();
        for (const imagePath of state.filteredPaths) {
          const item = state.itemsByPath.get(imagePath);
          if (item) frag.appendChild(createSidebarRow(item));
        }
        el.itemList.replaceChildren(frag);
      }

      function updateSidebarRow(imagePath) {
        const existing = el.itemList.querySelector('[data-path="' + CSS.escape(imagePath) + '"]');
        const item = state.itemsByPath.get(imagePath);
        if (!existing || !item) return;
        const fresh = createSidebarRow(item);
        existing.replaceWith(fresh);
      }

      function selectItem(imagePath) {
        const item = state.itemsByPath.get(imagePath);
        if (!item) return;
        const prevPath = state.selectedPath;
        state.selectedPath = imagePath;

        if (prevPath) {
          const prevEl = el.itemList.querySelector('[data-path="' + CSS.escape(prevPath) + '"]');
          if (prevEl) prevEl.classList.remove('active');
        }
        const curEl = el.itemList.querySelector('[data-path="' + CSS.escape(imagePath) + '"]');
        if (curEl) {
          curEl.classList.add('active');
          curEl.scrollIntoView({ block: 'nearest' });
        }

        const primary = item.foods[0] || {};
        const names = item.foods.map(f => f.nameVi).filter(Boolean);
        el.dishTitle.textContent = names.join(' · ') || imagePath.split('/').pop();
        el.dishSubtitle.textContent = item.foods.map(f => [f.code, f.nameEn].filter(Boolean).join(' — ')).join(' | ') + ' · ' + imagePath.split('/').pop();
        el.previewCardTitle.textContent = primary.nameVi || 'Món ăn';
        el.previewIngTitle.textContent = primary.nameVi || 'Nguyên liệu';
        el.linkedFoodsMeta.textContent = 'Linked rows: ' + item.foods.map(f => f.code + ' (' + f.nameVi + ')').join(', ');

        const src = item.proxyUrl;
        el.backdropImg.src = src;
        el.circleImg.src = src;
        el.previewHeroImg.src = src;
        el.previewCardImg.src = src;
        el.previewIngImg.src = src;

        renderActiveCrop();
      }

      function renderActiveCrop() {
        const item = getActiveItem();
        if (!item) return;
        const crop = getCurrentDraft(item);
        const layout = applyAvatarLayout(el.circleMask, el.circleImg, VIEWPORT_SIZE, crop);

        const fullLeft = layout.maskLeft + layout.imageLeft;
        const fullTop = layout.maskTop + layout.imageTop;
        el.backdropImg.style.left = fullLeft + 'px';
        el.backdropImg.style.top = fullTop + 'px';
        el.backdropImg.style.width = layout.imageWidth + 'px';
        el.backdropImg.style.height = layout.imageHeight + 'px';

        const showSafe = state.maskMode || !isFullSafeBox(crop.safe);
        el.safeOverlay.classList.toggle('visible', showSafe);
        el.safeOverlay.classList.toggle('editable', state.maskMode);
        el.safeOverlay.style.left = layout.maskLeft + 'px';
        el.safeOverlay.style.top = layout.maskTop + 'px';
        el.safeOverlay.style.width = layout.maskWidth + 'px';
        el.safeOverlay.style.height = layout.maskHeight + 'px';
        el.maskToggleBtn.classList.toggle('toggle-on', state.maskMode);

        applyAvatarLayout(el.previewHeroMask, el.previewHeroImg, 190, crop);
        applyAvatarLayout(el.previewCardMask, el.previewCardImg, 58, crop);
        applyAvatarLayout(el.previewIngMask, el.previewIngImg, 36, crop);

        el.zoomSlider.value = String(diameterToSlider(crop.diameterW));
        el.zoomReadout.textContent = (1 / crop.diameterW).toFixed(2) + '×';

        const dirty = state.draftsByPath.has(item.imagePath);
        el.revertBtn.disabled = !dirty;
        const previewJson = {
          width: crop.width,
          height: crop.height,
          cx: crop.cx,
          cy: crop.cy,
          diameterW: crop.diameterW,
          safe: [...crop.safe],
          manual: dirty ? true : item.manual,
        };
        el.cropJsonPre.textContent = JSON.stringify(previewJson, null, 2);

        const idx = state.filteredPaths.indexOf(item.imagePath);
        el.prevBtn.disabled = idx <= 0;
        el.nextBtn.disabled = idx < 0 || idx >= state.filteredPaths.length - 1;
      }

      el.circleImg.addEventListener('load', () => {
        const item = getActiveItem();
        if (!item) return;
        const nw = el.circleImg.naturalWidth;
        const nh = el.circleImg.naturalHeight;
        if (!nw || !nh) return;
        const current = getCurrentDraft(item);
        if (!item.crop && (current.width !== nw || current.height !== nh)) {
          setDraft(item, Crop.computeHeuristicFoodCrop(nw, nh));
        }
      });

      function stepSelection(offset) {
        if (!state.filteredPaths.length) return;
        const idx = state.filteredPaths.indexOf(state.selectedPath);
        const nextIdx = Math.max(0, Math.min(state.filteredPaths.length - 1, (idx < 0 ? 0 : idx) + offset));
        selectItem(state.filteredPaths[nextIdx]);
      }

      async function saveCurrent(advance = false) {
        const item = getActiveItem();
        if (!item || state.saving) return;
        const crop = getCurrentDraft(item);
        state.saving = true;
        el.saveBtn.disabled = true;
        el.saveNextBtn.disabled = true;
        try {
          const response = await fetch('/api/crops', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ imagePath: item.imagePath, crop, manual: true }),
          });
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.error || 'Failed to save crop.');
          }
          item.crop = payload.crop;
          item.manual = payload.manual === true;
          state.draftsByPath.delete(item.imagePath);
          if (payload.stats) state.stats = payload.stats;
          renderStats();
          updateSidebarRow(item.imagePath);
          renderActiveCrop();
          showToast('Saved manual crop to food_image_crops.json', 'ok');
          if (advance) {
            stepSelection(1);
          }
        } catch (err) {
          showToast(err.message || 'Save failed', 'err');
        } finally {
          state.saving = false;
          el.saveBtn.disabled = false;
          el.saveNextBtn.disabled = false;
        }
      }

      async function runAutoDetect() {
        const item = getActiveItem();
        if (!item || state.saving) return;
        const current = getCurrentDraft(item);
        el.autoDetectBtn.disabled = true;
        showToast('Running automatic dish detector…', 'ok');
        try {
          const response = await fetch('/api/crops/auto', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              imagePath: item.imagePath,
              width: el.circleImg.naturalWidth || current.width,
              height: el.circleImg.naturalHeight || current.height,
              save: false,
            }),
          });
          const payload = await response.json();
          if (!response.ok) {
            throw new Error(payload.error || 'Auto detect failed.');
          }
          setDraft(item, payload.crop);
          showToast('Auto crop ready (' + payload.source + ') — click Save to persist', 'ok');
        } catch (err) {
          showToast(err.message || 'Auto detect failed', 'err');
        } finally {
          el.autoDetectBtn.disabled = false;
        }
      }

      // Pointer drag for panning OR safe mask edge resizing
      let pointerAction = null;
      el.stageWrap.addEventListener('pointerdown', event => {
        const item = getActiveItem();
        if (!item || event.button !== 0) return;
        const edge = event.target?.dataset?.edge || null;
        const startCrop = getCurrentDraft(item);
        const startLayout = Crop.computeCircleAvatarLayout(VIEWPORT_SIZE, startCrop);
        pointerAction = {
          kind: edge ? 'mask-edge' : 'pan',
          edge,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startCrop,
          startLayout,
        };
        el.stageWrap.setPointerCapture(event.pointerId);
        el.stageWrap.classList.add('dragging');
      });

      el.stageWrap.addEventListener('pointermove', event => {
        if (!pointerAction || event.pointerId !== pointerAction.pointerId) return;
        const item = getActiveItem();
        if (!item) return;
        const dx = event.clientX - pointerAction.startX;
        const dy = event.clientY - pointerAction.startY;
        if (pointerAction.kind === 'pan') {
          const next = Crop.panImageCropByPixels(pointerAction.startCrop, {
            deltaX: dx,
            deltaY: dy,
            viewportSize: VIEWPORT_SIZE,
            autoUnlockSafe: !state.maskMode,
          });
          setDraft(item, next);
        } else if (pointerAction.kind === 'mask-edge') {
          const [sx, sy, sw, sh] = pointerAction.startCrop.safe;
          let x0 = sx;
          let y0 = sy;
          let x1 = sx + sw;
          let y1 = sy + sh;
          const ndx = dx / pointerAction.startLayout.imageWidth;
          const ndy = dy / pointerAction.startLayout.imageHeight;
          if (pointerAction.edge === 'w') x0 = Math.max(0, Math.min(x1 - 0.02, x0 + ndx));
          if (pointerAction.edge === 'e') x1 = Math.min(1, Math.max(x0 + 0.02, x1 + ndx));
          if (pointerAction.edge === 'n') y0 = Math.max(0, Math.min(y1 - 0.02, y0 + ndy));
          if (pointerAction.edge === 's') y1 = Math.min(1, Math.max(y0 + 0.02, y1 + ndy));
          const next = Crop.buildAdjustedImageCrop(pointerAction.startCrop, {
            safe: [x0, y0, x1 - x0, y1 - y0],
          });
          setDraft(item, next);
        }
      });

      function endPointerAction(event) {
        if (!pointerAction || event.pointerId !== pointerAction.pointerId) return;
        pointerAction = null;
        el.stageWrap.classList.remove('dragging');
      }
      el.stageWrap.addEventListener('pointerup', endPointerAction);
      el.stageWrap.addEventListener('pointercancel', endPointerAction);

      // Wheel zoom anchored at cursor offset from circle center
      el.stageWrap.addEventListener('wheel', event => {
        const item = getActiveItem();
        if (!item) return;
        event.preventDefault();
        const rect = el.stageWrap.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;
        const focalOffsetX = Math.max(-VIEWPORT_SIZE / 2, Math.min(VIEWPORT_SIZE / 2, event.clientX - centerX));
        const focalOffsetY = Math.max(-VIEWPORT_SIZE / 2, Math.min(VIEWPORT_SIZE / 2, event.clientY - centerY));
        const step = Math.exp(-event.deltaY * 0.0018);
        const next = Crop.zoomImageCrop(getCurrentDraft(item), step, {
          focalOffsetX,
          focalOffsetY,
          viewportSize: VIEWPORT_SIZE,
        });
        setDraft(item, next);
      }, { passive: false });

      el.zoomSlider.addEventListener('input', () => {
        const item = getActiveItem();
        if (!item) return;
        const current = getCurrentDraft(item);
        const nextDiameterW = sliderToDiameter(el.zoomSlider.value);
        setDraft(item, Crop.buildAdjustedImageCrop(current, { diameterW: nextDiameterW }));
      });

      el.zoomInBtn.addEventListener('click', () => {
        const item = getActiveItem();
        if (!item) return;
        setDraft(item, Crop.zoomImageCrop(getCurrentDraft(item), 1.1, { viewportSize: VIEWPORT_SIZE }));
      });
      el.zoomOutBtn.addEventListener('click', () => {
        const item = getActiveItem();
        if (!item) return;
        setDraft(item, Crop.zoomImageCrop(getCurrentDraft(item), 1 / 1.1, { viewportSize: VIEWPORT_SIZE }));
      });

      el.maskToggleBtn.addEventListener('click', () => {
        state.maskMode = !state.maskMode;
        renderActiveCrop();
      });

      el.clearMaskBtn.addEventListener('click', () => {
        const item = getActiveItem();
        if (!item) return;
        setDraft(item, Crop.buildAdjustedImageCrop(getCurrentDraft(item), { safe: [0, 0, 1, 1] }));
      });

      el.revertBtn.addEventListener('click', () => {
        const item = getActiveItem();
        if (!item) return;
        state.draftsByPath.delete(item.imagePath);
        updateSidebarRow(item.imagePath);
        renderActiveCrop();
        showToast('Reverted unsaved edits', 'ok');
      });

      el.autoDetectBtn.addEventListener('click', runAutoDetect);
      el.saveBtn.addEventListener('click', () => saveCurrent(false));
      el.saveNextBtn.addEventListener('click', () => saveCurrent(true));
      el.prevBtn.addEventListener('click', () => stepSelection(-1));
      el.nextBtn.addEventListener('click', () => stepSelection(1));

      el.copyJsonBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(el.cropJsonPre.textContent || '{}');
          showToast('Copied crop JSON', 'ok');
        } catch {
          showToast('Clipboard blocked by browser', 'err');
        }
      });

      el.searchInput.addEventListener('input', () => {
        state.search = el.searchInput.value;
        rebuildFilteredList();
      });

      for (const tab of el.filterTabs) {
        tab.addEventListener('click', () => {
          state.filter = tab.dataset.filter;
          renderStats();
          rebuildFilteredList();
        });
      }

      window.addEventListener('keydown', event => {
        const tag = event.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const item = getActiveItem();
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
          event.preventDefault();
          saveCurrent(false);
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          saveCurrent(true);
          return;
        }
        if (event.key === '[') { event.preventDefault(); stepSelection(-1); return; }
        if (event.key === ']') { event.preventDefault(); stepSelection(1); return; }
        if (!item) return;
        if (event.key.toLowerCase() === 'm') {
          event.preventDefault();
          state.maskMode = !state.maskMode;
          renderActiveCrop();
          return;
        }
        if (event.key === '0') {
          event.preventDefault();
          setDraft(item, Crop.buildAdjustedImageCrop(getCurrentDraft(item), { safe: [0, 0, 1, 1] }));
          return;
        }
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          setDraft(item, Crop.zoomImageCrop(getCurrentDraft(item), 1.08, { viewportSize: VIEWPORT_SIZE }));
          return;
        }
        if (event.key === '-') {
          event.preventDefault();
          setDraft(item, Crop.zoomImageCrop(getCurrentDraft(item), 1 / 1.08, { viewportSize: VIEWPORT_SIZE }));
          return;
        }
        const nudge = event.shiftKey ? 10 : 1;
        if (event.key === 'ArrowLeft') { event.preventDefault(); setDraft(item, Crop.panImageCropByPixels(getCurrentDraft(item), { deltaX: -nudge, deltaY: 0, viewportSize: VIEWPORT_SIZE, autoUnlockSafe: !state.maskMode })); }
        if (event.key === 'ArrowRight') { event.preventDefault(); setDraft(item, Crop.panImageCropByPixels(getCurrentDraft(item), { deltaX: nudge, deltaY: 0, viewportSize: VIEWPORT_SIZE, autoUnlockSafe: !state.maskMode })); }
        if (event.key === 'ArrowUp') { event.preventDefault(); setDraft(item, Crop.panImageCropByPixels(getCurrentDraft(item), { deltaX: 0, deltaY: -nudge, viewportSize: VIEWPORT_SIZE, autoUnlockSafe: !state.maskMode })); }
        if (event.key === 'ArrowDown') { event.preventDefault(); setDraft(item, Crop.panImageCropByPixels(getCurrentDraft(item), { deltaX: 0, deltaY: nudge, viewportSize: VIEWPORT_SIZE, autoUnlockSafe: !state.maskMode })); }
      });

      async function bootstrap() {
        try {
          const response = await fetch('/api/items');
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || 'Failed to load items.');
          state.stats = data.stats;
          state.items = data.items.map(item => ({
            ...item,
            _searchIndex: normalizeSearchText([
              item.imagePath,
              ...item.foods.flatMap(f => [f.code, f.nameVi, f.nameEn]),
            ].join(' ')),
          }));
          state.itemsByPath = new Map(state.items.map(item => [item.imagePath, item]));
          renderStats();
          rebuildFilteredList();
          if (state.filteredPaths.length) {
            selectItem(state.filteredPaths[0]);
          }
        } catch (err) {
          el.statsBar.textContent = 'Error: ' + (err.message || 'Could not load dataset');
        }
      }

      bootstrap();
    })();
  </script>
</body>
</html>
`;
}

function createFoodCropStudioServer({
  nutritionPath = DEFAULT_NUTRITION_PATH,
  cropsPath = DEFAULT_CROPS_PATH,
  host = DEFAULT_HOST,
  allowRemote = false,
  imageFetcher = defaultImageFetcher,
  autoCropRunner = defaultAutoCropRunner,
} = {}) {
  if (!allowRemote && !LOOPBACK_HOSTS.has(host)) {
    throw new Error(`Refusing to bind Food Crop Studio to non-loopback host "${host}" without allowRemote.`);
  }

  const dataset = loadStudioDataset({ nutritionPath, cropsPath });
  const sharedModuleSource = buildBrowserSharedModuleSource();
  const studioHtml = renderStudioHtml();
  const imageCache = new Map();
  let writeChain = Promise.resolve();

  function getCachedImage(imagePath) {
    if (!imageCache.has(imagePath)) return null;
    const hit = imageCache.get(imagePath);
    imageCache.delete(imagePath);
    imageCache.set(imagePath, hit);
    return hit;
  }

  function setCachedImage(imagePath, value) {
    if (imageCache.has(imagePath)) imageCache.delete(imagePath);
    imageCache.set(imagePath, value);
    while (imageCache.size > MAX_IMAGE_CACHE_ENTRIES) {
      const oldestKey = imageCache.keys().next().value;
      imageCache.delete(oldestKey);
    }
  }

  async function fetchAllowlistedImage(imagePath) {
    const item = dataset.itemsByPath.get(imagePath);
    if (!item) {
      const err = new Error('Unknown NIN image path.');
      err.statusCode = 404;
      err.code = 'UNKNOWN_IMAGE_PATH';
      throw err;
    }
    const cached = getCachedImage(imagePath);
    if (cached) return cached;
    const fetched = await imageFetcher(item.remoteUrl, imagePath);
    if (!fetched || !Buffer.isBuffer(fetched.buffer)) {
      const err = new Error('Image fetcher returned invalid image buffer.');
      err.statusCode = 502;
      err.code = 'INVALID_UPSTREAM_IMAGE';
      throw err;
    }
    const entry = {
      buffer: fetched.buffer,
      contentType: fetched.contentType || guessImageContentType(imagePath),
    };
    setCachedImage(imagePath, entry);
    return entry;
  }

  function persistCropAtomic(imagePath, normalizedCrop, manual) {
    const run = writeChain.then(() => {
      const currentSnapshot = sha256Normalized(fs.readFileSync(dataset.nutritionPath));
      if (currentSnapshot !== dataset.nutritionSnapshot) {
        const err = new Error('vdd_mon_an.json changed on disk. Restart Food Crop Studio before saving.');
        err.statusCode = 409;
        err.code = 'SNAPSHOT_CHANGED';
        throw err;
      }

      const nextEntry = { crop: normalizedCrop, manual: Boolean(manual) };
      dataset.persistedCrops.set(imagePath, nextEntry);
      const item = dataset.itemsByPath.get(imagePath);
      if (item) {
        item.crop = normalizedCrop;
        item.manual = Boolean(manual);
      }

      const orderedCrops = {};
      for (const key of [...dataset.persistedCrops.keys()].sort()) {
        orderedCrops[key] = serializePersistedCropEntry(dataset.persistedCrops.get(key));
      }
      const document = {
        schemaVersion: 1,
        nutritionSnapshot: dataset.nutritionSnapshot,
        crops: orderedCrops,
      };
      const serialized = `${JSON.stringify(document, null, 2)}\n`;
      const dir = path.dirname(dataset.cropsPath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = path.join(dir, `${path.basename(dataset.cropsPath)}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`);
      try {
        fs.writeFileSync(tmpPath, serialized, 'utf8');
        fs.renameSync(tmpPath, dataset.cropsPath);
      } catch (error) {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // Ignore cleanup errors.
        }
        throw error;
      }
      return nextEntry;
    });
    writeChain = run.catch(() => {});
    return run;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || `${host}:${DEFAULT_PORT}`}`);

      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(studioHtml);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/shared/food-image-crop.js') {
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(sharedModuleSource);
        return;
      }

      if (req.method === 'GET' && url.pathname === '/api/items') {
        return sendJson(res, 200, {
          nutritionSnapshot: dataset.nutritionSnapshot,
          stats: computeStats(dataset.itemsByPath),
          items: [...dataset.itemsByPath.values()],
        });
      }

      if (req.method === 'GET' && url.pathname === '/api/image') {
        const rawPath = url.searchParams.get('path') || '';
        const imagePath = safeNinImagePath(rawPath);
        if (!imagePath || !dataset.itemsByPath.has(imagePath)) {
          return sendJson(res, 404, { error: 'Unknown NIN image path.', code: 'UNKNOWN_IMAGE_PATH' });
        }
        const image = await fetchAllowlistedImage(imagePath);
        res.writeHead(200, {
          'Content-Type': image.contentType,
          'Content-Length': image.buffer.length,
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(image.buffer);
        return;
      }

      if ((req.method === 'PUT' || req.method === 'POST') && !isAllowedOrigin(req, allowRemote)) {
        return sendJson(res, 403, { error: 'Forbidden cross-origin request.', code: 'FORBIDDEN_ORIGIN' });
      }

      if (req.method === 'PUT' && url.pathname === '/api/crops') {
        const body = await readJsonBody(req);
        const imagePath = safeNinImagePath(body?.imagePath);
        if (!imagePath || !dataset.itemsByPath.has(imagePath)) {
          return sendJson(res, 404, { error: 'Unknown NIN image path.', code: 'UNKNOWN_IMAGE_PATH' });
        }
        if (!isValidImageCrop(body?.crop)) {
          return sendJson(res, 400, { error: 'Invalid crop payload.', code: 'INVALID_CROP' });
        }
        const normalizedCrop = buildAdjustedImageCrop(body.crop, body.crop);
        const manual = body.manual !== false;
        await persistCropAtomic(imagePath, normalizedCrop, manual);
        return sendJson(res, 200, {
          ok: true,
          imagePath,
          crop: normalizedCrop,
          manual,
          stats: computeStats(dataset.itemsByPath),
        });
      }

      if (req.method === 'POST' && url.pathname === '/api/crops/auto') {
        const body = await readJsonBody(req);
        const imagePath = safeNinImagePath(body?.imagePath);
        const item = imagePath ? dataset.itemsByPath.get(imagePath) : null;
        if (!item) {
          return sendJson(res, 404, { error: 'Unknown NIN image path.', code: 'UNKNOWN_IMAGE_PATH' });
        }
        const width = typeof body?.width === 'number' && Number.isFinite(body.width) && body.width > 0
          ? body.width
          : item.crop?.width;
        const height = typeof body?.height === 'number' && Number.isFinite(body.height) && body.height > 0
          ? body.height
          : item.crop?.height;
        const detected = await autoCropRunner({
          imagePath,
          item,
          width,
          height,
          fetchImage: fetchAllowlistedImage,
        });
        if (!isValidImageCrop(detected?.crop)) {
          return sendJson(res, 500, { error: 'Auto crop detector returned an invalid crop.', code: 'AUTO_CROP_FAILED' });
        }
        const normalizedCrop = buildAdjustedImageCrop(detected.crop, detected.crop);
        const save = body?.save === true;
        if (save) {
          await persistCropAtomic(imagePath, normalizedCrop, false);
        }
        return sendJson(res, 200, {
          ok: true,
          imagePath,
          crop: normalizedCrop,
          manual: false,
          source: detected.source || 'detector',
          saved: save,
          stats: computeStats(dataset.itemsByPath),
        });
      }

      return sendJson(res, 404, { error: 'Not found.', code: 'NOT_FOUND' });
    } catch (error) {
      const status = Number.isInteger(error?.statusCode) ? error.statusCode : 500;
      return sendJson(res, status, {
        error: error?.message || 'Internal server error.',
        code: error?.code || 'INTERNAL_ERROR',
      });
    }
  });

  return { server, dataset };
}

function parseCliArgs(argv) {
  const options = {
    host: DEFAULT_HOST,
    port: DEFAULT_PORT,
    nutritionPath: DEFAULT_NUTRITION_PATH,
    cropsPath: DEFAULT_CROPS_PATH,
    openBrowser: true,
    allowRemote: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port' && argv[i + 1] !== undefined) {
      const port = Number(argv[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) {
        throw new Error(`Invalid --port value: ${argv[i]}`);
      }
      options.port = port;
    } else if (arg === '--host' && argv[i + 1] !== undefined) {
      options.host = argv[++i];
    } else if (arg === '--nutrition' && argv[i + 1] !== undefined) {
      options.nutritionPath = path.resolve(argv[++i]);
    } else if (arg === '--crops' && argv[i + 1] !== undefined) {
      options.cropsPath = path.resolve(argv[++i]);
    } else if (arg === '--no-open') {
      options.openBrowser = false;
    } else if (arg === '--allow-remote') {
      options.allowRemote = true;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function tryOpenBrowser(url) {
  try {
    let command = null;
    let args = [];
    if (process.platform === 'darwin') {
      command = 'open';
      args = [url];
    } else if (process.platform === 'win32') {
      command = 'cmd';
      args = ['/c', 'start', '', url];
    } else {
      command = 'xdg-open';
      args = [url];
    }
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Headless environments simply use the printed URL.
  }
}

if (require.main === module) {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    if (options.help) {
      console.log('Usage: npm run crops:studio -- [--port 4410] [--host 127.0.0.1] [--no-open] [--nutrition <path>] [--crops <path>]');
      process.exit(0);
    }
    const { server, dataset } = createFoodCropStudioServer(options);
    server.listen(options.port, options.host, () => {
      const address = server.address();
      const url = `http://${options.host}:${address.port}`;
      const stats = computeStats(dataset.itemsByPath);
      console.log(`Food Crop Studio listening at ${url}`);
      console.log(`Loaded ${stats.totalImages} unique NIN images (${stats.manualCount} manual, ${stats.autoCount} auto).`);
      console.log(`Saving adjustments to ${dataset.cropsPath}`);
      if (options.openBrowser) {
        tryOpenBrowser(url);
      }
    });
    const shutdown = () => server.close(() => process.exit(0));
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (error) {
    console.error(`Food Crop Studio failed to start: ${error.message}`);
    process.exit(1);
  }
}

module.exports = {
  createFoodCropStudioServer,
  loadStudioDataset,
  safeNinImagePath,
  sha256Normalized,
};
