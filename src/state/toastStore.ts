/** Kurze Statusmeldungen unten rechts */
import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'warn' | 'error';
}

interface ToastState {
  toasts: Toast[];
  remove: (id: number) => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  remove: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));

let n = 0;
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++n;
  useToastStore.setState({ toasts: [...useToastStore.getState().toasts.slice(-4), { id, text, kind }] });
  setTimeout(() => useToastStore.getState().remove(id), kind === 'error' ? 7000 : 3500);
}
