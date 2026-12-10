import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Platform, Share, StatusBar, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../shared/components/ScalableText';
import AppIcon from '../shared/components/AppIcon';
import MotionPressable from '../shared/components/MotionPressable';
import ScreenTransitionView from '../shared/components/ScreenTransitionView';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Linking from 'expo-linking';
import ConsentScreen from '../features/onboarding/ConsentScreen';
import BrandMark from '../features/onboarding/BrandMark';
import ProfileSetupScreen from '../features/onboarding/ProfileSetupScreen';
import DashboardScreen from '../features/dashboard/DashboardScreen';
import DiaryScreen from '../features/diary/DiaryScreen';
import GroceryScreen from '../features/grocery/GroceryScreen';
import HomeScreen from '../features/home/HomeScreen';
import MealPlanScreen from '../features/meal-planning/MealPlanScreen';
import ProfileScreen from '../features/profile/ProfileScreen';
import WelcomeScreen from '../features/onboarding/WelcomeScreen';
import LaunchScreen from '../features/onboarding/LaunchScreen';
import AuthScreen from '../features/onboarding/AuthScreen';
import ChatScreen from '../features/chat/ChatScreen';
import NotificationsScreen from '../features/notifications/NotificationsScreen';
import SettingsScreen from '../features/settings/SettingsScreen';
import MedicalRecordScreen from '../features/medical-record/MedicalRecordScreen';
import PersonalizationScreen from '../features/personalization/PersonalizationScreen';
import { authService, isAuthConfigured } from '../services/auth-client';
import { api } from '../services/api';
import { colors } from '../theme/tokens';
import { TypographyProvider, useTypography } from '../shared/components/TypographyContext';
import { bottomTabs, routes } from '../navigation/routes';
import { hasUrgentRedFlags, validateProfile } from '../features/profile/profile-model.cjs';
import { unregisterPushDevice } from '../services/push-notifications';
import * as SecureStore from '../services/secure-storage';
import * as Notifications from '../services/notifications';
import {
  DEFAULT_MEAL_REMINDER_SETTINGS,
  buildMealReminderNotification,
  getDueMealReminders,
  getNextReminderDelayMs,
} from '../features/notifications/meal-reminder-model.cjs';
import {
  appendMealReminderItems,
  loadMealReminderSettings,
  loadMealReminderState,
  markMealReminderRead,
} from '../services/meal-reminder-storage';

const emptyTotals = { energyKcal: 0, proteinG: 0, carbohydrateG: 0, fatG: 0, fiberG: 0, sodiumMg: 0 };
const BOTTOM_TAB_KEYS = new Set(bottomTabs.map(tab => tab.key));

export function getTopPaddingSurface(screen) {
  return screen === 'settings-help'
    || (typeof screen === 'string' && screen.startsWith('auth-'))
    ? colors.primary
    : colors.surface;
}

export function getTransitionDirection(fromScreen, toScreen) {
  if (!fromScreen || !toScreen || fromScreen === toScreen) return 'none';
  const fromIsTab = BOTTOM_TAB_KEYS.has(fromScreen);
  const toIsTab = BOTTOM_TAB_KEYS.has(toScreen);
  if (fromIsTab && toIsTab) return 'none';
  if (fromIsTab && !toIsTab) return 'forward';
  if (!fromIsTab && toIsTab) return 'back';
  if (fromScreen === 'welcome' && toScreen.startsWith('auth-')) return 'forward';
  if (fromScreen.startsWith('auth-') && toScreen === 'welcome') return 'back';
  if (fromScreen === 'settings' && toScreen.startsWith('settings-')) return 'forward';
  if (fromScreen.startsWith('settings-') && toScreen === 'settings') return 'back';
  return 'forward';
}

function getCurrentLocalDay() {
  const now = new Date();
  const pad = value => String(value).padStart(2, '0');
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}

function AppShellContent() {
  const { elderlyMode, elderlyModeBusy, elderlyModeError, elderlyModeLoading, setElderlyMode } = useTypography();
  const [launchComplete, setLaunchComplete] = useState(false);
  const [ready, setReady] = useState(false);
  const [consented, setConsented] = useState(false);
  const [consentRecord, setConsentRecord] = useState(null);
  const [consentSaving, setConsentSaving] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [consentReturnScreen, setConsentReturnScreen] = useState('profile-setup');
  const [profileSetupReturn, setProfileSetupReturn] = useState('home');
  const [authReturn, setAuthReturn] = useState('welcome');
  const [authBusy, setAuthBusy] = useState(false);
  const [account, setAccount] = useState(null);
  const [profile, setProfile] = useState(null);
  const [screen, setScreenState] = useState('welcome');
  const [transitionDirection, setTransitionDirection] = useState('none');
  const screenRef = useRef('welcome');
  const setScreen = useCallback((nextScreen, explicitDirection) => {
    const resolvedDirection = explicitDirection || getTransitionDirection(screenRef.current, nextScreen);
    screenRef.current = nextScreen;
    setTransitionDirection(resolvedDirection);
    setScreenState(nextScreen);
  }, []);
  const [groceryPlanId, setGroceryPlanId] = useState(null);
  const [groceryPlanContext, setGroceryPlanContext] = useState(null);
  const [groceryReturn, setGroceryReturn] = useState('home');
  const [diaryReturn, setDiaryReturn] = useState('home');
  const [diaryInitialDate, setDiaryInitialDate] = useState(null);
  const [plan, setPlan] = useState(null);
  const [weeklyMenus, setWeeklyMenus] = useState({});
  const [homeCookedMeals, setHomeCookedMeals] = useState({});
  const [syncedGrocerySignature, setSyncedGrocerySignature] = useState('');
  const [syncedGroceryDateRange, setSyncedGroceryDateRange] = useState(null);
  const [diary, setDiary] = useState([]);
  const [diaryTotals, setDiaryTotals] = useState(emptyTotals);
  const [diaryHasEntries, setDiaryHasEntries] = useState(false);
  const [diaryHydrationError, setDiaryHydrationError] = useState('');
  const [diaryLoading, setDiaryLoading] = useState(false);
  const [diaryHydrationVersion, setDiaryHydrationVersion] = useState(0);
  const [storageError, setStorageError] = useState('');
  const [medicalRecordReturn, setMedicalRecordReturn] = useState('profile');
  const [settingsReturn, setSettingsReturn] = useState('profile');
  const [settingsPageReturn, setSettingsPageReturn] = useState('profile');
  const [personalizationReturn, setPersonalizationReturn] = useState('profile');
  const [personalizationInitialScreen, setPersonalizationInitialScreen] = useState('preferences');
  const [chatReturnScreen, setChatReturnScreen] = useState('home');
  const [mealReminders, setMealReminders] = useState(DEFAULT_MEAL_REMINDER_SETTINGS);
  const [inAppNotificationsEnabled, setInAppNotificationsEnabled] = useState(true);
  const [mealReminderVersion, setMealReminderVersion] = useState(0);
  const [activeMealBanner, setActiveMealBanner] = useState(null);
  const pendingNotificationOpen = useRef(false);
  const smsRecoveryInProgress = useRef(false);
  const authEpoch = useRef(0);
  const authAccountId = useRef(null);
  const finishLaunch = useCallback(() => setLaunchComplete(true), []);

  const clearAccountState = useCallback(() => {
    authEpoch.current += 1;
    authAccountId.current = null;
    setAccount(null); setConsentRecord(null); setConsented(false); setProfile(null); setPlan(null); setWeeklyMenus({}); setHomeCookedMeals({}); setSyncedGrocerySignature(''); setSyncedGroceryDateRange(null);
    setDiary([]); setDiaryTotals(emptyTotals); setDiaryHasEntries(false); setDiaryHydrationError(''); setDiaryLoading(false);
    setGroceryPlanId(null); setGroceryPlanContext(null); setDiaryInitialDate(null); setChatReturnScreen('home'); pendingNotificationOpen.current = false;
    setMealReminders(DEFAULT_MEAL_REMINDER_SETTINGS); setInAppNotificationsEnabled(true); setActiveMealBanner(null);
    setScreen('welcome');
  }, []);

  const hydrateAccount = useCallback(async user => {
    if (!user?.id) return;
    const epoch = ++authEpoch.current;
    authAccountId.current = user.id;
    setAccount(user);
    setStorageError('');
    setProfile(null); setPlan(null); setWeeklyMenus({}); setHomeCookedMeals({}); setSyncedGrocerySignature(''); setSyncedGroceryDateRange(null); setDiary([]); setDiaryTotals(emptyTotals); setDiaryHasEntries(false); setGroceryPlanId(null); setGroceryPlanContext(null);
    try {
      const currentUser = await api.getCurrentUser();
      if (currentUser?.user?.id !== user.id || epoch !== authEpoch.current) return;
      const consentResult = await api.getMyConsent();
      if (epoch !== authEpoch.current) return;
      const record = consentResult?.consent || null;
      setConsentRecord(record);
      const requiredChoices = ['profile_processing', 'nutrition_processing', 'data_lifecycle'];
      const hasConsent = record?.version === consentResult.currentVersion && requiredChoices.every(key => record.choices?.[key] === true);
      setConsented(hasConsent);
      if (!hasConsent) { setScreen('consent'); return; }
      const profileResult = await api.getMyProfile();
      if (epoch !== authEpoch.current) return;
      setProfile(profileResult?.profile || null);
      setScreen(pendingNotificationOpen.current ? 'notifications' : profileResult?.profile ? 'home' : 'profile-setup');
    } catch (error) {
      if (epoch !== authEpoch.current) return;
      setStorageError(error?.message || 'Không thể tải dữ liệu tài khoản. Hãy thử lại.');
      setScreen('account-error');
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (isAuthConfigured) {
          const restored = await authService.restoreSession();
          if (active && restored?.user) await hydrateAccount(restored.user);
        }
      } catch (error) {
        if (active) setStorageError(error?.message || 'Không thể khôi phục phiên đăng nhập.');
      } finally { if (active) setReady(true); }
    })();
    return () => { active = false; };
  }, [hydrateAccount]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(() => {
      pendingNotificationOpen.current = true;
      if (authAccountId.current) setScreen('notifications');
    });
    Notifications.getLastNotificationResponseAsync?.().then(response => {
      if (!response) return;
      pendingNotificationOpen.current = true;
      if (authAccountId.current) setScreen('notifications');
    }).catch(() => undefined);
    return () => responseSubscription?.remove?.();
  }, []);

  useEffect(() => {
    if (!isAuthConfigured) return undefined;
    const unsubscribe = authService.subscribe(({ event, session, user }) => {
      if (smsRecoveryInProgress.current && (event === 'SIGNED_IN' || event === 'SIGNED_OUT')) return;
      if (event === 'PASSWORD_RECOVERY') { setScreen('auth-reset-password'); return; }
      if (event === 'SIGNED_OUT') { clearAccountState(); return; }
      if (event === 'SIGNED_IN' && user && authAccountId.current !== user.id) {
        clearAccountState();
        setTimeout(() => { if (authAccountId.current !== user.id) hydrateAccount(user); }, 0);
      }
    });
    const completeCallback = url => {
      if (!authService.isCallbackUrl(url)) return;
      authService.completeCallback(url).catch(error => setStorageError(error?.message || 'Liên kết xác thực không hợp lệ hoặc đã hết hạn.'));
    };
    const link = Linking.addEventListener('url', ({ url }) => {
      completeCallback(url);
    });
    Linking.getInitialURL().then(url => {
      if (url) completeCallback(url);
    }).catch(() => setStorageError('Không thể mở liên kết xác thực.'));
    return () => { unsubscribe?.(); link.remove(); };
  }, [clearAccountState, hydrateAccount]);

  useEffect(() => {
    if (!ready || !consented || !profile) return undefined;
    let active = true;
    const day = getCurrentLocalDay();
    setDiaryLoading(true);
    setDiaryHydrationError('');
    api.getMyMealEntries(day).then(result => {
      if (!active) return;
      setDiary(Array.isArray(result?.items) ? result.items : []);
      setDiaryTotals(result?.totals || emptyTotals);
      setDiaryHasEntries(result?.hasEntries === true || (Array.isArray(result?.items) && result.items.length > 0));
    }).catch(error => {
      if (active) setDiaryHydrationError(error?.message || 'Không tải được nhật ký hôm nay.');
    }).finally(() => {
      if (active) setDiaryLoading(false);
    });
    return () => { active = false; };
  }, [ready, consented, profile, diaryHydrationVersion]);

  useEffect(() => {
    if (!ready || !consented || !profile || !account?.id) return undefined;
    let active = true;
    loadMealReminderSettings(account.id).then(saved => {
      if (active) setMealReminders(saved);
    }).catch(() => undefined);
    api.getMyNotificationPreferences?.().then(result => {
      if (active && result?.preferences) {
        setInAppNotificationsEnabled(result.preferences.inAppNotifications !== false);
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [ready, consented, profile, account?.id]);

  useEffect(() => {
    if (!ready || !consented || !profile || !account?.id || !inAppNotificationsEnabled || !mealReminders?.enabled) {
      return undefined;
    }
    let active = true;
    let timerId = null;

    async function checkAndSchedule() {
      if (!active) return;
      try {
        const state = await loadMealReminderState(account.id);
        if (!active) return;
        const now = new Date();
        let deliveredKeys = state.deliveredKeys;
        const due = getDueMealReminders(mealReminders, now, deliveredKeys);
        if (due.length > 0) {
          const newItems = due.map(entry => buildMealReminderNotification(entry.mealType, entry.time, now));
          const newKeys = due.map(entry => entry.deliveryKey);
          const updated = await appendMealReminderItems(account.id, newItems, newKeys);
          if (!active) return;
          deliveredKeys = updated.deliveredKeys;
          setActiveMealBanner(newItems[0]);
          setMealReminderVersion(value => value + 1);
        }
        const delayMs = getNextReminderDelayMs(mealReminders, new Date(), deliveredKeys);
        if (delayMs !== null && active) {
          const safeDelay = Math.min(delayMs, 2147483647);
          timerId = setTimeout(checkAndSchedule, safeDelay);
        }
      } catch {
        // Ignore transient local storage read errors and wait for next foreground/schedule update.
      }
    }

    checkAndSchedule();
    const appStateSub = AppState.addEventListener?.('change', nextState => {
      if (nextState === 'active') {
        if (timerId) { clearTimeout(timerId); timerId = null; }
        checkAndSchedule();
      }
    });

    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
      appStateSub?.remove?.();
    };
  }, [ready, consented, profile, account?.id, mealReminders, inAppNotificationsEnabled]);

  async function acceptConsent(choices) {
    setConsentSaving(true);
    try {
      const result = await api.saveMyConsent(choices);
      const record = result?.consent;
      setConsentRecord(record);
      const accepted = record?.version === result.currentVersion
        && ['profile_processing', 'nutrition_processing', 'data_lifecycle'].every(key => record.choices?.[key] === true);
      setConsented(accepted);
      if (!accepted) { setProfile(null); setScreen('consent'); }
      else setScreen(screen === 'consent-review' ? consentReturnScreen : profile ? 'home' : 'profile-setup');
      setStorageError('');
    } catch (error) { setStorageError(error?.message || 'Không thể lưu lựa chọn trên máy chủ. Hãy thử lại.'); }
    finally { setConsentSaving(false); }
  }

  async function enableHealthRecordStorage() {
    if (!consentRecord?.choices) throw new Error('Hãy xác nhận các lựa chọn dữ liệu cần thiết trước khi lưu hồ sơ xét nghiệm.');
    const result = await api.saveMyConsent({ ...consentRecord.choices, health_record_storage: true });
    if (!result?.consent) throw new Error('Máy chủ chưa lưu lựa chọn hồ sơ xét nghiệm.');
    setConsentRecord(result.consent);
    return result.consent;
  }

  function reviewConsent(returnTo) {
    setConsentReturnScreen(returnTo);
    setScreen('consent-review');
    setStorageError('');
  }

  function backFromProfileSetup() {
    if (profile) setScreen(profileSetupReturn);
    else reviewConsent('profile-setup');
  }

  function openProfileSetup(returnTo) {
    setProfileSetupReturn(returnTo);
    setScreen('profile-setup');
  }

  async function persistProfile(nextProfile) {
    const payload = {
      username: nextProfile.username || account?.username,
      dateOfBirth: Object.prototype.hasOwnProperty.call(nextProfile, 'dateOfBirth') ? nextProfile.dateOfBirth : profile?.dateOfBirth || null,
      mode: nextProfile.mode,
      gender: nextProfile.gender,
      age: Number(nextProfile.age),
      heightCm: Number(nextProfile.heightCm),
      weightKg: Number(nextProfile.weightKg),
      activityLevel: nextProfile.activityLevel,
      conditionType: nextProfile.conditionType,
      hospitalDietCode: nextProfile.hospitalDietCode || null,
      allergies: nextProfile.allergies,
      symptomNotes: nextProfile.symptomNotes,
      redFlags: nextProfile.redFlags,
      diagnosisNotes: nextProfile.diagnosisNotes,
      hardLimits: nextProfile.hardLimits,
      medicalLimitsConfirmed: nextProfile.medicalLimitsConfirmed,
    };
    const result = await api.saveMyProfile(payload);
    setProfile(result.profile);
    setPlan(null);
    setStorageError('');
    return result.profile;
  }

  async function completeProfile(nextProfile) {
    if (profileSaving) return;
    setProfileSaving(true);
    try {
      await persistProfile(nextProfile);
      setScreen(profile ? profileSetupReturn : 'home');
    } catch (error) { setStorageError(error?.message || 'Không thể lưu hồ sơ tài khoản. Chưa tiếp tục với dữ liệu chưa được máy chủ xác nhận.'); }
    finally { setProfileSaving(false); }
  }

  async function withdrawConsentAndDelete() {
    Alert.alert('Thu hồi quyền xử lý dữ liệu?', 'Ứng dụng sẽ dừng mở các tính năng xử lý hồ sơ và dinh dưỡng. Dữ liệu không tự bị xóa; hãy dùng chức năng xóa tài khoản nếu muốn yêu cầu xóa dữ liệu.', [
      { text: 'Giữ nguyên', style: 'cancel' },
      { text: 'Thu hồi quyền xử lý', style: 'destructive', onPress: async () => {
        try {
          const choices = { ...(consentRecord?.choices || {}), profile_processing: false, nutrition_processing: false, data_lifecycle: false };
          const result = await api.saveMyConsent(choices);
          setConsentRecord(result.consent); setConsented(false); setProfile(null); setPlan(null); setDiary([]); setDiaryTotals(emptyTotals); setDiaryHasEntries(false); setScreen('consent'); setStorageError('');
        } catch (error) { setStorageError(error?.message || 'Không thể xác nhận thay đổi. Lựa chọn hiện tại vẫn được giữ.'); }
      } },
    ]);
  }

  async function handleAuthSubmit(input) {
    setAuthBusy(true);
    smsRecoveryInProgress.current = false;
    try {
      const result = input.mode === 'register'
        ? await authService.register(input)
        : await authService.login(input);
      if (result?.session && result.user) await hydrateAccount(result.user);
      return result;
    } finally { setAuthBusy(false); }
  }

  async function handleRecoveryRequest({ method, recipient }) {
    setAuthBusy(true);
    try {
      return method === 'sms'
        ? await authService.requestSmsRecovery(recipient)
        : await authService.requestEmailRecovery(recipient);
    } finally { setAuthBusy(false); }
  }

  async function handleRecoveryVerify(input) {
    setAuthBusy(true);
    smsRecoveryInProgress.current = true;
    try { return await authService.verifySmsRecovery(input); }
    catch (error) { smsRecoveryInProgress.current = false; throw error; }
    finally { setAuthBusy(false); }
  }

  async function handlePasswordUpdate(input) {
    setAuthBusy(true);
    try { return await authService.updateRecoveredPassword(input); }
    finally { setAuthBusy(false); }
  }

  async function handleAccountPasswordUpdate(input) {
    setAuthBusy(true);
    try { return await authService.updatePassword(input); }
    finally { setAuthBusy(false); }
  }

  async function handlePhoneLink(phone) {
    setAuthBusy(true);
    try { return await authService.requestPhoneLink(phone); }
    finally { setAuthBusy(false); }
  }

  async function handlePhoneVerify(input) {
    setAuthBusy(true);
    try {
      const result = await authService.verifyPhoneLink(input);
      setAccount(current => current ? { ...current, phone: result.phone } : current);
      return result;
    } finally { setAuthBusy(false); }
  }

  async function handleAccountExport() {
    setAuthBusy(true);
    try {
      const data = await api.getMyAccountExport();
      await Share.share({ title: 'Bản xuất dữ liệu tài khoản', message: JSON.stringify(data, null, 2) });
    } catch (error) { setStorageError(error?.message || 'Không thể xuất dữ liệu tài khoản lúc này.'); }
    finally { setAuthBusy(false); }
  }

  async function handleAccountDelete() {
    setAuthBusy(true);
    try {
      await api.deleteMyAccount();
    } catch (error) {
      setStorageError(error?.message || 'Chưa thể hoàn tất xóa tài khoản. Dữ liệu vẫn được giữ lại để thử lại.');
      setAuthBusy(false);
      return;
    }
    try { await authService.logout(); } catch { /* The server deletion already revoked account access. */ }
    clearAccountState();
    setAuthBusy(false);
    Alert.alert('Đã xóa tài khoản', 'Tài khoản đã được xóa khỏi dịch vụ xác thực và bạn đã đăng xuất khỏi thiết bị.');
  }

  async function handleLogout() {
    setAuthBusy(true);
    let pushRemovalFailed = false;
    if (account?.id) {
      try { await unregisterPushDevice({ api, userId: account.id }); }
      catch { pushRemovalFailed = true; }
    }
    try {
      await authService.logout();
      clearAccountState();
      if (pushRemovalFailed) setStorageError('Đã đăng xuất, nhưng chưa thể cập nhật đăng ký thông báo khi đang mất mạng.');
    }
    catch (error) { setStorageError(error?.message || 'Không thể đăng xuất an toàn. Hãy thử lại.'); }
    finally { setAuthBusy(false); }
  }

  useEffect(() => {
    const accountId = account?.id;
    if (!accountId || typeof SecureStore.getItemAsync !== 'function') return undefined;
    let active = true;
    const scope = /^[A-Za-z0-9_-]{1,128}$/.test(accountId) ? accountId : 'default';
    SecureStore.getItemAsync(`nutrition-assistant.grocery-date-range.v1.${scope}`)
      .then(raw => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.startDate === 'string' && typeof parsed.endDate === 'string') {
          setSyncedGroceryDateRange({ startDate: parsed.startDate, endDate: parsed.endDate });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [account?.id]);

  const handleSyncedGroceryDateRangeChange = useCallback(range => {
    if (!range?.startDate || !range?.endDate) return;
    const next = { startDate: range.startDate, endDate: range.endDate };
    setSyncedGroceryDateRange(next);
    const accountId = account?.id;
    if (accountId && typeof SecureStore.setItemAsync === 'function') {
      const scope = /^[A-Za-z0-9_-]{1,128}$/.test(accountId) ? accountId : 'default';
      SecureStore.setItemAsync(`nutrition-assistant.grocery-date-range.v1.${scope}`, JSON.stringify(next)).catch(() => {});
    }
  }, [account?.id]);

  if (!launchComplete) return <SafeAreaView style={styles.safe}><View testID="app-page-content" style={styles.pageContent}><LaunchScreen onComplete={finishLaunch} ready={ready} /></View></SafeAreaView>;
  if (!ready) return <SafeAreaView style={[styles.safe, styles.splash]}><StatusBar barStyle="light-content" /><BrandMark size={76} color="#FFFFFF" cutout={colors.primary} /><Text style={styles.splashTitle}>CLINICARE</Text><ActivityIndicator color="white" style={styles.splashLoader} /><Text style={styles.splashCopy}>Đang khôi phục phiên tài khoản…</Text></SafeAreaView>;
  if (screen === 'welcome') return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View testID="app-page-content" style={styles.pageContent}><ScreenTransitionView transitionKey={screen} direction={transitionDirection}><WelcomeScreen serviceConfigured={isAuthConfigured} onLogin={() => { setAuthReturn('welcome'); setScreen('auth-login', 'forward'); }} onRegister={() => { setAuthReturn('welcome'); setScreen('auth-register', 'forward'); }} /></ScreenTransitionView></View>{!!storageError && <Text style={styles.storageError}>{storageError}</Text>}</SafeAreaView>;
  if (screen.startsWith('auth-')) return <SafeAreaView style={[styles.safe, { backgroundColor: colors.primary }]}><StatusBar barStyle="light-content" /><View testID="app-page-content" style={[styles.pageContent, { backgroundColor: colors.primary }]}><ScreenTransitionView transitionKey={screen} direction={transitionDirection}><AuthScreen mode={screen.slice(5)} busy={authBusy} onBack={() => setScreen(authReturn, 'back')} onModeChange={mode => setScreen(`auth-${mode}`, 'fade')} onSubmit={handleAuthSubmit} onRecoveryRequest={handleRecoveryRequest} onRecoveryVerify={handleRecoveryVerify} onUpdatePassword={handlePasswordUpdate} /></ScreenTransitionView></View></SafeAreaView>;
  if (screen === 'account-error') return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View testID="app-page-content" style={[styles.pageContent, styles.accountError]}><Text accessibilityRole="header" style={styles.splashTitle}>Chưa tải được tài khoản</Text><Text style={styles.accountErrorText}>{storageError}</Text><MotionPressable accessibilityRole="button" haptic="light" style={styles.retryButton} onPress={() => account && hydrateAccount(account)}><Text style={styles.retryText}>Thử lại</Text></MotionPressable><MotionPressable accessibilityRole="button" haptic="light" style={styles.retryButton} onPress={handleLogout}><Text style={styles.retryText}>Đăng xuất</Text></MotionPressable></View></SafeAreaView>;
  if (!consented || screen === 'consent-review') return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View testID="app-page-content" style={styles.pageContent}><ScreenTransitionView transitionKey={screen} direction={transitionDirection}><ConsentScreen onContinue={acceptConsent} busy={consentSaving} initialChoices={consentRecord?.choices} onBack={screen === 'consent-review' ? () => setScreen(consentReturnScreen, 'back') : undefined} onWithdraw={profile || consentRecord ? withdrawConsentAndDelete : undefined} /></ScreenTransitionView></View>{!!storageError && <Text style={styles.storageError}>{storageError}</Text>}</SafeAreaView>;
  if (!profile || screen === 'profile-setup') return <SafeAreaView style={styles.safe}><StatusBar barStyle="dark-content" /><View testID="app-page-content" style={styles.pageContent}><ScreenTransitionView transitionKey={screen} direction={transitionDirection}><ProfileSetupScreen key={`${profile?.mode || 'new'}-${profile?.version || 1}`} initialProfile={profile || { username: account?.username || '' }} saving={profileSaving} onComplete={completeProfile} onBack={profile ? backFromProfileSetup : undefined} onWithdrawConsent={withdrawConsentAndDelete} /></ScreenTransitionView></View>{!!storageError && <Text style={styles.storageError}>{storageError}</Text>}</SafeAreaView>;

  function openGrocery(savedPlanId, context = null) {
    setGroceryReturn(screen);
    setGroceryPlanId(typeof savedPlanId === 'string' ? savedPlanId : null);
    setGroceryPlanContext(context && typeof context === 'object' ? context : null);
    setScreen('grocery');
  }
  function updateTodayDiary(date, entries, totals, hasEntries) {
    if (date !== getCurrentLocalDay().date) return;
    setDiary(entries);
    setDiaryTotals(totals || emptyTotals);
    setDiaryHasEntries(hasEntries === true || entries.length > 0);
    setDiaryHydrationError('');
    setDiaryLoading(false);
  }
  function navigate(target, options = {}) {
    if (target === 'medical-record') setMedicalRecordReturn(screen);
    if (target === 'settings') {
      setSettingsReturn(screen);
      setSettingsPageReturn(screen);
    } else if (target.startsWith('settings-')) {
      if (!screen.startsWith('settings')) setSettingsReturn(screen);
      setSettingsPageReturn(screen);
    }
    if (target === routes.bloodScan) {
      setPersonalizationReturn(screen);
      setPersonalizationInitialScreen('scan');
      setScreen('personalization', 'forward');
      return;
    }
    if (target === 'personalization') {
      setPersonalizationReturn(screen);
      setPersonalizationInitialScreen('preferences');
    }
    if (target === 'profile-setup') setProfileSetupReturn(screen);
    if (target === routes.chat && screen !== routes.chat) setChatReturnScreen(screen);
    if (target === 'grocery') {
      setGroceryReturn(screen);
      setGroceryPlanId(null);
      setGroceryPlanContext(null);
    }
    if (target === 'diary') {
      setDiaryReturn(screen);
      setDiaryInitialDate(typeof options?.date === 'string' ? options.date : null);
    }
    if (target === 'planner' && hasUrgentRedFlags(profile)) {
      setScreen('profile');
      Alert.alert('Cần được nhân viên y tế đánh giá', 'Bạn đã đánh dấu một dấu hiệu cảnh báo. Ứng dụng không tạo thực đơn trong trường hợp này. Hãy liên hệ dịch vụ y tế khẩn cấp tại địa phương nếu triệu chứng nghiêm trọng.');
      return;
    }
    if (target === 'planner' && profile.mode === 'patient' && Object.keys(validateProfile(profile)).length > 0) {
      setScreen('profile-setup');
      Alert.alert('Cần hoàn tất chỉ tiêu', 'Hồ sơ cần có ít nhất một giới hạn dinh dưỡng đã được xác nhận trước khi tạo thực đơn.');
      return;
    }
    setScreen(target);
  }

  let content;
  if (screen === 'home') content = <HomeScreen onNavigate={navigate} diary={diary} diaryTotals={diaryTotals} diaryError={diaryHydrationError} diaryLoading={diaryLoading} onRetryDiary={() => setDiaryHydrationVersion(value => value + 1)} plan={plan} profile={profile} account={account} mealReminders={mealReminders} />;
  else if (screen === 'planner') content = <MealPlanScreen profile={profile} initialPlan={plan} weeklyMenus={weeklyMenus} onWeeklyMenusChange={setWeeklyMenus} homeCookedMeals={homeCookedMeals} onHomeCookedMealsChange={setHomeCookedMeals} onBack={() => setScreen('home', 'back')} onOpenProfile={() => openProfileSetup('planner')} onOpenGrocery={openGrocery} onPlanGenerated={setPlan} />;
  else if (screen === 'grocery') content = <GroceryScreen savedPlanId={groceryPlanId} openedFromPlanner={Boolean(groceryPlanContext?.openedFromPlanner)} isSamplePlanContext={Boolean(groceryPlanContext?.isSamplePlan)} weeklyMenus={weeklyMenus} homeCookedMeals={homeCookedMeals} syncedGrocerySignature={syncedGrocerySignature} onSyncedGrocerySignatureChange={setSyncedGrocerySignature} syncedDateRange={syncedGroceryDateRange} onSyncedDateRangeChange={handleSyncedGroceryDateRangeChange} onBack={() => setScreen(groceryReturn, 'back')} />;
  else if (screen === 'diary') content = <DiaryScreen initialDate={diaryInitialDate} profile={profile} weeklyMenus={weeklyMenus} homeCookedMeals={homeCookedMeals} onTodayDataLoaded={updateTodayDiary} onDiaryMutation={() => setDiaryHydrationVersion(value => value + 1)} onBack={() => setScreen(diaryReturn, 'back')} />;
  else if (screen === 'dashboard') content = <DashboardScreen profile={profile} accountCreatedAt={account?.createdAt} diary={diary} diaryTotals={diaryTotals} diaryHasEntries={diaryHasEntries} diaryError={diaryHydrationError} diaryLoading={diaryLoading} onRetryDiary={() => setDiaryHydrationVersion(value => value + 1)} plan={plan} />;
  else if (screen === 'profile') content = <ProfileScreen profile={profile} account={account} onSaveProfile={persistProfile} onNavigate={navigate} onExitDemo={handleLogout} />;
  else if (screen === routes.chat) content = <ChatScreen account={account} profile={profile} onBack={() => setScreen(chatReturnScreen, 'back')} />;
  else if (screen === 'notifications') content = <NotificationsScreen accountId={account?.id} onNavigate={navigate} mealReminderVersion={mealReminderVersion} />;
  else if (screen.startsWith('settings')) content = <SettingsScreen screen={screen} account={account} phone={account?.phone} consentRecord={consentRecord} busy={authBusy} elderlyMode={elderlyMode} elderlyModeBusy={elderlyModeBusy} elderlyModeError={elderlyModeError} elderlyModeLoading={elderlyModeLoading} onToggleElderlyMode={setElderlyMode} onNavigate={navigate} onBack={() => setScreen(screen === 'settings' ? settingsReturn : settingsPageReturn, 'back')} onReviewConsent={() => reviewConsent('settings-privacy')} onWithdrawConsent={withdrawConsentAndDelete} onForgotPassword={() => { setAuthReturn('settings-password'); setScreen('auth-forgot', 'forward'); }} onUpdatePassword={handleAccountPasswordUpdate} onRequestPhoneLink={handlePhoneLink} onVerifyPhoneLink={handlePhoneVerify} onExportAccount={handleAccountExport} onDeleteAccount={handleAccountDelete} onMealRemindersChange={setMealReminders} onNotificationPreferencesChange={prefs => setInAppNotificationsEnabled(prefs?.inAppNotifications !== false)} />;
  else if (screen === 'medical-record') content = <MedicalRecordScreen profile={profile} account={account} onSaveProfile={persistProfile} onBack={() => setScreen(medicalRecordReturn, 'back')} onNavigate={navigate} onScanBloodTest={() => { setPersonalizationReturn('medical-record'); setPersonalizationInitialScreen('scan'); setScreen('personalization', 'forward'); }} />;
  else if (screen === 'personalization') content = <PersonalizationScreen key={`personalization-${personalizationInitialScreen}`} initialScreen={personalizationInitialScreen} profile={profile} onSaveProfile={persistProfile} healthRecordConsent={consentRecord?.choices?.health_record_storage === true} onEnableHealthRecordStorage={enableHealthRecordStorage} onBack={() => setScreen(personalizationReturn, 'back')} onEditProfile={() => openProfileSetup('personalization')} onOpenMedicalRecord={() => { if (personalizationReturn !== 'medical-record') setMedicalRecordReturn('personalization'); setScreen('medical-record', 'forward'); }} />;
  else content = <HomeScreen onNavigate={navigate} diary={diary} diaryTotals={diaryTotals} plan={plan} profile={profile} account={account} mealReminders={mealReminders} />;

  const topPaddingSurface = getTopPaddingSurface(screen);
  async function openBannerPlanner() {
    const banner = activeMealBanner;
    setActiveMealBanner(null);
    if (banner?.id && account?.id) {
      await markMealReminderRead(account.id, banner.id).catch(() => undefined);
      setMealReminderVersion(value => value + 1);
    }
    navigate('planner');
  }

  return <SafeAreaView testID="app-safe-area" style={[styles.safe, { backgroundColor: topPaddingSurface }]}><StatusBar barStyle={topPaddingSurface === colors.primary ? 'light-content' : 'dark-content'} />
    {activeMealBanner && <View testID="meal-reminder-banner" accessibilityRole="alert" style={styles.mealBanner}>
      <View style={styles.mealBannerTop}>
        <View style={styles.mealBannerIcon}><AppIcon name="bell" size={18} color={colors.primaryDark} /></View>
        <View style={styles.mealBannerCopy}>
          <Text style={styles.mealBannerTitle}>{activeMealBanner.title}</Text>
          <Text style={styles.mealBannerBody}>{activeMealBanner.body}</Text>
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Đóng thông báo" style={styles.mealBannerClose} onPress={() => setActiveMealBanner(null)}>
          <AppIcon name="x" size={16} color={colors.muted} />
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={activeMealBanner.actionLabel || 'Xem thực đơn'} style={styles.mealBannerAction} onPress={openBannerPlanner}>
        <AppIcon name="utensils" size={15} color={colors.surface} />
        <Text style={styles.mealBannerActionText}>{activeMealBanner.actionLabel || 'Xem thực đơn'}</Text>
      </TouchableOpacity>
    </View>}
    <View testID="app-page-content" style={[styles.pageContent, { backgroundColor: topPaddingSurface }]}><ScreenTransitionView transitionKey={screen} direction={transitionDirection}>{content}</ScreenTransitionView></View>
    {!!storageError && <Text style={styles.storageError}>{storageError}</Text>}
    {bottomTabs.some(tab => tab.key === screen) && <View accessibilityRole="tablist" style={styles.nav}>{bottomTabs.map(tab => {
      const selected = screen === tab.key;
      return <MotionPressable
        key={tab.key}
        accessibilityRole="tab"
        accessibilityLabel={tab.title}
        accessibilityState={{ selected }}
        haptic="selection"
        pressScale={0.93}
        style={[styles.navItem, selected && styles.navItemSelected]}
        onPress={() => navigate(tab.key)}
      >
        <AppIcon name={tab.icon} size={22} color="white" style={styles.navIcon} />
      </MotionPressable>;
    })}</View>}
  </SafeAreaView>;
}

export default function AppShell() {
  return <TypographyProvider><AppShellContent /></TypographyProvider>;
}

const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.surface }, pageContent: { flex: 1, paddingTop: 32, backgroundColor: colors.surface }, splash: { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }, splashTitle: { color: 'white', fontSize: 19, letterSpacing: 4, fontWeight: '300', marginTop: 24 }, splashLoader: { marginTop: 76 }, splashCopy: { color: 'white', fontSize: 12, marginTop: 10 }, accountError: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.surface }, accountErrorText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginVertical: 18 }, retryButton: { minHeight: 50, minWidth: 180, alignItems: 'center', justifyContent: 'center', marginTop: 8, backgroundColor: colors.primary, borderRadius: 24 }, retryText: { color: 'white', fontWeight: '800' }, nav: { position: 'absolute', bottom: 14, left: 30, right: 30, minHeight: 54, borderRadius: 29, backgroundColor: colors.primary, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 8, elevation: 8 }, navItem: { alignItems: 'center', justifyContent: 'center', width: 48, minWidth: 48, minHeight: 48, borderRadius: 24 }, navItemSelected: { backgroundColor: 'rgba(255,255,255,0.16)' }, navIcon: { color: 'white' }, placeholderCopy: { color: colors.muted, fontSize: 14 }, storageError: { color: colors.danger, backgroundColor: '#FFF0F0', padding: 10, marginHorizontal: 16, borderRadius: 9, fontSize: 14 }, mealBanner: { position: 'absolute', top: 38, left: 16, right: 16, zIndex: 20, backgroundColor: colors.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: colors.selectionBorder, shadowColor: '#183B7A', shadowOpacity: 0.16, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 10 }, mealBannerTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 }, mealBannerIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' }, mealBannerCopy: { flex: 1 }, mealBannerTitle: { color: colors.text, fontSize: 14, fontWeight: '800' }, mealBannerBody: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 2 }, mealBannerClose: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }, mealBannerAction: { marginTop: 10, minHeight: 40, borderRadius: 20, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }, mealBannerActionText: { color: colors.surface, fontSize: 13, fontWeight: '800' } });
