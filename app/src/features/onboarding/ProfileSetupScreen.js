import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import BackButton from '../../shared/components/BackButton';
import TextInput from '../../shared/components/ScalableTextInput';
import { colors } from '../../theme/tokens';
import { buildProfileDraft, calculateAdultBmi, createEmptyProfile, isValidProfileName, NUTRIENTS, validateProfile } from '../profile/profile-model.cjs';
import RulerPicker, { stepNumericValue } from './RulerPicker';
import { api } from '../../services/api';
import AgeWheelPicker from './AgeWheelPicker';
import { cacheHospitalDiets, formatHospitalDietDisplayName } from '../profile/hospital-diet-display';
import { classifyNormalHospitalDietCode, isAdultNormalHospitalDietCode } from '../../../../shared/domain/hospital-diet-scaling.cjs';
import { AVOIDED_INGREDIENTS } from '../../../../shared/domain/personalization.cjs';

const ALLERGY_OPTIONS = AVOIDED_INGREDIENTS.map(item => item.label);
const STEP_COUNT = 6;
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

export default function ProfileSetupScreen({ onComplete, initialProfile, onBack, onWithdrawConsent, saving = false }) {
  const [profile, setProfile] = useState(() => ({ ...createEmptyProfile(), ...(initialProfile || {}) }));
  const [allergyText, setAllergyText] = useState((initialProfile?.allergies || []).join(', '));
  const [limitInputs] = useState(() => Object.fromEntries(NUTRIENTS.flatMap(({ key }) => [[`${key}Min`, initialProfile?.hardLimits?.[key]?.min == null ? '' : String(initialProfile.hardLimits[key].min)], [`${key}Max`, initialProfile?.hardLimits?.[key]?.max == null ? '' : String(initialProfile.hardLimits[key].max)]])));
  const [step, setStep] = useState(0);
  const [attempted, setAttempted] = useState(false);
  const [hospitalDiets, setHospitalDiets] = useState([]);
  const [hospitalDietsLoaded, setHospitalDietsLoaded] = useState(false);
  const [hospitalDietsLoading, setHospitalDietsLoading] = useState(false);
  const [hospitalDietNotice, setHospitalDietNotice] = useState('');
  const [diseaseQuery, setDiseaseQuery] = useState('');

  const errors = useMemo(() => {
    const result = validateProfile(buildProfileDraft(profile, allergyText, limitInputs), limitInputs);
    if (!isValidProfileName(profile.username)) result.username = 'Tên hiển thị gồm 3–30 chữ cái hoặc số; có thể dùng dấu cách, . _ -.';
    return result;
  }, [profile, allergyText, limitInputs]);
  const selectedAllergies = allergyText.split(',').map(value => value.trim()).filter(Boolean);
  const bmi = calculateAdultBmi(profile);

  useEffect(() => {
    if (step !== 4 || hospitalDietsLoaded) return undefined;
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
      setHospitalDietNotice('Không tải được danh sách bệnh lúc này. Bạn vẫn có thể chọn Không khai báo bệnh lý hoặc bỏ qua.');
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [step, hospitalDietsLoaded]);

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
  const filteredHospitalDiets = useMemo(() => {
    if (!normalizedDiseaseQuery) return indexedHospitalDiets;
    return indexedHospitalDiets.filter(entry => entry.searchName.includes(normalizedDiseaseQuery) || entry.searchCode.includes(normalizedDiseaseQuery));
  }, [indexedHospitalDiets, normalizedDiseaseQuery]);

  const showUnspecifiedOption = !normalizedDiseaseQuery || normalizeSearchText('Không khai báo bệnh lý').includes(normalizedDiseaseQuery);

  const diseaseListData = useMemo(() => {
    const rows = [];
    if (showUnspecifiedOption) {
      rows.push({ key: '__unspecified__', isUnspecified: true, label: 'Không khai báo bệnh lý' });
    }
    for (const entry of filteredHospitalDiets) {
      rows.push(entry);
    }
    return rows;
  }, [filteredHospitalDiets, showUnspecifiedOption]);

  function setField(key, value) {
    setProfile(current => ({ ...current, [key]: value }));
  }

  const clearDiseaseSelection = useCallback(() => {
    setProfile(current => ({ ...current, hospitalDietCode: null, conditionType: 'unspecified' }));
  }, []);

  const selectHospitalDiet = useCallback(record => {
    const nextCode = typeof record?.code === 'string' && /^[A-Z0-9-]{2,20}$/.test(record.code) ? record.code : null;
    const nextCondition = Array.isArray(record?.conditionTypes) && record.conditionTypes.length > 0
      ? record.conditionTypes[0]
      : 'other';
    setProfile(current => ({
      ...current,
      hospitalDietCode: nextCode,
      conditionType: nextCode ? nextCondition : 'unspecified',
    }));
  }, []);

  const selectNormalAdultDiet = useCallback(() => {
    setProfile(current => {
      const classified = classifyNormalHospitalDietCode(current);
      return {
        ...current,
        hospitalDietCode: classified.code,
        conditionType: 'other',
      };
    });
  }, []);

  function resolveFinalProfile(currentProfile) {
    if (!isAdultNormalHospitalDietCode(currentProfile?.hospitalDietCode)) return currentProfile;
    const classified = classifyNormalHospitalDietCode(currentProfile);
    return {
      ...currentProfile,
      hospitalDietCode: classified.code,
    };
  }

  function toggleAllergy(option) {
    const current = allergyText.split(',').map(value => value.trim()).filter(Boolean);
    const exists = current.some(value => value.toLocaleLowerCase() === option.toLocaleLowerCase());
    setAllergyText((exists ? current.filter(value => value.toLocaleLowerCase() !== option.toLocaleLowerCase()) : [...current, option]).join(', '));
  }

  function errorFor(key) {
    return attempted && errors[key] ? <Text accessibilityRole="alert" style={styles.error}>{errors[key]}</Text> : null;
  }

  function goForward() {
    setAttempted(true);
    const requiredKey = ({ 1: 'weightKg', 2: 'heightCm', 3: 'age' })[step];
    if (requiredKey && errors[requiredKey]) return;
    if (step < STEP_COUNT - 1) { setAttempted(false); setStep(value => value + 1); return; }
    const next = buildProfileDraft(resolveFinalProfile(profile), allergyText, limitInputs);
    if (Object.keys(errors).length) return;
    onComplete(next);
  }

  function skipStep() {
    if (step === 0) setField('gender', 'unspecified');
    if (step === 4) clearDiseaseSelection();
    if (step === STEP_COUNT - 1) {
      const next = buildProfileDraft(resolveFinalProfile(profile), allergyText, limitInputs);
      if (Object.keys(errors).length) { setAttempted(true); return; }
      onComplete(next);
      return;
    }
    setAttempted(false);
    setStep(value => Math.min(STEP_COUNT - 1, value + 1));
  }

  const stepTitles = ['Giới tính', 'Bạn nặng bao nhiêu?', 'Bạn cao bao nhiêu?', 'Bạn bao nhiêu tuổi?', 'Bạn đang bị bệnh gì?', 'Bạn có dị ứng gì không?'];
  const stepSubtitles = ['Hãy chọn giới tính của bạn.', '', '', '', 'Tìm và chọn một mục hoặc bỏ qua nếu không muốn trả lời.', 'Chọn các mục phù hợp với hồ sơ demo; danh sách này không xác nhận dị ứng y tế hay nguy cơ nhiễm chéo.'];
  const unspecifiedSelected = !profile.hospitalDietCode && profile.conditionType === 'unspecified';

  const renderDiseaseRow = useCallback(({ item }) => {
    if (item.isUnspecified) {
      return <DiseaseOptionRow label={item.label} selected={unspecifiedSelected} onPress={clearDiseaseSelection} />;
    }
    if (item.isNormalAdultDiet) {
      const selected = isAdultNormalHospitalDietCode(profile.hospitalDietCode);
      return <DiseaseOptionRow label={item.label} selected={selected} onPress={selectNormalAdultDiet} />;
    }
    const selected = Boolean(item.record?.code) && profile.hospitalDietCode === item.record.code;
    return <DiseaseOptionRow label={item.label} selected={selected} onPress={() => selectHospitalDiet(item.record)} />;
  }, [clearDiseaseSelection, profile.hospitalDietCode, selectHospitalDiet, selectNormalAdultDiet, unspecifiedSelected]);

  const diseaseKeyExtractor = useCallback(item => item.key, []);

  return <View style={styles.screen}>
    <View testID="profile-setup-top-bar" style={styles.topBar}>
      {step > 0 || onBack ? <BackButton accessibilityLabel={step ? 'Quay lại bước trước' : 'Quay lại'} onPress={() => step ? (setAttempted(false), setStep(value => value - 1)) : onBack?.()} /> : <View style={styles.topBackSpace} />}
      <View style={styles.progressTrack} accessibilityRole="progressbar" accessibilityLabel={`Bước ${step + 1} trên ${STEP_COUNT}`} accessibilityValue={{ min: 0, max: STEP_COUNT, now: step + 1 }}><View style={[styles.progressFill, { width: `${((step + 1) / STEP_COUNT) * 100}%` }]} /></View>
      {step === 0 || step === 4 || step === STEP_COUNT - 1 ? <TouchableOpacity accessibilityRole="button" disabled={saving && step === STEP_COUNT - 1} style={styles.skipButton} onPress={skipStep}><Text style={styles.skipText}>Bỏ qua</Text></TouchableOpacity> : <View style={styles.skipSpace} />}
    </View>
    {step === 3 ? (
      <View style={styles.fixedStepContent}>
        <Text accessibilityRole="header" style={styles.title}>{stepTitles[step]}</Text>
        <AgeStep value={profile.age} onChange={value => setField('age', value)} error={errorFor('age')} />
      </View>
    ) : step === 4 ? (
      <View style={styles.fixedStepContent}>
        <Text accessibilityRole="header" style={styles.title}>{stepTitles[step]}</Text>
        <Text style={styles.subtitle}>{stepSubtitles[step]}</Text>
        <View style={styles.diseaseStep}>
          <View style={styles.searchBarRow}>
            <TextInput
              accessibilityLabel="Tìm kiếm bệnh hoặc mã bệnh"
              value={diseaseQuery}
              onChangeText={setDiseaseQuery}
              style={styles.searchInput}
              placeholder="Tìm theo tên bệnh hoặc mã bệnh..."
              placeholderTextColor="#8393AE"
              returnKeyType="search"
              autoCorrect={false}
            />
            {diseaseQuery.length > 0 && <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xóa từ khóa tìm kiếm" style={styles.searchClearButton} onPress={() => setDiseaseQuery('')}><AppIcon name="x" size={17} color="#5F6F8D" /></TouchableOpacity>}
          </View>
          {hospitalDietsLoading ? <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Đang tải danh sách bệnh...</Text></View> : null}
          {hospitalDietNotice ? <Text style={styles.noticeText}>{hospitalDietNotice}</Text> : null}
          <FlatList
            accessibilityRole="radiogroup"
            accessibilityLabel="Chọn một tình trạng sức khỏe"
            data={diseaseListData}
            keyExtractor={diseaseKeyExtractor}
            renderItem={renderDiseaseRow}
            extraData={profile.hospitalDietCode || profile.conditionType}
            style={styles.diseaseFlatList}
            contentContainerStyle={styles.conditionList}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={14}
            maxToRenderPerBatch={12}
            windowSize={7}
            ListEmptyComponent={!hospitalDietsLoading && !hospitalDietNotice && normalizedDiseaseQuery ? (
              <Text style={styles.emptySearchText}>Không tìm thấy bệnh phù hợp với từ khóa đã nhập.</Text>
            ) : null}
            ListFooterComponent={<Text style={styles.conditionDisclaimer}>Lựa chọn này chỉ được lưu như thông tin bạn tự khai báo. Không suy ra chẩn đoán hay chỉ tiêu dinh dưỡng.</Text>}
          />
        </View>
      </View>
    ) : (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Text accessibilityRole="header" style={styles.title}>{stepTitles[step]}</Text>
      {!!stepSubtitles[step] && <Text style={styles.subtitle}>{stepSubtitles[step]}</Text>}

      {step === 0 && <View style={styles.stepBody}>
        <View style={styles.genderGrid}>
          <GenderCard label="Nữ" icon="venus" value="female" selected={profile.gender === 'female'} onPress={() => setField('gender', 'female')} />
          <GenderCard label="Nam" icon="mars" value="male" selected={profile.gender === 'male'} onPress={() => setField('gender', 'male')} />
        </View>
        <TouchableOpacity accessibilityRole="radio" accessibilityLabel="Không muốn trả lời" accessibilityState={{ selected: profile.gender === 'unspecified' }} style={[styles.noAnswer, profile.gender === 'unspecified' && styles.noAnswerSelected]} onPress={() => setField('gender', 'unspecified')}>
          <Text style={[styles.noAnswerText, profile.gender === 'unspecified' && styles.noAnswerTextSelected]}>Không muốn trả lời</Text>
        </TouchableOpacity>
      </View>}

      {step === 1 && <NumericStep key="weight" testID="weight-ruler" title="Bạn nặng bao nhiêu?" value={profile.weightKg} unit="kg" label="Cân nặng tính bằng kilogram" rulerLabel="Thước chọn cân nặng" defaultValue={60} min={2} max={500} step={0.1} majorEvery={10} mediumEvery={5} tickWidth={12} onChange={value => setField('weightKg', value)} onMinus={() => setField('weightKg', stepNumericValue(profile.weightKg, 60, -1, 2, 500, 1))} onPlus={() => setField('weightKg', stepNumericValue(profile.weightKg, 60, 1, 2, 500, 1))} error={errorFor('weightKg')} />}
      {step === 2 && <NumericStep key="height" testID="height-ruler" title="Bạn cao bao nhiêu?" value={profile.heightCm} unit="cm" label="Chiều cao tính bằng centimet" rulerLabel="Thước chọn chiều cao" defaultValue={160} min={50} max={260} step={0.5} majorEvery={10} mediumEvery={2} tickWidth={14} onChange={value => setField('heightCm', value)} onMinus={() => setField('heightCm', stepNumericValue(profile.heightCm, 160, -1, 50, 260, 1))} onPlus={() => setField('heightCm', stepNumericValue(profile.heightCm, 160, 1, 50, 260, 1))} error={errorFor('heightCm')} />}

      {step === 5 && <View style={styles.stepBody}>
        <Field label="Tên hiển thị" value={profile.username || ''} onChangeText={value => setField('username', value)} placeholder="Ví dụ: Nguyễn Văn An" />{errorFor('username')}
        <View style={styles.allergyIllustration}><AppIcon name="shield-alert" size={55} color="#37B6D6" style={styles.allergySymbol} /><View style={styles.bubbleOne} /><View style={styles.bubbleTwo} /><View style={styles.bubbleThree} /></View>
        <View style={styles.allergyInputBox}>
          <View style={styles.allergyChips}>{ALLERGY_OPTIONS.map(option => {
            const selected = selectedAllergies.some(value => value.toLocaleLowerCase() === option.toLocaleLowerCase());
            return <TouchableOpacity key={option} accessibilityRole="checkbox" accessibilityLabel={option} accessibilityState={{ checked: selected }} style={[styles.allergyChip, selected && styles.allergyChipSelected]} onPress={() => toggleAllergy(option)}><Text style={[styles.allergyChipText, selected && styles.allergyChipTextSelected]}>{option}</Text></TouchableOpacity>;
          })}</View>
          <Text style={styles.allergyCount}>{Math.min(selectedAllergies.length, 20)}/20</Text>
        </View>
        <Text style={styles.helper}>Danh sách lựa chọn dùng chung với bộ lọc nguyên liệu của thực đơn demo. Nó không xác nhận mức an toàn hoặc nguy cơ nhiễm chéo; hãy kiểm tra thành phần thực tế.</Text>
        <TextInput accessibilityLabel="Dị ứng hoặc thực phẩm cần tránh" value={allergyText} onChangeText={setAllergyText} style={styles.allergyInput} maxLength={1800} placeholder="Thêm mục khác, phân cách bằng dấu phẩy" />{errorFor('allergies')}
        <TouchableOpacity accessibilityRole="button" style={styles.noAllergy} onPress={() => setAllergyText('')}><Text style={styles.noAllergyText}>Tôi không khai báo dị ứng</Text></TouchableOpacity>
        {bmi != null && <Text style={styles.helper}>BMI tham khảo: {bmi}. Chỉ là phép tính từ số liệu đã nhập, không phải chẩn đoán.</Text>}
      </View>}
      {attempted && Object.keys(errors).length > 0 && step === STEP_COUNT - 1 && <Text accessibilityRole="alert" style={styles.errorSummary}>Cần kiểm tra các thông tin hồ sơ trước khi lưu.</Text>}
    </ScrollView>
    )}
    <View style={styles.footer}><TouchableOpacity accessibilityRole="button" accessibilityLabel={step === STEP_COUNT - 1 ? 'Lưu hồ sơ' : 'Tiếp tục'} accessibilityState={{ busy: saving && step === STEP_COUNT - 1, disabled: saving && step === STEP_COUNT - 1 }} disabled={saving && step === STEP_COUNT - 1} style={[styles.continueButton, saving && step === STEP_COUNT - 1 && styles.continueButtonDisabled]} onPress={goForward}>{saving && step === STEP_COUNT - 1 ? <View style={styles.savingRow}><ActivityIndicator color="white" size="small" /><Text style={styles.continueText}>Đang lưu hồ sơ...</Text></View> : <View style={styles.continueContent}><Text style={styles.continueText}>{step === STEP_COUNT - 1 ? "Lưu hồ sơ" : "Tiếp tục"}</Text><AppIcon name="arrow-right" size={18} color="white" /></View>}</TouchableOpacity><Text style={styles.footerNote}>Thông tin tham khảo · không phải chẩn đoán hoặc tư vấn y tế</Text>{onWithdrawConsent && <TouchableOpacity accessibilityRole="button" style={styles.withdrawButton} onPress={onWithdrawConsent}><Text style={styles.withdrawText}>Thu hồi quyền xử lý dữ liệu</Text></TouchableOpacity>}</View>
  </View>;
}

const DiseaseOptionRow = memo(function DiseaseOptionRow({ label, selected, onPress }) {
  return (
    <TouchableOpacity
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      style={[styles.conditionRow, selected && styles.conditionSelected]}
      onPress={onPress}
    >
      <View style={[styles.conditionRadio, selected && styles.conditionRadioSelected]}>{selected ? <View style={styles.conditionRadioDot} /> : null}</View>
      <Text style={[styles.conditionText, selected && styles.conditionTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
});

function GenderCard({ label, icon, value, selected, onPress }) {
  const isFemale = value === 'female';
  return <TouchableOpacity accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ selected }} style={[styles.genderCard, selected && (isFemale ? styles.genderFemale : styles.genderMale)]} onPress={onPress}><AppIcon name={icon} size={29} color={selected ? "white" : "#62728F"} style={styles.genderIcon} /><Text style={[styles.genderText, selected && styles.whiteText]}>{label}</Text>{selected && <View style={styles.genderCheck}><AppIcon name="check" size={14} color={colors.primary} /></View>}</TouchableOpacity>;
}

function NumericStep({
  value,
  unit,
  label,
  rulerLabel,
  testID,
  defaultValue,
  min,
  max,
  step,
  majorEvery,
  mediumEvery,
  tickWidth,
  onChange,
  onMinus,
  onPlus,
  error,
  keyboardType = 'decimal-pad',
}) {
  return (
    <View style={styles.stepBody}>
      <View style={styles.valueSwitch}><Text style={styles.unitPill}>{unit}</Text></View>
      <View style={styles.valueRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Giảm một đơn vị" style={styles.adjust} onPress={onMinus}><AppIcon name="minus" size={18} /></TouchableOpacity>
        <TextInput accessibilityLabel={label} value={String(value)} onChangeText={onChange} keyboardType={keyboardType} style={styles.bigInput} placeholder="—" selectTextOnFocus />
        <Text style={styles.bigUnit}>{unit}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tăng một đơn vị" style={styles.adjust} onPress={onPlus}><AppIcon name="plus" size={18} /></TouchableOpacity>
      </View>
      <RulerPicker
        testID={testID}
        label={rulerLabel}
        value={value}
        defaultValue={defaultValue}
        min={min}
        max={max}
        step={step}
        majorEvery={majorEvery}
        mediumEvery={mediumEvery}
        tickWidth={tickWidth}
        unit={unit}
        onChange={onChange}
      />
      {error}
    </View>
  );
}

function AgeStep({ value, onChange, error }) {
  return (
    <View style={styles.ageStep}>
      <AgeWheelPicker value={value} onChange={onChange} />
      <View style={styles.ageQuickInputRow}>
        <Text style={styles.ageQuickLabel}>Nhập trực tiếp</Text>
        <TextInput
          accessibilityLabel="Tuổi"
          value={String(value)}
          onChangeText={onChange}
          keyboardType="number-pad"
          style={styles.ageQuickInput}
          placeholder="20"
          selectTextOnFocus
          maxLength={3}
        />
        <Text style={styles.ageQuickUnit}>tuổi</Text>
      </View>
      {error}
    </View>
  );
}

function Field({ label, value, onChangeText, keyboardType = 'default', placeholder }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} keyboardType={keyboardType} style={styles.input} placeholder={placeholder} /></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, width: '100%', backgroundColor: colors.surface },
  topBar: { height: 76, paddingTop: 12, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  topBackSpace: { width: 44, height: 44 },

  progressTrack: { flex: 1, height: 7, borderRadius: 4, backgroundColor: '#E6EAF1', overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4, backgroundColor: '#26314F' },
  skipButton: { minHeight: 48, minWidth: 48, alignItems: 'flex-end', justifyContent: 'center' },
  skipText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  skipSpace: { width: 44 },
  content: { paddingHorizontal: 16, paddingTop: 22, paddingBottom: 18, flexGrow: 1 },
  fixedStepContent: { flex: 1, paddingHorizontal: 16, paddingTop: 22 },
  title: { color: '#26314F', fontSize: 26, lineHeight: 33, fontWeight: '900' },
  subtitle: { color: '#5F6F8D', fontSize: 14, lineHeight: 20, marginTop: 8 },
  stepBody: { flex: 1, paddingTop: 24 },
  helper: { color: '#5F6F8D', fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 11 },
  genderGrid: { flexDirection: 'row', gap: 16, marginTop: 37 },
  genderCard: { flex: 1, minWidth: 0, minHeight: 120, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F1F4FA', borderWidth: 1, borderColor: '#D9E1EF', borderRadius: 20, position: 'relative' },
  genderFemale: { backgroundColor: '#DE2947', borderColor: '#DE2947' },
  genderMale: { backgroundColor: colors.primary, borderColor: colors.primary },
  genderIcon: { marginBottom: 7 },
  genderText: { color: '#62728F', fontSize: 15, fontWeight: '800' },
  whiteText: { color: 'white' },
  genderCheck: { position: 'absolute', top: 10, right: 10, width: 26, height: 26, overflow: 'hidden', borderRadius: 13, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' },
  noAnswer: { minHeight: 56, borderRadius: 13, backgroundColor: '#D3E5FF', alignItems: 'center', justifyContent: 'center', marginTop: 31 },
  noAnswerSelected: { borderWidth: 2, borderColor: colors.primary },
  noAnswerText: { color: colors.primaryDark, fontSize: 14, fontWeight: '900' },
  noAnswerTextSelected: { color: colors.primary },
  valueSwitch: { alignSelf: 'center', width: 164, minHeight: 54, borderRadius: 16, borderWidth: 4, borderColor: '#C8CCD4', backgroundColor: '#26314F', alignItems: 'center', justifyContent: 'center', marginTop: 13 },
  unitPill: { color: 'white', fontSize: 14, fontWeight: '800' },
  valueRow: { minHeight: 96, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 27 },
  bigInput: { minHeight: 64, minWidth: 112, maxWidth: 160, color: '#26314F', fontSize: 48, fontWeight: '900', textAlign: 'center', padding: 0 },
  bigUnit: { color: '#5F6F8D', fontSize: 18, fontWeight: '800' },
  adjust: { width: 48, height: 48, borderRadius: 18, backgroundColor: '#EFF3FC', alignItems: 'center', justifyContent: 'center' },

  ageStep: { alignItems: 'center', justifyContent: 'center', flex: 1, paddingVertical: 8 },
  ageQuickInputRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, paddingHorizontal: 14, height: 46, borderRadius: 23, backgroundColor: '#F1F5FF', borderWidth: 1, borderColor: '#D6E2FA' },
  ageQuickLabel: { color: '#5F6F8D', fontSize: 12, fontWeight: '700' },
  ageQuickInput: { minWidth: 48, height: 34, borderRadius: 10, backgroundColor: 'white', borderWidth: 1, borderColor: '#C6DDFF', color: colors.primaryDark, fontSize: 16, fontWeight: '900', textAlign: 'center', paddingHorizontal: 8, paddingVertical: 0 },
  ageQuickUnit: { color: '#5F6F8D', fontSize: 12, fontWeight: '700' },
  diseaseStep: { flex: 1, marginTop: 16 },
  diseaseFlatList: { flex: 1, marginTop: 14 },
  searchBarRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: '#D6E0F3', backgroundColor: '#F6F8FD', paddingHorizontal: 12 },
  searchInput: { flex: 1, minHeight: 46, color: colors.text, fontSize: 14, paddingVertical: 0 },
  searchClearButton: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  loadingText: { color: '#5F6F8D', fontSize: 13 },
  noticeText: { color: '#855900', fontSize: 12, lineHeight: 18, marginTop: 10 },
  emptySearchText: { color: '#5F6F8D', fontSize: 13, textAlign: 'center', paddingVertical: 14 },
  conditionList: { paddingBottom: 18, gap: 8 },
  conditionRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: '#F0F2F7', backgroundColor: 'white', shadowColor: '#26314F', shadowOpacity: 0.04, shadowRadius: 6, elevation: 1 },
  conditionSelected: { backgroundColor: colors.primary, borderWidth: 3, borderColor: '#C7DAFF' },
  conditionRadio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  conditionRadioSelected: { borderColor: 'white' },
  conditionRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: 'white', overflow: 'hidden' },
  conditionText: { flex: 1, color: '#536887', fontSize: 14, fontWeight: '700' },
  conditionTextSelected: { color: 'white' },
  conditionDisclaimer: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 6 },
  label: { color: colors.text, fontWeight: '700', fontSize: 11, marginTop: 12 },
  field: { flex: 1, minWidth: 90 },
  input: { minHeight: 48, backgroundColor: '#F7F9FD', borderColor: colors.border, borderWidth: 1, borderRadius: 9, paddingHorizontal: 10, marginTop: 4, color: colors.text, fontSize: 13 },
  allergyIllustration: { height: 150, borderRadius: 17, backgroundColor: '#EAF3FF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', alignSelf: 'stretch', marginVertical: 4 },
  allergySymbol: { zIndex: 1 },
  bubbleOne: { position: 'absolute', top: 22, left: 36, width: 29, height: 29, borderRadius: 15, backgroundColor: '#C9E3F7' },
  bubbleTwo: { position: 'absolute', bottom: 20, right: 44, width: 42, height: 42, borderRadius: 21, backgroundColor: '#CFE0F7' },
  bubbleThree: { position: 'absolute', top: 18, right: 63, width: 14, height: 14, borderRadius: 7, backgroundColor: '#C9E3F7' },
  allergyInputBox: { minHeight: 94, borderWidth: 2, borderColor: colors.primary, borderRadius: 16, backgroundColor: 'white', marginTop: 14, padding: 10, paddingBottom: 24 },
  allergyChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  allergyChip: { minHeight: 36, borderRadius: 10, backgroundColor: '#EFF5FF', paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
  allergyChipSelected: { backgroundColor: '#D8E9FF' },
  allergyChipText: { color: colors.primaryDark, fontSize: 12, fontWeight: '800' },
  allergyChipTextSelected: { color: colors.primary },
  allergyCount: { position: 'absolute', right: 10, bottom: 7, color: colors.muted, fontSize: 10, fontWeight: '800' },
  allergyInput: { minHeight: 48, borderWidth: 1, borderColor: '#D6E0F3', borderRadius: 11, paddingHorizontal: 12, color: colors.text, backgroundColor: '#F6F8FD', marginTop: 10, fontSize: 13 },
  noAllergy: { minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D3E5FF', borderRadius: 10, marginTop: 11 },
  noAllergyText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  error: { color: colors.danger, fontSize: 11, lineHeight: 16, marginTop: 6 },
  errorSummary: { color: colors.danger, fontSize: 11, lineHeight: 16, marginTop: 9 },
  footer: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, backgroundColor: 'white' },
  continueButton: { minHeight: 56, borderRadius: 13, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  continueContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  continueButtonDisabled: { opacity: 0.78 },
  savingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  continueText: { color: 'white', fontWeight: '900', fontSize: 15 },
  footerNote: { color: colors.muted, fontSize: 9, textAlign: 'center', marginTop: 6 },
  withdrawButton: { alignItems: 'center', minHeight: 48, justifyContent: 'center' },
  withdrawText: { color: colors.danger, fontSize: 10, fontWeight: '800' },
});
