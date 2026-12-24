import { create } from 'zustand';

interface StartupState {
  ready: boolean;
  dashboardReady: boolean;
  markReady: () => void;
  markDashboardReady: () => void;
}

export const useStartupStore = create<StartupState>((set) => ({
  ready: false,
  dashboardReady: false,
  markReady: () => set({ ready: true }),
  markDashboardReady: () => set({ dashboardReady: true }),
}));
