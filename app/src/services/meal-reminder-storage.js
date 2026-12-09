import * as SecureStore from './secure-storage';
import {
  DEFAULT_MEAL_REMINDER_SETTINGS,
  normalizeMealReminderSettings,
} from '../features/notifications/meal-reminder-model.cjs';

const SETTINGS_PREFIX = 'nutrition-assistant.meal-reminder-settings.v1.';
const STATE_PREFIX = 'nutrition-assistant.meal-reminder-state.v1.';
const MAX_STORED_ITEMS = 50;
const MAX_DELIVERED_KEYS = 32;

function accountScope(accountId) {
  if (typeof accountId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(accountId)) return accountId;
  return 'default';
}

function settingsKey(accountId) {
  return SETTINGS_PREFIX + accountScope(accountId);
}

function stateKey(accountId) {
  return STATE_PREFIX + accountScope(accountId);
}

function normalizeState(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const items = Array.isArray(source.items)
    ? source.items.filter(item => item && typeof item.id === 'string' && typeof item.title === 'string').slice(0, MAX_STORED_ITEMS)
    : [];
  const deliveredKeys = Array.isArray(source.deliveredKeys)
    ? source.deliveredKeys.filter(key => typeof key === 'string').slice(-MAX_DELIVERED_KEYS)
    : [];
  return { items, deliveredKeys };
}

export async function loadMealReminderSettings(accountId) {
  const raw = await SecureStore.getItemAsync(settingsKey(accountId));
  if (!raw) return normalizeMealReminderSettings(DEFAULT_MEAL_REMINDER_SETTINGS);
  try {
    return normalizeMealReminderSettings(JSON.parse(raw));
  } catch {
    await SecureStore.deleteItemAsync(settingsKey(accountId));
    return normalizeMealReminderSettings(DEFAULT_MEAL_REMINDER_SETTINGS);
  }
}

export async function saveMealReminderSettings(accountId, settings) {
  const normalized = normalizeMealReminderSettings(settings);
  await SecureStore.setItemAsync(settingsKey(accountId), JSON.stringify(normalized));
  return normalized;
}

export async function loadMealReminderState(accountId) {
  const raw = await SecureStore.getItemAsync(stateKey(accountId));
  if (!raw) return { items: [], deliveredKeys: [] };
  try {
    return normalizeState(JSON.parse(raw));
  } catch {
    await SecureStore.deleteItemAsync(stateKey(accountId));
    return { items: [], deliveredKeys: [] };
  }
}

export async function appendMealReminderItems(accountId, newItems, newDeliveredKeys = []) {
  const current = await loadMealReminderState(accountId);
  const existingIds = new Set(current.items.map(item => item.id));
  const mergedItems = [
    ...newItems.filter(item => item && !existingIds.has(item.id)),
    ...current.items,
  ].slice(0, MAX_STORED_ITEMS);
  const mergedKeys = Array.from(new Set([...current.deliveredKeys, ...newDeliveredKeys])).slice(-MAX_DELIVERED_KEYS);
  const next = { items: mergedItems, deliveredKeys: mergedKeys };
  await SecureStore.setItemAsync(stateKey(accountId), JSON.stringify(next));
  return next;
}

export async function clearDeliveredMealKey(accountId, deliveryKey) {
  const current = await loadMealReminderState(accountId);
  if (!current.deliveredKeys.includes(deliveryKey)) return current;
  const next = {
    items: current.items,
    deliveredKeys: current.deliveredKeys.filter(key => key !== deliveryKey),
  };
  await SecureStore.setItemAsync(stateKey(accountId), JSON.stringify(next));
  return next;
}

export async function markMealReminderRead(accountId, itemId) {
  const current = await loadMealReminderState(accountId);
  const readAt = new Date().toISOString();
  const next = {
    ...current,
    items: current.items.map(item => (item.id === itemId && !item.readAt ? { ...item, readAt } : item)),
  };
  await SecureStore.setItemAsync(stateKey(accountId), JSON.stringify(next));
  return next;
}

export async function markAllMealRemindersRead(accountId) {
  const current = await loadMealReminderState(accountId);
  const readAt = new Date().toISOString();
  const next = {
    ...current,
    items: current.items.map(item => (item.readAt ? item : { ...item, readAt })),
  };
  await SecureStore.setItemAsync(stateKey(accountId), JSON.stringify(next));
  return next;
}
