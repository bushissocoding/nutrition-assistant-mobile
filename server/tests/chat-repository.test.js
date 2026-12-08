const test = require('node:test');
const assert = require('node:assert/strict');
const { createChatRepository } = require('../src/repositories/chat-repository');

const patientId = '7f35a680-01cf-4db5-b92c-ea734130c17c';
const threadId = 'e0998ee1-15ec-4467-86de-a01f12a74871';
const turnId = '56a3227e-742e-4713-993c-3f78c41acd49';

function query(resolved, calls, table) {
  const builder = {};
  for (const name of ['select', 'eq', 'neq', 'order', 'limit']) builder[name] = (...args) => { calls.push([table, name, ...args]); return builder; };
  builder.maybeSingle = async () => resolved;
  builder.then = (resolve, reject) => Promise.resolve(resolved).then(resolve, reject);
  return builder;
}

test('assistant repository creates an owner thread, lists bounded turns and replays transaction RPC state', async () => {
  const calls = [];
  const db = {
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      if (name === 'get_or_create_assistant_thread') return { data: { threadId, aiConsent: true }, error: null };
      if (name === 'begin_assistant_turn') return { data: { threadId, turn: { id: turnId, status: 'pending' }, shouldGenerate: true }, error: null };
      return { data: { id: turnId, requestKey: turnId, userMessage: 'Hỏi', assistantMessage: 'Đã xong', status: 'completed', createdAt: '2026-01-01T00:00:00Z' }, error: null };
    },
    from(table) { return query({ data: [{ id: turnId, request_key: '56a3227e-742e-4713-993c-3f78c41acd49', user_message: 'Hỏi', assistant_message: 'Đáp', status: 'completed', created_at: '2026-01-01T00:00:00Z' }], error: null }, calls, table); },
  };
  const repository = createChatRepository();
  const thread = await repository.getAssistantThread({ db, userId: patientId });
  assert.equal(thread.threadId, threadId);
  assert.equal(thread.aiConsent, true);
  assert.equal(thread.turns[0].assistantMessage, 'Đáp');
  assert.deepEqual(await repository.beginAssistantTurn({ db, requestKey: turnId, userMessage: 'Hỏi' }), { threadId, turn: { id: turnId, status: 'pending' }, shouldGenerate: true });
  await repository.completeAssistantTurn({ db, turnId, message: 'Đã xong' });
  assert.equal(calls.find(call => call[1] === 'begin_assistant_turn')[2].p_user_message, 'Hỏi');
  assert.equal(calls.filter(call => call[0] === 'assistant_turns' && call[1] === 'limit')[0][2], 100);
});

test('assistant repository clears the owner assistant history through the RPC', async () => {
  const calls = [];
  const db = {
    async rpc(name, args) {
      calls.push([name, args]);
      return { data: { deletedCount: 4 }, error: null };
    },
  };
  const repository = createChatRepository();
  const result = await repository.clearAssistantHistory({ db });
  assert.deepEqual(result, { deletedCount: 4 });
  assert.deepEqual(calls, [['clear_assistant_history', undefined]]);
});
