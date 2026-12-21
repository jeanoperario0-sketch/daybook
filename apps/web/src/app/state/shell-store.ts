import { create } from 'zustand';

/** UI state owned by the application shell. Feature state lives in each feature's own store. */
interface ShellState {
  moreOpen: boolean;
  setMoreOpen: (open: boolean) => void;
}

export const useShellStore = create<ShellState>()((set) => ({
  moreOpen: false,
  setMoreOpen: (open) => set({ moreOpen: open }),
}));
