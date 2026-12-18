import type { SegmentsQuery, SegmentsResponse } from '@unipro-crm/shared-types';
import { http } from '@/shared/lib/http';

export const segmentsApi = {
  async overview(query: SegmentsQuery = {}): Promise<SegmentsResponse> {
    const { data } = await http.get<SegmentsResponse>('/segments', { params: query });
    return data;
  },
};
