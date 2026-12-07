import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export type DashboardStyle = 'new' | 'old';

/** Вибір вигляду дашборда, запам'ятовується в браузері. */
export const useDashboardStyle = create<{
  style: DashboardStyle;
  setStyle: (style: DashboardStyle) => void;
}>()(
  persist(
    (set) => ({ style: 'new', setStyle: (style) => set({ style }) }),
    { name: 'uniboost-dashboard-style', storage: createJSONStorage(() => localStorage) },
  ),
);
