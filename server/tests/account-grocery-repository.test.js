const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createAccountGroceryRepository } = require('../src/repositories/account-grocery-repository');

function fixtureDb() {
  const rows = {
    shopping_lists: [{ id: 'list-a', user_id: 'user-a', source_plan_id: 'plan-a', request_key: 'grocery-intent-a1', is_current: true, created_at: '2026-11-24T00:00:00.000Z', updated_at: '2026-11-24T00:00:00.000Z' }],
    shopping_list_items: [{ id: 'item-a', list_id: 'list-a', food_id: 'synthetic-test-source:12345', name: 'Rice', amount: 300, unit: 'g', purchased: false, source: { id: 'synthetic-test-source', recordId: '12345', edition: '2025-04-01' }, catalog_version: 'synthetic-test-v1', created_at: '2026-11-24T00:00:00.000Z', updated_at: '2026-11-24T00:00:00.000Z' }],
    pantry_items: [{ id: 'pantry-a', user_id: 'user-a', food_id: 'synthetic-test-source:12345', name: 'Rice', amount: 200, unit: 'g', source: { id: 'synthetic-test-source', recordId: '12345' }, catalog_version: 'synthetic-test-v1', created_at: '2026-11-24T00:00:00.000Z', updated_at: '2026-11-24T00:00:00.000Z' }],
  };
  const calls = [];
  let rpcValue = 'list-a';
  const db = {
    rows,
    calls,
    setRpcValue(value) { rpcValue = value; },
    async rpc(name, args) { calls.push({ type: 'rpc', name, args }); return { data: rpcValue, error: null }; },
    from(table) {
      const tableRows = rows[table];
      assert.ok(tableRows, `unexpected table ${table}`);
      const query = { filters: [], operation: 'select', payload: null, page: null };
      query.select = () => query;
      query.eq = (key, value) => { query.filters.push(row => row[key] === value); return query; };
      query.order = () => query;
      query.range = (from, to) => { query.page = [from, to]; return query; };
      query.insert = payload => { query.operation = 'insert'; query.payload = payload; return query; };
      query.update = payload => { query.operation = 'update'; query.payload = payload; return query; };
      query.delete = () => { query.operation = 'delete'; return query; };
      query.order = () => query;
      query.matches = row => query.filters.every(filter => filter(row));
      query.maybeSingle = async () => {
        calls.push({ type: query.operation, table, filters: query.filters.length });
        const index = tableRows.findIndex(query.matches);
        if (index < 0) return { data: null, error: null };
        if (query.operation === 'update') tableRows[index] = { ...tableRows[index], ...query.payload };
        if (query.operation === 'delete') return { data: tableRows.splice(index, 1)[0], error: null };
        return { data: tableRows[index], error: null };
      };
      query.single = async () => {
        calls.push({ type: query.operation, table, payload: query.payload });
        const row = { id: `${table}-new`, created_at: '2026-11-24T00:00:00.000Z', updated_at: '2026-11-24T00:00:00.000Z', ...query.payload };
        tableRows.push(row);
        return { data: row, error: null };
      };
      query.then = (resolve, reject) => {
        const matchingRows = tableRows.filter(query.matches);
        const data = query.page ? matchingRows.slice(query.page[0], query.page[1] + 1) : matchingRows;
        return Promise.resolve({ data, count: matchingRows.length, error: null }).then(resolve, reject);
      };
      return query;
    },
  };
  return db;
}

test('shopping lists derive creation from a plan ID RPC and replay the owner snapshot', async () => {
  const db = fixtureDb();
  const repo = createAccountGroceryRepository();
  const created = await repo.createFromPlan({ db, userId: 'user-a', savedPlanId: 'plan-new', requestKey: 'grocery-intent-new1' });
  assert.equal(created.list.id, 'list-a');
  assert.equal(created.list.items[0].source.recordId, '12345');
  assert.ok(db.calls.some(call => call.type === 'rpc' && call.name === 'replace_shopping_list_from_plan'
    && call.args.p_saved_plan_id === 'plan-new' && call.args.p_request_key === 'grocery-intent-new1'));

  const replay = await repo.createFromPlan({ db, userId: 'user-a', savedPlanId: 'plan-a', requestKey: 'grocery-intent-a1' });
  assert.equal(replay.replayed, true);
  assert.equal(replay.list.items[0].id, 'item-a');
  await assert.rejects(repo.createFromPlan({ db, userId: 'user-a', savedPlanId: 'plan-other', requestKey: 'grocery-intent-a1' }), error => error.status === 409 && error.code === 'IDEMPOTENCY_CONFLICT');
});

test('current list and pantry repository operations scope owner and parent list IDs', async () => {
  const db = fixtureDb();
  const repo = createAccountGroceryRepository();
  assert.equal((await repo.getCurrent({ db, userId: 'user-b' })), null);
  const result = await repo.getCurrent({ db, userId: 'user-a' });
  assert.equal(result.items[0].id, 'item-a');
  const changed = await repo.updateShoppingItem({ db, userId: 'user-a', itemId: 'item-a', patch: { purchased: true } });
  assert.equal(changed.purchased, true);
  assert.equal(await repo.deleteShoppingItem({ db, userId: 'user-b', itemId: 'item-a' }), false);
  const pantry = await repo.listPantry({ db, userId: 'user-a' });
  assert.equal(pantry.items[0].source.recordId, '12345');
  assert.deepEqual({ total: pantry.total, limit: pantry.limit, offset: pantry.offset }, { total: 1, limit: 100, offset: 0 });
  assert.equal((await repo.updatePantryItem({ db, userId: 'user-b', itemId: 'pantry-a', patch: { amount: 500, unit: 'g' } })), null);
  assert.equal(await repo.deletePantryItem({ db, userId: 'user-b', itemId: 'pantry-a' }), false);
  assert.ok(db.calls.some(call => call.type === 'update' && call.table === 'shopping_list_items' && call.filters === 2));
});

test('grocery migration gives all persisted rows account ownership and transactional plan-derived list replacement', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202611240004_account_grocery.sql'), 'utf8');
  assert.match(migration, /shopping_lists_one_current_per_owner/i);
  assert.match(migration, /references auth\.users \(id\) on delete cascade/i);
  assert.match(migration, /for select to authenticated using \(user_id = \(select auth\.uid\(\)\)\)/i);
  assert.match(migration, /create or replace function public\.replace_shopping_list_from_plan/i);
  assert.match(migration, /saved\.id = p_saved_plan_id and saved\.user_id = v_owner/i);
  assert.match(migration, /security definer\s+set search_path = ''/i);
  assert.match(migration, /create or replace function public\.clear_current_shopping_list/i);
  assert.match(migration, /shopping_list_items_enforce_cap/i);
  assert.match(migration, /v_item_count >= 100/i);
  assert.match(migration, /shopping_list_items[\s\S]*?for select to authenticated using \(exists/i);
});

test('forward source migration accepts namespaced records and retains plan provenance in grocery snapshots', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202611260001_generalize_food_source_constraints.sql'), 'utf8');
  assert.match(migration, /meal_entries_food_id_check[\s\S]*?\^\[a-z\]\[a-z0-9-\]/i);
  assert.match(migration, /shopping_list_items_food_id_check[\s\S]*?\^\[a-z\]\[a-z0-9-\]/i);
  assert.match(migration, /pantry_items_food_id_check[\s\S]*?custom:/i);
  assert.match(migration, /replace_shopping_list_from_plan[\s\S]*?'id', max\(portion\.value->'provenance'->>'sourceId'\)/i);
});

test('recipe ingredient migration uses purchasable nested ingredients and omits assumed household staples', () => {
  const migration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612060002_recipe_ingredients_in_shopping.sql'), 'utf8');
  assert.match(migration, /recipeIngredients/);
  assert.match(migration, /groceryEligible'\s*=\s*'true'/);
  assert.match(migration, /stockPolicy'\s*=\s*'tracked'/);
  assert.match(migration, /shoppingAmount/);
  assert.match(migration, /shoppingUnit/);
  assert.match(migration, /where jsonb_typeof\(portion\.value->'recipeIngredients'\) is distinct from 'array'/i);
  assert.match(migration, /security definer\s+set search_path = ''/i);
});

test('addShoppingItem auto-initializes a manual shopping list via RPC when the account has no current list', async () => {
  const db = fixtureDb();
  db.rows.shopping_lists.length = 0;
  db.rows.shopping_list_items.length = 0;
  const originalRpc = db.rpc.bind(db);
  db.rpc = async (name, args) => {
    if (name === 'ensure_current_shopping_list') {
      db.calls.push({ type: 'rpc', name, args });
      db.rows.shopping_lists.push({ id: 'list-manual', user_id: 'user-a', source_plan_id: null, request_key: 'manual:001', is_current: true, created_at: '2026-11-24T00:00:00.000Z', updated_at: '2026-11-24T00:00:00.000Z' });
      return { data: 'list-manual', error: null };
    }
    return originalRpc(name, args);
  };
  const repo = createAccountGroceryRepository();
  const created = await repo.addShoppingItem({
    db,
    userId: 'user-a',
    item: {
      foodId: 'vietnam-nin:VPF-000428-5',
      name: 'Chuối khô',
      amount: 100,
      unit: 'g',
      purchased: false,
      source: { id: 'vietnam-nin', recordId: 'VPF-000428-5', edition: 'online lookup snapshot' },
      catalogVersion: 'local-test-v1',
    },
  });
  assert.equal(created.foodId, 'vietnam-nin:VPF-000428-5');
  assert.ok(db.calls.some(call => call.type === 'rpc' && call.name === 'ensure_current_shopping_list'));
  assert.equal(db.rows.shopping_list_items[0].list_id, 'list-manual');
});

test('manual shopping list creation RPC and custom item migration enforce owner scoping and provenance', async () => {
  const db = fixtureDb();
  db.rows.shopping_lists.push({ id: 'list-manual', user_id: 'user-a', source_plan_id: null, request_key: 'grocery-manual-1', is_current: true, created_at: '2026-12-02T00:00:00.000Z', updated_at: '2026-12-02T00:00:00.000Z' });
  db.setRpcValue('list-manual');
  const repo = createAccountGroceryRepository();
  const created = await repo.createManual({ db, userId: 'user-a', requestKey: 'grocery-manual-new' });
  assert.equal(created.list.id, 'list-manual');
  assert.ok(db.calls.some(call => call.type === 'rpc' && call.name === 'create_manual_shopping_list' && call.args.p_request_key === 'grocery-manual-new'));
  const replayed = await repo.createManual({ db, userId: 'user-a', requestKey: 'grocery-manual-1' });
  assert.equal(replayed.replayed, true);
  await assert.rejects(repo.createManual({ db, userId: 'user-a', requestKey: 'grocery-intent-a1' }), error => error.status === 409 && error.code === 'IDEMPOTENCY_CONFLICT');

  const migration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612020001_manual_grocery_and_pantry_sync.sql'), 'utf8');
  assert.match(migration, /shopping_list_items_food_id_check[\s\S]*?custom:\[a-f0-9\]\{64\}/i);
  assert.match(migration, /shopping_list_items_source_check[\s\S]*?USER-ENTERED/i);
  assert.match(migration, /create or replace function public\.create_manual_shopping_list/i);
  assert.match(migration, /security definer\s+set search_path = ''/i);
});

test('upsertShoppingItems merges compatible quantities, surfaces unit conflicts, and syncPurchasedToPantry invokes atomic RPC', async () => {
  const db = fixtureDb();
  const repo = createAccountGroceryRepository();

  const merged = await repo.upsertShoppingItems({
    db,
    userId: 'user-a',
    items: [
      {
        foodId: 'synthetic-test-source:12345',
        name: 'Rice',
        amount: 1,
        unit: 'kg',
        source: { id: 'synthetic-test-source', recordId: '12345', edition: '2025-04-01' },
        catalogVersion: 'synthetic-test-v1',
      },
      {
        foodId: 'vietnam-nin:VEG-1',
        name: 'Rau muống',
        amount: 2,
        unit: 'bunch',
        source: { id: 'vietnam-nin', recordId: 'VEG-1', edition: '2025-04-01' },
        catalogVersion: 'local-1',
      },
    ],
  });
  assert.equal(merged.conflicts.length, 0);
  assert.equal(merged.list.items.find(item => item.foodId === 'synthetic-test-source:12345').amount, 1.3);
  assert.equal(merged.list.items.find(item => item.foodId === 'synthetic-test-source:12345').unit, 'kg');
  assert.equal(merged.list.items.find(item => item.foodId === 'vietnam-nin:VEG-1').unit, 'bunch');

  const conflict = await repo.upsertShoppingItems({
    db,
    userId: 'user-a',
    items: [
      {
        foodId: 'vietnam-nin:VEG-1',
        name: 'Rau muống',
        amount: 500,
        unit: 'g',
        source: { id: 'vietnam-nin', recordId: 'VEG-1', edition: '2025-04-01' },
        catalogVersion: 'local-1',
      },
    ],
  });
  assert.equal(conflict.conflicts.length, 1);
  assert.equal(conflict.conflicts[0].existingUnit, 'bunch');
  assert.equal(conflict.conflicts[0].incomingUnit, 'g');

  db.setRpcValue({ syncedCount: 1, skippedConflicts: [] });
  const synced = await repo.syncPurchasedToPantry({ db, userId: 'user-a', overwriteIncompatible: false });
  assert.equal(synced.syncedCount, 1);
  assert.deepEqual(synced.skippedConflicts, []);
  assert.ok(db.calls.some(call => call.type === 'rpc' && call.name === 'sync_purchased_shopping_items_to_pantry' && call.args.p_overwrite_incompatible === false));

  const syncMigration = fs.readFileSync(path.join(__dirname, '../../supabase/migrations/202612040004_grocery_batch_sync_and_upsert.sql'), 'utf8');
  assert.match(syncMigration, /create or replace function public\.sync_purchased_shopping_items_to_pantry/i);
  assert.match(syncMigration, /security definer\s+set search_path = ''/i);
  assert.match(syncMigration, /grant execute on function public\.sync_purchased_shopping_items_to_pantry\(boolean\) to authenticated/i);
});
