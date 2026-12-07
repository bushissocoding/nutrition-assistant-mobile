const { ApiConfigurationError, resolveApiBaseUrl } = require('./api-config.cjs');

class ApiClientError extends Error {
  constructor(code, message, { status, cause } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.code = code;
    if (status !== undefined) this.status = status;
    if (cause !== undefined) this.cause = cause;
  }
}

function errorFromResponse(status, body) {
  const serverMessage = body && typeof body.error === 'string' ? body.error : null;
  const message = serverMessage || (status >= 500
    ? 'Máy chủ đang gặp sự cố. Hãy thử lại sau.'
    : `Yêu cầu chưa được chấp nhận (HTTP ${status}).`);
  return new ApiClientError('API_HTTP_ERROR', message, { status });
}

async function parseResponse(response) {
  if (response.status === 204) return null;

  let text;
  try {
    text = await response.text();
  } catch (cause) {
    if (!response.ok) throw errorFromResponse(response.status, null);
    throw new ApiClientError('API_RESPONSE_INVALID', 'Máy chủ trả về dữ liệu không đọc được.', { cause });
  }

  let body = null;
  if (typeof text === 'string' && text.trim() !== '') {
    try {
      body = JSON.parse(text);
    } catch (cause) {
      if (!response.ok) throw errorFromResponse(response.status, null);
      throw new ApiClientError('API_RESPONSE_INVALID', 'Máy chủ trả về dữ liệu không đúng định dạng.', { cause });
    }
  }

  if (!response.ok) throw errorFromResponse(response.status, body);
  return body;
}

function createApiClient({
  baseUrl,
  namespaceStore,
  getAccessToken = async () => null,
  fetchImpl = globalThis.fetch,
  AbortControllerImpl = globalThis.AbortController,
  timeoutMs = 15000,
} = {}) {
  if (namespaceStore && typeof namespaceStore.getNamespace !== 'function') throw new TypeError('Demo namespace store is invalid.');
  if (typeof getAccessToken !== 'function') throw new TypeError('API client requires an access-token provider.');
  if (typeof fetchImpl !== 'function') throw new TypeError('API client requires fetch.');
  if (typeof AbortControllerImpl !== 'function') throw new TypeError('API client requires AbortController.');
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('API timeout must be a positive number.');

  async function request(path, options = {}) {
    const requestTimeoutMs = options.timeoutMs === undefined ? timeoutMs : options.timeoutMs;
    if (!Number.isFinite(requestTimeoutMs) || requestTimeoutMs <= 0) throw new ApiClientError('API_TIMEOUT_INVALID', 'Thời hạn yêu cầu API không hợp lệ.');
    let base;
    try {
      base = resolveApiBaseUrl(baseUrl);
    } catch (cause) {
      if (cause instanceof ApiConfigurationError) throw cause;
      throw new ApiClientError('API_CONFIG_INVALID', 'Địa chỉ API không hợp lệ.', { cause });
    }
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
      throw new ApiClientError('API_PATH_INVALID', 'Đường dẫn API không hợp lệ.');
    }

    const callerSignal = options.signal;
    if (callerSignal?.aborted) {
      throw new ApiClientError('API_REQUEST_ABORTED', 'Yêu cầu đã bị hủy.');
    }

    const controller = new AbortControllerImpl();
    let timeoutId;
    let rejectTimeout;
    let rejectCallerAbort;
    let deadlineExpired = false;
    let callerAborted = false;
    const timeoutPromise = new Promise((resolve, reject) => { rejectTimeout = reject; });
    const callerAbortPromise = new Promise((resolve, reject) => { rejectCallerAbort = reject; });
    const onCallerAbort = () => {
      callerAborted = true;
      controller.abort();
      rejectCallerAbort(new ApiClientError('API_REQUEST_ABORTED', 'Yêu cầu đã bị hủy.'));
    };
    callerSignal?.addEventListener('abort', onCallerAbort, { once: true });

    timeoutId = setTimeout(() => {
      deadlineExpired = true;
      controller.abort();
      rejectTimeout(new ApiClientError('API_TIMEOUT', 'Máy chủ phản hồi quá lâu. Hãy kiểm tra kết nối rồi thử lại.'));
    }, requestTimeoutMs);

    const { demo = false, authenticated = false, headers: customHeaders, timeoutMs: _timeoutMs, ...fetchOptions } = options;

    const work = (async () => {
      const headers = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(customHeaders || {}),
      };
      if (authenticated) {
        let token;
        try { token = await getAccessToken(); }
        catch (cause) { throw new ApiClientError('API_AUTH_UNAVAILABLE', 'Không thể đọc phiên đăng nhập. Hãy đăng nhập lại.', { cause }); }
        if (typeof token !== 'string' || !token) throw new ApiClientError('API_AUTH_REQUIRED', 'Hãy đăng nhập để tiếp tục.');
        headers.Authorization = `Bearer ${token}`;
      }
      if (demo) {
        if (!namespaceStore) throw new ApiClientError('API_NAMESPACE_UNAVAILABLE', 'Chế độ dữ liệu demo chưa được cấu hình.');
        let namespace;
        try { namespace = await namespaceStore.getNamespace(); }
        catch (cause) {
          throw new ApiClientError('API_NAMESPACE_UNAVAILABLE', cause?.message || 'Không đọc được mã phiên demo trên thiết bị. Hãy thử lại.', { cause });
        }
        headers['X-Demo-Namespace'] = namespace;
      }
      if (deadlineExpired) {
        throw new ApiClientError('API_TIMEOUT', 'Máy chủ phản hồi quá lâu. Hãy kiểm tra kết nối rồi thử lại.');
      }
      if (callerAborted || callerSignal?.aborted) {
        throw new ApiClientError('API_REQUEST_ABORTED', 'Yêu cầu đã bị hủy.');
      }

      let response;
      try {
        response = await fetchImpl(`${base}${path}`, {
          ...fetchOptions,
          headers,
          signal: controller.signal,
        });
      } catch (cause) {
        if (callerAborted || callerSignal?.aborted) throw new ApiClientError('API_REQUEST_ABORTED', 'Yêu cầu đã bị hủy.', { cause });
        if (deadlineExpired) throw new ApiClientError('API_TIMEOUT', 'Máy chủ phản hồi quá lâu. Hãy kiểm tra kết nối rồi thử lại.', { cause });
        throw new ApiClientError('API_NETWORK_ERROR', 'Không kết nối được API. Hãy kiểm tra mạng và thử lại.', { cause });
      }
      return parseResponse(response);
    })();

    try {
      return await Promise.race([work, timeoutPromise, callerAbortPromise]);
    } finally {
      clearTimeout(timeoutId);
      callerSignal?.removeEventListener('abort', onCallerAbort);
    }
  }

  return { request };
}

function createApiMethods(apiClient) {
  if (!apiClient || typeof apiClient.request !== 'function') {
    throw new TypeError('API methods require a shared client.');
  }
  const request = apiClient.request.bind(apiClient);
  const datasetQuery = ({ q = '', limit = 30, offset = 0, category = '' } = {}) => new URLSearchParams({
    ...(q ? { q } : {}),
    limit: String(limit),
    offset: String(offset),
    ...(category ? { category } : {}),
  }).toString();
  return {
    generateMealPlan: payload => request('/api/v1/meal-plans/generate', { method: 'POST', body: JSON.stringify(payload) }),
    calculateNutrition: items => request('/api/v1/nutrition/calculate', { method: 'POST', body: JSON.stringify({ items }) }),
    getFoods: query => request(`/api/v1/foods${query ? `?q=${encodeURIComponent(query)}` : ''}`),
    browseSourcedFoods: ({ page = 1, signal } = {}) => request(`/api/v1/foods/browse?page=${page}`, { signal }),
    searchSourcedFoods: (query, { page = 1, signal } = {}) => request(`/api/v1/foods/search?q=${encodeURIComponent(query)}&page=${page}`, { signal }),
    browseFoodCatalog: ({ query = '', category = '', page = 1, pageSize = 30, signal } = {}) => {
      const params = new URLSearchParams({
        ...(query ? { q: query } : {}),
        ...(category ? { category } : {}),
        page: String(page),
        pageSize: String(pageSize),
      });
      return request(`/api/v1/foods/catalog?${params.toString()}`, { signal });
    },
    browseIngredientCatalog: ({ query = '', category = '', page = 1, pageSize = 30, signal } = {}) => {
      const params = new URLSearchParams({
        ...(query ? { q: query } : {}),
        ...(category ? { category } : {}),
        limit: String(pageSize),
        offset: String((page - 1) * pageSize),
      });
      return request(`/api/v1/datasets/ingredients?${params.toString()}`, { signal });
    },
    getSourcedFood: (foodId, signal) => {
      const [sourceId, ...recordParts] = String(foodId).split(':');
      const recordId = recordParts.join(':');
      return request(`/api/v1/foods/${encodeURIComponent(sourceId)}/${encodeURIComponent(recordId)}`, { signal });
    },
    getDatasetIndex: () => request('/api/v1/datasets'),
    searchDatasetNutrition: options => request(`/api/v1/datasets/nutrition?${datasetQuery(options)}`),
    searchDatasetRecipes: options => request(`/api/v1/datasets/recipes?${datasetQuery(options)}`),
    searchDatasetPrices: options => request(`/api/v1/datasets/prices?${datasetQuery(options)}`),
    searchDatasetHospitalDiets: ({ q = '', limit = 30, offset = 0, category = '', conditionType = '' } = {}, { signal } = {}) => {
      const params = new URLSearchParams({
        ...(q ? { q } : {}),
        limit: String(limit),
        offset: String(offset),
        ...(category ? { category } : {}),
        ...(conditionType ? { conditionType } : {}),
      });
      return request(`/api/v1/datasets/hospital-diets?${params.toString()}`, { signal });
    },
    calculateSourcedNutrition: (items, signal) => request('/api/v1/nutrition/calculate-sourced', { method: 'POST', signal, body: JSON.stringify({ items }) }),
    createMealEntry: (payload, idempotencyKey) => request('/api/v1/meal-entries', {
      demo: true,
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
    getMealEntries: ({ date, timeZone, limit = 50, offset = 0 }) => {
      const query = new URLSearchParams({ date, timeZone, limit: String(limit), offset: String(offset) });
      return request(`/api/v1/meal-entries?${query.toString()}`, { demo: true });
    },
    getMealEntry: id => request(`/api/v1/meal-entries/${encodeURIComponent(id)}`, { demo: true }),
    updateMealEntry: (id, payload) => request(`/api/v1/meal-entries/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      demo: true,
      body: JSON.stringify(payload),
    }),
    deleteMealEntry: id => request(`/api/v1/meal-entries/${encodeURIComponent(id)}`, { method: 'DELETE', demo: true }),
    purgeMealEntries: () => request('/api/v1/meal-entries', { method: 'DELETE', demo: true }),
    getCurrentShoppingList: () => request('/api/v1/shopping-lists/current', { demo: true }),
    createShoppingList: (payload, idempotencyKey) => request('/api/v1/shopping-lists', {
      method: 'POST',
      demo: true,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
    updateShoppingListItem: (id, payload) => request(`/api/v1/shopping-lists/current/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      demo: true,
      body: JSON.stringify(payload),
    }),
    deleteShoppingListItem: id => request(`/api/v1/shopping-lists/current/items/${encodeURIComponent(id)}`, { method: 'DELETE', demo: true }),
    deleteCurrentShoppingList: () => request('/api/v1/shopping-lists/current', { method: 'DELETE', demo: true }),
    purgeShoppingLists: () => request('/api/v1/shopping-lists', { method: 'DELETE', demo: true }),
    getCurrentUser: () => request('/api/v1/me', { authenticated: true }),
    getMyConsent: () => request('/api/v1/me/consent', { authenticated: true }),
    saveMyConsent: choices => request('/api/v1/me/consent', { method: 'PUT', authenticated: true, body: JSON.stringify({ choices }) }),
    getMyProfile: () => request('/api/v1/me/profile', { authenticated: true }),
    saveMyProfile: profile => request('/api/v1/me/profile', { method: 'PUT', authenticated: true, body: JSON.stringify(profile) }),
    deleteMyProfile: () => request('/api/v1/me/profile', { method: 'DELETE', authenticated: true }),
    getMyAccountExport: () => request('/api/v1/me/export', { authenticated: true }),
    deleteMyAccount: () => request('/api/v1/me', { method: 'DELETE', authenticated: true }),
    getMyMealPlans: ({ limit = 20, offset = 0 } = {}) => request(`/api/v1/me/meal-plans?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    createMyMealPlan: (payload, idempotencyKey) => request('/api/v1/me/meal-plans', {
      method: 'POST',
      authenticated: true,
      timeoutMs: 60000,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
    createMyMealPlanWeek: (payload, idempotencyKey) => request('/api/v1/me/meal-plans/week', {
      method: 'POST',
      authenticated: true,
      timeoutMs: 180000,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
    createMyMealEntry: (payload, idempotencyKey) => request('/api/v1/me/meal-entries', {
      method: 'POST',
      authenticated: true,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
    }),
    getMyMealEntries: ({ date, timeZone, limit = 50, offset = 0 }) => request(`/api/v1/me/meal-entries?${new URLSearchParams({ date, timeZone, limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    getMyMealEntry: id => request(`/api/v1/me/meal-entries/${encodeURIComponent(id)}`, { authenticated: true }),
    updateMyMealEntry: (id, payload) => request(`/api/v1/me/meal-entries/${encodeURIComponent(id)}`, { method: 'PATCH', authenticated: true, body: JSON.stringify(payload) }),
    deleteMyMealEntry: id => request(`/api/v1/me/meal-entries/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true }),
    recognizeMyNutritionLabelImage: (bytes, mimeType, timeoutMs = 60000) => request('/api/v1/me/meal-entries/recognize-label', {
      method: 'POST',
      authenticated: true,
      timeoutMs,
      headers: {
        'Content-Type': 'application/octet-stream',
        ...(mimeType ? { 'X-Record-Content-Type': mimeType } : {}),
      },
      body: bytes,
    }),
    getMyNutritionReport: ({ date, month, timeZone, days = 7 }) => {
      const query = month ? { month, timeZone } : { date, timeZone, days: String(days) };
      return request(`/api/v1/me/nutrition-report?${new URLSearchParams(query)}`, { authenticated: true });
    },
    getMyShoppingList: () => request('/api/v1/me/grocery/shopping-list', { authenticated: true }),
    createMyShoppingList: (savedPlanId, idempotencyKey) => request('/api/v1/me/grocery/shopping-list', {
      method: 'POST',
      authenticated: true,
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(savedPlanId ? { savedPlanId } : { mode: 'manual' }),
    }),
    clearMyShoppingList: () => request('/api/v1/me/grocery/shopping-list', { method: 'DELETE', authenticated: true }),
    createMyShoppingListItem: payload => request('/api/v1/me/grocery/shopping-list/items', { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    batchAddMyShoppingListItems: payload => request('/api/v1/me/grocery/shopping-list/items/batch', { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    markAllMyShoppingListItems: purchased => request('/api/v1/me/grocery/shopping-list/mark-all', { method: 'POST', authenticated: true, body: JSON.stringify({ purchased }) }),
    syncPurchasedMyGroceryToPantry: (options = {}) => request('/api/v1/me/grocery/shopping-list/sync-purchased', { method: 'POST', authenticated: true, body: JSON.stringify(options) }),
    updateMyShoppingListItem: (id, payload) => request(`/api/v1/me/grocery/shopping-list/items/${encodeURIComponent(id)}`, { method: 'PATCH', authenticated: true, body: JSON.stringify(payload) }),
    deleteMyShoppingListItem: id => request(`/api/v1/me/grocery/shopping-list/items/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true }),
    getMyPantry: ({ limit = 100, offset = 0 } = {}) => request(`/api/v1/me/grocery/pantry?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    getMyPantryItem: id => request(`/api/v1/me/grocery/pantry/${encodeURIComponent(id)}`, { authenticated: true }),
    getMyPantryItemByFoodId: foodId => request(`/api/v1/me/grocery/pantry/food/${encodeURIComponent(foodId)}`, { authenticated: true }),
    createMyPantryItem: payload => request('/api/v1/me/grocery/pantry', { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    updateMyPantryItem: (id, payload) => request(`/api/v1/me/grocery/pantry/${encodeURIComponent(id)}`, { method: 'PATCH', authenticated: true, body: JSON.stringify(payload) }),
    deleteMyPantryItem: id => request(`/api/v1/me/grocery/pantry/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true }),
    getMyProviders: ({ query = '', specialty = '', limit = 25, offset = 0 } = {}) => request(`/api/v1/me/care/providers?${new URLSearchParams({ ...(query ? { q: query } : {}), ...(specialty ? { specialty } : {}), limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    getMyProviderAvailability: (providerId, { from, to }) => request(`/api/v1/me/care/providers/${encodeURIComponent(providerId)}/availability?${new URLSearchParams({ from, to })}`, { authenticated: true }),
    getMyProviderProfile: () => request('/api/v1/me/care/provider-profile', { authenticated: true }),
    saveMyProviderApplication: ({ profile, credentials }) => request('/api/v1/me/care/provider-profile', { method: 'PUT', authenticated: true, body: JSON.stringify({ profile, credentials }) }),
    getMyProviderAvailabilitySlots: ({ from, to }) => request(`/api/v1/me/care/provider/availability?${new URLSearchParams({ from, to })}`, { authenticated: true }),
    createMyProviderAvailabilitySlot: payload => request('/api/v1/me/care/provider/availability', { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    deleteMyProviderAvailabilitySlot: id => request(`/api/v1/me/care/provider/availability/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true }),
    getMyAppointments: ({ limit = 25, offset = 0 } = {}) => request(`/api/v1/me/care/appointments?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    createMyAppointment: (payload, idempotencyKey) => request('/api/v1/me/care/appointments', { method: 'POST', authenticated: true, headers: { 'Idempotency-Key': idempotencyKey }, body: JSON.stringify(payload) }),
    getMyAppointment: id => request(`/api/v1/me/care/appointments/${encodeURIComponent(id)}`, { authenticated: true }),
    cancelMyAppointment: (id, payload) => request(`/api/v1/me/care/appointments/${encodeURIComponent(id)}/cancel`, { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    createMyAppointmentPayment: (id, idempotencyKey) => request(`/api/v1/me/care/appointments/${encodeURIComponent(id)}/payment`, { method: 'POST', authenticated: true, headers: { 'Idempotency-Key': idempotencyKey }, body: '{}' }),
    getMyAppointmentPayment: id => request(`/api/v1/me/care/appointments/${encodeURIComponent(id)}/payment`, { authenticated: true }),
    getMyProviderAppointments: ({ limit = 25, offset = 0 } = {}) => request(`/api/v1/me/care/provider/appointments?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    completeMyProviderAppointment: id => request(`/api/v1/me/care/provider/appointments/${encodeURIComponent(id)}/complete`, { method: 'POST', authenticated: true, body: '{}' }),
    cancelMyProviderAppointment: (id, payload) => request(`/api/v1/me/care/provider/appointments/${encodeURIComponent(id)}/cancel`, { method: 'POST', authenticated: true, body: JSON.stringify(payload) }),
    getMyHealthRecords: ({ limit = 50, offset = 0 } = {}) => request(`/api/v1/me/health-records?${new URLSearchParams({ limit: String(limit), offset: String(offset) })}`, { authenticated: true }),
    extractMyHealthRecordImage: (bytes, mimeType, timeoutMs = 30000) => request('/api/v1/me/health-records/ocr', { method: 'POST', authenticated: true, timeoutMs, headers: { 'Content-Type': 'application/octet-stream', 'X-Record-Content-Type': mimeType }, body: bytes }),
    analyzeMyHealthRecordNutrition: (payload, timeoutMs = 30000) => request('/api/v1/me/health-records/analyze-nutrition', { method: 'POST', authenticated: true, timeoutMs, body: JSON.stringify(payload) }),
    getMyHealthRecord: id => request(`/api/v1/me/health-records/${encodeURIComponent(id)}`, { authenticated: true }),
    saveMyHealthRecord: (payload, id, requestKey) => request(`/api/v1/me/health-records${id ? `/${encodeURIComponent(id)}` : ''}`, { method: id ? 'PUT' : 'POST', authenticated: true, ...(id ? {} : { headers: { 'Idempotency-Key': requestKey } }), body: JSON.stringify(payload) }),
    uploadMyHealthRecordSource: (id, bytes, mimeType, timeoutMs = 60000) => request(`/api/v1/me/health-records/${encodeURIComponent(id)}/source`, { method: 'PUT', authenticated: true, timeoutMs, headers: { 'Content-Type': 'application/octet-stream', 'X-Record-Content-Type': mimeType }, body: bytes }),
    getMyHealthRecordSource: id => request(`/api/v1/me/health-records/${encodeURIComponent(id)}/source`, { authenticated: true }),
    deleteMyHealthRecord: id => request(`/api/v1/me/health-records/${encodeURIComponent(id)}`, { method: 'DELETE', authenticated: true }),
    getMyNotifications: ({ limit = 25, offset = 0, unread = false } = {}) => request(`/api/v1/me/notifications?${new URLSearchParams({ limit: String(limit), offset: String(offset), unread: String(unread) })}`, { authenticated: true }),
    markMyNotificationRead: id => request(`/api/v1/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', authenticated: true, body: '{}' }),
    markAllMyNotificationsRead: () => request('/api/v1/me/notifications/read-all', { method: 'POST', authenticated: true, body: '{}' }),
    getMyNotificationPreferences: () => request('/api/v1/me/notifications/preferences', { authenticated: true }),
    saveMyNotificationPreferences: preferences => request('/api/v1/me/notifications/preferences', { method: 'PUT', authenticated: true, body: JSON.stringify(preferences) }),
    registerMyPushDevice: ({ expoPushToken, platform }) => request('/api/v1/me/notifications/devices', { method: 'POST', authenticated: true, body: JSON.stringify({ expoPushToken, platform }) }),
    unregisterMyPushDevice: ({ expoPushToken, platform }) => request('/api/v1/me/notifications/devices', { method: 'DELETE', authenticated: true, body: JSON.stringify({ expoPushToken, platform }) }),
    getMyPersonalization: () => request('/api/v1/me/personalization', { authenticated: true }),
    saveMyPersonalization: preferences => request('/api/v1/me/personalization', { method: 'PUT', authenticated: true, body: JSON.stringify(preferences) }),
    getMyAssistantThread: () => request('/api/v1/me/chat/assistant', { authenticated: true }),
    saveMyAssistantConsent: ({ version, accepted }) => request('/api/v1/me/chat/assistant/consent', { method: 'POST', authenticated: true, body: JSON.stringify({ version, accepted }) }),
    sendMyAssistantTurn: ({ clientMessageId, message }) => request('/api/v1/me/chat/assistant/turns', { method: 'POST', authenticated: true, body: JSON.stringify({ clientMessageId, message }) }),
    getMyAppointmentMessages: appointmentId => request(`/api/v1/me/chat/appointments/${encodeURIComponent(appointmentId)}/messages`, { authenticated: true }),
    sendMyAppointmentMessage: (appointmentId, { clientMessageId, body }) => request(`/api/v1/me/chat/appointments/${encodeURIComponent(appointmentId)}/messages`, { method: 'POST', authenticated: true, body: JSON.stringify({ clientMessageId, body }) }),
  };
}

module.exports = { ApiClientError, createApiClient, createApiMethods };
