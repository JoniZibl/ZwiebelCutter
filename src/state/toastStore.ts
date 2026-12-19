/** Kurze Statusmeldungen unten rechts */
import { create } from 'zustand';

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'warn' | 'error';
  /** Optionaler Knopf in der Meldung, z. B. „Rückgängig“ */
  action?: { label: string; run: () => void };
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
export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action']) {
  const id = ++n;
  useToastStore.setState({ toasts: [...useToastStore.getState().toasts.slice(-4), { id, text, kind, action }] });
  setTimeout(() => useToastStore.getState().remove(id), kind === 'error' ? 7000 : action ? 6000 : 3500);
  return id;
}
