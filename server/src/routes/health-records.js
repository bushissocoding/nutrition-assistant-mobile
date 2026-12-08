const express = require('express');
const { logApiFailure } = require('../observability/request-telemetry');
const { createUserRateLimitMiddleware } = require('../middleware/user-rate-limit');
const { createHealthRecordRepository, HealthRecordError, MAX_SOURCE_BYTES } = require('../repositories/health-record-repository');
const { getProfile } = require('../repositories/profile-repository');
const { toProfileDto } = require('../services/profile');
const { hasRequiredConsent, readCurrentConsent } = require('../services/consent');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_CONCURRENT_SOURCE_UPLOADS = 2;

function asyncRoute(handler) {
  return (req, res) => Promise.resolve(handler(req, res)).catch(error => {
    if (error instanceof HealthRecordError || Number.isInteger(error?.status)) {
      return res.status(error.status).json({ error: error.message, code: error.code || 'HEALTH_RECORD_UNAVAILABLE' });
    }
    logApiFailure(req, 'health_record_operation_failed', 'HEALTH_RECORD_UNAVAILABLE');
    return res.status(503).json({ error: 'Không thể xử lý hồ sơ xét nghiệm lúc này. Hãy thử lại sau.', code: 'HEALTH_RECORD_UNAVAILABLE' });
  });
}

function invalidInput(message = 'Thông tin hồ sơ xét nghiệm không hợp lệ.') {
  return new HealthRecordError(message, 400, 'INVALID_HEALTH_RECORD');
}

function exactKeys(value, keys) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).sort().join(',') === [...keys].sort().join(',');
}

function normalizeRecordInput(body) {
  if (!exactKeys(body, ['title', 'sourceDate', 'note', 'results'])) throw invalidInput();
  if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 120
    || typeof body.note !== 'string' || body.note.length > 1000
    || !(body.sourceDate === null || (typeof body.sourceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.sourceDate) && !Number.isNaN(Date.parse(`${body.sourceDate}T00:00:00.000Z`)) && new Date(`${body.sourceDate}T00:00:00.000Z`).toISOString().startsWith(body.sourceDate)))
    || !Array.isArray(body.results) || body.results.length < 1 || body.results.length > 50) throw invalidInput();
  const results = body.results.map(result => {
    if (!exactKeys(result, ['name', 'value', 'unit', 'referenceRange', 'confirmed'])
      || result.confirmed !== true
      || typeof result.name !== 'string' || !result.name.trim() || result.name.trim().length > 100
      || typeof result.value !== 'string' || !result.value.trim() || result.value.trim().length > 100
      || typeof result.unit !== 'string' || result.unit.length > 40
      || typeof result.referenceRange !== 'string' || result.referenceRange.length > 80) throw invalidInput('Chỉ lưu được giá trị bạn đã xem lại và xác nhận.');
    return { name: result.name.trim(), value: result.value.trim(), unit: result.unit.trim(), referenceRange: result.referenceRange.trim(), confirmed: true };
  });
  return { title: body.title.trim(), sourceDate: body.sourceDate, note: body.note, results };
}

function parsePage(query) {
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 100_000) throw invalidInput('Phân trang hồ sơ không hợp lệ.');
  return { limit, offset };
}

function createHealthRecordConsentMiddleware() {
  return async function requireHealthRecordConsent(req, res, next) {
    try {
      const record = await readCurrentConsent(req.userDatabase, req.auth.user.id);
      if (!hasRequiredConsent(record) || record.choices?.health_record_storage !== true) {
        return res.status(403).json({ error: 'Hãy xác nhận quyền lưu hồ sơ xét nghiệm trước khi tiếp tục.', code: 'HEALTH_RECORD_CONSENT_REQUIRED' });
      }
      return next();
    } catch {
      return res.status(503).json({ error: 'Không thể tải lựa chọn dữ liệu lúc này.', code: 'CONSENT_UNAVAILABLE' });
    }
  };
}

function createUploadConcurrencyMiddleware(limit) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('Concurrent upload limit must be a positive integer.');
  let activeUploads = 0;
  return function limitConcurrentUploads(_req, res, next) {
    if (activeUploads >= limit) {
      res.set('Retry-After', '1');
      return res.status(503).json({ error: 'Đang xử lý ảnh khác. Hãy thử lại sau ít giây.', code: 'HEALTH_RECORD_UPLOAD_CAPACITY_REACHED' });
    }
    activeUploads += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      activeUploads -= 1;
      res.removeListener('finish', release);
      res.removeListener('close', release);
    };
    res.once('finish', release);
    res.once('close', release);
    next();
  };
}

function createHealthRecordRouter({ repository = createHealthRecordRepository(), labOcrService = null, labNutritionAnalyzer = null, loadProfile = getProfile, requireHealthRecordConsent = createHealthRecordConsentMiddleware(), maxConcurrentUploads = MAX_CONCURRENT_SOURCE_UPLOADS } = {}) {
  const router = express.Router();
  const parseImage = express.raw({ type: 'application/octet-stream', limit: MAX_SOURCE_BYTES });
  const limitConcurrentUploads = createUploadConcurrencyMiddleware(maxConcurrentUploads);
  const ocrRateLimit = createUserRateLimitMiddleware({ limit: 10 });
  const analysisRateLimit = createUserRateLimitMiddleware({ limit: 10 });

  router.get('/', asyncRoute(async (req, res) => res.json(await repository.list({ db: req.userDatabase, userId: req.auth.user.id, ...parsePage(req.query) }))));

  router.post('/ocr', requireHealthRecordConsent, ocrRateLimit, limitConcurrentUploads, parseImage, asyncRoute(async (req, res) => {
    if (!Buffer.isBuffer(req.body)) throw invalidInput('Ảnh tải lên không đúng định dạng.');
    if (!labOcrService?.configured || typeof labOcrService.extractFromImage !== 'function') {
      throw new HealthRecordError('Tính năng đọc ảnh xét nghiệm trên máy chủ chưa được cấu hình.', 503, 'HEALTH_RECORD_OCR_UNAVAILABLE');
    }
    const mimeType = req.get('X-Record-Content-Type');
    const extracted = await labOcrService.extractFromImage({ bytes: req.body, mimeType });
    return res.json(extracted);
  }));

  router.post('/analyze-nutrition', requireHealthRecordConsent, analysisRateLimit, asyncRoute(async (req, res) => {
    if (!labNutritionAnalyzer?.configured || typeof labNutritionAnalyzer.analyze !== 'function') {
      throw new HealthRecordError(
        'Tính năng AI phân tích xét nghiệm máu chưa được cấu hình API key trên máy chủ (GEMINI_API_KEY/GEMINI_MODEL hoặc OPENAI_API_KEY/OPENAI_MODEL trong server/.env).',
        503,
        'LAB_NUTRITION_ANALYSIS_UNAVAILABLE',
      );
    }
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw invalidInput('Dữ liệu yêu cầu phân tích không hợp lệ.');
    }
    let results = Array.isArray(body.results) ? body.results : null;
    if (!results && typeof body.recordId === 'string') {
      if (!UUID.test(body.recordId)) throw new HealthRecordError('Không tìm thấy hồ sơ xét nghiệm.', 404, 'HEALTH_RECORD_NOT_FOUND');
      const record = await repository.get({ db: req.userDatabase, userId: req.auth.user.id, recordId: body.recordId.toLowerCase() });
      if (!record) throw new HealthRecordError('Không tìm thấy hồ sơ xét nghiệm.', 404, 'HEALTH_RECORD_NOT_FOUND');
      results = record.results;
    }
    if (!Array.isArray(results) || results.length < 1 || results.length > 50) {
      throw invalidInput('Cần ít nhất 1 chỉ số xét nghiệm máu hợp lệ để phân tích.');
    }
    let profile = null;
    if (typeof loadProfile === 'function') {
      try {
        const row = await loadProfile(req.userDatabase, req.auth.user.id);
        profile = row ? (row.hardLimits ? row : toProfileDto(row)) : null;
      } catch {
        profile = null;
      }
    }
    const rawFingerprint = typeof body.lastConfirmedFingerprint === 'string' ? body.lastConfirmedFingerprint.trim().toLowerCase() : '';
    const lastConfirmedFingerprint = /^[0-9a-f]{64}$/.test(rawFingerprint) ? rawFingerprint : null;
    const allowedRangeKeys = ['energyKcal', 'proteinG', 'carbohydrateG', 'fatG', 'fiberG', 'sodiumMg'];
    const rawRanges = body.dietBaseline?.ranges && typeof body.dietBaseline.ranges === 'object' && !Array.isArray(body.dietBaseline.ranges)
      ? allowedRangeKeys.reduce((acc, key) => {
          const entry = body.dietBaseline.ranges[key];
          if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return acc;
          const range = {};
          if (entry.min !== undefined && entry.min !== null && entry.min !== '' && Number.isFinite(Number(entry.min)) && Number(entry.min) >= 0) {
            range.min = Math.round(Number(entry.min));
          }
          if (entry.max !== undefined && entry.max !== null && entry.max !== '' && Number.isFinite(Number(entry.max)) && Number(entry.max) >= 0) {
            range.max = Math.round(Number(entry.max));
          }
          if (Object.keys(range).length > 0 && (range.min === undefined || range.max === undefined || range.min <= range.max)) {
            acc[key] = range;
          }
          return acc;
        }, {})
      : {};
    const rawBaseline = body.dietBaseline && typeof body.dietBaseline === 'object' && !Array.isArray(body.dietBaseline)
      ? {
          conditionLabel: typeof body.dietBaseline.conditionLabel === 'string' ? body.dietBaseline.conditionLabel.slice(0, 160) : '',
          hospitalDietCode: typeof body.dietBaseline.hospitalDietCode === 'string' ? body.dietBaseline.hospitalDietCode.slice(0, 20) : null,
          dynamicNutrients: Array.isArray(body.dietBaseline.dynamicNutrients) ? body.dietBaseline.dynamicNutrients.filter(item => typeof item === 'string').slice(0, 10) : [],
          fixedNutrients: Array.isArray(body.dietBaseline.fixedNutrients) ? body.dietBaseline.fixedNutrients.filter(item => typeof item === 'string').slice(0, 10) : [],
          ...(Object.keys(rawRanges).length > 0 ? { ranges: rawRanges } : {}),
        }
      : null;
    const analysis = await labNutritionAnalyzer.analyze({ results, profile, lastConfirmedFingerprint, dietBaseline: rawBaseline });
    return res.json({ analysis });
  }));

  router.post('/', requireHealthRecordConsent, asyncRoute(async (req, res) => {
    const requestKey = req.get('Idempotency-Key');
    if (typeof requestKey !== 'string' || !UUID.test(requestKey)) throw invalidInput('Yêu cầu lưu hồ sơ cần mã thử lại hợp lệ.');
    const record = await repository.save({ db: req.userDatabase, userId: req.auth.user.id, requestKey: requestKey.toLowerCase(), input: normalizeRecordInput(req.body) });
    return res.status(201).json({ record });
  }));

  router.get('/:recordId/source', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.recordId)) return res.status(404).json({ error: 'Không tìm thấy ảnh hồ sơ.', code: 'HEALTH_RECORD_SOURCE_NOT_FOUND' });
    const source = await repository.getSourceUrl({ db: req.userDatabase, userId: req.auth.user.id, recordId: req.params.recordId.toLowerCase() });
    if (!source) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    return res.json({ source });
  }));

  router.put('/:recordId/source', requireHealthRecordConsent, limitConcurrentUploads, parseImage, asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.recordId)) throw new HealthRecordError('Không tìm thấy hồ sơ xét nghiệm.', 404, 'HEALTH_RECORD_NOT_FOUND');
    if (!Buffer.isBuffer(req.body)) throw invalidInput('Ảnh tải lên không đúng định dạng.');
    const mimeType = req.get('X-Record-Content-Type');
    const record = await repository.uploadSource({ db: req.userDatabase, userId: req.auth.user.id, recordId: req.params.recordId.toLowerCase(), bytes: req.body, mimeType });
    return res.json({ record });
  }));

  router.get('/:recordId', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.recordId)) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    const record = await repository.get({ db: req.userDatabase, userId: req.auth.user.id, recordId: req.params.recordId.toLowerCase() });
    if (!record) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    return res.json({ record });
  }));

  router.put('/:recordId', requireHealthRecordConsent, asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.recordId)) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    const record = await repository.save({ db: req.userDatabase, userId: req.auth.user.id, recordId: req.params.recordId.toLowerCase(), input: normalizeRecordInput(req.body) });
    return res.json({ record });
  }));

  router.delete('/:recordId', asyncRoute(async (req, res) => {
    if (!UUID.test(req.params.recordId)) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    const deleted = await repository.delete({ db: req.userDatabase, userId: req.auth.user.id, recordId: req.params.recordId.toLowerCase() });
    if (!deleted) return res.status(404).json({ error: 'Không tìm thấy hồ sơ xét nghiệm.', code: 'HEALTH_RECORD_NOT_FOUND' });
    return res.status(204).end();
  }));
  return router;
}

module.exports = { MAX_CONCURRENT_SOURCE_UPLOADS, UUID, asyncRoute, createHealthRecordConsentMiddleware, createHealthRecordRouter, createUploadConcurrencyMiddleware, normalizeRecordInput, parsePage };
