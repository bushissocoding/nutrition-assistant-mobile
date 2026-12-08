import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import LabNutritionProposalCard, { applyConfirmedLabChangesToProfile, formatConstraintRange } from '../../shared/components/LabNutritionProposalCard';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as SecureStore from '../../services/secure-storage';
import { calculateAdultBmi, normalizeProfile, NUTRIENTS } from '../profile/profile-model.cjs';
import { colors, radius } from '../../theme/tokens';
import { createAndShareMedicalRecord } from './medical-record-export';
import { api } from '../../services/api';
import { cacheHospitalDiets, CONDITION_LABELS, formatHospitalDietDisplayName, useHospitalDietRecord } from '../profile/hospital-diet-display';
import {
  calculateHospitalDietReference,
  classifyNormalHospitalDietCode,
  formatNutrientRange,
  isAdultNormalHospitalDietCode,
} from '../../../../shared/domain/hospital-diet-scaling.cjs';
import { AVOIDED_INGREDIENTS } from '../../../../shared/domain/personalization.cjs';

const ALLERGY_OPTIONS = AVOIDED_INGREDIENTS.map(item => item.label);
const ALLERGY_OPTION_LOOKUP = new Map(ALLERGY_OPTIONS.map(label => [label.toLocaleLowerCase('vi'), label]));

function numberText(value, unit) { return value === '' || value == null ? 'Chưa nhập' : `${value} ${unit}`.trim(); }
const HEALTH_RECORD_PAGE_SIZE = 100;
const HOSPITAL_DIET_PAGE_LIMIT = 100;
const HOSPITAL_DIET_MAX_PAGES = 5;

function normalizeSearchText(value) {
  return String(value ?? '')
    .replace(/[Đđ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function displayText(value, fallback) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'Có' : 'Không';
  return fallback;
}

function buildEditDraft(normalizedProfile) {
  const seen = new Set();
  const allergies = [];
  for (const item of normalizedProfile.allergies || []) {
    const canonical = ALLERGY_OPTION_LOOKUP.get(String(item ?? '').trim().toLocaleLowerCase('vi'));
    if (!canonical || seen.has(canonical)) continue;
    seen.add(canonical);
    allergies.push(canonical);
  }
  return {
    heightCm: normalizedProfile.heightCm === '' || normalizedProfile.heightCm == null ? '' : String(normalizedProfile.heightCm),
    weightKg: normalizedProfile.weightKg === '' || normalizedProfile.weightKg == null ? '' : String(normalizedProfile.weightKg),
    age: normalizedProfile.age === '' || normalizedProfile.age == null ? '' : String(normalizedProfile.age),
    conditionType: normalizedProfile.conditionType || 'unspecified',
    hospitalDietCode: normalizedProfile.hospitalDietCode || null,
    allergies: allergies.slice(0, 24),
  };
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
    note: displayText(record.note, ''),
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

export default function MedicalRecordScreen({ profile, account, onSaveProfile, onBack, onNavigate, onScanBloodTest }) {
  const [savedProfile, setSavedProfile] = useState(profile || {});
  const [editing, setEditing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editError, setEditError] = useState('');
  const [draft, setDraft] = useState(() => buildEditDraft(normalizeProfile(profile)));
  const [newAllergyText, setNewAllergyText] = useState('');
  const [hospitalDiets, setHospitalDiets] = useState([]);
  const [hospitalDietsLoaded, setHospitalDietsLoaded] = useState(false);
  const [hospitalDietsLoading, setHospitalDietsLoading] = useState(false);
  const [hospitalDietNotice, setHospitalDietNotice] = useState('');
  const [diseaseQuery, setDiseaseQuery] = useState('');

  // All collapsible sections start collapsed by default
  const [expandedSections, setExpandedSections] = useState({
    conditions: false,
    allergies: false,
    labs: false,
  });

  const [showPreview, setShowPreview] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFeedback, setExportFeedback] = useState(null);
  const [records, setRecords] = useState([]);
  const [recordsLoading, setRecordsLoading] = useState(Boolean(account?.id));
  const [recordsError, setRecordsError] = useState('');
  const [recordsVersion, setRecordsVersion] = useState(0);
  const [recordActionBusy, setRecordActionBusy] = useState(null);

  const [analysisRecordId, setAnalysisRecordId] = useState(null);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [applyingChanges, setApplyingChanges] = useState(false);
  const [changesApplied, setChangesApplied] = useState(false);
  const [applyError, setApplyError] = useState('');
  const [confirmedAnalysisFingerprint, setConfirmedAnalysisFingerprint] = useState(null);

  const fingerprintStorageKey = account?.id
    ? `lab_analysis_fp_${String(account.id).replace(/[^A-Za-z0-9._-]/g, '_')}`
    : null;

  useEffect(() => {
    if (!fingerprintStorageKey || typeof SecureStore?.getItemAsync !== 'function') {
      setConfirmedAnalysisFingerprint(null);
      return undefined;
    }
    let active = true;
    Promise.resolve()
      .then(() => SecureStore.getItemAsync(fingerprintStorageKey))
      .then(value => { if (active && typeof value === 'string' && value) setConfirmedAnalysisFingerprint(value); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [fingerprintStorageKey]);

  useEffect(() => {
    setSavedProfile(profile || {});
    if (!editing) {
      setDraft(buildEditDraft(normalizeProfile(profile)));
    }
  }, [profile]);

  function toggleSection(key) {
    setExpandedSections(current => ({ ...current, [key]: !current[key] }));
  }

  const normalized = normalizeProfile(savedProfile);
  const liveProfileForCalculation = editing
    ? normalizeProfile({
      ...savedProfile,
      heightCm: draft.heightCm,
      weightKg: draft.weightKg,
      age: draft.age,
      conditionType: draft.conditionType,
      hospitalDietCode: draft.hospitalDietCode,
      allergies: draft.allergies,
    })
    : normalized;

  useEffect(() => {
    if (!editing || hospitalDietsLoaded || typeof api?.searchDatasetHospitalDiets !== 'function') return undefined;
    const controller = new AbortController();
    let active = true;
    setHospitalDietsLoading(true);
    setHospitalDietNotice('');

    (async () => {
      const collected = [];
      const seen = new Set();
      let offset = 0;
      for (let page = 0; page < HOSPITAL_DIET_MAX_PAGES; page += 1) {
        const result = await api.searchDatasetHospitalDiets(
          { limit: HOSPITAL_DIET_PAGE_LIMIT, offset },
          { signal: controller.signal },
        );
        const items = Array.isArray(result?.items) ? result.items : [];
        for (const item of items) {
          const key = item?.id || item?.code;
          if (!key || seen.has(key)) continue;
          seen.add(key);
          collected.push(item);
        }
        const hasMore = Boolean(result?.pagination?.hasMore);
        if (!hasMore || items.length === 0) break;
        offset += items.length;
      }
      if (!active) return;
      cacheHospitalDiets(collected);
      setHospitalDiets(collected);
      setHospitalDietsLoaded(true);
      setHospitalDietsLoading(false);
    })().catch(() => {
      if (!active) return;
      setHospitalDiets([]);
      setHospitalDietsLoading(false);
      setHospitalDietNotice('Không tải được danh sách bệnh lúc này.');
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [editing, hospitalDietsLoaded]);

  const indexedHospitalDiets = useMemo(() => {
    const entries = [];
    let addedNormalAdult = false;
    for (const record of hospitalDiets) {
      if (record?.ageGroup !== 'pediatric' && isAdultNormalHospitalDietCode(record?.code)) {
        if (addedNormalAdult) continue;
        addedNormalAdult = true;
        const label = 'Chế độ ăn thông thường';
        entries.push({
          key: '__normal_adult_diet__',
          isNormalAdultDiet: true,
          label,
          searchName: normalizeSearchText(label),
          searchCode: 'bt bt01-x bt02-x',
        });
        continue;
      }
      const displayName = formatHospitalDietDisplayName(record);
      entries.push({
        record,
        key: record.id || record.code,
        label: displayName,
        searchName: normalizeSearchText(displayName),
        searchCode: normalizeSearchText(record?.code),
      });
    }
    return entries;
  }, [hospitalDiets]);

  const normalizedDiseaseQuery = useMemo(() => normalizeSearchText(diseaseQuery), [diseaseQuery]);
  const diseaseOptions = useMemo(() => {
    const rows = [];
    for (const entry of indexedHospitalDiets) {
      if (!normalizedDiseaseQuery || entry.searchName.includes(normalizedDiseaseQuery) || entry.searchCode.includes(normalizedDiseaseQuery)) {
        rows.push(entry);
      }
    }
    return rows;
  }, [indexedHospitalDiets, normalizedDiseaseQuery]);

  const [fallbackDietRecord, setFallbackDietRecord] = useState(null);
  const directHospitalDietRecord = useHospitalDietRecord(liveProfileForCalculation);
  const needsConditionDietLookup = !liveProfileForCalculation.hospitalDietCode
    && liveProfileForCalculation.conditionType
    && liveProfileForCalculation.conditionType !== 'unspecified'
    && liveProfileForCalculation.conditionType !== 'other';

  useEffect(() => {
    if (!needsConditionDietLookup || typeof api?.searchDatasetHospitalDiets !== 'function') {
      setFallbackDietRecord(null);
      return undefined;
    }
    let active = true;
    const controller = new AbortController();
    Promise.resolve()
      .then(() => api.searchDatasetHospitalDiets({ conditionType: liveProfileForCalculation.conditionType, limit: 10 }, { signal: controller.signal }))
      .then(result => {
        if (!active) return;
        const items = Array.isArray(result?.items) ? result.items : [];
        const preferPediatric = Number(liveProfileForCalculation.age) > 0 && Number(liveProfileForCalculation.age) < 18;
        const match = items.find(item => (preferPediatric ? item?.ageGroup === 'pediatric' : item?.ageGroup !== 'pediatric')) || items[0] || null;
        if (match) cacheHospitalDiets([match]);
        setFallbackDietRecord(match);
      })
      .catch(() => { if (active) setFallbackDietRecord(null); });
    return () => { active = false; controller.abort(); };
  }, [needsConditionDietLookup, liveProfileForCalculation.conditionType, liveProfileForCalculation.age]);

  const hospitalDietRecord = directHospitalDietRecord || (needsConditionDietLookup ? fallbackDietRecord : null);
  const hasSelectedCondition = Boolean(liveProfileForCalculation.hospitalDietCode)
    || (liveProfileForCalculation.conditionType && liveProfileForCalculation.conditionType !== 'unspecified');
  const conditionLabel = hasSelectedCondition
    ? (directHospitalDietRecord?.displayName || CONDITION_LABELS[liveProfileForCalculation.conditionType] || hospitalDietRecord?.displayName || 'Chưa có bệnh lý')
    : 'Chưa có bệnh lý';
  const dietReference = hospitalDietRecord ? calculateHospitalDietReference(hospitalDietRecord, liveProfileForCalculation) : null;
  const bmi = calculateAdultBmi(liveProfileForCalculation);
  const dynamicReferenceRows = (dietReference?.dynamicNutrients || []).map(item => `${item.label}: ${formatNutrientRange(item)}`);
  const fixedReferenceRows = (dietReference?.fixedNutrients || []).map(item => `${item.label}: ${formatNutrientRange(item)}`);
  const isDraftDiseaseChanged = editing
    && (draft.conditionType !== normalized.conditionType
      || (draft.hospitalDietCode || null) !== (normalized.hospitalDietCode || null));
  const appliedHardLimitRows = isDraftDiseaseChanged
    ? []
    : NUTRIENTS
        .filter(nutrient => normalized.hardLimits?.[nutrient.key])
        .map(nutrient => `${nutrient.label}: ${formatConstraintRange(normalized.hardLimits[nutrient.key], nutrient.unit)}`);
  const showAppliedHardLimits = appliedHardLimitRows.length > 0 && (!dietReference || records.length > 0);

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

  function startEditing() {
    setDraft(buildEditDraft(normalizeProfile(savedProfile)));
    setDiseaseQuery('');
    setNewAllergyText('');
    setEditError('');
    setEditing(true);
  }

  function cancelEditing() {
    setDraft(buildEditDraft(normalizeProfile(savedProfile)));
    setDiseaseQuery('');
    setNewAllergyText('');
    setEditError('');
    setEditing(false);
  }

  function clearDiseaseSelection() {
    setDraft(current => ({ ...current, hospitalDietCode: null, conditionType: 'unspecified' }));
  }

  function selectHospitalDiet(record) {
    const nextCode = typeof record?.code === 'string' && /^[A-Z0-9-]{2,20}$/.test(record.code) ? record.code : null;
    const nextCondition = Array.isArray(record?.conditionTypes) && record.conditionTypes.length > 0
      ? record.conditionTypes[0]
      : 'other';
    setDraft(current => ({
      ...current,
      hospitalDietCode: nextCode,
      conditionType: nextCode ? nextCondition : 'unspecified',
    }));
  }

  function selectNormalAdultDiet() {
    setDraft(current => {
      const classified = classifyNormalHospitalDietCode({
        ...savedProfile,
        age: current.age,
        heightCm: current.heightCm,
        weightKg: current.weightKg,
      });
      return {
        ...current,
        hospitalDietCode: classified.code,
        conditionType: 'other',
      };
    });
  }

  function toggleDraftAllergy(option) {
    const key = option.toLocaleLowerCase('vi');
    setDraft(current => {
      const exists = current.allergies.some(item => item.toLocaleLowerCase('vi') === key);
      if (exists) {
        return { ...current, allergies: current.allergies.filter(item => item.toLocaleLowerCase('vi') !== key) };
      }
      if (current.allergies.length >= 24) return current;
      return { ...current, allergies: [...current.allergies, option] };
    });
  }

  async function saveInlineEdits() {
    if (savingProfile) return;
    const ageText = String(draft.age ?? '').trim();
    const heightText = String(draft.heightCm ?? '').trim();
    const weightText = String(draft.weightKg ?? '').trim();

    if (!/^\d+$/.test(ageText) || Number(ageText) < 1 || Number(ageText) > 120) {
      setEditError('Nhập tuổi hợp lệ từ 1 đến 120.');
      return;
    }
    if (!heightText || !Number.isFinite(Number(heightText)) || Number(heightText) < 50 || Number(heightText) > 260) {
      setEditError('Nhập chiều cao hợp lệ từ 50 đến 260 cm.');
      return;
    }
    if (!weightText || !Number.isFinite(Number(weightText)) || Number(weightText) < 2 || Number(weightText) > 500) {
      setEditError('Nhập cân nặng hợp lệ từ 2 đến 500 kg.');
      return;
    }

    const dedupedAllergies = [];
    const seenAllergies = new Set();
    for (const item of draft.allergies) {
      const canonical = ALLERGY_OPTION_LOOKUP.get(String(item ?? '').trim().toLocaleLowerCase('vi'));
      if (!canonical || seenAllergies.has(canonical)) continue;
      seenAllergies.add(canonical);
      dedupedAllergies.push(canonical);
    }
    if (dedupedAllergies.length > 24) {
      setEditError('Nhập tối đa 24 mục dị ứng.');
      return;
    }

    const resolvedHospitalDietCode = draft.hospitalDietCode
      || (needsConditionDietLookup && fallbackDietRecord?.code ? fallbackDietRecord.code : null);
    const diseaseChanged = draft.conditionType !== normalized.conditionType
      || resolvedHospitalDietCode !== (normalized.hospitalDietCode || null);

    const updatedBase = normalizeProfile({
      ...savedProfile,
      age: Number(ageText),
      heightCm: Number(heightText),
      weightKg: Number(weightText),
      conditionType: draft.conditionType,
      hospitalDietCode: resolvedHospitalDietCode,
      allergies: dedupedAllergies,
      ...(diseaseChanged ? { mode: 'healthy', hardLimits: {}, medicalLimitsConfirmed: false } : {}),
    });
    const nextProfile = isAdultNormalHospitalDietCode(updatedBase.hospitalDietCode)
      ? { ...updatedBase, hospitalDietCode: classifyNormalHospitalDietCode(updatedBase).code }
      : updatedBase;

    setSavingProfile(true);
    setEditError('');
    try {
      const persisted = onSaveProfile ? await onSaveProfile(nextProfile) : nextProfile;
      const finalProfile = persisted || nextProfile;
      setSavedProfile(finalProfile);
      setDraft(buildEditDraft(normalizeProfile(finalProfile)));
      setDiseaseQuery('');
      setNewAllergyText('');
      setEditing(false);
      if (diseaseChanged) {
        setConfirmedAnalysisFingerprint(null);
        setAnalysis(null);
        setChangesApplied(false);
        if (fingerprintStorageKey && typeof SecureStore?.deleteItemAsync === 'function') {
          SecureStore.deleteItemAsync(fingerprintStorageKey).catch(() => undefined);
        }
      }
    } catch (error) {
      setEditError(error?.message || 'Không thể lưu thay đổi hồ sơ y tế lúc này. Hãy thử lại.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function analyzeSavedRecord(record) {
    if (typeof api.analyzeMyHealthRecordNutrition !== 'function' || !record?.results?.length) return;
    setAnalysisRecordId(record.id);
    setAnalysisBusy(true);
    setAnalysisError('');
    setAnalysis(null);
    setChangesApplied(false);
    setApplyError('');
    try {
      const referenceKeyMap = {
        energyKcal: 'energyKcal',
        protein: 'proteinG',
        carbohydrate: 'carbohydrateG',
        fat: 'fatG',
        fiberG: 'fiberG',
        sodiumMg: 'sodiumMg',
      };
      const referenceRanges = {};
      for (const item of [...(dietReference?.dynamicNutrients || []), ...(dietReference?.fixedNutrients || [])]) {
        const nutrientKey = referenceKeyMap[item?.key];
        if (!nutrientKey) continue;
        const range = {};
        if (item.min !== null && item.min !== undefined && Number.isFinite(Number(item.min))) {
          range.min = Math.round(Number(item.min));
        }
        if (item.max !== null && item.max !== undefined && Number.isFinite(Number(item.max))) {
          range.max = Math.round(Number(item.max));
        }
        if (Object.keys(range).length > 0) referenceRanges[nutrientKey] = range;
      }
      const dietBaseline = (dynamicReferenceRows.length > 0 || fixedReferenceRows.length > 0)
        ? {
            conditionLabel,
            hospitalDietCode: normalized.hospitalDietCode || null,
            dynamicNutrients: dynamicReferenceRows,
            fixedNutrients: fixedReferenceRows,
            ranges: referenceRanges,
          }
        : undefined;
      const response = await api.analyzeMyHealthRecordNutrition({
        recordId: record.canAccess ? record.id : undefined,
        results: record.results.map(({ name, value, unit, referenceRange }) => ({ name, value, unit, referenceRange })),
        ...(confirmedAnalysisFingerprint ? { lastConfirmedFingerprint: confirmedAnalysisFingerprint } : {}),
        ...(dietBaseline ? { dietBaseline } : {}),
      });
      if (!response?.analysis) throw new Error('Máy chủ chưa trả về kết quả phân tích dinh dưỡng.');
      setAnalysis(response.analysis);
    } catch (error) {
      setAnalysisError(error?.message || 'Không thể phân tích AI cho kết quả xét nghiệm lúc này.');
    } finally {
      setAnalysisBusy(false);
    }
  }

  async function confirmApplyNutritionChanges(selectedChanges) {
    if (applyingChanges || !Array.isArray(selectedChanges) || selectedChanges.length === 0) return;
    setApplyingChanges(true);
    setApplyError('');
    try {
      const nextProfile = applyConfirmedLabChangesToProfile(savedProfile, selectedChanges);
      const persisted = onSaveProfile ? await onSaveProfile(nextProfile) : nextProfile;
      setSavedProfile(persisted || nextProfile);
      setChangesApplied(true);
      if (typeof analysis?.evidenceFingerprint === 'string' && analysis.evidenceFingerprint) {
        setConfirmedAnalysisFingerprint(analysis.evidenceFingerprint);
        if (fingerprintStorageKey && typeof SecureStore?.setItemAsync === 'function') {
          SecureStore.setItemAsync(fingerprintStorageKey, analysis.evidenceFingerprint).catch(() => undefined);
        }
      }
    } catch (error) {
      setApplyError(error?.message || 'Không lưu được thay đổi ràng buộc dinh dưỡng. Hãy thử lại.');
    } finally {
      setApplyingChanges(false);
    }
  }

  const exportedDateLabel = (() => {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  })();

  const pdfDocumentData = {
    personName: normalized.username || account?.email || 'Hồ sơ cá nhân',
    exportedAt: exportedDateLabel,
    metrics: {
      height: numberText(normalized.heightCm, 'cm'),
      weight: numberText(normalized.weightKg, 'kg'),
      age: numberText(normalized.age, 'tuổi'),
      bmi: bmi != null ? `${bmi} kg/m²` : '—',
    },
    conditionLabel,
    hospitalDietCode: normalized.hospitalDietCode || null,
    conditionEntries: [],
    dynamicNutrients: dynamicReferenceRows,
    fixedNutrients: fixedReferenceRows,
    appliedHardLimits: showAppliedHardLimits ? appliedHardLimitRows : [],
    allergies: normalized.allergies,
    labRecords: records,
  };

  function confirmDeleteRecord(record) {
    Alert.alert('Xóa hồ sơ xét nghiệm?', 'Ảnh nguồn và các giá trị của hồ sơ này sẽ bị xóa khỏi tài khoản.', [
      { text: 'Giữ lại', style: 'cancel' },
      { text: 'Xóa hồ sơ', style: 'destructive', onPress: async () => {
        setRecordActionBusy(record.id); setRecordsError('');
        try {
          await api.deleteMyHealthRecord(record.id);
          setRecords(current => current.filter(item => item.id !== record.id));
          if (analysisRecordId === record.id) { setAnalysis(null); setAnalysisError(''); setAnalysisRecordId(null); }
          setConfirmedAnalysisFingerprint(null);
          if (fingerprintStorageKey && typeof SecureStore?.deleteItemAsync === 'function') {
            SecureStore.deleteItemAsync(fingerprintStorageKey).catch(() => undefined);
          }
        }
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
      await createAndShareMedicalRecord(pdfDocumentData, {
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

  return <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
    <ScreenHeader title="Hồ sơ y tế" onBack={onBack} style={styles.header} />

    <View style={styles.identity}>
      <View style={styles.avatar}><AppIcon name="heart" size={19} /></View>
      <View style={{ flex: 1 }}>
        <Text style={styles.personName}>{normalized.username || account?.email || 'Hồ sơ cá nhân'}</Text>
      </View>
      {!editing ? (
        <TouchableOpacity accessibilityRole="button" onPress={startEditing} style={styles.editTrigger}>
          <Text style={styles.edit}>Sửa</Text>
        </TouchableOpacity>
      ) : (
        <View style={styles.headerEditActions}>
          <TouchableOpacity accessibilityRole="button" disabled={savingProfile} onPress={cancelEditing} style={styles.headerCancelButton}>
            <Text style={styles.headerCancelText}>Hủy</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" disabled={savingProfile} onPress={saveInlineEdits} style={styles.headerSaveButton}>
            {savingProfile ? <ActivityIndicator size="small" color="white" /> : <Text style={styles.headerSaveText}>Lưu</Text>}
          </TouchableOpacity>
        </View>
      )}
    </View>

    {!!editError && <Text accessibilityRole="alert" style={styles.editError}>{editError}</Text>}

    <Section title="Chỉ số nhân trắc">
      {editing ? (
        <View style={styles.metricRow}>
          <View style={styles.metric}>
            <Text style={styles.metricLabel}>Chiều cao (cm)</Text>
            <TextInput
              accessibilityLabel="Chiều cao (cm)"
              value={draft.heightCm}
              onChangeText={heightCm => setDraft(current => ({ ...current, heightCm }))}
              keyboardType="decimal-pad"
              placeholder="VD: 170"
              style={styles.metricInput}
            />
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricLabel}>Cân nặng (kg)</Text>
            <TextInput
              accessibilityLabel="Cân nặng (kg)"
              value={draft.weightKg}
              onChangeText={weightKg => setDraft(current => ({ ...current, weightKg }))}
              keyboardType="decimal-pad"
              placeholder="VD: 65"
              style={styles.metricInput}
            />
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricLabel}>Tuổi</Text>
            <TextInput
              accessibilityLabel="Tuổi"
              value={draft.age}
              onChangeText={age => setDraft(current => ({ ...current, age }))}
              keyboardType="number-pad"
              placeholder="VD: 30"
              style={styles.metricInput}
            />
          </View>
        </View>
      ) : (
        <View style={styles.metricRow}>
          <Metric label="Chiều cao" value={numberText(normalized.heightCm, 'cm')} />
          <Metric label="Cân nặng" value={numberText(normalized.weightKg, 'kg')} />
          <Metric label="Tuổi" value={numberText(normalized.age, '')} />
        </View>
      )}
      <View style={styles.bmiRow}>
        <Text style={styles.bmiLabel}>BMI</Text>
        <Text testID="medical-record-bmi-value" style={styles.bmiValue}>{bmi ?? '—'}{bmi != null && <Text style={styles.bmiUnit}> kg/m²</Text>}</Text>
        <View style={styles.bmiTrack}><View style={[styles.bmiFill, { width: `${Math.min(100, Math.max(8, (bmi || 0) / 40 * 100))}%` }]} /></View>
      </View>
    </Section>

    <AccordionSection
      sectionKey="conditions"
      title="Bệnh lý / tình trạng đã nhập"
      expanded={expandedSections.conditions}
      onToggle={() => toggleSection('conditions')}
    >
      {editing ? (
        <View style={styles.editBlock}>
          <View style={styles.searchBarRow}>
            <TextInput
              accessibilityLabel="Tìm kiếm bệnh lý"
              value={diseaseQuery}
              onChangeText={setDiseaseQuery}
              placeholder="Tìm theo tên bệnh..."
              placeholderTextColor="#8393AE"
              returnKeyType="search"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {diseaseQuery.length > 0 && (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Xóa từ khóa tìm kiếm bệnh lý"
                style={styles.searchClearButton}
                onPress={() => setDiseaseQuery('')}
              >
                <AppIcon name="x" size={16} color="#5F6F8D" />
              </TouchableOpacity>
            )}
          </View>
          {hospitalDietsLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.muted}>Đang tải danh sách bệnh…</Text>
            </View>
          ) : null}
          {!!hospitalDietNotice && <Text style={styles.recordError}>{hospitalDietNotice}</Text>}
          <ScrollView
            accessibilityRole="radiogroup"
            accessibilityLabel="Danh sách bệnh lý"
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
            style={styles.diseaseScrollList}
            contentContainerStyle={styles.diseaseListContent}
          >
            {diseaseOptions.length === 0 && !hospitalDietsLoading ? (
              <Text style={styles.muted}>Không tìm thấy bệnh phù hợp với từ khóa đã nhập.</Text>
            ) : diseaseOptions.map(item => {
              const selected = item.isUnspecified
                ? (!draft.hospitalDietCode && draft.conditionType === 'unspecified')
                : item.isNormalAdultDiet
                  ? isAdultNormalHospitalDietCode(draft.hospitalDietCode)
                  : Boolean(item.record?.code) && draft.hospitalDietCode === item.record.code;
              const onSelect = item.isUnspecified
                ? clearDiseaseSelection
                : item.isNormalAdultDiet
                  ? selectNormalAdultDiet
                  : () => selectHospitalDiet(item.record);
              return (
                <TouchableOpacity
                  key={item.key}
                  accessibilityRole="radio"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected }}
                  style={[styles.diseaseOptionRow, selected && styles.diseaseOptionRowSelected]}
                  onPress={onSelect}
                >
                  <Text style={[styles.diseaseOptionText, selected && styles.diseaseOptionTextSelected]}>{item.label}</Text>
                  <View style={[styles.diseaseRadioOuter, selected && styles.diseaseRadioOuterSelected]}>
                    {selected ? <View testID={`disease-radio-dot-${item.key}`} style={styles.diseaseRadioInner} /> : null}
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      ) : (
        <Text style={styles.condition}>{conditionLabel}</Text>
      )}
      {liveProfileForCalculation.hospitalDietCode ? <Text style={styles.metaCode}>Mã chế độ ăn: {liveProfileForCalculation.hospitalDietCode}</Text> : null}
      {(dynamicReferenceRows.length > 0 || fixedReferenceRows.length > 0) ? (
        <View style={styles.referenceBlock}>
          <Text style={styles.subHeading}>Chỉ số dinh dưỡng tham khảo (QĐ 2879/QĐ-BYT)</Text>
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
      {showAppliedHardLimits ? (
        <View style={styles.referenceBlock}>
          <Text style={styles.subHeading}>Ràng buộc dinh dưỡng đang áp dụng</Text>
          <View style={styles.targetGrid}>
            {appliedHardLimitRows.map(line => <Text key={line} style={styles.targetLine}>{line}</Text>)}
          </View>
        </View>
      ) : null}
    </AccordionSection>

    <AccordionSection
      sectionKey="allergies"
      title="Dị ứng thực phẩm"
      expanded={expandedSections.allergies}
      onToggle={() => toggleSection('allergies')}
    >
      {editing ? (
        <View style={styles.allergyPickerBox}>
          <View style={styles.allergyRow}>
            {ALLERGY_OPTIONS.map(option => {
              const selected = draft.allergies.some(item => item.toLocaleLowerCase('vi') === option.toLocaleLowerCase('vi'));
              return (
                <TouchableOpacity
                  key={option}
                  accessibilityRole="checkbox"
                  accessibilityLabel={option}
                  accessibilityState={{ checked: selected }}
                  style={[styles.allergyOptionChip, selected && styles.allergyOptionChipSelected]}
                  onPress={() => toggleDraftAllergy(option)}
                >
                  <Text style={[styles.allergyOptionText, selected && styles.allergyOptionTextSelected]}>{option}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.allergyPickerCount}>{draft.allergies.length}/24</Text>
        </View>
      ) : (
        <View style={styles.allergyRow}>
          {normalized.allergies.length
            ? normalized.allergies.map(item => <Text key={item} style={styles.allergyChip}>{item}</Text>)
            : <Text style={styles.rowText}>Chưa khai báo dị ứng</Text>}
        </View>
      )}
    </AccordionSection>

    <AccordionSection
      sectionKey="labs"
      title="Hồ sơ xét nghiệm"
      expanded={expandedSections.labs}
      onToggle={() => toggleSection('labs')}
    >
      {recordsLoading ? <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.muted}>Đang tải hồ sơ của bạn…</Text></View>
        : recordsError ? <View><Text accessibilityRole="alert" style={styles.recordError}>{recordsError}</Text><TouchableOpacity accessibilityRole="button" onPress={() => setRecordsVersion(value => value + 1)}><Text style={styles.outlineText}>Tải lại</Text></TouchableOpacity></View>
          : records.length === 0 ? <View style={styles.emptyTest}><AppIcon name="file-heart" size={24} /><Text style={styles.rowText}>Chưa có kết quả xét nghiệm</Text></View>
            : records.map(record => <View key={record.id} style={styles.recordCard}>
              <View style={styles.recordHeader}>
                <Text style={styles.recordTitle}>{record.title}</Text>
                <Text style={styles.recordDateBadge}>{record.sourceDate || 'Chưa ghi ngày'}</Text>
              </View>
              {!!record.note && <Text style={styles.recordNote}>{record.note}</Text>}
              {record.results.length > 0 ? (
                <View style={styles.labTable}>
                  <View style={styles.labTableHead}>
                    <Text style={[styles.labTableHeadText, styles.labColName]}>Chỉ số</Text>
                    <Text style={[styles.labTableHeadText, styles.labColVal]}>Kết quả</Text>
                    <Text style={[styles.labTableHeadText, styles.labColRef]}>Tham chiếu</Text>
                  </View>
                  {record.results.map(result => (
                    <View key={result.id} style={styles.labTableRow}>
                      <Text style={[styles.labCellName, styles.labColName]}>{result.name}</Text>
                      <Text style={[styles.labCellVal, styles.labColVal]}>{result.value}{result.unit ? ` ${result.unit}` : ''}</Text>
                      <Text style={[styles.labCellRef, styles.labColRef]}>{result.referenceRange || '—'}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
              {record.results.length > 0 && typeof api.analyzeMyHealthRecordNutrition === 'function' && (
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={analysisBusy}
                  style={styles.aiAnalyzeButton}
                  onPress={() => analyzeSavedRecord(record)}
                >
                  <AppIcon name="sparkles" size={16} color="white" />
                  <Text style={styles.aiAnalyzeButtonText}>AI phân tích & điều chỉnh dinh dưỡng</Text>
                </TouchableOpacity>
              )}
              {record.canAccess && (
                <View style={styles.recordActions}>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={'Xóa hồ sơ ' + record.title} disabled={recordActionBusy === record.id} onPress={() => confirmDeleteRecord(record)}><Text style={styles.recordDelete}>{recordActionBusy === record.id ? 'Đang xóa…' : 'Xóa hồ sơ'}</Text></TouchableOpacity>
                </View>
              )}
              {analysisRecordId === record.id && (
                <LabNutritionProposalCard
                  analysis={analysis}
                  busy={analysisBusy}
                  error={analysisError}
                  applying={applyingChanges}
                  applied={changesApplied}
                  applyError={applyError}
                  onRetry={() => analyzeSavedRecord(record)}
                  onConfirm={confirmApplyNutritionChanges}
                  onDismiss={() => { setAnalysis(null); setAnalysisRecordId(null); }}
                />
              )}
            </View>)}
      <TouchableOpacity accessibilityRole="button" style={styles.outlineButton} onPress={() => (onScanBloodTest ? onScanBloodTest() : onNavigate?.('personalization'))}><Text style={styles.outlineText}>Quét / thêm kết quả xét nghiệm máu</Text></TouchableOpacity>
    </AccordionSection>

    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: exporting || recordsUnavailable }} disabled={exporting || recordsUnavailable} style={styles.primary} onPress={exportPdf}>
      {exporting ? <ActivityIndicator color="white" /> : <Text style={styles.primaryText}>Xuất PDF cục bộ</Text>}
    </TouchableOpacity>
    {!!exportFeedback && <Text accessibilityRole={exportFeedback.type === 'error' ? 'alert' : 'text'} accessibilityLiveRegion="polite" style={[styles.exportFeedback, exportFeedback.type === 'error' ? styles.exportError : styles.exportSuccess]}>{exportFeedback.message}</Text>}
    <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: recordsUnavailable }} disabled={recordsUnavailable} style={styles.outlineButton} onPress={() => setShowPreview(value => !value)}><Text style={styles.outlineText}>{showPreview ? 'Đóng bản xem trước' : 'Xem trước nội dung PDF'}</Text></TouchableOpacity>
    {showPreview && (
      <View accessibilityLiveRegion="polite" style={styles.previewSheet}>
        <View style={styles.previewHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.previewHeading}>BẢN XEM TRƯỚC PDF</Text>
            <Text style={styles.previewPerson}>{pdfDocumentData.personName}</Text>
          </View>
          <Text style={styles.previewDate}>{pdfDocumentData.exportedAt}</Text>
        </View>

        <View style={styles.previewBlock}>
          <Text style={styles.previewBlockTitle}>1. Chỉ số nhân trắc</Text>
          <View style={styles.previewMetricGrid}>
            <View style={styles.previewMetricBox}><Text style={styles.previewMetricLabel}>Chiều cao</Text><Text style={styles.previewMetricVal}>{pdfDocumentData.metrics.height}</Text></View>
            <View style={styles.previewMetricBox}><Text style={styles.previewMetricLabel}>Cân nặng</Text><Text style={styles.previewMetricVal}>{pdfDocumentData.metrics.weight}</Text></View>
            <View style={styles.previewMetricBox}><Text style={styles.previewMetricLabel}>Tuổi</Text><Text style={styles.previewMetricVal}>{pdfDocumentData.metrics.age}</Text></View>
            <View style={styles.previewMetricBox}><Text style={styles.previewMetricLabel}>BMI</Text><Text style={styles.previewMetricVal}>{pdfDocumentData.metrics.bmi}</Text></View>
          </View>
        </View>

        <View style={styles.previewBlock}>
          <Text style={styles.previewBlockTitle}>2. Bệnh lý & tình trạng</Text>
          <Text style={styles.previewHighlight}>{pdfDocumentData.conditionLabel}</Text>
          {!!pdfDocumentData.hospitalDietCode && <Text style={styles.previewMeta}>Mã chế độ ăn tham khảo: {pdfDocumentData.hospitalDietCode}</Text>}
          {pdfDocumentData.conditionEntries.map(item => (
            <View key={item.id} style={styles.previewListRow}>
              <Text style={styles.previewRowName}>{item.name}</Text>
              {!!item.status && <Text style={styles.previewRowBadge}>{item.status}</Text>}
            </View>
          ))}
        </View>

        {(pdfDocumentData.dynamicNutrients.length > 0 || pdfDocumentData.fixedNutrients.length > 0 || pdfDocumentData.appliedHardLimits.length > 0) && (
          <View style={styles.previewBlock}>
            <Text style={styles.previewBlockTitle}>3. Chỉ số dinh dưỡng</Text>
            {pdfDocumentData.dynamicNutrients.length > 0 && (
              <View style={styles.previewSubGroup}>
                <Text style={styles.previewSubLabel}>Chỉ số động (QĐ 2879)</Text>
                {pdfDocumentData.dynamicNutrients.map(line => <Text key={line} style={styles.previewBullet}>• {line}</Text>)}
              </View>
            )}
            {pdfDocumentData.fixedNutrients.length > 0 && (
              <View style={styles.previewSubGroup}>
                <Text style={styles.previewSubLabel}>Chỉ số cố định (QĐ 2879)</Text>
                {pdfDocumentData.fixedNutrients.map(line => <Text key={line} style={styles.previewBullet}>• {line}</Text>)}
              </View>
            )}
            {pdfDocumentData.appliedHardLimits.length > 0 && (
              <View style={styles.previewSubGroup}>
                <Text style={styles.previewSubLabel}>Ràng buộc dinh dưỡng đang áp dụng</Text>
                {pdfDocumentData.appliedHardLimits.map(line => <Text key={line} style={styles.previewBullet}>• {line}</Text>)}
              </View>
            )}
          </View>
        )}

        <View style={styles.previewBlock}>
          <Text style={styles.previewBlockTitle}>Dị ứng thực phẩm</Text>
          {pdfDocumentData.allergies.length > 0 ? (
            <View style={styles.allergyRow}>
              {pdfDocumentData.allergies.map(item => <Text key={item} style={styles.previewChip}>{item}</Text>)}
            </View>
          ) : (
            <Text style={styles.previewMuted}>Chưa khai báo dị ứng thực phẩm.</Text>
          )}
        </View>

        <View style={styles.previewBlock}>
          <Text style={styles.previewBlockTitle}>Kết quả xét nghiệm</Text>
          {pdfDocumentData.labRecords.length > 0 ? pdfDocumentData.labRecords.map(record => (
            <View key={record.id} style={styles.previewLabCard}>
              <View style={styles.previewLabHead}>
                <Text style={styles.previewLabTitle}>{record.title}</Text>
                <Text style={styles.previewLabDate}>{record.sourceDate || 'Chưa ghi ngày'}</Text>
              </View>
              {(record.results || []).map(result => (
                <View key={result.id} style={styles.previewLabRow}>
                  <Text style={styles.previewLabName}>{result.name}</Text>
                  <Text style={styles.previewLabVal}>{result.value}{result.unit ? ` ${result.unit}` : ''}</Text>
                  {!!result.referenceRange && <Text style={styles.previewLabRef}>({result.referenceRange})</Text>}
                </View>
              ))}
            </View>
          )) : (
            <Text style={styles.previewMuted}>Chưa có kết quả xét nghiệm đã lưu.</Text>
          )}
        </View>

        <Text style={styles.previewFooterNote}>Dữ liệu do người dùng cung cấp và xác nhận phiên âm, chưa được kiểm tra y tế; không phải chẩn đoán hay điều trị.</Text>
      </View>
    )}
  </ScrollView>;
}

function Section({ title, children }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function AccordionSection({ sectionKey, title, expanded, onToggle, children }) {
  return (
    <View style={styles.section}>
      <TouchableOpacity
        testID={`accordion-toggle-${sectionKey}`}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded }}
        style={styles.accordionHeader}
        onPress={onToggle}
      >
        <Text style={styles.accordionTitle}>{title}</Text>
        <AppIcon
          testID={`accordion-icon-${sectionKey}`}
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.primaryDark}
        />
      </TouchableOpacity>
      {expanded && <View style={styles.accordionBody}>{children}</View>}
    </View>
  );
}

function Metric({ label, value }) {
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  content: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 112 },
  header: { marginBottom: 4 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, marginTop: 8 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#DCE7FF', alignItems: 'center', justifyContent: 'center' },
  personName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  editTrigger: { minWidth: 50, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  edit: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  headerEditActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  headerCancelButton: { minHeight: 38, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: '#EEF3FF', justifyContent: 'center', alignItems: 'center' },
  headerCancelText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  headerSaveButton: { minHeight: 38, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  headerSaveText: { color: 'white', fontSize: 13, fontWeight: '800' },
  editError: { color: colors.danger, backgroundColor: '#FFF0F0', padding: 10, borderRadius: 10, fontSize: 13, marginTop: 8 },
  section: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 14, marginTop: 10 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 10 },
  accordionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  accordionTitle: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800', paddingRight: 8 },
  accordionBody: { marginTop: 12 },
  metricRow: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minHeight: 58, padding: 9, backgroundColor: '#EEF3FF', borderRadius: 11 },
  metricLabel: { color: colors.muted, fontSize: 12 },
  metricValue: { color: colors.primaryDark, fontSize: 15, fontWeight: '800', marginTop: 5 },
  metricInput: { minHeight: 38, marginTop: 5, paddingHorizontal: 8, borderWidth: 1, borderColor: '#BDD4FF', borderRadius: 8, backgroundColor: 'white', color: colors.primaryDark, fontSize: 15, fontWeight: '800' },
  bmiRow: { padding: 12, marginTop: 10, backgroundColor: '#F7F9FD', borderRadius: 11 },
  bmiLabel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  bmiValue: { color: colors.primaryDark, fontSize: 21, fontWeight: '900', marginTop: 2 },
  bmiUnit: { fontSize: 12 },
  bmiTrack: { height: 8, backgroundColor: '#DDE5F2', borderRadius: 4, overflow: 'hidden', marginTop: 8 },
  bmiFill: { height: '100%', backgroundColor: '#26AA82' },
  rowText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 4 },
  metaCode: { color: colors.muted, fontSize: 12, fontWeight: '600', marginTop: 8 },
  condition: { color: colors.primaryDark, fontSize: 15, fontWeight: '800', backgroundColor: '#EEF3FF', padding: 11, borderRadius: 11 },
  conditionList: { marginTop: 8, gap: 6 },
  conditionItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 10, borderRadius: 10, backgroundColor: '#F7F9FD', borderWidth: 1, borderColor: '#E5ECF8' },
  conditionItemName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  conditionItemStatus: { color: colors.primaryDark, backgroundColor: '#E7F0FF', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, fontSize: 12, fontWeight: '700' },
  editBlock: { gap: 10 },
  searchBarRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12, backgroundColor: '#FAFBFD', paddingHorizontal: 10 },
  searchInput: { flex: 1, minHeight: 42, color: colors.text, fontSize: 14 },
  searchClearButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  diseaseScrollList: { maxHeight: 260 },
  diseaseListContent: { gap: 7, paddingVertical: 2 },
  diseaseOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: '#FAFBFD',
  },
  diseaseOptionRowSelected: {
    borderColor: colors.primary,
    backgroundColor: '#EAF1FF',
  },
  diseaseOptionText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '600' },
  diseaseOptionTextSelected: { color: colors.primaryDark, fontWeight: '800' },
  diseaseRadioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.checkboxBorder || '#B8C7E0',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  diseaseRadioOuterSelected: {
    borderColor: colors.primary,
  },
  diseaseRadioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.primary,
  },
  inlineInput: { minHeight: 42, borderWidth: 1, borderColor: colors.border, borderRadius: 9, paddingHorizontal: 10, backgroundColor: 'white', color: colors.text, fontSize: 14 },
  flexInput: { flex: 1 },
  inlineRowFooter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  deletePill: { minHeight: 42, paddingHorizontal: 12, borderRadius: 9, backgroundColor: '#FFE8E8', justifyContent: 'center', alignItems: 'center' },
  deletePillText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  addPill: { minHeight: 42, paddingHorizontal: 14, borderRadius: 9, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  addPillText: { color: 'white', fontSize: 13, fontWeight: '800' },
  referenceBlock: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#E5ECF8' },
  subHeading: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', marginTop: 4 },
  groupTag: { color: '#4E6288', fontSize: 12, fontWeight: '700', marginTop: 8 },
  targetGrid: { gap: 4, marginTop: 4 },
  targetLine: { color: colors.text, fontSize: 13, backgroundColor: '#EEF3FF', padding: 9, borderRadius: 9, marginTop: 4 },
  fixedLine: { color: colors.text, fontSize: 13, backgroundColor: '#F3F6FA', padding: 9, borderRadius: 9, marginTop: 4 },
  allergyRow: { flexDirection: 'row', gap: 7, flexWrap: 'wrap' },
  allergyChip: { color: colors.primaryDark, backgroundColor: '#EEF3FF', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 15, fontSize: 13, fontWeight: '700' },
  allergyPickerBox: { borderWidth: 1.5, borderColor: '#C5D8FA', borderRadius: 14, backgroundColor: 'white', padding: 10, paddingBottom: 26, position: 'relative' },
  allergyOptionChip: { minHeight: 36, borderRadius: 11, backgroundColor: '#F4F7FC', borderWidth: 1.5, borderColor: '#D6E2F5', paddingHorizontal: 11, alignItems: 'center', justifyContent: 'center' },
  allergyOptionChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  allergyOptionText: { color: '#364B6B', fontSize: 13, fontWeight: '700' },
  allergyOptionTextSelected: { color: 'white', fontWeight: '800' },
  allergyPickerCount: { position: 'absolute', right: 12, bottom: 7, color: colors.muted, fontSize: 11, fontWeight: '800' },
  emptyTest: { alignItems: 'center', gap: 6, padding: 14, borderRadius: 12, backgroundColor: '#F7F9FD' },
  outlineButton: { alignSelf: 'stretch', minHeight: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12, borderRadius: 16, borderColor: colors.primary, borderWidth: 1, marginTop: 10 },
  outlineText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  primary: { minHeight: 54, backgroundColor: colors.primary, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  primaryText: { color: 'white', fontSize: 15, fontWeight: '800' },
  aiAnalyzeButton: { minHeight: 44, marginTop: 10, borderRadius: radius.pill, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  aiAnalyzeButtonText: { color: 'white', fontSize: 13, fontWeight: '800' },
  exportFeedback: { fontSize: 13, lineHeight: 19, marginTop: 8, textAlign: 'center' },
  exportError: { color: colors.danger },
  exportSuccess: { color: colors.success },
  previewSheet: {
    backgroundColor: 'white',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#CBD8F0',
    padding: 16,
    marginTop: 12,
    gap: 12,
    elevation: 2,
    shadowColor: '#0F1E3C',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    borderBottomWidth: 2,
    borderBottomColor: colors.primary,
    paddingBottom: 10,
    gap: 8,
  },
  previewHeading: { color: colors.primary, fontSize: 11, fontWeight: '900', letterSpacing: 0.8 },
  previewPerson: { color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 2 },
  previewDate: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  previewBlock: { gap: 6, paddingTop: 2 },
  previewBlockTitle: { color: colors.primaryDark, fontSize: 13, fontWeight: '800', borderBottomWidth: 1, borderBottomColor: '#E5ECF8', paddingBottom: 4 },
  previewMetricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  previewMetricBox: { width: '48%', backgroundColor: '#F3F7FF', borderRadius: 10, padding: 9 },
  previewMetricLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  previewMetricVal: { color: colors.primaryDark, fontSize: 14, fontWeight: '800', marginTop: 2 },
  previewHighlight: { color: colors.primaryDark, backgroundColor: '#EEF4FF', padding: 9, borderRadius: 9, fontSize: 14, fontWeight: '700' },
  previewMeta: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  previewListRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 6, paddingHorizontal: 9, backgroundColor: '#F8FAFD', borderRadius: 8, borderWidth: 1, borderColor: '#E6EDF8' },
  previewRowName: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700' },
  previewRowBadge: { color: colors.primaryDark, backgroundColor: '#E5EEFF', paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.pill, fontSize: 11, fontWeight: '700' },
  previewSubGroup: { gap: 3, marginTop: 4 },
  previewSubLabel: { color: '#4E6288', fontSize: 12, fontWeight: '700' },
  previewBullet: { color: colors.text, fontSize: 13, lineHeight: 19 },
  previewChip: { color: colors.primaryDark, backgroundColor: '#EEF4FF', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, fontSize: 12, fontWeight: '700' },
  previewMuted: { color: colors.muted, fontSize: 12 },
  previewLabCard: { backgroundColor: '#F8FAFD', borderRadius: 10, borderWidth: 1, borderColor: '#E6EDF8', padding: 10, gap: 6 },
  previewLabHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  previewLabTitle: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800' },
  previewLabDate: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  previewLabRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: '#EDF2F9' },
  previewLabName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  previewLabVal: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  previewLabRef: { color: colors.muted, fontSize: 12 },
  previewFooterNote: { color: colors.muted, fontSize: 11, lineHeight: 16, textAlign: 'center', borderTopWidth: 1, borderTopColor: '#E5ECF8', paddingTop: 8, marginTop: 2 },
  recordCard: { padding: 12, borderRadius: 14, backgroundColor: '#FAFBFD', borderWidth: 1, borderColor: '#DFE8F6', marginBottom: 10, gap: 8 },
  recordHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  recordTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  recordDateBadge: { color: colors.primaryDark, backgroundColor: '#E8F0FF', paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, fontSize: 11, fontWeight: '700' },
  recordNote: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  labTable: { borderRadius: 10, borderWidth: 1, borderColor: '#E2EAF6', overflow: 'hidden', backgroundColor: 'white' },
  labTableHead: { flexDirection: 'row', backgroundColor: '#EEF4FF', paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  labTableHeadText: { color: colors.primaryDark, fontSize: 11, fontWeight: '800' },
  labTableRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 8, gap: 6, borderTopWidth: 1, borderTopColor: '#EDF2F9' },
  labColName: { flex: 1.35 },
  labColVal: { flex: 1, textAlign: 'right' },
  labColRef: { flex: 0.95, textAlign: 'right' },
  labCellName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  labCellVal: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  labCellRef: { color: colors.muted, fontSize: 12 },
  recordActions: { flexDirection: 'row', justifyContent: 'flex-end', minHeight: 32, alignItems: 'center' },
  recordDelete: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  recordError: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 6 },
  loadingRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
