import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { api } from '../../services/api';
import ChatInboxScreen from './ChatInboxScreen';

jest.mock('../../services/api', () => ({ api: {
  getMyAssistantThread: jest.fn(),
} }));

beforeEach(() => {
  jest.clearAllMocks();
  api.getMyAssistantThread.mockResolvedValue({ turns: [] });
});

test('shows the latest ViCi preview and opens the assistant conversation', async () => {
  api.getMyAssistantThread.mockResolvedValue({ turns: [{
    id: 'turn-1', userMessage: 'Tôi nên ghi bữa ăn thế nào?', assistantMessage: 'Mở mục Nhật ký để bắt đầu.', createdAt: '2026-11-24T03:00:00.000Z',
  }] });
  const onOpenAssistant = jest.fn();
  const screen = render(<ChatInboxScreen onOpenAssistant={onOpenAssistant} />);

  const assistantRow = await screen.findByRole('button', { name: /Trợ lý ảo ViCi/ });
  expect(assistantRow).toBeTruthy();
  expect(screen.getByText('ViCi: Mở mục Nhật ký để bắt đầu.')).toBeTruthy();

  fireEvent.press(assistantRow);
  expect(onOpenAssistant).toHaveBeenCalledTimes(1);
});

test('shows an error and retries when the assistant inbox fails', async () => {
  api.getMyAssistantThread.mockResolvedValue({ turns: [{ id: 'turn-1', userMessage: 'Tóm tắt gần đây', assistantMessage: '' }] });
  api.getMyAssistantThread.mockRejectedValueOnce(new Error('API không khả dụng')).mockResolvedValue({ turns: [] });
  const screen = render(<ChatInboxScreen onOpenAssistant={jest.fn()} />);

  expect(await screen.findByText('Không tải được hội thoại.')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Tải lại' }));
  await waitFor(() => expect(api.getMyAssistantThread).toHaveBeenCalledTimes(2));
  expect(await screen.findByText('ViCi: Bắt đầu trò chuyện với ViCi.')).toBeTruthy();
});
