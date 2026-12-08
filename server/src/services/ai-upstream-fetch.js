const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const MAX_RETRY_AFTER_MS = 3_000;

function defaultSleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeGeminiModelName(model) {
  if (typeof model !== 'string') return '';
  return model.startsWith('models/') ? model.slice('models/'.length).trim() : model.trim();
}

function buildGeminiThinkingConfig(model) {
  const normalized = normalizeGeminiModelName(model);
  if (/^gemini-2\.5/i.test(normalized)) {
    return { thinkingConfig: { thinkingBudget: 0 } };
  }
  return {};
}

function stripCodeFences(rawText) {
  const trimmed = String(rawText || '').trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function parseJsonObjectFromText(rawText) {
  const cleaned = stripCodeFences(rawText);
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new SyntaxError('Invalid JSON object payload');
  }
}

function parseRetryAfterMs(response) {
  const raw = typeof response?.headers?.get === 'function' ? response.headers.get('retry-after') : null;
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.round(seconds * 1000));
  }
  return null;
}

function isTimeoutError(error) {
  return error?.name === 'TimeoutError' || error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
}

function classifyUpstreamFailure({ status = null, error = null } = {}) {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (isTimeoutError(error)) return 'timeout';
  return 'upstream';
}

async function fetchAiWithRetry({
  fetchImpl,
  url,
  headers,
  payload,
  timeoutMs = 30_000,
  maxRetries = 2,
  retryDelayMs = 800,
  sleepImpl = defaultSleep,
  serviceLabel = 'ai',
  logger = console,
} = {}) {
  const bodyString = JSON.stringify(payload);
  let lastStatus = null;
  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: bodyString,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      lastError = error;
      lastStatus = null;
      const retryable = attempt < maxRetries;
      logger?.warn?.(JSON.stringify({
        event: 'ai_upstream_request_error',
        service: serviceLabel,
        attempt: attempt + 1,
        retryable,
        reason: isTimeoutError(error) ? 'timeout' : 'network',
      }));
      if (retryable) {
        if (retryDelayMs > 0) await sleepImpl(retryDelayMs * (attempt + 1));
        continue;
      }
      return { ok: false, kind: classifyUpstreamFailure({ error }), status: null, response: null };
    }

    if (response?.ok) {
      return { ok: true, kind: null, status: response.status || 200, response };
    }

    lastStatus = Number.isInteger(response?.status) ? response.status : null;
    lastError = null;
    const retryable = attempt < maxRetries && RETRYABLE_HTTP_STATUSES.has(lastStatus);
    logger?.warn?.(JSON.stringify({
      event: 'ai_upstream_http_error',
      service: serviceLabel,
      status: lastStatus,
      attempt: attempt + 1,
      retryable,
    }));
    if (retryable) {
      const waitMs = parseRetryAfterMs(response) ?? (retryDelayMs * (attempt + 1));
      if (waitMs > 0) await sleepImpl(waitMs);
      continue;
    }
    return { ok: false, kind: classifyUpstreamFailure({ status: lastStatus }), status: lastStatus, response };
  }

  return { ok: false, kind: classifyUpstreamFailure({ status: lastStatus, error: lastError }), status: lastStatus, response: null };
}

module.exports = {
  RETRYABLE_HTTP_STATUSES,
  buildGeminiThinkingConfig,
  classifyUpstreamFailure,
  fetchAiWithRetry,
  parseJsonObjectFromText,
  stripCodeFences,
};
