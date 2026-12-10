import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ChatScreen from './ChatScreen';
import { api } from '../../services/api';

jest.mock('../../services/api', () => ({ api: {
  getMyAssistantThread: jest.fn(), saveMyAssistantConsent: jest.fn(), sendMyAssistantTurn: jest.fn(), clearMyAssistantHistory: jest.fn(),
} }));

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyAssistantThread.mockResolvedValue({ threadId: 'thread-1', aiConsent: true, turns: [] });
  api.saveMyAssistantConsent.mockResolvedValue({ accepted: true });
  api.sendMyAssistantTurn.mockResolvedValue({ turn: { id: 'turn-1', userMessage: 'Cách dùng nhật ký?', assistantMessage: 'Mở mục Nhật ký.', status: 'completed' } });
  api.clearMyAssistantHistory.mockResolvedValue({ deletedCount: 1 });
});

test('loads persisted assistant history and sends a consented turn to the account API', async () => {
  api.getMyAssistantThread.mockResolvedValue({ threadId: 'thread-1', aiConsent: true, turns: [{ id: 'turn-old', userMessage: 'Chào', assistantMessage: 'Xin chào.' }] });
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getByText('Xin chào.')).toBeTruthy());
  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Cách dùng nhật ký?');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(screen.getByText('Mở mục Nhật ký.')).toBeTruthy());
  expect(api.sendMyAssistantTurn).toHaveBeenCalledWith(expect.objectContaining({ message: 'Cách dùng nhật ký?' }));
  expect(screen.queryByText(/phản hồi tự động|bản demo/i)).toBeNull();
});

test('shows the user message immediately while the assistant reply is pending', async () => {
  let resolveReply;
  api.sendMyAssistantTurn.mockReturnValueOnce(new Promise(resolve => { resolveReply = resolve; }));
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy());
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Câu hỏi mới');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));

  expect(screen.getByText('Câu hỏi mới')).toBeTruthy();
  expect(screen.getByText('Đang chờ trợ lý trả lời…')).toBeTruthy();
  expect(screen.getByLabelText('Tin nhắn').props.value).toBe('');

  resolveReply({ turn: { id: 'turn-new', userMessage: 'Câu hỏi mới', assistantMessage: 'Câu trả lời.', status: 'completed' } });
  await waitFor(() => expect(screen.getByText('Câu trả lời.')).toBeTruthy());
  expect(screen.getAllByText('Câu hỏi mới')).toHaveLength(1);
});

test('automatically records required AI processing consent on first send without showing the consent toggle card', async () => {
  api.getMyAssistantThread.mockResolvedValue({ threadId: 'thread-1', aiConsent: false, turns: [] });
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy());
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
  expect(screen.queryByText('Chia sẻ tin nhắn với trợ lý AI')).toBeNull();
  expect(screen.queryByText('Đồng ý và bật trợ lý AI')).toBeNull();
  expect(screen.getByLabelText('Tin nhắn').props.editable).toBe(true);

  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Cách dùng nhật ký?');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(api.saveMyAssistantConsent).toHaveBeenCalledWith({ version: 'ai-assistant-processing-v1', accepted: true }));
  await waitFor(() => expect(api.sendMyAssistantTurn).toHaveBeenCalledWith(expect.objectContaining({ message: 'Cách dùng nhật ký?' })));
});

test('retries an assistant request with the same idempotency identifier and does not invent a reply', async () => {
  api.sendMyAssistantTurn.mockRejectedValueOnce(new Error('Kết nối bị gián đoạn.'))
    .mockResolvedValueOnce({ turn: { id: 'turn-2', userMessage: 'Xin chào', assistantMessage: 'Chào bạn.', status: 'completed' } });
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy());
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Xin chào');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(screen.getByText('Thử gửi lại')).toBeTruthy());
  const firstId = api.sendMyAssistantTurn.mock.calls[0][0].clientMessageId;
  fireEvent.press(screen.getByText('Thử gửi lại'));
  await waitFor(() => expect(screen.getByText('Chào bạn.')).toBeTruthy());
  expect(api.sendMyAssistantTurn.mock.calls[1][0].clientMessageId).toBe(firstId);
});

test('uses the caller-provided back target when returning from ViCi assistant chat', async () => {
  const onBack = jest.fn();
  const onNavigate = jest.fn();
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} onBack={onBack} onNavigate={onNavigate} />);
  await waitFor(() => expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy());
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
  fireEvent.press(screen.getByLabelText('Quay lại'));
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(onNavigate).not.toHaveBeenCalled();
});

test('deduplicates user bubble on replayed turn and keeps retry active while a turn is still pending', async () => {
  api.getMyAssistantThread.mockResolvedValue({
    threadId: 'thread-1',
    aiConsent: true,
    turns: [{ id: 'turn-pending', userMessage: 'Câu hỏi đang chờ', assistantMessage: null, status: 'failed' }],
  });
  api.sendMyAssistantTurn
    .mockResolvedValueOnce({ turn: { id: 'turn-pending', userMessage: 'Câu hỏi đang chờ', assistantMessage: null, status: 'pending' } })
    .mockResolvedValueOnce({ turn: { id: 'turn-pending', userMessage: 'Câu hỏi đang chờ', assistantMessage: 'Đã phản hồi thành công.', status: 'completed' } });

  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getAllByText('Câu hỏi đang chờ')).toHaveLength(1));

  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Câu hỏi đang chờ');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(screen.getByText('Thử gửi lại')).toBeTruthy());
  expect(screen.getAllByText('Câu hỏi đang chờ')).toHaveLength(1);

  fireEvent.press(screen.getByText('Thử gửi lại'));
  await waitFor(() => expect(screen.getByText('Đã phản hồi thành công.')).toBeTruthy());
  expect(screen.getAllByText('Câu hỏi đang chờ')).toHaveLength(1);
});

test('strips raw Markdown in assistant bubbles and removes abandoned optimistic bubble when sending a new message', async () => {
  api.getMyAssistantThread.mockResolvedValue({
    threadId: 'thread-1',
    aiConsent: true,
    turns: [{ id: 'turn-md', userMessage: 'Bánh canh thịt heo?', assistantMessage: 'Xem mục **Kho dữ liệu**.\n* **Năng lượng**: 547 kcal', status: 'completed' }],
  });
  api.sendMyAssistantTurn
    .mockRejectedValueOnce(new Error('Tạm thời gián đoạn.'))
    .mockResolvedValueOnce({
      turn: { id: 'turn-next', userMessage: 'Câu hỏi thay thế', assistantMessage: '*Lưu ý tham khảo.*', status: 'completed' },
    });

  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  await waitFor(() => expect(screen.getByText(/Xem mục Kho dữ liệu\./)).toBeTruthy());
  expect(screen.queryByText(/\*\*Kho dữ liệu\*\*/)).toBeNull();

  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Tin nhắn bị lỗi mạng');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(screen.getByText('Thử gửi lại')).toBeTruthy());
  expect(screen.getByText('Tin nhắn bị lỗi mạng')).toBeTruthy();

  fireEvent.changeText(screen.getByLabelText('Tin nhắn'), 'Câu hỏi thay thế');
  fireEvent.press(screen.getByLabelText('Gửi tin nhắn'));
  await waitFor(() => expect(screen.getByText('Lưu ý tham khảo.')).toBeTruthy());
  expect(screen.queryByText('Tin nhắn bị lỗi mạng')).toBeNull();
});

test('uses dashboard notice font size (13) and clears chat history from the top-right overflow menu', async () => {
  api.getMyAssistantThread.mockResolvedValue({
    threadId: 'thread-1',
    aiConsent: true,
    turns: [{ id: 'turn-1', userMessage: 'Hỏi mẫu', assistantMessage: 'Trả lời mẫu', status: 'completed' }],
  });
  const screen = render(<ChatScreen account={{ id: 'patient-1' }} />);
  const reply = await screen.findByText('Trả lời mẫu');
  const replyStyle = StyleSheet.flatten(reply.props.style);
  expect(replyStyle.fontSize).toBe(13);
  expect(replyStyle.lineHeight).toBe(19);
  expect(screen.getByRole('header', { name: 'Trợ lý ảo ViCi' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Xóa lịch sử trò chuyện' })).toBeNull();

  fireEvent.press(screen.getByRole('button', { name: 'Tùy chọn hội thoại' }));
  fireEvent.press(screen.getByRole('button', { name: 'Xóa lịch sử trò chuyện' }));

  await waitFor(() => expect(api.clearMyAssistantHistory).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByText('Trả lời mẫu')).toBeNull());
  expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy();
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
});

test('shows personalized Vici welcome greeting with user name when chat history is empty', async () => {
  const screen = render(<ChatScreen profile={{ name: 'Minh' }} />);

  await waitFor(() => expect(screen.getByTestId('chat-empty-ai-icon')).toBeTruthy());
  expect(screen.getByText('Chào Minh,')).toBeTruthy();
  expect(screen.getByText(/Tôi là trợ lý ảo Vici/)).toBeTruthy();
});
