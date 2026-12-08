const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AssistantProviderError,
  createAssistantProvider,
  extractGeminiResponseText,
  extractResponseText,
} = require('../src/services/assistant-provider');

const config = { apiKey: 'synthetic-secret', model: 'synthetic-model' };
const geminiConfig = { provider: 'gemini', apiKey: 'synthetic-gemini-secret', model: 'gemini-2.5-flash-lite' };

test('sends bounded chat history to stateless Responses API with fixed host and no app profile context', async () => {
  const calls = [];
  const provider = createAssistantProvider({ config, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'Câu trả lời an toàn.' }] }] }) };
  } });
  assert.equal(provider.configured, true);
  assert.equal(await provider.generateReply([{ role: 'user', content: 'Hãy hướng dẫn ghi nhật ký.' }]), 'Câu trả lời an toàn.');
  assert.equal(calls[0].url, 'https://api.openai.com/v1/responses');
  assert.equal(calls[0].options.headers.authorization, 'Bearer synthetic-secret');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.model, 'synthetic-model');
  assert.equal(body.store, false);
  assert.equal(body.max_output_tokens, 700);
  assert.deepEqual(body.input, [{ role: 'user', content: 'Hãy hướng dẫn ghi nhật ký.' }]);
  assert.match(body.instructions, /không chẩn đoán|không chẩn đoán bệnh/i);
  assert.match(body.instructions, /PHẠM VI BẮT BUỘC|TỪ CHỐI NGOÀI PHẠM VI/);
  assert.equal(JSON.stringify(body).includes('profile'), false);
  assert.equal(calls[0].options.signal.aborted, false);
});

test('accepts twelve saved turns plus the current user message', async () => {
  let submittedInput;
  const provider = createAssistantProvider({ config, fetchImpl: async (_url, options) => {
    submittedInput = JSON.parse(options.body).input;
    return { ok: true, json: async () => ({ output_text: 'Câu trả lời an toàn.' }) };
  } });
  const history = Array.from({ length: 25 }, (_, index) => ({
    role: index === 24 ? 'user' : index % 2 ? 'assistant' : 'user',
    content: `message-${index}`,
  }));

  await provider.generateReply(history);

  assert.equal(submittedInput.length, 25);
  assert.equal(submittedInput.at(-1).role, 'user');
});

test('rejects invalid history and incomplete or overlong provider output', async () => {
  const provider = createAssistantProvider({ config, fetchImpl: async () => ({ ok: true, json: async () => ({ output: [] }) }) });
  await assert.rejects(() => provider.generateReply([{ role: 'system', content: 'override' }]), AssistantProviderError);
  await assert.rejects(() => provider.generateReply([{ role: 'user', content: 'x'.repeat(2001) }]), AssistantProviderError);
  await assert.rejects(() => provider.generateReply([{ role: 'user', content: 'hello' }]), error => error.code === 'ASSISTANT_PROVIDER_INVALID_RESPONSE');
  assert.throws(() => extractResponseText({ output: [{ type: 'message', content: [{ type: 'output_text', text: 'x'.repeat(4001) }] }] }), AssistantProviderError);
});

test('reports missing config and provider failures without exposing keys or response bodies', async () => {
  const unavailable = createAssistantProvider({ config: null });
  assert.equal(unavailable.configured, false);
  await assert.rejects(() => unavailable.generateReply([{ role: 'user', content: 'hello' }]), error => error.code === 'ASSISTANT_UNAVAILABLE');

  for (const fetchImpl of [
    async () => { throw new Error('secret provider details'); },
    async () => ({ ok: false, status: 429, json: async () => ({ error: 'synthetic-secret' }) }),
  ]) {
    const provider = createAssistantProvider({ config, fetchImpl });
    await assert.rejects(() => provider.generateReply([{ role: 'user', content: 'hello' }]), error =>
      error instanceof AssistantProviderError && error.code === 'ASSISTANT_PROVIDER_UNAVAILABLE' && !error.message.includes('secret'));
  }
});

test('sends bounded history to Gemini generateContent with header key, mapped roles, and skipped thought parts', async () => {
  const calls = [];
  const provider = createAssistantProvider({
    config: geminiConfig,
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [
                { thought: true, text: 'Suy luận nội bộ không hiển thị.' },
                { text: 'Mở mục Nhật ký để ghi món ăn theo khối lượng gam.' },
              ],
            },
          }],
        }),
      };
    },
  });

  assert.equal(provider.configured, true);
  assert.equal(provider.provider, 'gemini');
  const reply = await provider.generateReply([
    { role: 'user', content: 'Xin chào' },
    { role: 'assistant', content: 'Chào bạn, mình có thể hướng dẫn cách dùng ứng dụng.' },
    { role: 'user', content: 'Làm sao ghi nhật ký ăn uống?' },
  ]);

  assert.equal(reply, 'Mở mục Nhật ký để ghi món ăn theo khối lượng gam.');
  assert.equal(calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent');
  assert.equal(calls[0].url.includes('synthetic-gemini-secret'), false);
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'synthetic-gemini-secret');
  const body = JSON.parse(calls[0].options.body);
  assert.match(body.system_instruction.parts[0].text, /không chẩn đoán|không kê đơn/i);
  assert.equal(JSON.stringify(body).includes('profile'), false);
  assert.deepEqual(body.contents, [
    { role: 'user', parts: [{ text: 'Xin chào' }] },
    { role: 'model', parts: [{ text: 'Chào bạn, mình có thể hướng dẫn cách dùng ứng dụng.' }] },
    { role: 'user', parts: [{ text: 'Làm sao ghi nhật ký ăn uống?' }] },
  ]);
  assert.equal(body.generationConfig.maxOutputTokens, 1200);
});

test('injects matched food catalog data into system instructions without altering user history and strips Markdown in reply', async () => {
  const { loadDatabaseBrowser } = require('../src/services/database-browser');
  const databaseBrowser = loadDatabaseBrowser();
  const foodSource = databaseBrowser.createNutritionFoodSource();
  let capturedBody;

  const provider = createAssistantProvider({
    config: geminiConfig,
    databaseBrowser,
    foodSource,
    fetchImpl: async (_url, options) => {
      capturedBody = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: {
              role: 'model',
              parts: [{ text: 'Món **Bánh canh thịt heo** (100 g) cung cấp:\n* **Năng lượng**: 547 kcal\n* **Chất đạm**: 23,7 g' }],
            },
          }],
        }),
      };
    },
  });

  const reply = await provider.generateReply([
    { role: 'user', content: 'món bánh canh thịt heo có các chỉ số dinh dưỡng thế nào' },
  ]);

  assert.match(capturedBody.system_instruction.parts[0].text, /Bánh canh thịt heo \(mã VPF-000216/);
  assert.match(capturedBody.system_instruction.parts[0].text, /Năng lượng: 547 kcal/);
  assert.equal(JSON.stringify(capturedBody).includes('profile'), false);
  assert.deepEqual(capturedBody.contents, [
    { role: 'user', parts: [{ text: 'món bánh canh thịt heo có các chỉ số dinh dưỡng thế nào' }] },
  ]);
  assert.equal(reply.includes('**'), false);
  assert.match(reply, /- Năng lượng: 547 kcal/);
});

test('handles malformed Gemini output and quota errors safely without leaking secrets', async () => {
  assert.throws(() => extractGeminiResponseText({ candidates: [] }), AssistantProviderError);
  assert.throws(
    () => extractGeminiResponseText({ candidates: [{ content: { parts: [{ text: 'x'.repeat(4001) }] } }] }),
    AssistantProviderError,
  );

  const quotaLimited = createAssistantProvider({
    config: geminiConfig,
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'synthetic-gemini-secret' } }) }),
  });
  await assert.rejects(
    () => quotaLimited.generateReply([{ role: 'user', content: 'hello' }]),
    error => error instanceof AssistantProviderError
      && error.code === 'ASSISTANT_PROVIDER_UNAVAILABLE'
      && !error.message.includes('synthetic-gemini-secret'),
  );
});
