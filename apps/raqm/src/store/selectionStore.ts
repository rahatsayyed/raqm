import { create } from 'zustand';

// Hides the floating tab bar while rows are selected on Home.
export const useSelectionStore = create<{ selecting: boolean }>(() => ({ selecting: false }));
