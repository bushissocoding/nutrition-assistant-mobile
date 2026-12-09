import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import MotionPressable from '../../shared/components/MotionPressable';
import ScreenHeader from '../../shared/components/ScreenHeader';
import * as Notifications from '../../services/notifications';
import { api } from '../../services/api';
import {
  loadMealReminderState,
  markAllMealRemindersRead,
  markMealReminderRead,
} from '../../services/meal-reminder-storage';
import { colors, radius, spacing } from '../../theme/tokens';

const KIND_PRESENTATION = {
  assistant: { icon: 'message-circle', route: 'chat' },
  nutrition: { icon: 'soup', route: 'home' },
  system: { icon: 'bell', route: 'home' },
};

function dayStart(date) { return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); }

export function notificationGroup(createdAt, now = new Date()) {
  const created = new Date(createdAt);
  if (!Number.isFinite(created.getTime())) return 'older';
  const ageInDays = Math.floor((dayStart(now) - dayStart(created)) / 86400000);
  if (ageInDays <= 0) return 'today';
  if (ageInDays === 1) return 'yesterday';
  if (ageInDays < 7) return 'week';
  return 'older';
}

function formatNotificationTimestamp(createdAt) {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = value => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function NotificationsScreen({ accountId, onNavigate, onBack, mealReminderVersion = 0 }) {
  const [items, setItems] = useState([]);
  const [period, setPeriod] = useState('all');
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState(null);
  const itemsRef = useRef([]);
  const requestVersion = useRef(0);

  const load = useCallback(async ({ append = false } = {}) => {
    if (!accountId) { itemsRef.current = []; setItems([]); setLoading(false); return; }
    const version = ++requestVersion.current;
    const offset = append ? itemsRef.current.length : 0;
    if (append) setLoadingMore(true); else setLoading(true);
    setError('');
    try {
      const mealState = append ? null : await loadMealReminderState(accountId).catch(() => ({ items: [] }));
      const localItems = Array.isArray(mealState?.items) ? mealState.items : [];
      if (!append && version === requestVersion.current && localItems.length > 0) {
        itemsRef.current = localItems;
        setItems(localItems);
      }
      const result = await api.getMyNotifications({ limit: 50, offset, unread: false });
      const nextItems = Array.isArray(result?.items) ? result.items : [];
      if (version !== requestVersion.current) return;
      const merged = append
        ? [...itemsRef.current, ...nextItems]
        : [...localItems, ...nextItems].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      itemsRef.current = merged;
      setItems(merged);
      setHasMore(result?.pagination?.hasMore === true);
    } catch (cause) {
      if (version === requestVersion.current) setError(cause?.message || 'Không tải được thông báo của tài khoản.');
    } finally { if (version === requestVersion.current) { setLoading(false); setLoadingMore(false); } }
  }, [accountId]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    setItems([]);
    setPeriod('all');
    load();
  }, [accountId, load]);

  useEffect(() => {
    if (mealReminderVersion > 0) load();
  }, [mealReminderVersion, load]);

  useEffect(() => {
    const subscription = Notifications.addNotificationReceivedListener(() => load());
    return () => subscription?.remove?.();
  }, [load]);

  const visibleItems = useMemo(() => {
    const filtered = period === 'unread' ? items.filter(item => !item.readAt) : items;
    return filtered.map(item => ({ ...item, formattedDate: formatNotificationTimestamp(item.createdAt) }));
  }, [items, period]);

  async function openItem(item, explicitRoute) {
    const targetRoute = explicitRoute || item.actionRoute || KIND_PRESENTATION[item.kind]?.route || 'home';
    if (item.readAt) { onNavigate?.(targetRoute); return; }
    setActionId(item.id); setError('');
    try {
      if (item.source === 'local-meal-reminder') {
        await markMealReminderRead(accountId, item.id);
      } else {
        await api.markMyNotificationRead(item.id);
      }
      setItems(current => current.map(entry => entry.id === item.id ? { ...entry, readAt: new Date().toISOString() } : entry));
    } catch (cause) { setError(cause?.message || 'Không thể đồng bộ trạng thái đã đọc.'); }
    finally { setActionId(null); }
    onNavigate?.(targetRoute);
  }

  async function markAllRead() {
    const unreadItems = items.filter(item => !item.readAt);
    if (!unreadItems.length) return;
    setActionId('all'); setError('');
    try {
      const hasLocalUnread = unreadItems.some(item => item.source === 'local-meal-reminder');
      const hasRemoteUnread = unreadItems.some(item => item.source !== 'local-meal-reminder');
      await Promise.all([
        hasLocalUnread ? markAllMealRemindersRead(accountId) : Promise.resolve(),
        hasRemoteUnread ? api.markAllMyNotificationsRead() : Promise.resolve(),
      ]);
      const readAt = new Date().toISOString();
      setItems(current => current.map(item => item.readAt ? item : { ...item, readAt }));
    } catch (cause) { setError(cause?.message || 'Không thể đồng bộ trạng thái đã đọc.'); }
    finally { setActionId(null); }
  }

  return <View style={styles.screen}>
    <ScreenHeader
      title="Thông báo"
      onBack={onBack}
      centerAbsolute
      style={styles.header}
      right={<TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Đọc tất cả"
        disabled={loading || actionId !== null}
        style={styles.readAllButton}
        onPress={markAllRead}
      >
        <View style={styles.readAllIconCircle}>
          <AppIcon name="check-check" size={12} color={colors.primaryDark} />
        </View>
        <Text style={styles.readAllText}>{actionId === 'all' ? 'Đang lưu…' : 'Đọc tất cả'}</Text>
      </TouchableOpacity>}
    />
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <View accessibilityRole="tablist" style={styles.tabBar}>
      <MotionPressable
        accessibilityRole="tab"
        accessibilityLabel="Tất cả"
        accessibilityState={{ selected: period === 'all' }}
        haptic="selection"
        style={[styles.tabPill, period === 'all' && styles.tabPillActive]}
        onPress={() => setPeriod('all')}
      >
        <Text style={[styles.tabText, period === 'all' && styles.tabTextActive]}>Tất cả</Text>
      </MotionPressable>
      <MotionPressable
        accessibilityRole="tab"
        accessibilityLabel="Chưa đọc"
        accessibilityState={{ selected: period === 'unread' }}
        haptic="selection"
        style={[styles.tabPill, period === 'unread' && styles.tabPillActive]}
        onPress={() => setPeriod('unread')}
      >
        <Text style={[styles.tabText, period === 'unread' && styles.tabTextActive]}>Chưa đọc</Text>
      </MotionPressable>
    </View>
    {loading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.body}>Đang tải thông báo…</Text></View>}
    {!!error && <View style={styles.error}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text><TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={() => load()}><Text style={styles.retryText}>Thử tải lại</Text></TouchableOpacity></View>}
    {!loading && visibleItems.map(item => <View
      key={item.id}
      style={[styles.card, !item.readAt && styles.cardUnread]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${item.title}. ${item.readAt ? 'Đã đọc' : 'Chưa đọc'}`}
        accessibilityState={{ disabled: actionId === item.id }}
        style={styles.cardMain}
        disabled={actionId === item.id}
        onPress={() => openItem(item)}
      >
        <View style={[styles.icon, !item.readAt && styles.iconUnread]}>
          <AppIcon name={KIND_PRESENTATION[item.kind]?.icon || 'bell'} size={21} color={!item.readAt ? colors.primaryDark : colors.muted} />
        </View>
        <View style={styles.copy}>
          <View style={styles.cardTitleRow}>
            <Text numberOfLines={1} style={styles.cardTitle}>{item.title}</Text>
            <AppIcon name="chevron-right" size={18} color={colors.muted} />
          </View>
          <Text numberOfLines={2} style={styles.body}>{item.body}</Text>
          {!!item.formattedDate && <Text style={styles.date}>{item.formattedDate}</Text>}
        </View>
      </TouchableOpacity>
      {item.actionRoute === 'planner' && <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={item.actionLabel || 'Xem thực đơn'}
        disabled={actionId === item.id}
        style={styles.cardActionButton}
        onPress={() => openItem(item, 'planner')}
      >
        <AppIcon name="utensils" size={15} color={colors.surface} />
        <Text style={styles.cardActionText}>{item.actionLabel || 'Xem thực đơn'}</Text>
      </TouchableOpacity>}
    </View>)}
    {!loading && !visibleItems.length && <View style={styles.empty}><AppIcon name="bell-off" size={28} color={colors.success} /><Text style={styles.emptyTitle}>{period === 'unread' ? 'Không còn thông báo chưa đọc' : 'Chưa có thông báo'}</Text><Text style={styles.body}>Các cập nhật từ tài khoản và trợ lý dinh dưỡng sẽ xuất hiện tại đây.</Text></View>}
    {!loading && hasMore && <TouchableOpacity accessibilityRole="button" disabled={loadingMore} style={styles.loadMore} onPress={() => load({ append: true })}><Text style={styles.retryText}>{loadingMore ? 'Đang tải…' : 'Tải thông báo cũ hơn'}</Text></TouchableOpacity>}
  </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: 112 },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xs, backgroundColor: colors.surface },
  readAllButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: colors.softBlue },
  readAllIconCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: colors.primaryDark, alignItems: 'center', justifyContent: 'center' },
  readAllText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  tabBar: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.softBlue,
  },
  tabPill: {
    flex: 1,
    minHeight: 38,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabPillActive: { backgroundColor: colors.primary },
  tabText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  tabTextActive: { color: colors.surface },
  card: {
    minHeight: 96,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: 10,
    shadowColor: '#1D2C49',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  cardActionButton: {
    marginTop: 12,
    minHeight: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 14,
  },
  cardActionText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '800',
  },
  cardUnread: { backgroundColor: colors.surfaceMuted, borderColor: colors.selectionBorder },
  icon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#F2F4F7', alignItems: 'center', justifyContent: 'center' },
  iconUnread: { backgroundColor: colors.softBlue },
  copy: { flex: 1, minWidth: 0 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  body: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 4 },
  date: { color: '#8C96A6', fontSize: 12, marginTop: 6 },
  empty: { minHeight: 190, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  loading: { minHeight: 170, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9 },
  emptyTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 8, textAlign: 'center' },
  error: { marginTop: 12, padding: 12, borderRadius: 10, backgroundColor: '#FFF0F0' },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  retryButton: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 5 },
  retryText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  loadMore: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
});
