import { useEffect, useState } from 'react';
import { api } from '../../services/api';

export const CONDITION_LABELS = {
  unspecified: 'Chưa khai báo',
  'heart-failure-stage-1-2': 'Suy tim giai đoạn 1–2',
  'heart-failure-stage-3': 'Suy tim giai đoạn 3',
  'heart-failure-stage-4': 'Suy tim giai đoạn 4',
  'acute-kidney-disease': 'Suy thận cấp',
  'chronic-kidney-disease-stage-1-2': 'Suy thận mạn giai đoạn 1–2',
  'chronic-kidney-disease-stage-3-4': 'Suy thận mạn giai đoạn 3–4',
  diabetes: 'Tiểu đường',
  hypertension: 'Tăng huyết áp',
  other: 'Tình trạng khác',
};

const hospitalDietRecords = new Map();

export function formatHospitalDietDisplayName(record) {
  if (record?.ageGroup !== 'pediatric') {
    if (record?.code === 'BT01-X') return 'Chế độ ăn thông thường (Mức năng lượng chuẩn)';
    if (record?.code === 'BT02-X') return 'Chế độ ăn thông thường (Mức năng lượng cao)';
  }
  const name = String(record?.name || '').trim();
  return record?.ageGroup === 'pediatric' ? `${name} (Trẻ em)` : name;
}

export function cacheHospitalDiets(records) {
  for (const record of Array.isArray(records) ? records : []) {
    if (typeof record?.code !== 'string' || !record.code) continue;
    const name = formatHospitalDietDisplayName(record);
    if (!name) continue;
    const existing = hospitalDietRecords.get(record.code);
    hospitalDietRecords.set(record.code, {
      ...(existing || {}),
      ...record,
      displayName: name,
    });
  }
}

export function getCachedHospitalDietRecord(code) {
  return typeof code === 'string' ? hospitalDietRecords.get(code) || null : null;
}

export function getCachedHospitalDietName(code) {
  const record = getCachedHospitalDietRecord(code);
  return record?.displayName || null;
}

export function clearHospitalDietCache() {
  hospitalDietRecords.clear();
}

export function useHospitalDietRecord(profile) {
  const code = profile?.hospitalDietCode || null;
  const [resolved, setResolved] = useState(() => getCachedHospitalDietRecord(code));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const cached = getCachedHospitalDietRecord(code);
    if (!code || cached) {
      setResolved(cached);
      return () => { active = false; controller.abort(); };
    }
    setResolved(null);
    if (typeof api?.searchDatasetHospitalDiets !== 'function') {
      return () => { active = false; controller.abort(); };
    }

    Promise.resolve()
      .then(() => api.searchDatasetHospitalDiets({ q: code, limit: 10 }, { signal: controller.signal }))
      .then(result => {
        if (!active) return;
        const match = (Array.isArray(result?.items) ? result.items : []).find(item => item?.code === code);
        if (match) cacheHospitalDiets([match]);
        setResolved(match ? getCachedHospitalDietRecord(code) : null);
      })
      .catch(() => { if (active) setResolved(null); });

    return () => { active = false; controller.abort(); };
  }, [code]);

  return getCachedHospitalDietRecord(code) || resolved;
}

export function useConditionDisplayLabel(profile) {
  const record = useHospitalDietRecord(profile);
  const fallback = CONDITION_LABELS[profile?.conditionType] || 'Chưa khai báo';
  return record?.displayName || fallback;
}
