import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import * as SecureStore from '../../services/secure-storage';

export const ELDERLY_MODE_KEY = 'nutrition-advisor.elderly-mode.v1';

const defaultTypography = {
  elderlyMode: false,
  elderlyModeBusy: false,
  elderlyModeError: '',
  elderlyModeLoading: false,
  setElderlyMode: async () => {},
};

const TypographyContext = createContext(defaultTypography);

export function TypographyProvider({ children }) {
  const [elderlyMode, setElderlyModeValue] = useState(false);
  const [elderlyModeLoading, setElderlyModeLoading] = useState(true);
  const [elderlyModeBusy, setElderlyModeBusy] = useState(false);
  const [elderlyModeError, setElderlyModeError] = useState('');

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(ELDERLY_MODE_KEY)
      .then(value => { if (active) setElderlyModeValue(value === 'true'); })
      .catch(() => { if (active) setElderlyModeError('Không tải được chế độ giao diện đã lưu.'); })
      .finally(() => { if (active) setElderlyModeLoading(false); });
    return () => { active = false; };
  }, []);

  const setElderlyMode = useCallback(async value => {
    if (elderlyModeBusy || elderlyModeLoading) return;
    const nextValue = value === true;
    setElderlyModeBusy(true);
    setElderlyModeError('');
    try {
      await SecureStore.setItemAsync(ELDERLY_MODE_KEY, String(nextValue));
      setElderlyModeValue(nextValue);
    } catch {
      setElderlyModeError('Không lưu được chế độ giao diện. Hãy thử lại.');
    } finally {
      setElderlyModeBusy(false);
    }
  }, [elderlyModeBusy, elderlyModeLoading]);

  return <TypographyContext.Provider value={{ elderlyMode, elderlyModeBusy, elderlyModeError, elderlyModeLoading, setElderlyMode }}>{children}</TypographyContext.Provider>;
}

export function useTypography() {
  return useContext(TypographyContext);
}
