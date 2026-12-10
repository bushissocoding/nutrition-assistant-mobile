import { useEffect, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import { colors, radius } from '../../theme/tokens';
import { api } from '../../services/api';
import { registerPushDevice } from '../../services/push-notifications';
import {
  DEFAULT_MEAL_REMINDER_SETTINGS,
  MEAL_REMINDER_META,
  MEAL_REMINDER_TYPES,
  formatLocalDateKey,
  formatTimeParts,
  parseTimeParts,
  reminderDeliveryKey,
} from '../notifications/meal-reminder-model.cjs';
import {
  clearDeliveredMealKey,
  loadMealReminderSettings,
  saveMealReminderSettings,
} from '../../services/meal-reminder-storage';

const defaultNotificationPreferences = { inAppNotifications: true, pushEnabled: false };
const notificationPreferenceKeys = Object.keys(defaultNotificationPreferences);
const helpCategories = [['popular', 'Phổ biến'], ['common', 'Chung'], ['services', 'Dịch vụ']];
const helpQuestions = [
  { category: 'popular', question: 'Ứng dụng gợi ý thực đơn dựa trên những tiêu chí nào?', answer: 'Ứng dụng dùng lựa chọn và thông tin bạn nhập để đưa ra gợi ý tham khảo. Giá trị dinh dưỡng là ước tính, không phải chỉ định điều trị.' },
  { category: 'popular', question: 'Ứng dụng có tư vấn y tế không?', answer: 'Không. Ứng dụng theo dõi thông tin do bạn nhập và cung cấp gợi ý tham khảo; không chẩn đoán hoặc điều trị.' },
  { category: 'popular', question: 'Trợ lý ảo AI có thể thay thế hoàn toàn bác sĩ dinh dưỡng không?', answer: 'Không. Trợ lý AI không thay thế bác sĩ hoặc chuyên gia dinh dưỡng. Hãy trao đổi với nhân viên y tế về quyết định chăm sóc sức khỏe.' },
  { category: 'popular', question: 'Dữ liệu sức khỏe và nhật ký bữa ăn của tôi có được bảo mật không?', answer: 'Đây là bản mẫu thử nghiệm, chưa được phê duyệt cho dữ liệu sức khỏe thật và chưa có kiểm toán bảo mật. Chỉ sử dụng dữ liệu tổng hợp.' },
  { category: 'common', question: 'Dữ liệu nhật ký được lưu ở đâu?', answer: 'Khi dịch vụ tài khoản được cấu hình, nhật ký được lưu theo tài khoản qua API và cơ sở dữ liệu của đơn vị vận hành.' },
  { category: 'common', question: 'Dữ liệu thực phẩm có chính thức không?', answer: 'Hiện chưa có dữ liệu thành phần thực phẩm được tích hợp. Tra cứu đang chờ xác nhận quyền sử dụng và tái phân phối bảng của Viện Dinh dưỡng Quốc gia Việt Nam.' },
  { category: 'common', question: 'Làm thế nào để xuất hoặc xóa dữ liệu?', answer: 'Mở Cài đặt tài khoản, chọn xuất dữ liệu hoặc yêu cầu xóa. API chỉ xác nhận xóa sau khi các bước dọn dữ liệu hoàn tất.' },
  { category: 'common', question: 'Làm sao cập nhật tình trạng bệnh lý hoặc dị ứng thực phẩm?', answer: 'Mở hồ sơ cá nhân và chọn chỉnh sửa hồ sơ để cập nhật thông tin bạn đã nhập.' },
  { category: 'services', question: 'Tôi có thể đổi món khác nếu không thích hoặc không mua được nguyên liệu không?', answer: 'Bạn có thể thay đổi lựa chọn và tạo lại gợi ý. Hãy tự kiểm tra thành phần, nguồn thực phẩm và dị ứng trước khi sử dụng.' },
  { category: 'services', question: 'Tôi có thể chụp ảnh kết quả xét nghiệm không?', answer: 'Ứng dụng có thể nhận ảnh để trích xuất văn bản trên thiết bị khi tính năng được hỗ trợ, nhưng không diễn giải hoặc đánh giá kết quả.' },
];

const settingsRows = [
  ['sliders-horizontal', 'Cá nhân hóa', 'personalization', 'Tùy chỉnh khẩu vị, ngân sách và mục tiêu bữa ăn'],
  ['bell', 'Cài đặt thông báo', 'settings-notifications', 'Tùy chỉnh cách nhận thông báo'],
  ['type', 'Điều chỉnh giao diện', 'settings-display', 'Chọn cỡ chữ dễ đọc hơn'],
  ['lock-keyhole', 'Quản lý mật khẩu', 'settings-password', 'Cập nhật mật khẩu tài khoản'],
  ['phone', 'Số điện thoại khôi phục', 'settings-phone', 'Quản lý số điện thoại đã xác minh'],
  ['trash-2', 'Xóa tài khoản', 'settings-delete', 'Xuất dữ liệu hoặc gửi yêu cầu xóa'],
];

export default function SettingsScreen({ screen = 'settings', account, phone, consentRecord, busy = false, elderlyMode = false, elderlyModeBusy = false, elderlyModeLoading = false, elderlyModeError = '', onToggleElderlyMode, onNavigate, onBack, onReviewConsent, onWithdrawConsent, onForgotPassword, onUpdatePassword, onRequestPhoneLink, onVerifyPhoneLink, onDeleteAccount, onExportAccount, onMealRemindersChange, onNotificationPreferencesChange }) {
  const [notificationPreferences, setNotificationPreferences] = useState(defaultNotificationPreferences);
  const [mealReminders, setMealReminders] = useState(DEFAULT_MEAL_REMINDER_SETTINGS);
  const [editingMeal, setEditingMeal] = useState(null);
  const [hourInput, setHourInput] = useState('08');
  const [minuteInput, setMinuteInput] = useState('30');
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationBusy, setNotificationBusy] = useState('');
  const [notificationError, setNotificationError] = useState('');
  const notificationRequest = useRef(0);
  const [phoneInput, setPhoneInput] = useState(phone || '');
  const [phoneCode, setPhoneCode] = useState('');
  const [awaitingPhoneCode, setAwaitingPhoneCode] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [feedback, setFeedback] = useState('');
  const [faq, setFaq] = useState(-1);
  const [tab, setTab] = useState('faq');
  const [faqCategory, setFaqCategory] = useState('popular');
  const [expandedContact, setExpandedContact] = useState('');
  const title = ({ settings: 'Cài đặt', 'settings-notifications': 'Cài đặt thông báo', 'settings-display': 'Điều chỉnh giao diện', 'settings-password': 'Quản lý mật khẩu', 'settings-phone': 'Số điện thoại khôi phục', 'settings-delete': 'Xóa tài khoản', 'settings-privacy': 'Chính sách và quyền riêng tư', 'settings-help': 'Trung tâm hỗ trợ' })[screen] || 'Cài đặt';
  const visibleHelpQuestions = helpQuestions.filter(item => {
    return faqCategory === 'popular' ? item.category === 'popular' : item.category === faqCategory;
  });

  useEffect(() => {
    if (screen !== 'settings-notifications' || !account?.id) return undefined;
    const requestId = ++notificationRequest.current;
    setNotificationLoading(true); setNotificationError('');
    Promise.all([
      api.getMyNotificationPreferences(),
      loadMealReminderSettings(account.id),
    ]).then(([result, savedMealReminders]) => {
      if (notificationRequest.current !== requestId) return;
      setNotificationPreferences({ ...defaultNotificationPreferences, ...result?.preferences });
      setMealReminders(savedMealReminders);
    }).catch(error => {
      if (notificationRequest.current === requestId) setNotificationError(error?.message || 'Không tải được tùy chọn thông báo.');
    }).finally(() => { if (notificationRequest.current === requestId) setNotificationLoading(false); });
    return () => { notificationRequest.current += 1; };
  }, [screen, account?.id]);

  async function updateNotificationPreference(key, nextValue) {
    if (!account?.id || notificationLoading || notificationBusy) return;
    const next = Object.fromEntries(notificationPreferenceKeys.map(preferenceKey => [preferenceKey, preferenceKey === key ? nextValue : notificationPreferences[preferenceKey]]));
    setNotificationBusy(key); setNotificationError('');
    try {
      const saved = await api.saveMyNotificationPreferences(next);
      const nextPrefs = { ...defaultNotificationPreferences, ...saved?.preferences };
      setNotificationPreferences(nextPrefs);
      onNotificationPreferencesChange?.(nextPrefs);
      if (key === 'pushEnabled' && nextValue) {
        try { await registerPushDevice({ api, userId: account.id }); }
        catch (error) {
          const disabled = { ...next, pushEnabled: false };
          const rollback = await api.saveMyNotificationPreferences(disabled);
          const rolledBackPrefs = { ...defaultNotificationPreferences, ...rollback?.preferences };
          setNotificationPreferences(rolledBackPrefs);
          onNotificationPreferencesChange?.(rolledBackPrefs);
          throw error;
        }
      }
    } catch (error) { setNotificationError(error?.message || 'Không lưu được tùy chọn thông báo.'); }
    finally { setNotificationBusy(''); }
  }

  async function persistMealReminders(nextSettings, changedMealType = null) {
    if (!account?.id || notificationLoading || notificationBusy) return;
    setNotificationBusy('mealReminders'); setNotificationError('');
    try {
      const saved = await saveMealReminderSettings(account.id, nextSettings);
      if (changedMealType) {
        await clearDeliveredMealKey(account.id, reminderDeliveryKey(formatLocalDateKey(new Date()), changedMealType));
      }
      setMealReminders(saved);
      onMealRemindersChange?.(saved);
    } catch (error) {
      setNotificationError(error?.message || 'Không lưu được lịch nhắc giờ ăn.');
    } finally {
      setNotificationBusy('');
    }
  }

  function openMealTimePicker(mealType) {
    if (!mealReminders.enabled || notificationLoading || notificationBusy) return;
    const current = mealReminders.meals?.[mealType]?.time || MEAL_REMINDER_META[mealType].defaultTime;
    const { hour, minute } = parseTimeParts(current);
    setHourInput(String(hour).padStart(2, '0'));
    setMinuteInput(String(minute).padStart(2, '0'));
    setEditingMeal(mealType);
  }

  function stepHour(delta) {
    const current = Number.parseInt(hourInput, 10);
    const next = ((Number.isFinite(current) ? current : 0) + delta + 24) % 24;
    setHourInput(String(next).padStart(2, '0'));
  }

  function stepMinute(delta) {
    const current = Number.parseInt(minuteInput, 10);
    const next = ((Number.isFinite(current) ? current : 0) + delta + 60) % 60;
    setMinuteInput(String(next).padStart(2, '0'));
  }

  async function saveMealTimePicker() {
    if (!editingMeal) return;
    const parsedHour = Number.parseInt(hourInput, 10);
    const parsedMinute = Number.parseInt(minuteInput, 10);
    const safeHour = Number.isFinite(parsedHour) ? Math.min(23, Math.max(0, parsedHour)) : 0;
    const safeMinute = Number.isFinite(parsedMinute) ? Math.min(59, Math.max(0, parsedMinute)) : 0;
    const formatted = formatTimeParts(safeHour, safeMinute);
    const mealType = editingMeal;
    setEditingMeal(null);
    await persistMealReminders({
      ...mealReminders,
      meals: {
        ...mealReminders.meals,
        [mealType]: {
          ...mealReminders.meals[mealType],
          time: formatted,
        },
      },
    }, mealType);
  }
  async function validatePassword() {
    if (!currentPassword) { setFeedback('Vui lòng nhập mật khẩu hiện tại.'); return; }
    if (newPassword.length < 8) { setFeedback('Mật khẩu cần có ít nhất 8 ký tự.'); return; }
    if (newPassword !== confirmPassword) { setFeedback('Mật khẩu xác nhận chưa khớp.'); return; }
    try {
      if (typeof onUpdatePassword !== 'function') throw new Error('Dịch vụ đổi mật khẩu chưa được cấu hình.');
      await onUpdatePassword({ currentPassword, password: newPassword, confirmPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setFeedback('Đã cập nhật mật khẩu.');
    } catch (error) { setFeedback(error?.message || 'Không thể đổi mật khẩu lúc này.'); }
  }
  async function requestPhoneCode() {
    setFeedback('');
    try { await onRequestPhoneLink?.(phoneInput); setAwaitingPhoneCode(true); setFeedback('Nếu yêu cầu được chấp nhận, hãy nhập mã SMS gửi tới số điện thoại.'); }
    catch (error) { setFeedback(error?.message || 'Không thể gửi mã lúc này.'); }
  }
  async function confirmPhoneCode() {
    setFeedback('');
    try { await onVerifyPhoneLink?.({ phone: phoneInput, token: phoneCode }); setAwaitingPhoneCode(false); setPhoneCode(''); setFeedback('Số điện thoại đã được xác minh.'); }
    catch (error) { setFeedback(error?.message || 'Mã không hợp lệ hoặc đã hết hạn.'); }
  }
  function confirmDeleteAccount() {
    Alert.alert('Xóa tài khoản vĩnh viễn?', 'Máy chủ sẽ xóa hồ sơ và dữ liệu liên kết. Nếu một bước xóa chưa hoàn tất, tài khoản vẫn được giữ lại để bạn thử lại.', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Xóa tài khoản', style: 'destructive', onPress: async () => {
        try {
          if (typeof onDeleteAccount !== 'function') throw new Error('Dịch vụ xóa tài khoản chưa được cấu hình.');
          await onDeleteAccount();
        } catch (error) { setFeedback(error?.message || 'Không thể xóa tài khoản lúc này.'); }
      } },
    ]);
  }

  return <View style={styles.screen}>
    {screen === 'settings-help' ? <View style={styles.helpHero}>
      <ScreenHeader title="Trung Tâm Hỗ Trợ" onBack={onBack} tone="inverse" />
    </View> : <ScreenHeader title={title} onBack={onBack} style={styles.header} />}
    <ScrollView testID="settings-scroll" style={styles.screen} contentContainerStyle={screen === 'settings-help' ? styles.helpContent : styles.content} keyboardShouldPersistTaps="handled">
    {screen === 'settings' && <>
      <Text style={styles.sectionHeading}>Tùy chọn tài khoản</Text>
      {settingsRows.map(([icon, label, route, hint]) => <TouchableOpacity accessibilityRole="button" key={route} style={styles.menuRow} onPress={() => onNavigate?.(route)}><View style={styles.menuIconWrap}><AppIcon name={icon} size={19} /></View><View style={styles.menuCopy}><Text style={styles.menuTitle}>{label}</Text><Text style={styles.menuHint}>{hint}</Text></View><AppIcon name="chevron-right" size={19} /></TouchableOpacity>)}
    </>}
    {screen === 'settings-display' && <>
      <Text style={styles.sectionHeading}>Trợ năng</Text>
      <SettingToggle label="Chế độ người cao tuổi" hint="Tăng cỡ chữ trong toàn bộ ứng dụng để nội dung dễ đọc hơn." value={elderlyMode} disabled={elderlyModeLoading || elderlyModeBusy} onPress={() => onToggleElderlyMode?.(!elderlyMode)} />
      <View style={styles.previewCard}><Text style={styles.previewLabel}>Xem trước</Text><Text style={styles.previewText}>Chữ lớn giúp nội dung trong ứng dụng dễ đọc hơn.</Text></View>
      {!!elderlyModeLoading && <Text style={styles.copy}>Đang tải tùy chọn giao diện đã lưu…</Text>}
      {!!elderlyModeError && <Text accessibilityRole="alert" style={styles.feedback}>{elderlyModeError}</Text>}
    </>}
    {screen === 'settings-notifications' && <>
      {!account?.id ? <View style={styles.notice}><Text>Hãy đăng nhập để quản lý tùy chọn thông báo theo tài khoản.</Text></View> : <>
        {notificationLoading && <Text accessibilityRole="text" style={styles.copy}>Đang tải tùy chọn đã lưu…</Text>}
        {!!notificationError && <Text accessibilityRole="alert" style={styles.feedback}>{notificationError}</Text>}
        <Text style={styles.sectionHeading}>Thông báo trong ứng dụng</Text>
        <SettingToggle label="Thông báo trong ứng dụng" hint="Hiển thị các cập nhật từ tài khoản và trợ lý dinh dưỡng" value={notificationPreferences.inAppNotifications} disabled={notificationLoading || !!notificationBusy} onPress={() => updateNotificationPreference('inAppNotifications', !notificationPreferences.inAppNotifications)} />
        <Text style={styles.sectionHeading}>Nhắc giờ ăn</Text>
        <SettingToggle
          label="Thông báo đến giờ ăn"
          hint="Nhắc trong ứng dụng đúng giờ các bữa ăn bạn đã cài đặt."
          value={mealReminders.enabled}
          disabled={notificationLoading || !!notificationBusy}
          onPress={() => persistMealReminders({ ...mealReminders, enabled: !mealReminders.enabled })}
        />
        <View style={styles.mealList}>
          {MEAL_REMINDER_TYPES.map(mealType => {
            const meta = MEAL_REMINDER_META[mealType];
            const config = mealReminders.meals?.[mealType] || { enabled: true, time: meta.defaultTime };
            const rowDisabled = !mealReminders.enabled || notificationLoading || !!notificationBusy;
            return <View key={mealType} style={[styles.mealReminderRow, !mealReminders.enabled && styles.mealReminderRowDimmed]}>
              <View style={styles.mealIconWrap}>
                <AppIcon name={meta.icon} size={18} color={colors.primaryDark} />
              </View>
              <View style={styles.mealCopy}>
                <Text style={styles.mealTitle}>{meta.label}</Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Chọn giờ ${meta.label}`}
                  accessibilityState={{ disabled: rowDisabled }}
                  disabled={rowDisabled}
                  style={styles.timePill}
                  onPress={() => openMealTimePicker(mealType)}
                >
                  <AppIcon name="clock" size={14} color={colors.primaryDark} />
                  <Text style={styles.timePillText}>{config.time}</Text>
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                accessibilityRole="switch"
                accessibilityLabel={`Nhắc ${meta.label}`}
                accessibilityState={{ checked: config.enabled, disabled: rowDisabled }}
                disabled={rowDisabled}
                style={[styles.track, config.enabled && styles.trackOn]}
                onPress={() => persistMealReminders({
                  ...mealReminders,
                  meals: {
                    ...mealReminders.meals,
                    [mealType]: { ...config, enabled: !config.enabled },
                  },
                }, mealType)}
              >
                <View style={[styles.thumb, config.enabled && styles.thumbOn]} />
              </TouchableOpacity>
            </View>;
          })}
        </View>
        <Text style={styles.sectionHeading}>Thông báo đẩy</Text>
        <SettingToggle label="Gửi tới thiết bị này" hint="Chỉ bật sau khi bạn đồng ý quyền thông báo của hệ điều hành. Nội dung đẩy luôn ở dạng chung." value={notificationPreferences.pushEnabled} disabled={notificationLoading || !!notificationBusy} onPress={() => updateNotificationPreference('pushEnabled', !notificationPreferences.pushEnabled)} />
        <Text style={styles.notice}>Thông báo đẩy cần ứng dụng iOS/Android đã cài, EAS Project ID, quyền hệ điều hành và dịch vụ push phía máy chủ. Khi dịch vụ chưa sẵn sàng, trạng thái lịch sử trong ứng dụng vẫn hoạt động.</Text>
      </>}
    </>}
    {screen === 'settings-password' && <>
      <Text style={styles.notice}>Mật khẩu được cập nhật qua dịch vụ tài khoản. Không chia sẻ mật khẩu hoặc mã xác minh.</Text>
      <Input label="Mật khẩu hiện tại" value={currentPassword} setValue={setCurrentPassword} placeholder="Nhập mật khẩu hiện tại" secureTextEntry />
      <Input label="Mật khẩu mới" value={newPassword} setValue={setNewPassword} placeholder="Tối thiểu 8 ký tự" secureTextEntry />
      <Input label="Xác nhận mật khẩu mới" value={confirmPassword} setValue={setConfirmPassword} placeholder="••••••••" secureTextEntry />
      <TouchableOpacity accessibilityRole="button" style={styles.forgotButton} onPress={onForgotPassword}><Text style={styles.forgotText}>Quên mật khẩu?</Text></TouchableOpacity>
      {!!feedback && <Text accessibilityRole="alert" style={styles.feedback}>{feedback}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} style={styles.primary} onPress={validatePassword}><Text style={styles.primaryText}>{busy ? 'Đang cập nhật…' : 'Đổi mật khẩu'}</Text></TouchableOpacity>
    </>}
    {screen === 'settings-phone' && <>
      <Text style={styles.notice}>Số điện thoại chỉ được dùng khôi phục sau khi mã SMS xác nhận được. Không thể dùng số chưa liên kết để vào tài khoản.</Text>
      <Text style={styles.copy}>Số đã xác minh: {phone || 'Chưa có'}</Text>
      <Input label="Số điện thoại (E.164)" value={phoneInput} setValue={setPhoneInput} placeholder="+84900123456" />
      {awaitingPhoneCode && <Input label="Mã xác nhận SMS" value={phoneCode} setValue={setPhoneCode} placeholder="Mã 6–8 chữ số" />}
      {!!feedback && <Text accessibilityRole="alert" style={styles.feedback}>{feedback}</Text>}
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} style={styles.primary} onPress={awaitingPhoneCode ? confirmPhoneCode : requestPhoneCode}><Text style={styles.primaryText}>{busy ? 'Đang xử lý…' : awaitingPhoneCode ? 'Xác minh số điện thoại' : phone ? 'Xác minh số mới' : 'Liên kết số điện thoại'}</Text></TouchableOpacity>
    </>}
    {screen === 'settings-delete' && <View style={styles.deleteCard}>
      <View style={styles.deleteIcon}><AppIcon name="triangle-alert" size={25} color={colors.danger} /></View>
      <Text accessibilityRole="header" style={styles.deleteHeading}>Xóa dữ liệu tài khoản</Text>
      <Text style={styles.copy}>Tài khoản: {account?.email || 'đang đăng nhập'}. Yêu cầu xóa sẽ dừng truy cập và xóa dữ liệu tài khoản qua API. Các phần xóa đang chờ được giữ để thử lại.</Text>
      {!!feedback && <Text accessibilityRole="alert" style={styles.feedback}>{feedback}</Text>}
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[styles.primary, styles.accountAction]} onPress={onExportAccount}><Text style={styles.primaryText}>Xuất dữ liệu của tôi</Text></TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={busy} style={[styles.primary, styles.accountAction, { backgroundColor: colors.danger }]} onPress={confirmDeleteAccount}><Text style={styles.primaryText}>Xóa tài khoản vĩnh viễn</Text></TouchableOpacity>
    </View>}
    {screen === 'settings-privacy' && <View style={styles.policy}>
      <Text style={styles.policyDate}>THÔNG TIN DỊCH VỤ · V1</Text>
      <Text style={styles.policyHeading}>Chính sách và quyền riêng tư</Text>
      <Text style={styles.policyCopy}>Ứng dụng chưa được phê duyệt để xử lý dữ liệu sức khỏe thật hoặc dùng như dịch vụ lâm sàng. Chỉ tiếp tục với dữ liệu tổng hợp cho đến khi đơn vị vận hành hoàn tất các điều kiện phát hành và thông báo quyền riêng tư chính thức.</Text>
      <Text style={styles.policyHeading}>Dữ liệu được dùng</Text>
      <Text style={styles.policyCopy}>Khi các dịch vụ được cấu hình, tài khoản, hồ sơ, đồng ý, kế hoạch, nhật ký, danh sách đi chợ, hội thoại trợ lý, thông báo, lựa chọn cá nhân hóa và hồ sơ xét nghiệm được xử lý qua API/Postgres theo tài khoản. Phiên đăng nhập và token thông báo của thiết bị được giữ trong vùng lưu trữ bảo mật của thiết bị.</Text>
      <Text style={styles.policyHeading}>Giới hạn dịch vụ</Text>
      <Text style={styles.policyCopy}>Dịch vụ trực tuyến cần Supabase và cấu hình tương ứng trên máy chủ. Chat AI chỉ gửi nội dung bạn nhập sau khi đồng ý riêng. OCR chạy trên thiết bị và không diễn giải kết quả. Thực phẩm/dinh dưỡng chỉ là dữ liệu có nguồn tham khảo, không phải dữ liệu chính thức của Viện Dinh dưỡng hay tư vấn chẩn đoán/điều trị.</Text>
      <Text style={styles.policyHeading}>Quyền của bạn</Text>
      <Text style={styles.policyCopy}>Bạn có thể xuất dữ liệu tài khoản hoặc yêu cầu xóa tài khoản trong Cài đặt. API chỉ xác nhận xóa khi các bước dọn dữ liệu đã hoàn tất. Rút đồng ý sẽ chặn các luồng yêu cầu quyền đó; việc xử lý bản sao lưu và thời hạn lưu do đơn vị vận hành công bố trước khi dịch vụ được phát hành.</Text>
      <Text style={styles.policyHeading}>Biên nhận đồng ý</Text>
      <View style={styles.receiptCard}>
        <Text style={styles.policyCopy}>{consentRecord?.version || 'Chưa có biên nhận hiện hành'}{consentRecord?.acceptedAt ? ` · Ghi nhận lúc ${new Date(consentRecord.acceptedAt).toLocaleString('vi-VN')}` : ''}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Xem lại nội dung và lựa chọn" style={styles.receiptAction} onPress={onReviewConsent}><View style={styles.receiptActionContent}><Text style={styles.receiptLink}>Xem lại nội dung và lựa chọn</Text><AppIcon name="chevron-right" size={16} /></View></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" style={styles.receiptWithdraw} onPress={onWithdrawConsent}><Text style={styles.receiptWithdrawText}>Thu hồi quyền xử lý dữ liệu</Text></TouchableOpacity>
        <Text style={styles.policyCopy}>Biên nhận này gắn với tài khoản và thời điểm máy chủ ghi nhận.</Text>
      </View>
    </View>}
    {screen === 'settings-help' && <>
      <View accessibilityRole="tablist" style={styles.helpTabs}>{[['faq', 'Hỏi đáp'], ['contact', 'Liên hệ']].map(([key, label]) => <TouchableOpacity key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} style={[styles.helpTab, tab === key && styles.helpTabActive]} onPress={() => setTab(key)}><Text style={[styles.helpTabText, tab === key && styles.helpTabTextActive]}>{label}</Text></TouchableOpacity>)}</View>
      {tab === 'faq' ? <>
        <View accessibilityRole="tablist" accessibilityLabel="Danh mục câu hỏi" style={styles.faqCategories}>{helpCategories.map(([key, label]) => <TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{ selected: faqCategory === key }} style={[styles.faqCategory, faqCategory === key && styles.faqCategoryActive]} onPress={() => setFaqCategory(key)}><Text style={[styles.faqCategoryText, faqCategory === key && styles.faqCategoryTextActive]}>{label}</Text></TouchableOpacity>)}</View>
        {visibleHelpQuestions.map(item => <TouchableOpacity key={item.question} accessibilityRole="button" accessibilityState={{ expanded: faq === item.question }} style={styles.faqRow} onPress={() => setFaq(faq === item.question ? -1 : item.question)}><View style={styles.faqTop}><Text style={styles.faqQuestion}>{item.question}</Text><AppIcon name={faq === item.question ? 'chevron-up' : 'chevron-down'} size={17} style={styles.faqArrow} /></View>{faq === item.question && <Text style={styles.copy}>{item.answer}</Text>}</TouchableOpacity>)}
        {!visibleHelpQuestions.length && <Text style={styles.helpEmpty}>Không tìm thấy câu hỏi phù hợp.</Text>}
      </> : <View style={styles.contactList}>
        {[
          ['Website', 'globe', 'Website hỗ trợ chưa được cấu hình.'],
          ['Facebook', 'message-circle', 'Trang Facebook hỗ trợ chưa được cấu hình.'],
        ].map(([label, icon, description]) => <View key={label}>
          <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: expandedContact === label }} style={styles.contactRow} onPress={() => setExpandedContact(expandedContact === label ? '' : label)}><View style={styles.contactIcon}><AppIcon name={icon} size={18} /></View><Text style={styles.contactLabel}>{label}</Text><AppIcon name={expandedContact === label ? 'chevron-up' : 'chevron-down'} size={17} style={styles.contactArrow} /></TouchableOpacity>
          {expandedContact === label && <Text style={styles.contactDescription}>{description}</Text>}
        </View>)}
      </View>}
    </>}
    {editingMeal && <Modal visible transparent animationType="fade" onRequestClose={() => setEditingMeal(null)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalCard}>
          <Text style={styles.modalTitle}>Chọn giờ {MEAL_REMINDER_META[editingMeal]?.label}</Text>
          <View style={styles.timeEditorRow}>
            <View style={styles.timeUnitCol}>
              <Text style={styles.timeUnitLabel}>Giờ</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tăng giờ" style={styles.stepButton} onPress={() => stepHour(1)}>
                <AppIcon name="chevron-up" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
              <TextInput
                accessibilityLabel="Giờ"
                value={hourInput}
                onChangeText={value => setHourInput(value.replace(/[^0-9]/g, '').slice(0, 2))}
                keyboardType="number-pad"
                maxLength={2}
                style={styles.timeInput}
              />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Giảm giờ" style={styles.stepButton} onPress={() => stepHour(-1)}>
                <AppIcon name="chevron-down" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
            </View>
            <Text style={styles.timeColon}>:</Text>
            <View style={styles.timeUnitCol}>
              <Text style={styles.timeUnitLabel}>Phút</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tăng phút" style={styles.stepButton} onPress={() => stepMinute(1)}>
                <AppIcon name="chevron-up" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
              <TextInput
                accessibilityLabel="Phút"
                value={minuteInput}
                onChangeText={value => setMinuteInput(value.replace(/[^0-9]/g, '').slice(0, 2))}
                keyboardType="number-pad"
                maxLength={2}
                style={styles.timeInput}
              />
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Giảm phút" style={styles.stepButton} onPress={() => stepMinute(-1)}>
                <AppIcon name="chevron-down" size={18} color={colors.primaryDark} />
              </TouchableOpacity>
            </View>
          </View>
          <View style={styles.modalActions}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Hủy chọn giờ" style={styles.modalCancel} onPress={() => setEditingMeal(null)}>
              <Text style={styles.modalCancelText}>Hủy</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Lưu giờ" style={styles.modalSave} onPress={saveMealTimePicker}>
              <Text style={styles.modalSaveText}>Lưu giờ</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>}
  </ScrollView>
  </View>;
}

function SettingToggle({ label, hint, value, onPress, disabled = false }) {
  return <TouchableOpacity accessibilityRole="switch" accessibilityLabel={label} accessibilityState={{ checked: value, disabled }} disabled={disabled} style={[styles.toggleRow, disabled && { opacity: 0.55 }]} onPress={onPress}><View style={styles.toggleCopy}><Text style={styles.menuTitle}>{label}</Text><Text style={styles.menuHint}>{hint}</Text></View><View style={[styles.track, value && styles.trackOn]}><View style={[styles.thumb, value && styles.thumbOn]} /></View></TouchableOpacity>;
}
function Input({ label, value, setValue, placeholder, secureTextEntry }) {
  return <View style={styles.field}><Text style={styles.label}>{label}</Text><TextInput accessibilityLabel={label} value={value} onChangeText={setValue} placeholder={placeholder} secureTextEntry={secureTextEntry} style={styles.input} autoCapitalize="none" /></View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface }, content: { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 112 }, helpContent: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 112 },
  header: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 6, backgroundColor: colors.surface },
  menuRow: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, marginTop: 8, borderRadius: 15, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, menuIconWrap: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.softBlue }, menuCopy: { flex: 1 }, menuTitle: { color: colors.text, fontSize: 16, fontWeight: '700' }, menuHint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 3 }, copy: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 }, sectionHeading: { color: colors.primaryDark, fontSize: 14, fontWeight: '900', marginTop: 8, marginBottom: 4 },
  toggleRow: { minHeight: 88, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface, paddingHorizontal: 14, marginTop: 8 }, toggleCopy: { flex: 1, paddingRight: 14 }, track: { width: 51, height: 30, borderRadius: 16, justifyContent: 'center', padding: 4, backgroundColor: '#D8DFEE' }, trackOn: { backgroundColor: colors.primary }, thumb: { width: 22, height: 22, borderRadius: 12, backgroundColor: 'white' }, thumbOn: { alignSelf: 'flex-end' }, previewCard: { borderWidth: 1, borderColor: colors.border, borderRadius: 15, padding: 16, marginTop: 18, backgroundColor: colors.surface }, previewLabel: { color: colors.muted, fontSize: 13, fontWeight: '800' }, previewText: { color: colors.text, fontSize: 16, lineHeight: 24, marginTop: 8 }, notice: { backgroundColor: '#FFF7E6', color: colors.warning, borderRadius: 11, padding: 14, marginTop: 17, fontSize: 14, lineHeight: 21 },
  field: { marginTop: 16 }, label: { color: colors.text, fontSize: 15, fontWeight: '800', marginBottom: 8 }, input: { minHeight: 56, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 13, paddingHorizontal: 15, color: colors.text, fontSize: 16 }, forgotButton: { minHeight: 48, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 4 }, forgotText: { color: colors.primary, textDecorationLine: 'underline', fontSize: 14, fontWeight: '700' }, feedback: { color: colors.warning, fontSize: 14, lineHeight: 20, marginTop: 12 }, primary: { minHeight: 56, backgroundColor: colors.primary, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginTop: 22 }, primaryText: { color: 'white', fontSize: 16, fontWeight: '800' },
  policy: { padding: 16, backgroundColor: colors.surface, borderRadius: 15, borderWidth: 1, borderColor: colors.border }, policyDate: { color: colors.muted, fontSize: 12, fontWeight: '800' }, policyHeading: { color: colors.primaryDark, fontSize: 17, fontWeight: '800', marginTop: 18 }, policyCopy: { color: colors.text, fontSize: 14, lineHeight: 21, marginTop: 8 }, receiptCard: { padding: 13, marginTop: 8, borderRadius: 12, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border }, receiptAction: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start' }, receiptActionContent: { flexDirection: 'row', alignItems: 'center', gap: 6 }, receiptLink: { color: colors.primary, fontSize: 13, fontWeight: '800' }, receiptWithdraw: { minHeight: 46, justifyContent: 'center', alignSelf: 'flex-start' }, receiptWithdrawText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  helpHero: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, backgroundColor: colors.primary },
  helpTabs: { flexDirection: 'row', gap: 8, marginTop: 14, marginBottom: 15 }, helpTab: { minHeight: 46, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: '#CCD8FF' }, helpTabActive: { backgroundColor: colors.primary }, helpTabText: { color: colors.primaryDark, fontSize: 15, fontWeight: '700' }, helpTabTextActive: { color: 'white' }, faqCategories: { flexDirection: 'row', gap: 8, marginBottom: 12 }, faqCategory: { minHeight: 32, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill, backgroundColor: '#CCD8FF' }, faqCategoryActive: { backgroundColor: colors.primary }, faqCategoryText: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' }, faqCategoryTextActive: { color: 'white' }, faqRow: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 7, borderRadius: 14, backgroundColor: '#EEF2FF' }, faqTop: { flexDirection: 'row', alignItems: 'center' }, faqQuestion: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '600', lineHeight: 18 }, faqArrow: { marginLeft: 8 }, helpEmpty: { color: colors.muted, fontSize: 14, lineHeight: 20, paddingVertical: 12 },
  contactList: { marginTop: 24 }, contactRow: { minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 12 }, contactIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: '#CCD8FF' }, contactLabel: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' }, contactArrow: { paddingHorizontal: 3 }, contactDescription: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingLeft: 52, paddingBottom: 12 }, contactCard: { padding: 16, backgroundColor: '#F5F7FC', borderRadius: 13 },
  deleteCard: { alignItems: 'center', padding: 20, marginTop: 8, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 18 }, deleteIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#FFF1F0', alignItems: 'center', justifyContent: 'center' }, deleteHeading: { color: colors.text, textAlign: 'center', fontSize: 20, fontWeight: '800', marginTop: 18 }, accountAction: { width: '80%', height: 60, alignSelf: 'center', paddingHorizontal: 12 },
  mealList: { marginTop: 8, gap: 8 },
  mealReminderRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface },
  mealReminderRowDimmed: { opacity: 0.55 },
  mealIconWrap: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  mealCopy: { flex: 1, gap: 6 },
  mealTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  timePill: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.softBlue },
  timePillText: { color: colors.primaryDark, fontSize: 13, fontWeight: '800' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(18, 28, 45, 0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 340, backgroundColor: colors.surface, borderRadius: 20, padding: 20, borderWidth: 1, borderColor: colors.border },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '800', textAlign: 'center', marginBottom: 16 },
  timeEditorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, marginBottom: 20 },
  timeUnitCol: { alignItems: 'center', gap: 6 },
  timeUnitLabel: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  stepButton: { width: 52, height: 38, borderRadius: 12, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  timeInput: { width: 64, height: 52, borderWidth: 1, borderColor: colors.border, borderRadius: 12, textAlign: 'center', fontSize: 22, fontWeight: '800', color: colors.text, backgroundColor: colors.canvas },
  timeColon: { fontSize: 26, fontWeight: '900', color: colors.text, marginTop: 18 },
  modalActions: { flexDirection: 'row', gap: 10 },
  modalCancel: { flex: 1, minHeight: 46, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  modalCancelText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  modalSave: { flex: 1, minHeight: 46, borderRadius: radius.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  modalSaveText: { color: 'white', fontSize: 14, fontWeight: '800' },
});
