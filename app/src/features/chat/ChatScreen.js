import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import Text from '../../shared/components/ScalableText';
import AppIcon from '../../shared/components/AppIcon';
import ScreenHeader from '../../shared/components/ScreenHeader';
import TextInput from '../../shared/components/ScalableTextInput';
import { api } from '../../services/api';
import { colors, radius, spacing } from '../../theme/tokens';
import { normalizeAssistantReplyText } from '../../../../shared/domain/assistant-text.cjs';

const AI_CONSENT_VERSION = 'ai-assistant-processing-v1';

function newClientMessageId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16);
    return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
  });
}

function assistantItems(thread) {
  return (thread?.turns || []).flatMap(turn => {
    const cleanedReply = typeof turn.assistantMessage === 'string'
      ? normalizeAssistantReplyText(turn.assistantMessage)
      : '';
    return [
      { id: `${turn.id}-user`, from: 'user', text: turn.userMessage },
      ...(cleanedReply ? [{ id: `${turn.id}-assistant`, from: 'assistant', text: cleanedReply }] : []),
    ];
  });
}

function resolveDisplayName(profile, account) {
  const candidates = [profile?.name, account?.username, account?.user_metadata?.name];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return 'bạn';
}

function ViciAssistantLogo() {
  return (
    <View testID="chat-empty-ai-icon" style={styles.emptyIconWrap}>
      <Svg width={68} height={68} viewBox="0 0 68 68" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Defs>
          <LinearGradient id="viciEmblemGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#699CF7" />
            <Stop offset="100%" stopColor="#3B6FE0" />
          </LinearGradient>
        </Defs>
        <Circle cx="34" cy="34" r="32" fill="#EEF4FF" />
        {/* Mint leaf accent on top */}
        <Path d="M34 15.5c2.2-4.2 6.8-5.5 10.2-3.4-1.5 3.6-5.2 5.4-10.2 3.4Z" fill="#7DD8C8" stroke="#2C4364" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
        {/* Friendly rounded assistant speech-head */}
        <Path d="M18 27.5A9.5 9.5 0 0 1 27.5 18h13A9.5 9.5 0 0 1 50 27.5v11A9.5 9.5 0 0 1 40.5 48H28l-6.8 5.2v-5.6A9.5 9.5 0 0 1 18 38.5v-11Z" fill="url(#viciEmblemGrad)" stroke="#2C4364" strokeWidth="1.6" strokeLinejoin="round" />
        {/* Inner visor */}
        <Rect x="23" y="25.5" width="22" height="14" rx="7" fill="#1E355E" />
        {/* Friendly eyes & smile */}
        <Circle cx="29.5" cy="31.5" r="2.2" fill="#7CCBF7" />
        <Circle cx="38.5" cy="31.5" r="2.2" fill="#7CCBF7" />
        <Path d="M31 35.5c1.6 1.5 4.4 1.5 6 0" fill="none" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

export default function ChatScreen({ account, profile, onNavigate, onBack }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const scroll = useRef(null);
  const menuButtonRef = useRef(null);
  const retryRequest = useRef(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await api.getMyAssistantThread();
      setAiConsent(result?.aiConsent === true);
      setMessages(assistantItems(result));
    } catch (loadError) {
      setError(loadError?.message || 'Không tải được lịch sử hội thoại.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadMessages(); }, [loadMessages, version]);

  async function send(value = draft, pendingRequest = null) {
    const text = value.trim();
    if (!text || sending || loading || clearing) return;
    const abandonedOptimisticId = !pendingRequest && retryRequest.current
      ? `pending-${retryRequest.current.id}`
      : null;
    const request = pendingRequest || { id: newClientMessageId(), text };
    retryRequest.current = request;
    const optimisticId = `pending-${request.id}`;
    setMessages(current => {
      const base = abandonedOptimisticId
        ? current.filter(item => item.id !== abandonedOptimisticId)
        : current;
      return base.some(item => item.id === optimisticId)
        ? base
        : [...base, { id: optimisticId, from: 'user', text: request.text }];
    });
    setDraft('');
    setSending(true);
    setError('');
    try {
      if (!aiConsent) {
        const consentResult = await api.saveMyAssistantConsent({ version: AI_CONSENT_VERSION, accepted: true });
        if (consentResult?.accepted !== true) {
          throw new Error('Không bật được quyền chia sẻ tin nhắn với trợ lý AI.');
        }
        setAiConsent(true);
      }
      const result = await api.sendMyAssistantTurn({ clientMessageId: request.id, message: request.text });
      const turn = result?.turn;
      if (!turn || typeof turn.id !== 'string' || typeof turn.userMessage !== 'string') {
        throw new Error('Máy chủ chưa lưu được tin nhắn. Hãy thử gửi lại.');
      }
      const cleanedReply = typeof turn.assistantMessage === 'string'
        ? normalizeAssistantReplyText(turn.assistantMessage)
        : '';
      const hasReply = turn.status === 'completed' && Boolean(cleanedReply);
      const nextItems = [
        { id: `${turn.id}-user`, from: 'user', text: turn.userMessage },
        ...(hasReply ? [{ id: `${turn.id}-assistant`, from: 'assistant', text: cleanedReply }] : []),
      ];
      setMessages(current => {
        const withoutPending = current.filter(item => item.id !== optimisticId);
        const seen = new Set(withoutPending.map(item => item.id));
        return [...withoutPending, ...nextItems.filter(item => !seen.has(item.id))];
      });
      if (!hasReply) {
        throw new Error('Trợ lý AI đang xử lý yêu cầu trước đó. Hãy thử gửi lại sau ít giây.');
      }
      retryRequest.current = null;
    } catch (sendError) {
      setError(sendError?.message || 'Không gửi được tin nhắn. Bạn có thể thử lại.');
    } finally {
      setSending(false);
    }
  }

  function openMenu() {
    setMenuAnchor({ top: 68, right: spacing.lg });
    setMenuVisible(true);
    const measureInWindow = menuButtonRef.current?.measureInWindow;
    if (typeof measureInWindow === 'function') {
      measureInWindow.call(menuButtonRef.current, (_x, y, _width, height) => {
        if (Number.isFinite(y) && Number.isFinite(height)) {
          setMenuAnchor({ top: y + height + 6, right: spacing.lg });
        }
      });
    }
  }

  async function clearHistory() {
    setMenuVisible(false);
    if (clearing || loading || sending) return;
    setClearing(true);
    setError('');
    try {
      await api.clearMyAssistantHistory();
      retryRequest.current = null;
      setMessages([]);
    } catch (clearError) {
      setError(clearError?.message || 'Không xóa được lịch sử trò chuyện. Hãy thử lại.');
    } finally {
      setClearing(false);
    }
  }

  return <View style={styles.screen}>
    <ScreenHeader
      title="Trợ lý ảo ViCi"
      onBack={() => (onBack ? onBack() : onNavigate?.('home'))}
      style={styles.header}
      right={
        <TouchableOpacity
          ref={menuButtonRef}
          accessibilityRole="button"
          accessibilityLabel="Tùy chọn hội thoại"
          style={styles.menuButton}
          onPress={openMenu}
          disabled={clearing}
        >
          <AppIcon name="ellipsis-vertical" size={20} color={colors.primaryDark} />
        </TouchableOpacity>
      }
    />
    <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
      <View style={styles.menuOverlay}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Đóng tùy chọn hội thoại"
          style={styles.menuBackdrop}
          onPress={() => setMenuVisible(false)}
        />
        <View style={[styles.menuCard, menuAnchor || { top: 68, right: spacing.lg }]}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Xóa lịch sử trò chuyện"
            style={styles.menuAction}
            onPress={clearHistory}
            disabled={clearing || loading || sending}
          >
            <AppIcon name="trash-2" size={16} color={colors.danger} />
            <Text style={styles.menuActionText}>Xóa lịch sử trò chuyện</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
    <ScrollView
      ref={scroll}
      style={styles.messages}
      contentContainerStyle={[
        styles.messageContent,
        !loading && messages.length === 0 && !error && styles.messageContentEmpty,
      ]}
      onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
    >
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.empty}>Đang tải hội thoại…</Text></View> : null}
      {!loading && messages.length === 0 && !error ? (
        <View testID="chat-empty-welcome" style={styles.emptyWelcome}>
          <ViciAssistantLogo />
          <Text style={styles.emptyGreeting}>Chào {resolveDisplayName(profile, account)},</Text>
          <Text style={styles.emptySubtitle}>
            Tôi là trợ lý ảo Vici, hỗ trợ bạn tra cứu dinh dưỡng, gợi ý bữa ăn và theo dõi thói quen ăn uống hằng ngày. Tôi có thể giúp gì cho bạn?
          </Text>
        </View>
      ) : null}
      {messages.map(item => <View key={item.id} style={[styles.bubble, item.from === 'user' ? styles.userBubble : styles.assistantBubble]}><Text style={[styles.messageText, item.from === 'user' && styles.userText]}>{item.text}</Text></View>)}
      {!!error && <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => retryRequest.current ? send(retryRequest.current.text, retryRequest.current) : setVersion(value => value + 1)}><Text style={styles.retryAction}>{retryRequest.current ? 'Thử gửi lại' : 'Tải lại'}</Text></TouchableOpacity></View>}
      {sending && <Text style={styles.pending}>Đang chờ trợ lý trả lời…</Text>}
    </ScrollView>
    <View style={styles.composer}><TextInput accessibilityLabel="Tin nhắn" value={draft} onChangeText={setDraft} onSubmitEditing={() => send()} returnKeyType="send" placeholder="Nhập tin nhắn…" style={styles.input} maxLength={2000} editable={!loading && !sending && !clearing} /><TouchableOpacity accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" style={[styles.send, (loading || sending || clearing) && styles.sendDisabled]} onPress={() => send()} disabled={loading || sending || clearing}><AppIcon name="send" size={19} color="white" /></TouchableOpacity></View>
    <Text style={styles.disclaimer}>Thông tin chỉ để tham khảo; không thay thế tư vấn của nhân viên y tế.</Text>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  menuButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.softBlue, alignItems: 'center', justifyContent: 'center' },
  menuOverlay: { flex: 1 },
  menuBackdrop: { ...StyleSheet.absoluteFillObject },
  menuCard: { position: 'absolute', backgroundColor: colors.surface, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, paddingVertical: 4, paddingHorizontal: 6, shadowColor: '#1D2940', shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 8 },
  menuAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 8 },
  menuActionText: { color: colors.danger, fontSize: 13, fontWeight: '700' },
  retryAction: { color: colors.primaryDark, fontSize: 12, fontWeight: '800', marginTop: 6 },
  messages: { flex: 1 },
  messageContent: { paddingHorizontal: spacing.lg, paddingTop: 14, paddingBottom: 14 },
  messageContentEmpty: { flexGrow: 1, justifyContent: 'center', alignItems: 'center' },
  emptyWelcome: { alignItems: 'center', paddingHorizontal: spacing.md, maxWidth: 320 },
  emptyIconWrap: { marginBottom: 16 },
  emptyGreeting: { color: colors.text, fontSize: 20, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  emptySubtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center' },
  empty: { color: colors.muted, fontSize: 13, textAlign: 'center', alignSelf: 'center', marginVertical: 16 },
  bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, marginBottom: 12 },
  assistantBubble: { alignSelf: 'flex-start', backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 6 },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.softBlue, borderWidth: 1, borderColor: colors.selectionBorder, borderBottomRightRadius: 6 },
  messageText: { color: colors.text, fontSize: 13, lineHeight: 19 },
  userText: { color: colors.text },
  errorCard: { borderRadius: radius.sm, backgroundColor: colors.dangerSoft, borderWidth: 1, borderColor: '#F2C7C4', padding: 12, marginBottom: 10 },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 17 },
  pending: { color: colors.muted, fontSize: 12, marginBottom: 8 },
  composer: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: spacing.lg, paddingVertical: 10, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  input: { flex: 1, minHeight: 48, paddingHorizontal: 15, borderRadius: radius.pill, backgroundColor: colors.inputBg, borderWidth: 1, borderColor: colors.border, color: colors.text, fontSize: 14 },
  send: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.primary },
  sendDisabled: { opacity: 0.45 },
  disclaimer: { color: colors.muted, backgroundColor: colors.surface, fontSize: 11, lineHeight: 15, textAlign: 'center', paddingHorizontal: spacing.lg, paddingBottom: 8 },
});
