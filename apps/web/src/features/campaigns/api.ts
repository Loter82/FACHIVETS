import { http } from '@/shared/lib/http';

export interface CampaignItem {
  dataSourceId: string;
  goodExternalId: number;
  name: string;
  oldPrice?: number;
  newPrice?: number;
}

export interface Campaign {
  id: string;
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: CampaignItem[];
  hasPhoto: boolean;
  status: 'DRAFT' | 'SENDING' | 'SENT';
  total: number;
  delivered: number;
  failed: number;
  blocked: number;
  createdAt: string;
  sentAt: string | null;
}

export interface CampaignInput {
  title: string;
  body: string;
  linkUrl: string | null;
  linkLabel: string;
  items: CampaignItem[];
}

export interface GoodHit {
  dataSourceId: string;
  goodExternalId: number;
  name: string;
  code: string | null;
  price: number | null;
}

export const campaignsApi = {
  async list(): Promise<Campaign[]> {
    const { data } = await http.get<Campaign[]>('/campaigns');
    return data;
  },
  async create(input: CampaignInput): Promise<Campaign> {
    const { data } = await http.post<Campaign>('/campaigns', input);
    return data;
  },
  async update(id: string, input: CampaignInput): Promise<Campaign> {
    const { data } = await http.patch<Campaign>(`/campaigns/${id}`, input);
    return data;
  },
  async remove(id: string): Promise<void> {
    await http.delete(`/campaigns/${id}`);
  },
  async copy(id: string): Promise<Campaign> {
    const { data } = await http.post<Campaign>(`/campaigns/${id}/copy`);
    return data;
  },
  async setPhoto(id: string, photo: Blob): Promise<void> {
    const form = new FormData();
    form.append('file', photo, 'photo.jpg');
    await http.post(`/campaigns/${id}/photo`, form);
  },
  async clearPhoto(id: string): Promise<void> {
    await http.delete(`/campaigns/${id}/photo`);
  },
  /** Фото потребує авторизації, тому тягнемо як blob і показуємо через object URL. */
  async photoBlob(id: string): Promise<Blob> {
    const { data } = await http.get<Blob>(`/campaigns/${id}/photo`, { responseType: 'blob' });
    return data;
  },
  async searchGoods(q: string): Promise<GoodHit[]> {
    const { data } = await http.get<GoodHit[]>('/campaigns/goods/search', { params: { q } });
    return data;
  },
  async sendTest(id: string): Promise<{ sent: number }> {
    const { data } = await http.post<{ sent: number }>(`/campaigns/${id}/test`);
    return data;
  },
  async send(id: string): Promise<{ total: number }> {
    const { data } = await http.post<{ total: number }>(`/campaigns/${id}/send`);
    return data;
  },
};
