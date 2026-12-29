import { useQuery } from '@tanstack/react-query';
import { customersApi } from './api';

/** Підсумок боргів для плитки на дашборді; оновлюється сам. */
export const useDebtSummary = () =>
  useQuery({
    queryKey: ['debt-summary'],
    queryFn: () => customersApi.debtSummary(),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
