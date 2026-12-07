import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from './ScalableText';
import AppIcon from './AppIcon';
import { colors, radius } from '../../theme/tokens';

export function formatConstraintRange(range, unit) {
  if (!range || typeof range !== 'object') return 'Chưa đặt giới hạn';
  const suffix = unit ? ` ${unit}` : '';
  const hasMin = range.min !== undefined && range.min !== null;
  const hasMax = range.max !== undefined && range.max !== null;
  if (hasMin && hasMax) {
    if (range.min === range.max) return `${range.min}${suffix}`;
    return `${range.min}–${range.max}${suffix}`;
  }
  if (hasMax) return `≤ ${range.max}${suffix}`;
  if (hasMin) return `≥ ${range.min}${suffix}`;
  return 'Chưa đặt giới hạn';
}

export function applyConfirmedLabChangesToProfile(profile, selectedChanges) {
  const base = profile && typeof profile === 'object' ? profile : {};
  const nextHardLimits = { ...(base.hardLimits && typeof base.hardLimits === 'object' ? base.hardLimits : {}) };
  for (const change of Array.isArray(selectedChanges) ? selectedChanges : []) {
    if (!change?.nutrient || !change?.after || typeof change.after !== 'object') continue;
    const range = {};
    if (change.after.min !== undefined && change.after.min !== null) range.min = Number(change.after.min);
    if (change.after.max !== undefined && change.after.max !== null) range.max = Number(change.after.max);
    if (Object.keys(range).length > 0) {
      nextHardLimits[change.nutrient] = range;
    }
  }
  const hasHardLimits = Object.keys(nextHardLimits).length > 0;
  return {
    ...base,
    mode: hasHardLimits ? 'patient' : (base.mode || 'healthy'),
    hardLimits: nextHardLimits,
    medicalLimitsConfirmed: hasHardLimits ? true : Boolean(base.medicalLimitsConfirmed),
  };
}

export default function LabNutritionProposalCard({
  analysis,
  busy = false,
  error = '',
  applying = false,
  applied = false,
  applyError = '',
  onRetry,
  onConfirm,
  onDismiss,
}) {
  const changes = Array.isArray(analysis?.changes) ? analysis.changes : [];
  const [selectedMap, setSelectedMap] = useState({});

  useEffect(() => {
    const initial = {};
    for (const item of changes) {
      if (item?.nutrient) initial[item.nutrient] = true;
    }
    setSelectedMap(initial);
  }, [analysis]);

  const selectedChanges = changes.filter(item => selectedMap[item.nutrient]);

  function toggleChange(nutrient) {
    if (applied || applying) return;
    setSelectedMap(current => ({ ...current, [nutrient]: !current[nutrient] }));
  }

  if (!busy && !error && !analysis) return null;

  return (
    <View testID="lab-nutrition-proposal-card" style={styles.card}>
      <View style={styles.headerRow}>
        <AppIcon name="sparkles" size={18} color={colors.primaryDark} />
        <Text style={styles.title}>Phân tích AI · Đề xuất điều chỉnh dinh dưỡng</Text>
      </View>

      {busy && (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.copy}>AI đang phân tích kết quả xét nghiệm máu để đề xuất điều chỉnh chỉ số dinh dưỡng…</Text>
        </View>
      )}

      {!!error && !busy && (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
          {typeof onRetry === 'function' && (
            <TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={onRetry}>
              <Text style={styles.retryText}>Thử phân tích lại</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {analysis && !busy && (
        <>
          {!!analysis.summary && <Text style={styles.summary}>{analysis.summary}</Text>}

          {changes.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.copy}>Không có thay đổi ràng buộc dinh dưỡng nào cần áp dụng dựa trên kết quả xét nghiệm hiện tại.</Text>
            </View>
          ) : (
            <View style={styles.changeList}>
              <Text style={styles.listHeading}>Danh sách thay đổi đề xuất ({selectedChanges.length}/{changes.length} đã chọn)</Text>
              {changes.map(item => {
                const checked = Boolean(selectedMap[item.nutrient]);
                return (
                  <TouchableOpacity
                    key={item.nutrient}
                    accessibilityRole="checkbox"
                    accessibilityLabel={`Chọn thay đổi ${item.label}`}
                    accessibilityState={{ checked, disabled: applied || applying }}
                    disabled={applied || applying}
                    style={[styles.changeItem, checked && styles.changeItemSelected]}
                    onPress={() => toggleChange(item.nutrient)}
                  >
                    <View style={styles.changeTopRow}>
                      <View style={[styles.checkbox, checked && styles.checkboxChecked]}>
                        {checked && <AppIcon name="check" size={14} color="white" />}
                      </View>
                      <Text style={styles.changeLabel}>{item.label}</Text>
                    </View>
                    <View style={styles.diffRow}>
                      <Text style={styles.beforeText}>{formatConstraintRange(item.before, item.unit)}</Text>
                      <Text style={styles.arrowText}>→</Text>
                      <Text style={styles.afterText}>{formatConstraintRange(item.after, item.unit)}</Text>
                    </View>
                    {!!item.reason && <Text style={styles.reasonText}>{item.reason}</Text>}
                    {Array.isArray(item.relatedMarkers) && item.relatedMarkers.length > 0 && (
                      <Text style={styles.markersText}>Chỉ số liên quan: {item.relatedMarkers.join(', ')}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}

              {!!applyError && (
                <Text accessibilityRole="alert" style={styles.errorText}>{applyError}</Text>
              )}

              {applied ? (
                <View style={styles.appliedBanner}>
                  <AppIcon name="check" size={16} color={colors.success} />
                  <Text style={styles.appliedText}>Đã xác nhận và cập nhật ràng buộc dinh dưỡng vào hồ sơ.</Text>
                </View>
              ) : (
                <View style={styles.actionRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityState={{ disabled: applying || selectedChanges.length === 0 }}
                    disabled={applying || selectedChanges.length === 0}
                    style={[styles.confirmButton, (applying || selectedChanges.length === 0) && styles.disabled]}
                    onPress={() => onConfirm?.(selectedChanges)}
                  >
                    {applying
                      ? <ActivityIndicator color="white" />
                      : <Text style={styles.confirmButtonText}>Xác nhận áp dụng thay đổi</Text>}
                  </TouchableOpacity>
                  {typeof onDismiss === 'function' && (
                    <TouchableOpacity
                      accessibilityRole="button"
                      disabled={applying}
                      style={styles.dismissButton}
                      onPress={onDismiss}
                    >
                      <Text style={styles.dismissButtonText}>Bỏ qua</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          )}

          {!!analysis.disclaimer && <Text style={styles.disclaimer}>{analysis.disclaimer}</Text>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 14,
    padding: 14,
    borderRadius: 16,
    backgroundColor: '#F2F7FF',
    borderWidth: 1.5,
    borderColor: '#BDD4FF',
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { flex: 1, color: colors.primaryDark, fontSize: 15, fontWeight: '800' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  copy: { flex: 1, color: colors.muted, fontSize: 13, lineHeight: 19 },
  summary: { color: colors.text, fontSize: 13, lineHeight: 20, marginTop: 8 },
  errorBox: { marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: '#FFF2F2' },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  retryButton: { marginTop: 8, alignSelf: 'flex-start', paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: '#FFE1E1' },
  retryText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  emptyBox: { marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: 'white' },
  changeList: { marginTop: 12, gap: 8 },
  listHeading: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  changeItem: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  changeItemSelected: {
    borderColor: colors.primary,
    backgroundColor: '#F8FBFF',
  },
  changeTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'white',
  },
  checkboxChecked: { backgroundColor: colors.primary },
  changeLabel: { color: colors.text, fontSize: 14, fontWeight: '800' },
  diffRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  beforeText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  arrowText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  afterText: { color: '#15803D', fontSize: 14, fontWeight: '800' },
  reasonText: { color: colors.text, fontSize: 12, lineHeight: 18 },
  markersText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  confirmButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: '#15803D',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  confirmButtonText: { color: 'white', fontSize: 14, fontWeight: '800' },
  dismissButton: {
    minHeight: 48,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: '#E5ECF8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  appliedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#E9FBF0',
    marginTop: 4,
  },
  appliedText: { flex: 1, color: '#15803D', fontSize: 13, fontWeight: '700' },
  disclaimer: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 10 },
});
