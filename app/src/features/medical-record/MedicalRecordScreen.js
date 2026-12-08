import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { calculateAdultBmi, normalizeProfile } from '../profile/profile-model.cjs';
import { colors, radius } from '../../theme/tokens';
import { createAndShareMedicalRecord } from './medical-record-export';
import { api } from '../../services/api';
import { CONDITION_LABELS, useHospitalDietRecord } from '../profile/hospital-diet-display';
import { calculateHospitalDietReference, formatNutrientRange } from '../../../../shared/domain/hospital-diet-scaling.cjs';

function numberText(value, unit) { return value === '' || value == null ? 'Chưa nhập' : `${value} ${unit}`; }
const HEALTH_RECORD_PAGE_SIZE = 100;

function displayText(value, fallback) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  return fallback;
}

function normalizeRecordForDisplay(record, index) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const recordId = displayText(record.id, '');
  const results = Array.isArray(record.results) ? record.results.flatMap((result, resultIndex) => {
    if (!result || typeof result !== 'object' || Array.isArray(result)) return [];
    return [{
      id: displayText(result.id, `${recordId || `legacy-${index}`}-result-${resultIndex}`),
      name: displayText(result.name, 'Kết quả'),
      value: displayText(result.value, 'Chưa có dữ liệu'),
      unit: displayText(result.unit, ''),
      referenceRange: displayText(result.referenceRange, ''),
    }];
  }) : [];
  return {
    id: recordId || `legacy-record-${index}`,
    canAccess: Boolean(recordId),
    title: displayText(record.title, 'Hồ sơ xét nghiệm'),
    sourceDate: displayText(record.sourceDate, 'Chưa ghi ngày'),
    source: { available: record.source?.available === true },
    results,
  };
}

async function loadAllHealthRecords(isActive) {
  const records = [];
  let offset = 0;
  let total = null;

  while (isActive()) {
    const result = await api.getMyHealthRecords({ limit: HEALTH_RECORD_PAGE_SIZE, offset });
    if (!isActive()) return null;

    const page = Array.isArray(result?.items) ? result.items : [];
    if (Number.isSafeInteger(result?.total) && result.total >= 0) total = result.total;

    if (!page.length) {
      if (total !== null && offset < total) throw new Error('Không tải đủ danh sách hồ sơ xét nghiệm. Hãy thử lại.');
      break;
    }

    records.push(...page.map((record, index) => normalizeRecordForDisplay(record, offset + index)).filter(Boolean));
    offset += page.length;
    if (total !== null ? offset >= total : page.length < HEALTH_RECORD_PAGE_SIZE) break;
  }

  return records;
}

export default function MedicalRecordScreen({ profile, account, onBack, onNavigate, onScanBloodTest }) {
  const [showPreview, setShowPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState(null);
  const [records, setRecords] = useState([]);
  const [recordsLoading, setRecordsLoading] = useState(Boolean(account?.id));
  const [recordsError, setRecordsError] = useState('');
  const [recordsVersion, setRecordsVersion] = useState(0);
  const [sourcePreview, setSourcePreview] = useState(null);
  const [recordActionBusy, setRecordActionBusy] = useState(null);
  const normalized = normalizeProfile(profile);
  const hospitalDietRecord = useHospitalDietRecord(normalized);
  const conditionLabel = hospitalDietRecord?.displayName || CONDITION_LABELS[normalized.conditionType] || 'Chưa khai báo';
  const dietReference = hospitalDietRecord ? calculateHospitalDietReference(hospitalDietRecord, normalized) : null;
  const bmi = calculateAdultBmi(normalized);
  const dynamicReferenceRows = (dietReference?.dynamicNutrients || []).map(item => `${item.label}: ${formatNutrientRange(item)}`);
  const fixedReferenceRows = (dietReference?.fixedNutrients || []).map(item => `${item.label}: ${formatNutrientRange(item)}`);
  const weightBasisSummary = dietReference
    ? (dietReference.weightBasis.canScale
      ? `Quy đổi theo ${dietReference.weightBasis.basisLabel}: ${dietReference.weightBasis.weightKg} kg (so với mức gốc 50–55 kg, hệ số ×${dietReference.weightBasis.scaleFactor}). Chỉ mang tính tham khảo, không phải chỉ định y tế.`
      : dietReference.weightBasis.reason)
    : null;
  const allergyLabels = normalized.allergies.length ? normalized.allergies.join(', ') : 'Chưa có mục cần tránh được ghi nhận';
  useEffect(() => {
    if (!account?.id) { setRecordsLoading(false); return undefined; }
    let active = true;
    setRecordsLoading(true); setRecordsError(''); setRecords([]);
    loadAllHealthRecords(() => active).then(result => {
      if (active && result) setRecords(result);
    }).catch(error => {
      if (active) setRecordsError(error?.message || 'Không tải được hồ sơ xét nghiệm.');
    }).finally(() => { if (active) setRecordsLoading(false); });
    return () => { active = false; };
  }, [account?.id, recordsVersion]);

  const healthResultLines = records.flatMap(record => [
    `${record.title} · ${record.sourceDate || 'Chưa ghi ngày'}`,
    ...(record.results || []).map(result => `  ${result.name}: ${result.value}${result.unit ? ` ${result.unit}` : ''}${result.referenceRange ? ` · khoảng tham chiếu do người dùng ghi: ${result.referenceRange}` : ''}`),
  ]);
  const preview = [
    'HỒ SƠ SỨC KHỎE DO NGƯỜI DÙNG CUNG CẤP',
    `Tuổi: ${numberText(normalized.age, 'tuổi')}`,
    `Chiều cao: ${numberText(normalized.heightCm, 'cm')}`,
    `Cân nặng: ${numberText(normalized.weightKg, 'kg')}`,
    `BMI tham khảo: ${bmi ?? 'Chưa tính được'}`,
    `Thực phẩm cần tránh: ${allergyLabels}`,
    `Bệnh lý / tình trạng tự khai báo (không phải chẩn đoán): ${conditionLabel}`,
    `Mã chế độ ăn bệnh viện tham khảo do người dùng chọn (không phải chẩn đoán hay chỉ định): ${normalized.hospitalDietCode || 'Chưa chọn'}`,
    ...(dietReference?.tdeeClassification?.tdeeKcal != null ? [`Phân nhóm BT theo TDEE ước tính (Mifflin-St Jeor): ~${dietReference.tdeeClassification.tdeeKcal} kcal/ngày (${dietReference.tdeeClassification.code})`] : []),
    ...(dynamicReferenceRows.length ? [`Chỉ số động tham khảo (QĐ 2879, quy đổi theo cân nặng): ${dynamicReferenceRows.join(' · ')}`] : []),
    ...(fixedReferenceRows.length ? [`Chỉ số cố định tham khảo (QĐ 2879): ${fixedReferenceRows.join(' · ')}`] : []),
    'Kết quả xét nghiệm đã lưu:',
    ...(healthResultLines.length ? healthResultLines : ['Chưa có kết quả xét nghiệm đã lưu.']),
    'Giá trị là nội dung người dùng xác nhận đã phiên âm, chưa được kiểm tra y tế; không phải chẩn đoán hay điều trị.',
  ].join('\n');

  async function previewSource(recordId) {
    setRecordActionBusy(recordId); setRecordsError('');
    try {
      const result = await api.getMyHealthRecordSource(recordId);
      if (!result?.source?.url) throw new Error('Máy chủ chưa cấp liên kết ảnh tạm thời.');
      setSourcePreview({ recordId, url: result.source.url, mimeType: result.source.mimeType });
    } catch (error) { setRecordsError(error?.message || 'Không tải được ảnh nguồn.'); }
    finally { setRecordActionBusy(null); }
  }

  function confirmDeleteRecord(record) {
    Alert.alert('Xóa hồ sơ xét nghiệm?', 'Ảnh nguồn và các giá trị của hồ sơ này sẽ bị xóa khỏi tài khoản.', [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Xóa hồ sơ', style: 'destructive', onPress: async () => {
        setRecordActionBusy(record.id); setRecordsError('');
        try { await api.deleteMyHealthRecord(record.id); setRecords(current => current.filter(item => item.id !== record.id)); if (sourcePreview?.recordId === record.id) setSourcePreview(null); }
        catch (error) { setRecordsError(error?.message || 'Không xóa được hồ sơ.'); }
        finally { setRecordActionBusy(null); }
      } },
    ]);
  }

  async function exportPdf() {
    if (exporting || recordsLoading || (account?.id && recordsError)) return;
    setExporting(true);
    setExportFeedback(null);
    try {
      if (Platform.OS === 'web') {
        const error = new Error('Xuất và chia sẻ PDF cục bộ hiện chỉ hỗ trợ trên ứng dụng iOS hoặc Android.');
        error.code = 'SHARING_UNAVAILABLE';
        throw error;
      }
      await createAndShareMedicalRecord(preview, {
        printToFileAsync: Print.printToFileAsync,
        isSharingAvailable: Sharing.isAvailableAsync,
        shareAsync: Sharing.shareAsync,
      });
      setExportFeedback({ type: 'success', message: 'Đã tạo PDF cục bộ và mở bảng chia sẻ.' });
    } catch (error) {
      setExportFeedback({ type: 'error', message: error?.message || 'Không xuất được PDF. Hãy thử lại.' });
    } finally {
      setExporting(false);
    }
  }

  const recordsUnavailable = recordsLoading || Boolean(account?.id && recordsError);

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <ScreenHeader title="Hồ sơ y tế" onBack={onBack} style={styles.header} />
    <Text style={styles.disclaimer}>HỒ SƠ DO NGƯỜI DÙNG CUNG CẤP · Chỉ tài khoản của bạn mới có quyền truy cập.</Text>
    <View style={styles.identity}><View style={styles.avatar}><AppIcon name="heart" size={19} /></View><View style={{ flex: 1 }}><Text style={styles.personName}>{normalized.username || account?.email || 'Hồ sơ cá nhân'}</Text><Text style={styles.personMeta}>Thông tin sức khỏe bạn đã nhập</Text></View><TouchableOpacity accessibilityRole="button" onPress={() => onNavigate?.('profile-setup')} style={{ minWidth: 54, minHeight: 54, justifyContent: 'center', alignItems: 'center' }}><Text style={styles.edit}>Sửa</Text></TouchableOpacity></View>
    <Section title="Chỉ số nhân trắc">
      <View style={styles.metricRow}><Metric label="Chiều cao" value={numberText(normalized.heightCm, 'cm')} /><Metric label="Cân nặng" value={numberText(normalized.weightKg, 'kg')} /><Metric label="Tuổi" value={numberText(normalized.age, '')} /></View>
      <View style={styles.bmiRow}><Text style={styles.bmiLabel}>BMI tham khảo</Text><Text style={styles.bmiValue}>{bmi ?? '—'}{bmi != null && <Text style={styles.bmiUnit}> kg/m²</Text>}</Text><View style={styles.bmiTrack}><View style={[styles.bmiFill, { width: `${Math.min(100, Math.max(8, (bmi || 0) / 40 * 100))}%` }]} /></View><Text style={styles.muted}>Chỉ số tham khảo, không phải kết luận sức khỏe.</Text></View>
    </Section>
    <Section title="Bệnh lý / tình trạng đã nhập">
      <Text style={styles.condition}>{conditionLabel}</Text>
      <Text style={styles.muted}>Thông tin do người dùng tự khai báo, không phải chẩn đoán.</Text>
      {normalized.hospitalDietCode ? <Text style={styles.muted}>Mã chế độ ăn bệnh viện tham khảo do bạn chọn: {normalized.hospitalDietCode} · Không phải chẩn đoán hoặc chỉ định.</Text> : null}
      {dietReference?.tdeeClassification?.tdeeKcal != null ? (
        <Text style={styles.muted}>
          Phân nhóm tự động theo TDEE ước tính (Mifflin-St Jeor): ~{dietReference.tdeeClassification.tdeeKcal} kcal/ngày · {dietReference.tdeeClassification.tierLabel}.
        </Text>
      ) : null}
      {(dynamicReferenceRows.length > 0 || fixedReferenceRows.length > 0) ? (
        <View style={styles.referenceBlock}>
          <Text style={styles.subHeading}>Chỉ số dinh dưỡng tham khảo (QĐ 2879/QĐ-BYT)</Text>
          {weightBasisSummary ? <Text style={styles.muted}>{weightBasisSummary}</Text> : null}
          {dynamicReferenceRows.length > 0 ? (
            <View style={styles.targetGrid}>
              <Text style={styles.groupTag}>Chỉ số động (điều chỉnh theo cân nặng)</Text>
              {dynamicReferenceRows.map(line => <Text key={line} style={styles.targetLine}>{line}</Text>)}
            </View>
          ) : null}
          {fixedReferenceRows.length > 0 ? (
            <View style={styles.targetGrid}>
              <Text style={styles.groupTag}>Chỉ số cố định (giữ nguyên theo QĐ 2879)</Text>
              {fixedReferenceRows.map(line => <Text key={line} style={styles.fixedLine}>{line}</Text>)}
            </View>
          ) : null}
        </View>
      ) : null}
      {!dietReference ? <Text style={styles.muted}>Chưa có chỉ tiêu dinh dưỡng được ghi nhận.</Text> : null}
      {normalized.mode === 'patient' && <Text style={styles.confirmed}>Bạn đã xác nhận đối chiếu các giới hạn dinh dưỡng: {normalized.medicalLimitsConfirmed ? 'Có' : 'Chưa'}</Text>}
    </Section>
    <Section title="Dị ứng thực phẩm"><View style={styles.allergyRow}>{normalized.allergies.length ? normalized.allergies.map(item => <Text key={item} style={styles.allergyChip}>{item}</Text>) : <Text style={styles.rowText}>Chưa khai báo dị ứng</Text>}</View><Text style={styles.muted}>Luôn kiểm tra nhãn và thành phần thực tế của thực phẩm.</Text></Section>
    <Section title="Hồ sơ xét nghiệm">
      {recordsLoading ? <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.muted}>Đang tải hồ sơ của bạn…</Text></View>
        : recordsError ? <View><Text accessibilityRole="alert" style={styles.recordError}>{recordsError}</Text><TouchableOpacity accessibilityRole="button" onPress={() => setRecordsVersion(value => value + 1)}><Text style={styles.outlineText}>Tải lại</Text></TouchableOpacity></View>
          : records.length === 0 ? <View style={styles.emptyTest}><AppIcon name="file-heart" size={25} /><Text style={styles.rowText}>Chưa có kết quả xét nghiệm đã lưu</Text><Text style={styles.muted}>Ảnh OCR được xử lý trên thiết bị; chỉ các giá trị bạn xác nhận mới được lưu.</Text></View>
            : records.map(record => <View key={record.id} style={styles.recordCard}>
              <Text style={styles.personName}>{record.title}</Text><Text style={styles.muted}>{record.sourceDate || 'Chưa ghi ngày'} · {record.source?.available ? 'Có ảnh nguồn riêng tư' : 'Chưa có ảnh nguồn'}</Text>
              {record.results.map(result => <Text key={result.id} style={styles.recordResult}>{result.name}: {result.value}{result.unit ? ' ' + result.unit : ''}{result.referenceRange ? ' · khoảng tham chiếu do người dùng ghi: ' + result.referenceRange : ''}</Text>)}
              <View style={styles.recordActions}>
                {record.canAccess && record.source?.available && <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Xem ảnh nguồn ' + record.title} disabled={recordActionBusy === record.id} onPress={() => previewSource(record.id)}><Text style={styles.outlineText}>{recordActionBusy === record.id ? 'Đang tải…' : 'Xem ảnh nguồn'}</Text></TouchableOpacity>}
                {record.canAccess && <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Xóa hồ sơ ' + record.title} disabled={recordActionBusy === record.id} onPress={() => confirmDeleteRecord(record)}><Text style={styles.recordDelete}>{recordActionBusy === record.id ? 'Đang xóa…' : 'Xóa hồ sơ'}</Text></TouchableOpacity>}
              </View>
              {sourcePreview?.recordId === record.id && <View><Image accessibilityLabel={'Ảnh nguồn ' + record.title} source={{ uri: sourcePreview.url }} style={styles.sourcePreview} resizeMode="contain" /><TouchableOpacity accessibilityRole="button" onPress={() => setSourcePreview(null)}><Text style={styles.outlineText}>Đóng ảnh nguồn</Text></TouchableOpacity></View>}
            </View>)}
      <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => (onScanBloodTest ? onScanBloodTest() : onNavigate?.('personalization'))}><Text style={styles.outlineText}>Quét / thêm kết quả xét nghiệm máu</Text></TouchableOpacity>
      <Text style={styles.muted}>Các giá trị được người dùng xác nhận đã phiên âm; chưa được kiểm tra y tế.</Text>
    </Section>
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: exporting || recordsUnavailable }} disabled={exporting || recordsUnavailable} style={styles.primary} onPress={exportPdf}>
      {exporting ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Xuất PDF cục bộ</Text>}
    </TouchableOpacity>
    {!!exportFeedback && <Text accessibilityRole={exportFeedback.type === 'error' ? 'alert' : 'text'} accessibilityLiveRegion="polite" style={[styles.exportFeedback, exportFeedback.type === 'error' ? styles.exportError : styles.exportSuccess]}>{exportFeedback.message}</Text>}
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: recordsUnavailable }} disabled={recordsUnavailable} style={styles.outlineButton} onPress={() => setShowPreview(value => !value)}><Text style={styles.outlineText}>{showPreview ? 'Đóng bản xem trước' : 'Xem trước nội dung PDF'}</Text></TouchableOpacity>
    {showPreview && <View accessibilityLiveRegion="polite" style={styles.preview}><Text style={styles.previewHeading}>BẢN XEM TRƯỚC PDF</Text><Text style={styles.previewText}>{preview}</Text><Text style={styles.muted}>Tệp chưa được tạo. Dùng nút xuất để mở bảng chia sẻ trên thiết bị.</Text></View>}
    <Text style={styles.footer}>Hồ sơ này không thay thế hồ sơ bệnh án hoặc tư vấn của nhân viên y tế.</Text>
  </ScrollView>;
}

function Section({ title, children }) { return <View style={styles.section}><Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>{children}</View>; }
function Metric({ label, value }) { return <View style={styles.metric}><Text style={styles.metricLabel}>{label}</Text><Text style={styles.metricValue}>{value}</Text></View>; }

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface }, content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 112 }, header: { marginBottom: 4 },
  disclaimer: { padding: 10, borderRadius: 11, color: colors.primaryDark, backgroundColor: '#EAF0FF', fontSize: 12, lineHeight: 18, marginTop: 5 }, identity: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, marginTop: 10 }, avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#DCE7FF', alignItems: 'center', justifyContent: 'center' }, personName: { color: colors.text, fontSize: 16, fontWeight: '800' }, personMeta: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 }, edit: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  section: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 14, marginTop: 10 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 11 }, metricRow: { flexDirection: 'row', gap: 8 }, metric: { flex: 1, minHeight: 60, padding: 9, backgroundColor: '#EEF3FF', borderRadius: 11 }, metricLabel: { color: colors.muted, fontSize: 12 }, metricValue: { color: colors.primaryDark, fontSize: 15, fontWeight: '800', marginTop: 6 }, bmiRow: { padding: 12, marginTop: 10, backgroundColor: '#F7F9FD', borderRadius: 11 }, bmiLabel: { color: colors.muted, fontSize: 12 }, bmiValue: { color: colors.primaryDark, fontSize: 21, fontWeight: '900', marginTop: 3 }, bmiUnit: { fontSize: 12 }, bmiTrack: { height: 8, backgroundColor: '#DDE5F2', borderRadius: 4, overflow: 'hidden', marginTop: 9 }, bmiFill: { height: '100%', backgroundColor: '#26AA82' },
  rowText: { color: colors.text, fontSize: 14, lineHeight: 21 }, muted: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 6 }, condition: { color: colors.primaryDark, fontSize: 16, fontWeight: '800', backgroundColor: '#EEF3FF', padding: 12, borderRadius: 11 }, referenceBlock: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E5ECF8' }, subHeading: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', marginTop: 6 }, groupTag: { color: '#4E6288', fontSize: 12, fontWeight: '700', marginTop: 8 }, targetGrid: { gap: 4, marginTop: 4 }, targetLine: { color: colors.text, fontSize: 13, backgroundColor: '#EEF3FF', padding: 10, borderRadius: 9, marginTop: 6 }, fixedLine: { color: colors.text, fontSize: 13, backgroundColor: '#F3F6FA', padding: 10, borderRadius: 9, marginTop: 6 }, confirmed: { color: colors.primaryDark, fontSize: 13, marginTop: 8, fontWeight: '700' }, allergyRow: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' }, allergyChip: { color: colors.primaryDark, backgroundColor: '#EEF3FF', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 15, fontSize: 13, fontWeight: '700' }, emptyTest: { alignItems: 'center', padding: 15, borderRadius: 12, backgroundColor: '#F7F9FD' }, outlineButton: { alignSelf: 'stretch', minHeight: 50, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 17, borderColor: colors.primary, borderWidth: 1, marginTop: 10 }, outlineText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  primary: { minHeight: 56, backgroundColor: colors.primary, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 13 }, primaryText: { color: 'white', fontSize: 16, fontWeight: '800' }, exportFeedback: { fontSize: 13, lineHeight: 19, marginTop: 8, textAlign: 'center' }, exportError: { color: colors.danger }, exportSuccess: { color: colors.success }, preview: { backgroundColor: '#EAF0FF', borderRadius: 12, padding: 14, marginTop: 10 }, previewHeading: { color: colors.primaryDark, fontSize: 13, fontWeight: '900' }, previewText: { color: colors.text, fontSize: 14, lineHeight: 21, marginTop: 8 }, footer: { color: colors.muted, textAlign: 'center', fontSize: 12, marginTop: 12 }, recordCard: { padding: 12, borderRadius: 12, backgroundColor: '#F7F9FD', marginTop: 9 }, recordResult: { color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 7 }, recordActions: { flexDirection: 'row', justifyContent: 'space-between', minHeight: 44, alignItems: 'center', marginTop: 6 }, recordDelete: { color: colors.danger, fontSize: 13, fontWeight: '800' }, recordError: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 8 }, loadingRow: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8 }, sourcePreview: { width: '100%', height: 230, backgroundColor: '#EAF0FF', marginTop: 8 },
});
