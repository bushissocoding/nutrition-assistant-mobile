import { useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import * as ImagePicker from 'expo-image-picker';
import { colors, radius } from '../../theme/tokens';
import { api } from '../../services/api';
import {
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  validateHealthRecordCandidates,
} from '../../services/health-record-ocr.cjs';
import { recognizeLabImage } from '../../services/health-record-ocr';

function localDate() {
  const value = new Date();
  return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0');
}

function newRequestKey() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16);
    return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function resolveImageMimeType(rawMimeType, uri) {
  const normalized = String(rawMimeType || '').trim().toLowerCase();
  if (normalized === 'image/jpg' || normalized === 'image/jpeg') return 'image/jpeg';
  if (normalized === 'image/png') return 'image/png';
  const rawUri = String(uri || '').trim().toLowerCase();
  if (rawUri.startsWith('data:image/jpeg') || rawUri.startsWith('data:image/jpg')) return 'image/jpeg';
  if (rawUri.startsWith('data:image/png')) return 'image/png';
  const cleanUri = rawUri.split('?')[0];
  if (cleanUri.endsWith('.png')) return 'image/png';
  if (cleanUri.endsWith('.jpg') || cleanUri.endsWith('.jpeg')) return 'image/jpeg';
  return normalized;
}

export default function LabScanFlow({
  onBack,
  onOpenMedicalRecord,
  healthRecordConsent = false,
  onEnableHealthRecordStorage,
}) {
  const [screen, setScreen] = useState('scan');
  const [photo, setPhoto] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [recordTitle, setRecordTitle] = useState('Hồ sơ xét nghiệm máu');
  const [recordDate, setRecordDate] = useState(localDate());
  const [recordNote, setRecordNote] = useState('');
  const [recordSaving, setRecordSaving] = useState(false);
  const [recordError, setRecordError] = useState('');
  const [recordSaved, setRecordSaved] = useState(false);
  const [savedRecordId, setSavedRecordId] = useState(null);
  const [pendingUpload, setPendingUpload] = useState(null);
  const [consentBusy, setConsentBusy] = useState(false);

  const requestKey = useRef(newRequestKey());

  const validCandidateCount = candidates.filter(item => item.name.trim() && item.value.trim()).length;
  const confirmedCount = candidates.filter(item => item.confirmed && item.name.trim() && item.value.trim()).length;
  const allConfirmed = validCandidateCount > 0 && confirmedCount === validCandidateCount && confirmedCount === candidates.length;

  function handleHeaderBack() {
    if (screen === 'result') {
      setScreen('scan');
      return;
    }
    onBack?.();
  }

  function updateCandidate(id, key, value) {
    setCandidates(current => current.map(item => item.id === id ? { ...item, [key]: value } : item));
  }

  function toggleConfirmAllCandidates() {
    setCandidates(current => {
      const validRows = current.filter(item => item.name.trim() && item.value.trim());
      const shouldConfirm = validRows.length === 0 || validRows.some(item => !item.confirmed);
      return current.map(item => (item.name.trim() && item.value.trim() ? { ...item, confirmed: shouldConfirm } : item));
    });
  }

  async function readLocalImage(targetAsset = photo) {
    if (!targetAsset?.uri) throw new Error('Không đọc được đường dẫn ảnh đã chọn.');
    const response = await fetch(targetAsset.uri);
    const blob = await response.blob();
    const mimeType = resolveImageMimeType(targetAsset.mimeType || blob.type, targetAsset.uri);
    if (!blob.size || blob.size > MAX_RECORD_SOURCE_BYTES) throw new Error('Ảnh phải có kích thước tối đa 8 MB. Hãy chọn ảnh nhỏ hơn.');
    if (!['image/jpeg', 'image/png'].includes(mimeType)) throw new Error('Chỉ hỗ trợ ảnh JPEG hoặc PNG. Hãy chọn ảnh tương thích.');
    return { blob, mimeType };
  }

  function applyExtractedReport(result) {
    const nextCandidates = (result?.candidates || []).map((item, index) => ({
      id: 'candidate-' + (index + 1),
      name: String(item?.name || ''),
      value: String(item?.value || ''),
      unit: String(item?.unit || ''),
      referenceRange: String(item?.referenceRange || ''),
      confirmed: false,
    }));
    setCandidates(nextCandidates);
    if (result?.suggestedTitle) setRecordTitle(result.suggestedTitle);
    if (result?.suggestedDate) setRecordDate(result.suggestedDate);
  }

  async function processImage(uri, assetOverride) {
    const targetAsset = assetOverride || photo || (uri ? { uri } : null);
    setOcrBusy(true); setOcrError('');
    let deviceError = null;
    let deviceReport = null;
    try {
      deviceReport = await recognizeLabImage(uri);
    } catch (error) {
      deviceError = error;
    }

    if (deviceReport && Array.isArray(deviceReport.candidates) && deviceReport.candidates.length > 0) {
      applyExtractedReport(deviceReport);
      setOcrBusy(false);
      return;
    }

    if (typeof api.extractMyHealthRecordImage === 'function' && targetAsset?.uri) {
      try {
        const source = await readLocalImage(targetAsset);
        const serverReport = await api.extractMyHealthRecordImage(source.blob, source.mimeType);
        if (serverReport && Array.isArray(serverReport.candidates)) {
          applyExtractedReport(serverReport);
          setOcrBusy(false);
          return;
        }
      } catch (serverError) {
        setOcrError(serverError?.message || deviceError?.message || 'Không nhận diện được ảnh phiếu xét nghiệm. Hãy thử lại.');
        setOcrBusy(false);
        return;
      }
    }

    if (deviceReport) {
      applyExtractedReport(deviceReport);
    } else {
      setOcrError(deviceError?.message || 'Không nhận diện được ảnh trên thiết bị. Hãy thử lại.');
    }
    setOcrBusy(false);
  }

  async function chooseImage(useCamera) {
    if (!healthRecordConsent) { setOcrError('Hãy bật quyền lưu hồ sơ y tế trước khi chọn ảnh.'); return; }
    setOcrError('');
    try {
      let result;
      if (useCamera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) { setOcrError('Bạn chưa cấp quyền camera.'); return; }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false, exif: false });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 0.85, exif: false, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Compatible });
      }
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) { setOcrError('Không nhận được ảnh. Hãy thử lại.'); return; }
      if (asset.fileSize && asset.fileSize > MAX_RECORD_SOURCE_BYTES) { setOcrError('Ảnh vượt quá giới hạn 8 MB.'); return; }
      setPhoto(asset); setCandidates([]); setRecordSaved(false); setSavedRecordId(null); setPendingUpload(null); setRecordError('');
      requestKey.current = newRequestKey();
      setRecordTitle(cleanRecordTitleFromFileName(asset.fileName, 'Hồ sơ xét nghiệm máu'));
      setRecordDate(localDate()); setRecordNote('');
      setScreen('result');
      await processImage(asset.uri, asset);
    } catch (error) { setOcrError(error?.message || 'Không thể mở ảnh trên thiết bị.'); }
  }

  async function enableRecordStorage() {
    if (!onEnableHealthRecordStorage || consentBusy) return;
    setConsentBusy(true); setOcrError('');
    try { await onEnableHealthRecordStorage(); }
    catch (error) { setOcrError(error?.message || 'Không lưu được lựa chọn dữ liệu.'); }
    finally { setConsentBusy(false); }
  }

  function addManualCandidate() {
    if (candidates.length >= 50) return;
    setCandidates(current => [...current, { id: 'manual-' + Date.now() + '-' + current.length, name: '', value: '', unit: '', referenceRange: '', confirmed: false }]);
  }

  async function saveReviewedRecord() {
    if (recordSaving || !healthRecordConsent || !photo || !validateHealthRecordCandidates(candidates)) return;
    setRecordSaving(true); setRecordError('');
    try {
      const source = pendingUpload || await readLocalImage();
      const confirmedResults = candidates.map(({ name, value, unit, referenceRange }) => ({
        name: name.trim(),
        value: value.trim(),
        unit: unit.trim(),
        referenceRange: referenceRange.trim(),
        confirmed: true,
      }));
      const input = {
        title: recordTitle.trim(),
        sourceDate: recordDate.trim() || null,
        note: recordNote,
        results: confirmedResults,
      };
      const result = await api.saveMyHealthRecord(input, savedRecordId, requestKey.current);
      const recordId = result?.record?.id;
      if (!recordId) throw new Error('Máy chủ chưa xác nhận hồ sơ đã lưu. Hãy thử lại.');
      setSavedRecordId(recordId); setPendingUpload(source);
      try {
        await api.uploadMyHealthRecordSource(recordId, source.blob, source.mimeType);
        setPendingUpload(null); setRecordSaved(true); setRecordError(''); requestKey.current = newRequestKey();
      } catch (error) {
        setRecordSaved(true);
        setRecordError((error?.message || 'Không tải được ảnh nguồn.') + ' Các giá trị đã lưu; có thể tải ảnh lên lại.');
      }
    } catch (error) { setRecordError(error?.message || 'Không lưu được hồ sơ. Hãy thử lại.'); }
    finally { setRecordSaving(false); }
  }

  return (
    <View style={styles.screen}>
      <ScreenHeader
        title={screen === 'scan' ? 'Quét xét nghiệm máu' : 'Kết quả xét nghiệm'}
        onBack={handleHeaderBack}
        style={styles.header}
      />
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {screen === 'scan' && (
        <View style={styles.scanBody}>
          {!healthRecordConsent ? (
            <View style={styles.consentCard}>
              <View style={styles.consentIconWrap}>
                <AppIcon name="file-heart" size={28} color={colors.primary} />
              </View>
              <Text style={styles.consentTitle}>Lưu hồ sơ xét nghiệm máu</Text>
              <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={enableRecordStorage} disabled={consentBusy}>
                {consentBusy ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Đồng ý lưu hồ sơ xét nghiệm</Text>}
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <View style={styles.scanStage}>
                <View style={styles.scanFrame}>
                  <View style={styles.cornerTL} />
                  <View style={styles.cornerTR} />
                  <View style={styles.paper}>
                    <Text style={styles.paperTitle}>PHIẾU XÉT NGHIỆM MÁU</Text>
                    <View style={styles.paperLine} />
                    <View style={styles.paperLine} />
                    <View style={styles.paperLineShort} />
                    <View style={styles.paperLine} />
                    <Text style={styles.paperBlank}>Đặt thẳng tờ kết quả vào khung</Text>
                  </View>
                  <View style={styles.cornerBL} />
                  <View style={styles.cornerBR} />
                </View>
              </View>

              <View style={styles.scanControls}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Chọn ảnh kết quả xét nghiệm" style={styles.scanActionBtn} onPress={() => chooseImage(false)}>
                  <View style={styles.scanActionCircle}><AppIcon name="image" size={20} color={colors.primaryDark} /></View>
                  <Text style={styles.scanControlLabel}>Chọn ảnh</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Chụp ảnh kết quả xét nghiệm" style={styles.capture} onPress={() => chooseImage(true)}>
                  <AppIcon name="camera" size={26} color="white" />
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.scanActionBtn} onPress={onOpenMedicalRecord}>
                  <View style={styles.scanActionCircle}><AppIcon name="file-heart" size={20} color={colors.primaryDark} /></View>
                  <Text style={styles.scanControlLabel}>Hồ sơ</Text>
                </TouchableOpacity>
              </View>
            </>
          )}
          {!!ocrError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.noticeText}>{ocrError}</Text></View>}
        </View>
      )}

      {screen === 'result' && (
        <View style={styles.resultBody}>
          {photo?.uri && (
            <View style={styles.previewFrame}>
              <Image accessibilityLabel="Ảnh xét nghiệm đang được rà soát trên thiết bị" source={{ uri: photo.uri }} style={styles.sourcePreview} resizeMode="contain" />
            </View>
          )}

          {ocrBusy && (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.copy}>Đang quét ảnh phiếu xét nghiệm…</Text>
            </View>
          )}

          {!!ocrError && (
            <View accessibilityRole="alert" style={styles.notice}>
              <Text style={styles.noticeText}>{ocrError}</Text>
              {photo?.uri && (
                <TouchableOpacity accessibilityRole="button" onPress={() => processImage(photo.uri, photo)}>
                  <Text style={styles.link}>Thử nhận diện lại</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {!ocrBusy && !ocrError && candidates.length === 0 && (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>Chưa trích xuất được chỉ số từ ảnh. Hãy chọn ảnh rõ chữ, thẳng khung hoặc thêm dòng thủ công.</Text>
              {photo?.uri && (
                <TouchableOpacity accessibilityRole="button" onPress={() => processImage(photo.uri, photo)}>
                  <Text style={styles.link}>Thử nhận diện lại</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          <View style={styles.metaCard}>
            <Text style={styles.inputLabelFirst}>Tên hồ sơ</Text>
            <TextInput accessibilityLabel="Tên hồ sơ xét nghiệm" value={recordTitle} onChangeText={setRecordTitle} maxLength={120} style={styles.input} />
            <Text style={styles.inputLabel}>Ngày xét nghiệm (YYYY-MM-DD)</Text>
            <TextInput accessibilityLabel="Ngày xét nghiệm" value={recordDate} onChangeText={setRecordDate} placeholder="YYYY-MM-DD" autoCapitalize="none" style={styles.input} />
            <Text style={styles.inputLabel}>Ghi chú</Text>
            <TextInput accessibilityLabel="Ghi chú xét nghiệm" value={recordNote} onChangeText={setRecordNote} maxLength={1000} multiline style={[styles.input, styles.multiline]} />
          </View>

          {candidates.map((item, index) => (
            <View key={item.id} style={styles.candidateCard}>
              <TextInput accessibilityLabel={'Tên chỉ số ' + (index + 1)} value={item.name} onChangeText={value => updateCandidate(item.id, 'name', value)} placeholder="Tên chỉ số (VD: Glucose máu)" maxLength={100} style={styles.input} />
              <View style={styles.candidateFields}>
                <TextInput accessibilityLabel={'Giá trị chỉ số ' + (index + 1)} value={item.value} onChangeText={value => updateCandidate(item.id, 'value', value)} placeholder="Giá trị" maxLength={100} style={[styles.input, styles.candidateInput]} />
                <TextInput accessibilityLabel={'Đơn vị chỉ số ' + (index + 1)} value={item.unit} onChangeText={value => updateCandidate(item.id, 'unit', value)} placeholder="Đơn vị" maxLength={40} style={[styles.input, styles.candidateInput]} />
              </View>
              <TextInput accessibilityLabel={'Khoảng tham chiếu chỉ số ' + (index + 1)} value={item.referenceRange} onChangeText={value => updateCandidate(item.id, 'referenceRange', value)} placeholder="Khoảng tham chiếu (nếu có)" maxLength={80} style={styles.input} />
              <View style={styles.candidateFooter}>
                <TouchableOpacity
                  accessibilityRole="checkbox"
                  accessibilityLabel={'Xác nhận chỉ số ' + (index + 1)}
                  accessibilityState={{ checked: item.confirmed }}
                  style={[styles.confirmRow, item.confirmed && styles.confirmRowChecked]}
                  onPress={() => updateCandidate(item.id, 'confirmed', !item.confirmed)}
                >
                  <View style={[styles.confirmRadioOuter, item.confirmed && styles.confirmRadioOuterChecked]}>
                    {item.confirmed ? <View testID={`candidate-confirm-dot-${item.id}`} style={styles.confirmRadioInner} /> : null}
                  </View>
                  <Text style={[styles.confirmRowText, item.confirmed && styles.confirmRowTextChecked]}>
                    {item.confirmed ? 'Đã đồng ý' : 'Đồng ý kết quả'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Xóa chỉ số ' + (index + 1)} style={styles.deleteBtn} onPress={() => setCandidates(current => current.filter(row => row.id !== item.id))}>
                  <Text style={styles.deleteBtnText}>Xóa</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}

          <TouchableOpacity accessibilityRole="button" style={styles.addRowButton} onPress={addManualCandidate}>
            <Text style={styles.addRowButtonText}>+ Thêm dòng thủ công</Text>
          </TouchableOpacity>

          {candidates.length > 0 && (
            <View style={styles.agreeFooter}>
              <Text style={styles.progressBadge}>Đã đồng ý {confirmedCount}/{candidates.length}</Text>
              <TouchableOpacity
                testID="agree-all-scanned-results-button"
                accessibilityRole="button"
                style={[styles.agreeAllButton, allConfirmed && styles.agreeAllButtonConfirmed]}
                onPress={toggleConfirmAllCandidates}
              >
                <Text style={styles.agreeAllButtonText}>
                  {allConfirmed ? 'Đã đồng ý tất cả kết quả' : 'Đồng ý tất cả kết quả'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {recordSaved && pendingUpload && (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>Ảnh nguồn chưa tải lên. Các giá trị đã lưu; hãy thử tải ảnh lên lại.</Text>
              <TouchableOpacity accessibilityRole="button" onPress={saveReviewedRecord}>
                <Text style={styles.link}>Tải ảnh nguồn lên lại</Text>
              </TouchableOpacity>
            </View>
          )}

          {!!recordError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.noticeText}>{recordError}</Text></View>}

          {!recordSaved && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.primary, (recordSaving || !photo || !healthRecordConsent || !validateHealthRecordCandidates(candidates)) && styles.disabled]}
              disabled={recordSaving || !photo || !healthRecordConsent || !validateHealthRecordCandidates(candidates)}
              onPress={saveReviewedRecord}
            >
              {recordSaving ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Xác nhận và lưu hồ sơ</Text>}
            </TouchableOpacity>
          )}

          {recordSaved && !pendingUpload && (
            <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={onOpenMedicalRecord}>
              <Text style={styles.primaryText}>Mở hồ sơ đã lưu</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={() => setScreen('scan')}>
            <Text style={styles.link}>Quay lại quét</Text>
          </TouchableOpacity>
        </View>
      )}
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F8FC' },
  content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 112 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, backgroundColor: '#F6F8FC' },
  scanBody: { gap: 14 },
  resultBody: { gap: 10 },
  consentCard: {
    backgroundColor: 'white',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  consentIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EAF1FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  consentTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  scanStage: {
    height: 300,
    backgroundColor: '#E8EEF8',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  scanFrame: { width: '82%', height: '82%', alignItems: 'center', justifyContent: 'center' },
  paper: {
    width: '84%',
    height: '90%',
    backgroundColor: 'white',
    borderRadius: 10,
    padding: 18,
    elevation: 3,
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    justifyContent: 'center',
  },
  paperTitle: { color: '#7B879B', fontSize: 11, textAlign: 'center', fontWeight: '800', letterSpacing: 0.6, marginBottom: 18 },
  paperLine: { height: 5, borderRadius: 3, backgroundColor: '#E6ECF5', marginVertical: 7 },
  paperLineShort: { width: '66%', height: 5, borderRadius: 3, backgroundColor: '#E6ECF5', marginVertical: 7 },
  paperBlank: { color: '#94A0B4', fontSize: 12, textAlign: 'center', marginTop: 16 },
  cornerTL: { position: 'absolute', zIndex: 1, left: 0, top: 0, width: 32, height: 32, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 8, borderColor: colors.primary },
  cornerTR: { position: 'absolute', zIndex: 1, right: 0, top: 0, width: 32, height: 32, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 8, borderColor: colors.primary },
  cornerBL: { position: 'absolute', zIndex: 1, left: 0, bottom: 0, width: 32, height: 32, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 8, borderColor: colors.primary },
  cornerBR: { position: 'absolute', zIndex: 1, right: 0, bottom: 0, width: 32, height: 32, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 8, borderColor: colors.primary },
  scanControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'white',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 14,
    paddingHorizontal: 10,
  },
  scanActionBtn: { alignItems: 'center', minWidth: 74, gap: 6 },
  scanActionCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#EEF3FF', alignItems: 'center', justifyContent: 'center' },
  scanControlLabel: { color: colors.text, fontSize: 12, fontWeight: '700' },
  capture: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.28,
    shadowRadius: 6,
  },
  previewFrame: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#E8EEF8',
    borderWidth: 1,
    borderColor: colors.border,
  },
  sourcePreview: { width: '100%', height: 210 },
  loadingRow: { minHeight: 46, flexDirection: 'row', gap: 10, alignItems: 'center', paddingHorizontal: 4 },
  copy: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  notice: { padding: 12, backgroundColor: '#FFF7E6', borderRadius: 12, borderWidth: 1, borderColor: '#FDE6B0', gap: 6 },
  noticeText: { color: '#7C4D00', fontSize: 13, lineHeight: 19 },
  metaCard: {
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  inputLabelFirst: { color: colors.text, fontSize: 13, fontWeight: '700', marginBottom: 6 },
  inputLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 12, color: colors.text, backgroundColor: '#FAFBFD', fontSize: 14 },
  multiline: { minHeight: 68, paddingTop: 10, textAlignVertical: 'top' },
  candidateCard: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  candidateFields: { flexDirection: 'row', gap: 8 },
  candidateInput: { flex: 1 },
  candidateFooter: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  confirmRow: {
    flex: 1,
    minHeight: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BBF7D0',
    backgroundColor: '#F0FDF4',
  },
  confirmRowChecked: {
    borderColor: '#16A34A',
    backgroundColor: '#DCFCE7',
  },
  confirmRowText: { color: '#166534', fontSize: 13, fontWeight: '700' },
  confirmRowTextChecked: { color: '#14532D', fontWeight: '800' },
  confirmRadioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#16A34A',
    backgroundColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmRadioOuterChecked: { borderColor: '#16A34A' },
  confirmRadioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: '#16A34A',
  },
  deleteBtn: { minHeight: 42, paddingHorizontal: 14, borderRadius: 10, backgroundColor: '#FFF0F0', alignItems: 'center', justifyContent: 'center' },
  deleteBtnText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  addRowButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: '#F4F8FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addRowButtonText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  agreeFooter: {
    backgroundColor: 'white',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 10,
    alignItems: 'center',
  },
  progressBadge: {
    color: colors.primaryDark,
    backgroundColor: '#E7F0FF',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.pill,
    fontSize: 13,
    fontWeight: '800',
  },
  agreeAllButton: {
    alignSelf: 'stretch',
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: '#16A34A',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  agreeAllButtonConfirmed: {
    backgroundColor: '#15803D',
  },
  agreeAllButtonText: { color: 'white', fontSize: 14, fontWeight: '800' },
  primary: {
    alignSelf: 'stretch',
    minHeight: 54,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    marginTop: 4,
    paddingHorizontal: 16,
  },
  primaryText: { color: 'white', fontSize: 15, fontWeight: '800' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  link: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  disabled: { opacity: 0.45 },
});
