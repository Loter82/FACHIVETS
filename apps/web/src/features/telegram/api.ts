import { http } from '@/shared/lib/http';

export interface TelegramSubscriber {
  id: string;
  chatId: string;
  username: string | null;
  firstName: string | null;
  approved: boolean;
  createdAt: string;
}

export const telegramApi = {
  async status(): Promise<{ enabled: boolean }> {
    const { data } = await http.get<{ enabled: boolean }>('/telegram/status');
    return data;
  },
  async subscribers(): Promise<TelegramSubscriber[]> {
    const { data } = await http.get<TelegramSubscriber[]>('/telegram/subscribers');
    return data;
  },
  async setApproved(id: string, approved: boolean): Promise<void> {
    await http.patch(`/telegram/subscribers/${id}`, { approved });
  },
};
