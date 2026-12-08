import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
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

export default function ChatScreen({ onNavigate, onBack }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [aiConsent, setAiConsent] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingConsent, setSavingConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [menuVisible, setMenuVisible] = useState(false);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [error, setError] = useState('');
  const [consentError, setConsentError] = useState('');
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

  async function chooseAiConsent(accepted) {
    setSavingConsent(true);
    setConsentError('');
    try {
      const result = await api.saveMyAssistantConsent({ version: AI_CONSENT_VERSION, accepted });
      const enabled = result?.accepted === true;
      setAiConsent(enabled);
      if (!enabled && retryRequest.current) {
        const staleOptimisticId = `pending-${retryRequest.current.id}`;
        retryRequest.current = null;
        setError('');
        setMessages(current => current.filter(item => item.id !== staleOptimisticId));
      }
    } catch (saveError) {
      setConsentError(saveError?.message || 'Không lưu được lựa chọn trợ lý AI.');
    } finally {
      setSavingConsent(false);
    }
  }

  async function send(value = draft, pendingRequest = null) {
    const text = value.trim();
    if (!text || sending || loading) return;
    if (!aiConsent) return;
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
    <View style={styles.consentCard}>
      <View style={styles.consentHeader}>
        <View style={styles.consentAccent} />
        <Text style={styles.consentTitle}>Chia sẻ tin nhắn với trợ lý AI</Text>
      </View>
      <Text style={styles.consentCopy}>Khi bật, nội dung bạn gửi và tối đa 12 lượt chat gần nhất sẽ được gửi tới dịch vụ AI được cấu hình trên máy chủ (như Google Gemini hoặc OpenAI) để tạo câu trả lời. Không gửi hồ sơ, nhật ký hay hồ sơ y tế. Trợ lý không chẩn đoán hoặc điều trị.</Text>
      {aiConsent
        ? <TouchableOpacity accessibilityRole="button" style={styles.consentToggle} onPress={() => chooseAiConsent(false)} disabled={savingConsent}><Text style={styles.consentAction}>{savingConsent ? 'Đang lưu…' : 'Tắt chia sẻ với trợ lý AI'}</Text></TouchableOpacity>
        : <TouchableOpacity accessibilityRole="button" style={styles.consentButton} onPress={() => chooseAiConsent(true)} disabled={savingConsent}><Text style={styles.consentButtonText}>{savingConsent ? 'Đang lưu…' : 'Đồng ý và bật trợ lý AI'}</Text></TouchableOpacity>}
      {!!consentError && <Text accessibilityRole="alert" style={styles.errorText}>{consentError}</Text>}
    </View>
    <ScrollView ref={scroll} style={styles.messages} contentContainerStyle={styles.messageContent} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.empty}>Đang tải hội thoại…</Text></View> : null}
      {!loading && messages.length === 0 && !error ? <Text style={styles.empty}>Lịch sử hội thoại của bạn sẽ hiển thị tại đây.</Text> : null}
      {messages.map(item => <View key={item.id} style={[styles.bubble, item.from === 'user' ? styles.userBubble : styles.assistantBubble]}><Text style={[styles.messageText, item.from === 'user' && styles.userText]}>{item.text}</Text></View>)}
      {!!error && <View style={styles.errorCard}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text><TouchableOpacity accessibilityRole="button" onPress={() => retryRequest.current ? send(retryRequest.current.text, retryRequest.current) : setVersion(value => value + 1)}><Text style={styles.consentAction}>{retryRequest.current ? 'Thử gửi lại' : 'Tải lại'}</Text></TouchableOpacity></View>}
      {sending && <Text style={styles.pending}>Đang chờ trợ lý trả lời…</Text>}
    </ScrollView>
    <View style={styles.composer}><TextInput accessibilityLabel="Tin nhắn" value={draft} onChangeText={setDraft} onSubmitEditing={() => send()} returnKeyType="send" placeholder="Nhập tin nhắn…" style={styles.input} maxLength={2000} editable={!loading && !sending && !clearing && aiConsent} /><TouchableOpacity accessibilityRole="button" accessibilityLabel="Gửi tin nhắn" style={[styles.send, (loading || sending || clearing || !aiConsent) && styles.sendDisabled]} onPress={() => send()} disabled={loading || sending || clearing || !aiConsent}><AppIcon name="send" size={19} color="white" /></TouchableOpacity></View>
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
  consentCard: { marginHorizontal: spacing.lg, marginTop: spacing.sm, padding: 14, borderRadius: radius.md, backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border },
  consentHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  consentAccent: { width: 4, height: 16, borderRadius: 4, backgroundColor: colors.primary },
  consentTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  consentCopy: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 6 },
  consentToggle: { alignSelf: 'flex-start', paddingVertical: 4 },
  consentAction: { color: colors.primaryDark, fontSize: 12, fontWeight: '800', marginTop: 6 },
  consentButton: { minHeight: 40, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 14, marginTop: 8, borderRadius: radius.pill, backgroundColor: colors.primary },
  consentButtonText: { color: colors.surface, fontSize: 12, fontWeight: '800' },
  messages: { flex: 1 },
  messageContent: { paddingHorizontal: spacing.lg, paddingTop: 14, paddingBottom: 14 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center' },
  empty: { color: colors.muted, fontSize: 13, textAlign: 'center', alignSelf: 'center', marginVertical: 16 },
  bubble: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 12, borderRadius: 18, marginBottom: 12 },
  assistantBubble: { alignSelf: 'flex-start', backgroundColor: colors.canvas, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 6 },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.softBlue, borderWidth: 1, borderColor: colors.selectionBorder, borderBottomRightRadius: 6 },
  messageText: { color: colors.text, fontSize: 22, lineHeight: 30 },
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
