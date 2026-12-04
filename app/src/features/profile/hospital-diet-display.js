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

const hospitalDietNames = new Map();

export function formatHospitalDietDisplayName(record) {
  const name = String(record?.name || '').trim();
  return record?.ageGroup === 'pediatric' ? `${name} (Trẻ em)` : name;
}

export function cacheHospitalDiets(records) {
  for (const record of Array.isArray(records) ? records : []) {
    if (typeof record?.code !== 'string' || !record.code) continue;
    const name = formatHospitalDietDisplayName(record);
    if (name) hospitalDietNames.set(record.code, name);
  }
}

export function getCachedHospitalDietName(code) {
  return typeof code === 'string' ? hospitalDietNames.get(code) || null : null;
}

export function clearHospitalDietCache() {
  hospitalDietNames.clear();
}

export function useConditionDisplayLabel(profile) {
  const code = profile?.hospitalDietCode || null;
  const fallback = CONDITION_LABELS[profile?.conditionType] || 'Chưa khai báo';
  const [resolved, setResolved] = useState(() => getCachedHospitalDietName(code));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const cached = getCachedHospitalDietName(code);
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
        setResolved(match ? getCachedHospitalDietName(code) : null);
      })
      .catch(() => { if (active) setResolved(null); });

    return () => { active = false; controller.abort(); };
  }, [code]);

  return getCachedHospitalDietName(code) || resolved || fallback;
}
