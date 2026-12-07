import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../../shared/components/ScalableText';
import ScreenHeader from '../../shared/components/ScreenHeader';
import { api } from '../../services/api';
import { colors, radius } from '../../theme/tokens';
import { formatAssistantPreviewText } from '../../../../shared/domain/assistant-text.cjs';

function formatConversationTime(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

function assistantConversation(thread) {
  const turns = Array.isArray(thread?.turns) ? thread.turns : [];
  const latest = turns[turns.length - 1];
  const cleanedReply = typeof latest?.assistantMessage === 'string'
    ? formatAssistantPreviewText(latest.assistantMessage)
    : '';
  const hasReply = Boolean(cleanedReply);
  const message = hasReply ? cleanedReply : latest?.userMessage?.trim();
  return {
    id: 'assistant',
    kind: 'assistant',
    name: 'Trợ lý ảo ViCi',
    subtitle: 'Trợ lý dinh dưỡng',
    avatar: 'V',
    preview: message ? `${hasReply ? 'ViCi' : 'Bạn'}: ${message}` : 'ViCi: Bắt đầu trò chuyện với ViCi.',
    timestamp: latest?.createdAt,
  };
}

export default function ChatInboxScreen({ onOpenAssistant }) {
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loadVersion, setLoadVersion] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadInbox() {
      setLoading(true);
      setError(false);
      setConversations([]);

      try {
        const thread = await api.getMyAssistantThread();
        if (!active) return;
        setConversations([assistantConversation(thread)]);
      } catch {
        if (!active) return;
        setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }

    loadInbox();
    return () => { active = false; };
  }, [loadVersion]);

  return <View style={styles.screen}>
    <ScreenHeader title="Tin nhắn" style={styles.header} />
    {loading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.helper}>Đang tải tin nhắn…</Text></View>}
    {!!error && <View style={styles.errorCard}>
      <Text accessibilityRole="alert" style={styles.errorText}>Không tải được hội thoại.</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Tải lại" onPress={() => setLoadVersion(value => value + 1)}>
        <Text style={styles.retry}>Tải lại</Text>
      </TouchableOpacity>
    </View>}
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list}>
      {conversations.map(conversation => <TouchableOpacity
        key={conversation.id}
        accessibilityRole="button"
        accessibilityLabel={`${conversation.name}. ${conversation.preview}`}
        style={styles.row}
        onPress={() => onOpenAssistant?.()}
      >
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{conversation.avatar}</Text>
        </View>
        <View style={styles.rowCopy}>
          <View style={styles.nameLine}>
            <Text numberOfLines={1} style={styles.name}>{conversation.name}</Text>
            {!!conversation.timestamp && <Text style={styles.time}>{formatConversationTime(conversation.timestamp)}</Text>}
          </View>
          <Text numberOfLines={1} style={styles.preview}>{conversation.preview}</Text>
          <Text numberOfLines={1} style={styles.rowSubtitle}>{conversation.subtitle}</Text>
        </View>
      </TouchableOpacity>)}
      {!loading && <View style={styles.bottomSpace} />}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surface },
  header: { paddingHorizontal: 16, paddingVertical: 4, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingVertical: 18 },
  helper: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  errorCard: { marginHorizontal: 15, marginTop: 12, padding: 12, borderRadius: radius.md, backgroundColor: '#FFF0F0', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  errorText: { flex: 1, color: colors.danger, fontSize: 12, lineHeight: 17 },
  retry: { color: colors.primaryDark, fontSize: 12, fontWeight: '900', padding: 8 },
  scroll: { flex: 1 },
  list: { paddingHorizontal: 15, paddingTop: 5 },
  row: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  avatar: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: '#D9E5FF' },
  avatarText: { color: colors.primaryDark, fontSize: 19, fontWeight: '900' },
  rowCopy: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '900' },
  time: { color: colors.muted, fontSize: 10 },
  preview: { color: colors.muted, fontSize: 12, marginTop: 5 },
  rowSubtitle: { color: colors.primaryDark, fontSize: 10, marginTop: 4 },
  bottomSpace: { height: 88 },
});
