import { http } from '@/shared/lib/http';

export interface PartnerCandidate {
  dataSourceId: string;
  partnerExternalId: number;
  name: string;
  cardNumber: string | null;
}

export interface TelegramSubscriber {
  id: string;
  chatId: string;
  username: string | null;
  firstName: string | null;
  approved: boolean;
  /** Підтверджений Telegram телефон (цифри), якщо людина поділилась номером. */
  phone: string | null;
  /** Прив'язаний партнер Unipro (клієнт); null = персонал або ще не прив'язано. */
  partner: PartnerCandidate | null;
  /** Підказки за телефоном для неприв'язаних. */
  candidates: PartnerCandidate[];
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
  async setApproved(id: string, approved: boolean, asStaff?: boolean): Promise<void> {
    await http.patch(`/telegram/subscribers/${id}`, { approved, ...(asStaff ? { asStaff: true } : {}) });
  },
  async link(id: string, target: { dataSourceId: string; partnerExternalId: number }): Promise<void> {
    await http.patch(`/telegram/subscribers/${id}/link`, target);
  },
  async unlink(id: string): Promise<void> {
    await http.patch(`/telegram/subscribers/${id}/link`, { unlink: true });
  },
  async searchPartners(q: string): Promise<PartnerCandidate[]> {
    const { data } = await http.get<PartnerCandidate[]>('/telegram/partners/search', { params: { q } });
    return data;
  },
};
