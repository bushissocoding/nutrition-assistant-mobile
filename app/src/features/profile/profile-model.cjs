const NUTRIENTS = [
  { key: 'energyKcal', label: 'Năng lượng', unit: 'kcal' },
  { key: 'proteinG', label: 'Chất đạm (Protein)', unit: 'g' },
  { key: 'carbohydrateG', label: 'Tinh bột (Glucid)', unit: 'g' },
  { key: 'fatG', label: 'Chất béo (Lipid)', unit: 'g' },
  { key: 'fiberG', label: 'Chất xơ', unit: 'g' },
  { key: 'sodiumMg', label: 'Natri', unit: 'mg' },
];

const RED_FLAG_SYMPTOMS = [
  { key: 'chestPain', label: 'Đau/nghẹt ngực nghiêm trọng hoặc mới xuất hiện' },
  { key: 'breathingDifficulty', label: 'Khó thở nghiêm trọng' },
  { key: 'fainting', label: 'Ngất hoặc lú lẫn đột ngột' },
];

const CONDITION_TYPES = [
  'unspecified',
  'heart-failure-stage-1-2',
  'heart-failure-stage-3',
  'heart-failure-stage-4',
  'acute-kidney-disease',
  'chronic-kidney-disease-stage-1-2',
  'chronic-kidney-disease-stage-3-4',
  'diabetes',
  'hypertension',
  'other',
];
const PROFILE_NAME_PATTERN = /^[\p{L}0-9_.-]+(?: [\p{L}0-9_.-]+)*$/u;

function normalizeProfileName(value) {
  return String(value ?? '').normalize('NFC').trim().replace(/\s+/gu, ' ');
}

function isValidProfileName(value) {
  const name = normalizeProfileName(value);
  const length = Array.from(name).length;
  return length >= 3 && length <= 30 && PROFILE_NAME_PATTERN.test(name);
}

function parseDateOfBirthInput(value, today = new Date()) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (date > todayDate) return null;
  const age = today.getFullYear() - year - (today.getMonth() < month - 1 || (today.getMonth() === month - 1 && today.getDate() < day) ? 1 : 0);
  if (age < 1 || age > 120) return null;
  return { iso: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, age };
}

function formatDateOfBirth(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function createEmptyProfile() {
  return { version: 1, mode: 'healthy', gender: 'unspecified', conditionType: 'unspecified', hospitalDietCode: null, age: '', heightCm: '', weightKg: '', activityLevel: 'moderate', symptomNotes: '', redFlags: [], allergies: [], diagnosisNotes: '', hardLimits: {}, medicalLimitsConfirmed: false };
}
function normalizeProfile(profile = {}) {
  const empty = createEmptyProfile();
  const input = profile && typeof profile === 'object' ? profile : {};
  const mode = input.mode === 'patient' ? 'patient' : 'healthy';
  const code = typeof input.hospitalDietCode === 'string' && /^[A-Z0-9-]{2,20}$/.test(input.hospitalDietCode) ? input.hospitalDietCode : null;
  return { ...empty, ...input, mode, hospitalDietCode: code, gender: ['female', 'male', 'unspecified'].includes(input.gender) ? input.gender : 'unspecified', conditionType: CONDITION_TYPES.includes(input.conditionType) ? input.conditionType : 'unspecified', redFlags: Array.isArray(input.redFlags) ? input.redFlags.filter(value => RED_FLAG_SYMPTOMS.some(item => item.key === value)) : [], allergies: Array.isArray(input.allergies) ? input.allergies.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean) : [], hardLimits: input.hardLimits && typeof input.hardLimits === 'object' && !Array.isArray(input.hardLimits) ? input.hardLimits : {} };
}
function validateProfile(profile, limitInputs = {}) {
  const errors = {};
  if (!['healthy', 'patient'].includes(profile.mode)) errors.mode = 'Hãy chọn chế độ sử dụng.';
  if (String(profile.age).trim() === '' || !/^\d+$/.test(String(profile.age)) || Number(profile.age) < 1 || Number(profile.age) > 120) errors.age = 'Nhập tuổi từ 1 đến 120.';
  if (String(profile.heightCm).trim() === '' || !Number.isFinite(Number(profile.heightCm)) || Number(profile.heightCm) < 50 || Number(profile.heightCm) > 260) errors.heightCm = 'Nhập chiều cao từ 50 đến 260 cm.';
  if (String(profile.weightKg).trim() === '' || !Number.isFinite(Number(profile.weightKg)) || Number(profile.weightKg) < 2 || Number(profile.weightKg) > 500) errors.weightKg = 'Nhập cân nặng từ 2 đến 500 kg.';
  if (!['low', 'moderate', 'high'].includes(profile.activityLevel)) errors.activityLevel = 'Hãy chọn mức độ vận động.';
  if (profile.mode === 'healthy' && String(profile.symptomNotes || '').length > 500) errors.symptomNotes = 'Ghi chú tối đa 500 ký tự.';
  if (profile.mode === 'patient' && String(profile.diagnosisNotes || '').length > 500) errors.diagnosisNotes = 'Ghi chú tối đa 500 ký tự.';
  const allergies = Array.isArray(profile.allergies) ? profile.allergies : [];
  if (allergies.length > 24 || allergies.some(value => typeof value !== 'string' || value.length > 80)) {
    errors.allergies = 'Nhập tối đa 24 mục tránh ăn, mỗi mục không quá 80 ký tự.';
  }
  if (profile.mode === 'patient') {
    for (const nutrient of NUTRIENTS) {
      const min = String(limitInputs[`${nutrient.key}Min`] ?? '').trim();
      const max = String(limitInputs[`${nutrient.key}Max`] ?? '').trim();
      if (min && (!Number.isFinite(Number(min)) || Number(min) < 0)) errors[`${nutrient.key}Min`] = `Nhập giới hạn tối thiểu ${nutrient.label} hợp lệ hoặc để trống.`;
      if (max && (!Number.isFinite(Number(max)) || Number(max) < 0)) errors[`${nutrient.key}Max`] = `Nhập giới hạn tối đa ${nutrient.label} hợp lệ hoặc để trống.`;
      if (min && max && Number(min) > Number(max)) errors[`${nutrient.key}Max`] = `Giới hạn tối đa ${nutrient.label} phải lớn hơn hoặc bằng giới hạn tối thiểu.`;
    }
    const validLimits = Object.entries(profile.hardLimits || {}).filter(([key, range]) => NUTRIENTS.some(nutrient => nutrient.key === key) && range && ((Number.isFinite(range.min) && range.min >= 0) || (Number.isFinite(range.max) && range.max >= 0)) && (range.min === undefined || range.max === undefined || range.min <= range.max));
    if (Object.keys(profile.hardLimits || {}).length && validLimits.length !== Object.keys(profile.hardLimits).length) errors.medicalLimitsConfirmed = 'Các giới hạn chỉ tiêu không hợp lệ.';
    else if (!profile.medicalLimitsConfirmed || validLimits.length === 0) errors.medicalLimitsConfirmed = 'Cần nhập ít nhất một giới hạn dinh dưỡng đã được xác nhận và đối chiếu.';
  }
  return errors;
}
function buildProfileDraft(profile, allergyInput, limitInputs) {
  const hardLimits = {};
  for (const nutrient of NUTRIENTS) {
    const minText = String(limitInputs[`${nutrient.key}Min`] ?? '').trim();
    const maxText = String(limitInputs[`${nutrient.key}Max`] ?? '').trim();
    const range = {};
    if (minText && Number.isFinite(Number(minText)) && Number(minText) >= 0) range.min = Number(minText);
    if (maxText && Number.isFinite(Number(maxText)) && Number(maxText) >= 0) range.max = Number(maxText);
    if (Object.keys(range).length) hardLimits[nutrient.key] = range;
  }
  const rawAllergies = Array.isArray(allergyInput)
    ? allergyInput.map(value => String(value ?? '').trim()).filter(Boolean)
    : String(allergyInput ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const seenAllergies = new Set();
  const allergies = [];
  for (const item of rawAllergies) {
    const key = item.toLocaleLowerCase('vi');
    if (seenAllergies.has(key)) continue;
    seenAllergies.add(key);
    allergies.push(item);
  }
  return normalizeProfile({ ...profile, username: normalizeProfileName(profile.username), allergies, hardLimits: profile.mode === 'patient' ? hardLimits : {}, medicalLimitsConfirmed: profile.mode === 'patient' ? profile.medicalLimitsConfirmed : false });
}
function hasUrgentRedFlags(profile) {
  return profile?.mode === 'healthy' && Array.isArray(profile.redFlags) && profile.redFlags.length > 0;
}
function calculateAdultBmi(profile) {
  const age = Number(profile.age);
  const height = Number(profile.heightCm) / 100;
  const weight = Number(profile.weightKg);
  if (age < 18 || !Number.isFinite(age) || !Number.isFinite(height) || !Number.isFinite(weight) || height <= 0 || weight <= 0) return null;
  return Math.round((weight / (height * height)) * 10) / 10;
}
module.exports = { NUTRIENTS, RED_FLAG_SYMPTOMS, CONDITION_TYPES, createEmptyProfile, normalizeProfile, normalizeProfileName, isValidProfileName, parseDateOfBirthInput, formatDateOfBirth, validateProfile, buildProfileDraft, hasUrgentRedFlags, calculateAdultBmi };
