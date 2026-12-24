import { create } from 'zustand';

// Lets one screen paint the status-bar strip that App.tsx draws above the navigator.
export const useStatusStripStore = create<{ strip: { color: string; icons: 'light' | 'dark' } | null }>(() => ({ strip: null }));
