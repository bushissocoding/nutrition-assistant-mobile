import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import * as ImagePicker from 'expo-image-picker';
import { colors, radius } from '../../theme/tokens';
import { calculateAdultBmi, normalizeProfile } from '../profile/profile-model.cjs';
import { api } from '../../services/api';
import {
  COMMON_BLOOD_TEST_PRESETS,
  MAX_RECORD_SOURCE_BYTES,
  cleanRecordTitleFromFileName,
  parseLabReport,
  validateHealthRecordCandidates,
} from '../../services/health-record-ocr.cjs';
import { recognizeLabImage } from '../../services/health-record-ocr';
import { useConditionDisplayLabel } from '../profile/hospital-diet-display';

const dietaryStyles = [{ value: 'simple', label: 'Đơn giản' }, { value: 'balanced', label: 'Cân bằng' }, { value: 'varied', label: 'Đa dạng' }];
const foodPreferences = [
  { value: 'vegetarian', label: 'Ăn chay' }, { value: 'low_sugar', label: 'Ít đường' },
  { value: 'low_salt', label: 'Ít muối' }, { value: 'mild', label: 'Không cay' },
  { value: 'Vietnamese', label: 'Món Việt' }, { value: 'easy_cook', label: 'Món dễ nấu' },
];
const defaultPreferences = { dietaryVariety: 'balanced', foodPreferences: ['Vietnamese'], allergyReminder: true, trackConfirmedTargets: false, monthlyBudgetVnd: null };
function copyPreferences(value) { return { dietaryVariety: value.dietaryVariety, foodPreferences: [...value.foodPreferences], allergyReminder: value.allergyReminder, trackConfirmedTargets: value.trackConfirmedTargets, monthlyBudgetVnd: value.monthlyBudgetVnd === null || value.monthlyBudgetVnd === undefined || value.monthlyBudgetVnd === '' ? null : Number(value.monthlyBudgetVnd) }; }
function preferenceSignature(value) { return JSON.stringify(copyPreferences(value)); }
function localDate() { const value = new Date(); return value.getFullYear() + '-' + String(value.getMonth() + 1).padStart(2, '0') + '-' + String(value.getDate()).padStart(2, '0'); }
function newRequestKey() { return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => { const value = Math.floor(Math.random() * 16); return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16); }); }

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

export default function PersonalizationScreen({
  profile,
  onBack,
  onOpenMedicalRecord,
  onEditProfile,
  healthRecordConsent = false,
  onEnableHealthRecordStorage,
  initialScreen = 'preferences',
}) {
  const [screen, setScreen] = useState(initialScreen === 'scan' ? 'scan' : 'preferences');
  const [preferences, setPreferences] = useState(defaultPreferences);
  const [savedPreferences, setSavedPreferences] = useState(defaultPreferences);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  const [preferencesSaving, setPreferencesSaving] = useState(false);
  const [preferencesError, setPreferencesError] = useState('');
  const [preferencesNotice, setPreferencesNotice] = useState('');
  const [photo, setPhoto] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrError, setOcrError] = useState('');
  const [showTextExtractor, setShowTextExtractor] = useState(false);
  const [pastedLabText, setPastedLabText] = useState('');
  const [textExtractFeedback, setTextExtractFeedback] = useState('');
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
  const normalized = normalizeProfile(profile);
  const conditionLabel = useConditionDisplayLabel(normalized);
  const bmi = calculateAdultBmi(normalized);
  const preferencesDirty = preferenceSignature(preferences) !== preferenceSignature(savedPreferences);
  const monthlyBudgetValue = preferences.monthlyBudgetVnd;
  const monthlyBudgetNumber = monthlyBudgetValue === null ? null : Number(monthlyBudgetValue);
  const monthlyBudgetValid = monthlyBudgetNumber === null || (Number.isSafeInteger(monthlyBudgetNumber) && monthlyBudgetNumber >= 100000 && monthlyBudgetNumber <= 280000000);
  const confirmedCount = candidates.filter(item => item.confirmed && item.name.trim() && item.value.trim()).length;

  async function loadPreferences() {
    setPreferencesLoading(true); setPreferencesError(''); setPreferencesNotice('');
    try {
      const result = await api.getMyPersonalization();
      const loaded = result?.preferences;
      if (!loaded || !Array.isArray(loaded.foodPreferences)) throw new Error('API chưa trả về lựa chọn cá nhân hóa hợp lệ.');
      const next = copyPreferences(loaded);
      setPreferences(next); setSavedPreferences(next);
    } catch (error) { setPreferencesError(error?.message || 'Không tải được lựa chọn cá nhân hóa.'); }
    finally { setPreferencesLoading(false); }
  }

  useEffect(() => { loadPreferences(); }, []);

  function openScanView() {
    setOcrError('');
    setTextExtractFeedback('');
    setScreen('scan');
  }

  function handleHeaderBack() {
    if (screen === 'preferences') {
      onBack?.();
      return;
    }
    if (screen === 'scan' && initialScreen === 'scan') {
      onBack?.();
      return;
    }
    if (screen === 'result') {
      setScreen('scan');
      return;
    }
    setScreen('preferences');
  }

  function toggle(key) {
    setPreferencesNotice('');
    setPreferences(current => ({ ...current, [key]: !current[key] }));
  }
  function togglePreference(value) {
    setPreferencesNotice('');
    setPreferences(current => ({ ...current, foodPreferences: current.foodPreferences.includes(value) ? current.foodPreferences.filter(item => item !== value) : [...current.foodPreferences, value] }));
  }
  async function savePreferences() {
    if (preferencesSaving || preferencesLoading || !preferencesDirty) return;
    setPreferencesSaving(true); setPreferencesError(''); setPreferencesNotice('');
    try {
      const result = await api.saveMyPersonalization(copyPreferences(preferences));
      const saved = result?.preferences || preferences;
      const next = copyPreferences(saved);
      setPreferences(next); setSavedPreferences(next); setPreferencesNotice('Lựa chọn cá nhân hóa đã được lưu vào tài khoản.');
    } catch (error) { setPreferencesError(error?.message || 'Không lưu được lựa chọn. Các thay đổi vẫn còn để bạn thử lại.'); }
    finally { setPreferencesSaving(false); }
  }
  function updateCandidate(id, key, value) { setCandidates(current => current.map(item => item.id === id ? { ...item, [key]: value } : item)); }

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
    setShowTextExtractor(nextCandidates.length === 0);
  }

  async function processImage(uri, assetOverride) {
    const targetAsset = assetOverride || photo || (uri ? { uri } : null);
    setOcrBusy(true); setOcrError(''); setTextExtractFeedback('');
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
        if (!deviceReport) {
          setOcrError(serverError?.message || deviceError?.message || 'Không nhận diện được ảnh phiếu xét nghiệm. Ảnh vẫn còn để thử lại.');
          setShowTextExtractor(true);
          setOcrBusy(false);
          return;
        }
      }
    }

    if (deviceReport) {
      applyExtractedReport(deviceReport);
    } else {
      setOcrError(deviceError?.message || 'Không nhận diện được ảnh trên thiết bị. Ảnh vẫn còn để thử lại.');
      setShowTextExtractor(true);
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
        if (!permission.granted) { setOcrError('Bạn chưa cấp quyền camera. Có thể cho phép trong Cài đặt thiết bị hoặc chọn ảnh.'); return; }
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, allowsEditing: false, exif: false });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsMultipleSelection: false, quality: 0.85, exif: false, preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode?.Compatible });
      }
      if (result.canceled) return;
      const asset = result.assets?.[0];
      if (!asset?.uri) { setOcrError('Không nhận được ảnh. Hãy thử chụp hoặc chọn lại.'); return; }
      if (asset.fileSize && asset.fileSize > MAX_RECORD_SOURCE_BYTES) { setOcrError('Ảnh vượt quá giới hạn 8 MB. Chụp lại gần hơn hoặc chọn ảnh nhỏ hơn.'); return; }
      setPhoto(asset); setCandidates([]); setRecordSaved(false); setSavedRecordId(null); setPendingUpload(null); setRecordError('');
      setPastedLabText(''); setTextExtractFeedback(''); setShowTextExtractor(false);
      requestKey.current = newRequestKey();
      setRecordTitle(cleanRecordTitleFromFileName(asset.fileName, 'Hồ sơ xét nghiệm máu'));
      setRecordDate(localDate()); setRecordNote('');
      setScreen('result');
      await processImage(asset.uri, asset);
    } catch (error) { setOcrError(error?.message || 'Không thể mở ảnh trên thiết bị. Hãy thử lại.'); }
  }

  async function enableRecordStorage() {
    if (!onEnableHealthRecordStorage || consentBusy) return;
    setConsentBusy(true); setOcrError('');
    try { await onEnableHealthRecordStorage(); }
    catch (error) { setOcrError(error?.message || 'Không lưu được lựa chọn dữ liệu. Hãy thử lại.'); }
    finally { setConsentBusy(false); }
  }

  function addManualCandidate() {
    if (candidates.length >= 50) return;
    setCandidates(current => [...current, { id: 'manual-' + Date.now() + '-' + current.length, name: '', value: '', unit: '', referenceRange: '', confirmed: false }]);
  }

  function addPresetCandidate(preset) {
    if (candidates.length >= 50) return;
    setCandidates(current => {
      const exists = current.some(item => item.name.trim().toLocaleLowerCase('vi') === preset.name.toLocaleLowerCase('vi'));
      if (exists) return current;
      return [
        ...current,
        {
          id: `preset-${preset.key}-${Date.now()}-${current.length}`,
          name: preset.name,
          value: '',
          unit: preset.unit,
          referenceRange: preset.referenceRange,
          confirmed: false,
        },
      ];
    });
  }

  function extractFromPastedText() {
    const raw = pastedLabText.trim();
    if (!raw) {
      setTextExtractFeedback('Hãy dán nội dung chữ từ phiếu xét nghiệm máu trước khi bấm tách.');
      return;
    }
    const parsed = parseLabReport(raw);
    if (!parsed.candidates.length) {
      setTextExtractFeedback('Chưa tìm thấy dòng chỉ số hợp lệ (ví dụ: Glucose máu 5.4 mmol/L 3.9 - 6.4). Bạn có thể chọn nhanh chỉ số máu bên dưới.');
      return;
    }
    if (parsed.suggestedTitle && (!recordTitle.trim() || recordTitle === 'Hồ sơ xét nghiệm máu' || recordTitle === 'Kết quả xét nghiệm')) {
      setRecordTitle(parsed.suggestedTitle);
    }
    if (parsed.suggestedDate) {
      setRecordDate(parsed.suggestedDate);
    }
    let addedCount = 0;
    setCandidates(current => {
      const existingNames = new Set(current.map(item => item.name.trim().toLocaleLowerCase('vi')).filter(Boolean));
      const merged = [...current];
      for (const item of parsed.candidates) {
        if (merged.length >= 50) break;
        const key = item.name.trim().toLocaleLowerCase('vi');
        if (existingNames.has(key)) continue;
        existingNames.add(key);
        addedCount += 1;
        merged.push({ ...item, id: `pasted-${Date.now()}-${merged.length}` });
      }
      return merged;
    });
    setPastedLabText('');
    setTextExtractFeedback(addedCount > 0
      ? `Đã tách ${addedCount} chỉ số xét nghiệm trên thiết bị. Hãy đối chiếu với ảnh gốc rồi tích xác nhận từng dòng.`
      : 'Các chỉ số trong văn bản đã có sẵn trong danh sách rà soát bên dưới.');
  }

  async function saveReviewedRecord() {
    if (recordSaving || !healthRecordConsent || !photo || !validateHealthRecordCandidates(candidates)) return;
    setRecordSaving(true); setRecordError('');
    try {
      const source = pendingUpload || await readLocalImage();
      const input = {
        title: recordTitle.trim(), sourceDate: recordDate.trim() || null, note: recordNote,
        results: candidates.map(({ name, value, unit, referenceRange }) => ({ name: name.trim(), value: value.trim(), unit: unit.trim(), referenceRange: referenceRange.trim(), confirmed: true })),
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
    } catch (error) { setRecordError(error?.message || 'Không lưu được hồ sơ. Dữ liệu đang sửa vẫn còn trên thiết bị.'); }
    finally { setRecordSaving(false); }
  }

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
    <ScreenHeader
      title={screen === 'preferences' ? 'Hồ sơ sức khỏe' : screen === 'scan' ? 'Quét xét nghiệm máu' : 'Rà soát kết quả'}
      onBack={handleHeaderBack}
      style={styles.header}
    />
    {screen === 'preferences' && <>
      <View style={styles.healthCard}>
        <View style={styles.profileHeading}><View style={styles.profileAvatar}><AppIcon name="heart" size={20} /></View><View style={{ flex: 1 }}><Text style={styles.profileName}>{normalized.username || 'Hồ sơ sức khỏe'}</Text><Text style={styles.profileMeta}>Thông tin do bạn cung cấp</Text></View><TouchableOpacity accessibilityRole="button" style={styles.editIcon} onPress={onEditProfile}><Text style={styles.link}>Sửa</Text></TouchableOpacity></View>
        <Text style={styles.sectionTitle}>Chỉ số nhân trắc</Text>
        <View style={styles.measureRow}><Measure label="Chiều cao" value={normalized.heightCm || '—'} unit="cm" /><Measure label="Cân nặng" value={normalized.weightKg || '—'} unit="kg" /></View>
        <View style={styles.bmiCard}><Text style={styles.bmiLabel}>Chỉ số BMI tham khảo</Text><Text style={styles.bmiValue}>{bmi ?? 'Chưa đủ dữ liệu'}</Text><Text style={styles.copy}>Chỉ số này không phải đánh giá hoặc chẩn đoán sức khỏe.</Text></View>
        <Text style={styles.sectionTitle}>Tình trạng sức khỏe đã nhập</Text><Text style={styles.conditionText}>{conditionLabel}</Text>{normalized.hospitalDietCode ? <Text style={styles.copy}>Mã chế độ ăn tham khảo do bạn chọn: {normalized.hospitalDietCode} · Không phải chẩn đoán hoặc chỉ định.</Text> : null}
        <TouchableOpacity accessibilityRole="button" style={styles.editProfileButton} onPress={onEditProfile}><Text style={styles.editProfileText}>Chỉnh sửa hồ sơ sức khỏe</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quét hồ sơ xét nghiệm máu" style={styles.bloodScanBanner} onPress={openScanView}>
          <View style={styles.scanIcon}><AppIcon name="scan-line" size={19} color={colors.primary} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoTitle}>Quét hồ sơ xét nghiệm máu</Text>
            <Text style={styles.copy}>Chụp hoặc tải ảnh phiếu huyết học, sinh hóa máu để tách chỉ số ngay trên thiết bị.</Text>
          </View>
          <AppIcon name="chevron-right" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>
      <Text style={styles.sectionTitle}>Cá nhân hóa thực đơn</Text>
      <Text style={styles.copy}>Các lựa chọn này điều chỉnh cách bạn muốn xem gợi ý. Dị ứng và giới hạn cứng trong hồ sơ luôn được áp dụng.</Text>
      {preferencesLoading && <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.copy}>Đang tải lựa chọn tài khoản…</Text></View>}
      {!!preferencesError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.copy}>{preferencesError}</Text><TouchableOpacity accessibilityRole="button" disabled={preferencesLoading || preferencesSaving} onPress={loadPreferences}><Text style={styles.link}>Tải lại lựa chọn</Text></TouchableOpacity></View>}
      <View pointerEvents={preferencesLoading || preferencesSaving ? 'none' : 'auto'} style={preferencesLoading || preferencesSaving ? styles.disabled : null}>
        <View style={styles.resultCard}><Text style={styles.resultTitle}>Dị ứng và giới hạn sức khỏe</Text><Text style={styles.copy}>Luôn được áp dụng từ hồ sơ tài khoản khi API hỗ trợ đủ dữ liệu. Cài đặt nhắc nhở bên dưới không tắt hoặc thay đổi các giới hạn này. Dị ứng hiện có: {profile?.allergies?.length ? profile.allergies.join(', ') : 'chưa khai báo'}.</Text></View>
        <Toggle label="Theo dõi mục tiêu đã xác nhận" hint="Hiện đối chiếu nhật ký với khoảng do bạn nhập; chỉ dành cho hồ sơ bệnh nhân đã xác nhận." value={preferences.trackConfirmedTargets} onPress={() => toggle('trackConfirmedTargets')} />
        <Text style={styles.sectionTitle}>Mức độ phong phú thực đơn</Text><View style={styles.chipRow}>{dietaryStyles.map(item => <Chip key={item.value} label={item.label} selected={preferences.dietaryVariety === item.value} onPress={() => { setPreferencesNotice(''); setPreferences(current => ({ ...current, dietaryVariety: item.value })); }} />)}</View>
        <Text style={styles.sectionTitle}>Ưu tiên món ăn</Text><View style={styles.preferenceGrid}>{foodPreferences.map(item => <Chip key={item.value} label={item.label} selected={preferences.foodPreferences.includes(item.value)} onPress={() => togglePreference(item.value)} />)}</View>
        <Text style={styles.sectionTitle}>Ngân sách tháng</Text>
        <Text style={styles.copy}>Được chia đều theo số ngày khi tạo thực đơn. Chỉ áp dụng khi có giá được cấp nguồn đầy đủ.</Text>
        <TextInput accessibilityLabel="Ngân sách tháng (đồng)" value={monthlyBudgetValue == null ? '' : String(monthlyBudgetValue)} onChangeText={value => { setPreferencesNotice(''); setPreferences(current => ({ ...current, monthlyBudgetVnd: value.replace(/\D/g, '').slice(0, 9) || null })); }} keyboardType="number-pad" maxLength={9} style={styles.input} placeholder="Ví dụ: 5.000.000" />
        {!monthlyBudgetValid ? <Text accessibilityRole="alert" style={styles.budgetError}>Nhập từ 100.000 đến 280.000.000 đồng hoặc để trống.</Text> : null}
        <Toggle label="Nhắc kiểm tra thành phần gây dị ứng" hint="Kiểm tra nhãn, thành phần và nguy cơ nhiễm chéo trước khi dùng." value={preferences.allergyReminder} onPress={() => toggle('allergyReminder')} />
      </View>
      {!!preferencesNotice && <Text accessibilityLiveRegion="polite" style={styles.copy}>{preferencesNotice}</Text>}
      <TouchableOpacity accessibilityRole="button" style={[styles.primary, (!preferencesDirty || !monthlyBudgetValid || preferencesSaving || preferencesLoading) && styles.disabled]} disabled={!preferencesDirty || !monthlyBudgetValid || preferencesSaving || preferencesLoading} onPress={savePreferences}>{preferencesSaving ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Lưu lựa chọn</Text>}</TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" style={styles.scanCard} onPress={openScanView}><View style={styles.scanIcon}><AppIcon name="file-heart" size={19} color="#2FAACD" /></View><View style={{ flex: 1 }}><Text style={styles.infoTitle}>Thêm kết quả xét nghiệm</Text><Text style={styles.copy}>Chụp/chọn ảnh, nhận diện trên thiết bị và xác nhận trước khi lưu.</Text></View><AppIcon name="chevron-right" size={18} /></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={onOpenMedicalRecord}><Text style={[styles.link, styles.secondaryLink]}>Xem hồ sơ y tế đã lưu</Text><AppIcon name="chevron-right" size={16} style={styles.secondaryChevron} /></TouchableOpacity>
    </>}
    {screen === 'scan' && <>
      <View style={styles.resultCard}><Text style={styles.resultTitle}>Ảnh và hồ sơ sức khỏe là dữ liệu nhạy cảm</Text><Text style={styles.copy}>Ứng dụng ưu tiên quét chữ trên thiết bị và tự động dùng dịch vụ đọc ảnh phiếu xét nghiệm tạm thời trên máy chủ (không lưu trữ) khi thiết bị hoặc bảng nhiều cột chưa đọc được trực tiếp. Ảnh và số liệu chỉ được lưu vào kho riêng tư của bạn sau khi bạn kiểm tra và xác nhận.</Text></View>
      {!healthRecordConsent ? <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={enableRecordStorage} disabled={consentBusy}>{consentBusy ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Đồng ý lưu hồ sơ xét nghiệm</Text>}</TouchableOpacity> : <>
        <View style={styles.scanStage}><View style={styles.scanFrame}><View style={styles.cornerTL} /><View style={styles.cornerTR} /><View style={styles.paper}><Text style={styles.paperTitle}>PHIẾU XÉT NGHIỆM MÁU</Text><View style={styles.paperLine} /><View style={styles.paperLine} /><View style={styles.paperLineShort} /><View style={styles.paperLine} /><Text style={styles.paperBlank}>Đặt thẳng tờ kết quả, rõ cột Tên chỉ số · Kết quả · Đơn vị</Text></View><View style={styles.cornerBL} /><View style={styles.cornerBR} /></View></View>
        <View style={styles.scanControls}><TouchableOpacity accessibilityRole="button" accessibilityLabel="Chọn ảnh kết quả xét nghiệm" style={styles.scanSmall} onPress={() => chooseImage(false)}><AppIcon name="image" size={20} /><Text style={styles.scanControlLabel}>Chọn ảnh</Text></TouchableOpacity><TouchableOpacity accessibilityRole="button" accessibilityLabel="Chụp ảnh kết quả xét nghiệm" style={styles.capture} onPress={() => chooseImage(true)}><AppIcon name="camera" size={23} /></TouchableOpacity><TouchableOpacity accessibilityRole="button" style={styles.scanSmall} onPress={onOpenMedicalRecord}><AppIcon name="file-heart" size={20} /><Text style={styles.scanControlLabel}>Hồ sơ</Text></TouchableOpacity></View>
      </>}
      {!!ocrError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.copy}>{ocrError}</Text></View>}
      <Text style={styles.scanHelp}>Ứng dụng chỉ hỗ trợ số hóa phiếu xét nghiệm, không diễn giải hay chẩn đoán y tế. Hãy đối chiếu từng giá trị với ảnh gốc.</Text>
    </>}
    {screen === 'result' && <>
      <View style={styles.resultCard}><Text style={styles.resultTitle}>{recordSaved ? 'Hồ sơ đã được lưu vào tài khoản' : 'Rà soát nội dung trước khi lưu'}</Text><Text style={styles.copy}>Chỉ xác nhận từng giá trị sau khi đã đối chiếu với ảnh gốc. Các giá trị không được diễn giải y tế.</Text></View>
      {photo?.uri && <Image accessibilityLabel="Ảnh xét nghiệm đang được rà soát trên thiết bị" source={{ uri: photo.uri }} style={styles.sourcePreview} resizeMode="contain" />}
      {ocrBusy && <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.copy}>Đang quét ảnh phiếu xét nghiệm…</Text></View>}
      {!!ocrError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.copy}>{ocrError}</Text>{photo?.uri && <TouchableOpacity accessibilityRole="button" onPress={() => processImage(photo.uri, photo)}><Text style={styles.link}>Thử nhận diện lại</Text></TouchableOpacity>}</View>}
      {!ocrBusy && candidates.length === 0 && <View style={styles.notice}><Text style={styles.copy}>Chưa trích xuất tự động được dòng kết quả từ ảnh. Bạn có thể dán chữ từ phiếu xét nghiệm để tách tự động, chọn nhanh chỉ số máu bên dưới hoặc nhập thủ công.</Text></View>}

      <View style={styles.helperCard}>
        <TouchableOpacity accessibilityRole="button" style={styles.helperHeader} onPress={() => setShowTextExtractor(current => !current)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.infoTitle}>Tách tự động từ văn bản phiếu xét nghiệm</Text>
            <Text style={styles.copy}>Hữu ích khi thiết bị/Expo Go chưa bật OCR ảnh hoặc ảnh chụp bị mờ.</Text>
          </View>
          <Text style={styles.link}>{showTextExtractor ? 'Thu gọn' : 'Mở'}</Text>
        </TouchableOpacity>
        {showTextExtractor && <View style={styles.extractorBody}>
          <TextInput
            accessibilityLabel="Nội dung văn bản phiếu xét nghiệm"
            value={pastedLabText}
            onChangeText={setPastedLabText}
            multiline
            maxLength={10000}
            placeholder={'Ví dụ:\nGlucose máu 5.4 mmol/L (3.9 - 6.4)\nHbA1c 5.6 % 4.0 - 5.6\nHemoglobin (HGB) 140 g/L 120 - 160'}
            style={[styles.input, styles.extractorInput]}
          />
          <TouchableOpacity accessibilityRole="button" style={styles.extractButton} onPress={extractFromPastedText}>
            <Text style={styles.extractButtonText}>Tách chỉ số từ văn bản</Text>
          </TouchableOpacity>
        </View>}
        {!!textExtractFeedback && <Text accessibilityLiveRegion="polite" style={styles.copy}>{textExtractFeedback}</Text>}
      </View>

      <Text style={styles.inputLabel}>Thêm nhanh chỉ số xét nghiệm máu thường gặp</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetStrip}>
        {COMMON_BLOOD_TEST_PRESETS.map(preset => <TouchableOpacity
          key={preset.key}
          accessibilityRole="button"
          accessibilityLabel={`Thêm chỉ số ${preset.name}`}
          style={styles.presetChip}
          onPress={() => addPresetCandidate(preset)}
        >
          <Text style={styles.presetChipText}>+ {preset.name}</Text>
        </TouchableOpacity>)}
      </ScrollView>

      <Text style={styles.inputLabel}>Tên hồ sơ</Text><TextInput accessibilityLabel="Tên hồ sơ xét nghiệm" value={recordTitle} onChangeText={setRecordTitle} maxLength={120} style={styles.input} />
      <Text style={styles.inputLabel}>Ngày xét nghiệm (YYYY-MM-DD, tùy chọn)</Text><TextInput accessibilityLabel="Ngày xét nghiệm" value={recordDate} onChangeText={setRecordDate} placeholder="YYYY-MM-DD" autoCapitalize="none" style={styles.input} />
      <Text style={styles.inputLabel}>Ghi chú</Text><TextInput accessibilityLabel="Ghi chú xét nghiệm" value={recordNote} onChangeText={setRecordNote} maxLength={1000} multiline style={[styles.input, styles.multiline]} />
      <View style={styles.candidatesHeader}>
        <Text style={[styles.sectionTitle, styles.candidatesTitle]}>Giá trị đã nhận diện · xác nhận từng dòng</Text>
        {candidates.length > 0 && <Text style={styles.progressBadge}>Đã đối chiếu {confirmedCount}/{candidates.length}</Text>}
      </View>
      {candidates.length > 1 && <TouchableOpacity accessibilityRole="button" style={styles.confirmAllButton} onPress={toggleConfirmAllCandidates}>
        <Text style={styles.extractButtonText}>{confirmedCount === candidates.length ? 'Bỏ xác nhận tất cả' : 'Đã đối chiếu tất cả dòng với ảnh gốc'}</Text>
      </TouchableOpacity>}
      {candidates.map((item, index) => <View key={item.id} style={styles.candidateCard}>
        <TextInput accessibilityLabel={'Tên chỉ số ' + (index + 1)} value={item.name} onChangeText={value => updateCandidate(item.id, 'name', value)} placeholder="Tên chỉ số (VD: Glucose máu)" maxLength={100} style={styles.input} />
        <View style={styles.candidateFields}><TextInput accessibilityLabel={'Giá trị chỉ số ' + (index + 1)} value={item.value} onChangeText={value => updateCandidate(item.id, 'value', value)} placeholder="Giá trị" maxLength={100} style={[styles.input, styles.candidateInput]} /><TextInput accessibilityLabel={'Đơn vị chỉ số ' + (index + 1)} value={item.unit} onChangeText={value => updateCandidate(item.id, 'unit', value)} placeholder="Đơn vị" maxLength={40} style={[styles.input, styles.candidateInput]} /></View>
        <TextInput accessibilityLabel={'Khoảng tham chiếu chỉ số ' + (index + 1)} value={item.referenceRange} onChangeText={value => updateCandidate(item.id, 'referenceRange', value)} placeholder="Khoảng tham chiếu (nếu có)" maxLength={80} style={styles.input} />
        <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel={'Xác nhận chỉ số ' + (index + 1)} accessibilityState={{ checked: item.confirmed }} style={styles.confirmRow} onPress={() => updateCandidate(item.id, 'confirmed', !item.confirmed)}><View style={[styles.confirmBox, item.confirmed && styles.confirmedBox]}>{item.confirmed && <AppIcon name="check" size={15} color="white" />}</View><Text style={styles.copy}>Đã đối chiếu với ảnh gốc</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Xóa chỉ số ' + (index + 1)} onPress={() => setCandidates(current => current.filter(row => row.id !== item.id))}><Text style={styles.link}>Xóa dòng</Text></TouchableOpacity>
      </View>)}
      <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={addManualCandidate}><Text style={styles.link}>Thêm dòng thủ công</Text></TouchableOpacity>
      {recordSaved && <View style={styles.resultCard}><Text style={styles.resultTitle}>Các giá trị đã được lưu</Text>{pendingUpload && <><Text style={styles.copy}>Ảnh nguồn chưa tải lên. Các giá trị đã lưu; hãy thử tải ảnh lên lại.</Text><TouchableOpacity accessibilityRole="button" onPress={saveReviewedRecord}><Text style={styles.link}>Tải ảnh nguồn lên lại</Text></TouchableOpacity></>}</View>}
      {!!recordError && <View accessibilityRole="alert" style={styles.notice}><Text style={styles.copy}>{recordError}</Text></View>}
      {!recordSaved && <TouchableOpacity accessibilityRole="button" style={[styles.primary, (recordSaving || !photo || !healthRecordConsent || !validateHealthRecordCandidates(candidates)) && styles.disabled]} disabled={recordSaving || !photo || !healthRecordConsent || !validateHealthRecordCandidates(candidates)} onPress={saveReviewedRecord}>{recordSaving ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Xác nhận và lưu hồ sơ</Text>}</TouchableOpacity>}
      {recordSaved && !pendingUpload && <TouchableOpacity accessibilityRole="button" style={styles.primary} onPress={onOpenMedicalRecord}><Text style={styles.primaryText}>Mở hồ sơ đã lưu</Text></TouchableOpacity>}
      <TouchableOpacity accessibilityRole="button" style={styles.secondary} onPress={() => setScreen('scan')}><Text style={styles.link}>Quay lại quét</Text></TouchableOpacity>
    </>}
  </ScrollView>;
}

function Measure({ label, value, unit }) { return <View style={styles.measure}><Text style={styles.measureLabel}>{label}</Text><Text style={styles.measureValue}>{value}<Text style={styles.measureUnit}> {unit}</Text></Text></View>; }
function Toggle({ label, hint, value, onPress }) { return <TouchableOpacity accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value }} style={styles.toggleRow} onPress={onPress}><View style={{ flex: 1 }}><Text style={styles.infoTitle}>{label}</Text><Text style={styles.copy}>{hint}</Text></View><View style={[styles.toggleTrack, value && styles.toggleOn]}><View style={[styles.toggleThumb, value && styles.thumbOn]} /></View></TouchableOpacity>; }
function Chip({ label, selected, onPress }) { return <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chipOn]} onPress={onPress}><Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text></TouchableOpacity>; }

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface }, content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 112 }, header: { marginBottom: 4 },
  healthCard: { padding: 15, marginTop: 7, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, profileHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 }, profileAvatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#DDE8FF', alignItems: 'center', justifyContent: 'center' }, profileName: { color: colors.text, fontSize: 17, fontWeight: '800' }, profileMeta: { color: colors.muted, fontSize: 12, marginTop: 4 }, editIcon: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }, measureRow: { flexDirection: 'row', gap: 9 }, measure: { flex: 1, minHeight: 82, alignItems: 'center', justifyContent: 'center', backgroundColor: '#EEF3FF', borderRadius: 13 }, measureLabel: { color: colors.muted, fontSize: 13, fontWeight: '700' }, measureValue: { color: colors.primary, fontSize: 23, fontWeight: '900', marginTop: 5 }, measureUnit: { color: colors.muted, fontSize: 12, fontWeight: '500' }, bmiCard: { padding: 13, marginTop: 11, backgroundColor: '#EEF3FF', borderRadius: 13 }, bmiLabel: { color: colors.text, fontSize: 13, fontWeight: '700' }, bmiValue: { color: colors.primary, fontSize: 21, fontWeight: '900', marginTop: 4 }, conditionText: { color: colors.text, fontSize: 15, fontWeight: '700' }, editProfileButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.pill, marginTop: 14 }, editProfileText: { color: 'white', fontSize: 15, fontWeight: '800' },
  bloodScanBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, marginTop: 12, borderRadius: 14, backgroundColor: '#EEF4FF', borderWidth: 1, borderColor: '#CFE0FF' },
  infoTitle: { color: colors.text, fontSize: 15, lineHeight: 21, fontWeight: '800' }, copy: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 5 }, toggleRow: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderColor: colors.border }, toggleTrack: { width: 50, height: 30, padding: 4, borderRadius: 16, backgroundColor: '#D7DFEE', justifyContent: 'center' }, toggleOn: { backgroundColor: colors.primary }, toggleThumb: { width: 22, height: 22, borderRadius: 12, backgroundColor: 'white' }, thumbOn: { alignSelf: 'flex-end' },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 17, marginBottom: 8 }, chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, preferenceGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { minHeight: 50, paddingHorizontal: 14, borderRadius: 17, justifyContent: 'center', backgroundColor: '#E8EDFA' }, chipOn: { backgroundColor: colors.primary }, chipText: { color: colors.primaryDark, fontSize: 14, fontWeight: '700' }, chipTextOn: { color: 'white' },
  scanCard: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, marginTop: 15, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 13 }, scanIcon: { width: 43, height: 43, borderRadius: 12, backgroundColor: '#E9F4FF', alignItems: 'center', justifyContent: 'center' }, link: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 7 }, primary: { minHeight: 56, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, marginTop: 14, paddingHorizontal: 12 }, primaryText: { color: 'white', fontSize: 15, fontWeight: '800' }, secondary: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 }, secondaryLink: { marginTop: 0 }, secondaryChevron: { marginTop: 0 }, disabled: { opacity: 0.45 },
  resultCard: { padding: 15, marginTop: 10, backgroundColor: '#E7F2FF', borderRadius: 14 }, resultTitle: { color: colors.primaryDark, fontSize: 14, fontWeight: '800' }, inputLabel: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 13, marginBottom: 5 }, input: { minHeight: 47, borderWidth: 1, borderColor: colors.border, borderRadius: 10, paddingHorizontal: 11, color: colors.text, backgroundColor: 'white' }, budgetError: { color: colors.warning, fontSize: 12, lineHeight: 17, marginTop: 5 }, multiline: { minHeight: 72, paddingTop: 10, textAlignVertical: 'top' }, scanStage: { height: 260, backgroundColor: '#E5EBF5', borderRadius: 16, marginTop: 12, alignItems: 'center', justifyContent: 'center' }, scanFrame: { width: '82%', height: '79%', alignItems: 'center', justifyContent: 'center' }, paper: { width: '83%', height: '91%', backgroundColor: 'white', borderRadius: 5, padding: 17, elevation: 3, justifyContent: 'center' }, paperTitle: { color: '#8C97A9', fontSize: 11, textAlign: 'center', fontWeight: '800', marginBottom: 18 }, paperLine: { height: 4, borderRadius: 2, backgroundColor: '#E1E6EE', marginVertical: 7 }, paperLineShort: { width: '68%', height: 4, borderRadius: 2, backgroundColor: '#E1E6EE', marginVertical: 7 }, paperBlank: { color: '#AAB4C3', fontSize: 11, textAlign: 'center', marginTop: 17 }, cornerTL: { position: 'absolute', zIndex: 1, left: 0, top: 0, width: 35, height: 35, borderLeftWidth: 4, borderTopWidth: 4, borderColor: colors.primary }, cornerTR: { position: 'absolute', zIndex: 1, right: 0, top: 0, width: 35, height: 35, borderRightWidth: 4, borderTopWidth: 4, borderColor: colors.primary }, cornerBL: { position: 'absolute', zIndex: 1, left: 0, bottom: 0, width: 35, height: 35, borderLeftWidth: 4, borderBottomWidth: 4, borderColor: colors.primary }, cornerBR: { position: 'absolute', zIndex: 1, right: 0, bottom: 0, width: 35, height: 35, borderRightWidth: 4, borderBottomWidth: 4, borderColor: colors.primary },
  scanControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginTop: 12 }, scanSmall: { minHeight: 54, alignItems: 'center', minWidth: 72 }, scanControlLabel: { color: colors.muted, fontSize: 12, marginTop: 3 }, capture: { width: 64, height: 64, borderRadius: 32, borderWidth: 4, borderColor: colors.primary, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' }, scanHelp: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 12 }, notice: { padding: 12, backgroundColor: '#FFF7E6', borderRadius: 10, marginTop: 10 }, sourcePreview: { width: '100%', height: 210, marginTop: 10, backgroundColor: '#EDF1FA' }, loadingRow: { minHeight: 48, flexDirection: 'row', gap: 9, alignItems: 'center' },
  helperCard: { padding: 13, marginTop: 12, borderRadius: 13, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, helperHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 }, extractorBody: { marginTop: 10, gap: 9 }, extractorInput: { minHeight: 96, paddingTop: 10, textAlignVertical: 'top' }, extractButton: { minHeight: 44, borderRadius: radius.pill, backgroundColor: '#E8F0FF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 }, extractButtonText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  presetStrip: { gap: 8, paddingVertical: 4 }, presetChip: { minHeight: 38, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: '#E9F0FF', justifyContent: 'center' }, presetChipText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  candidatesHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 17, marginBottom: 8 }, candidatesTitle: { flex: 1, marginTop: 0, marginBottom: 0 }, progressBadge: { color: colors.primaryDark, backgroundColor: '#E7F0FF', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, fontSize: 12, fontWeight: '800' }, confirmAllButton: { minHeight: 40, borderRadius: radius.pill, backgroundColor: '#E8F0FF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, marginBottom: 4 },
  candidateCard: { padding: 11, marginTop: 9, borderRadius: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, gap: 8 }, candidateFields: { flexDirection: 'row', gap: 8 }, candidateInput: { flex: 1 }, confirmRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }, confirmBox: { width: 24, height: 24, borderRadius: 5, borderWidth: 1, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center' }, confirmedBox: { backgroundColor: colors.primary },
});
