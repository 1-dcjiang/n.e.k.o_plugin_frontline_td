// Transient toast queue (UI-only state, ADR 0004): push() caps the
// stack at 4 items and owns each item's 3 s expiry timer (with optional
// dedupeKey replacement). Cleared on per-match client reset like the
// other client stores.
import { create } from 'zustand';
import { registerSessionReset } from '../client/session';
import type { ToastItem } from './kit/index';

const TOAST_MS = 3_000;
const MAX_TOASTS = 4;

interface ToastStore {
  readonly items: readonly ToastItem[];
  push(tone: ToastItem['tone'], text: string, dedupeKey?: string): void;
}

let seq = 0;
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(id: string): void {
  const existing = timers.get(id);
  if (existing !== undefined) {
    clearTimeout(existing);
    timers.delete(id);
  }
}

export const useToastStore = create<ToastStore>()((set) => ({
  items: [],
  push: (tone, text, dedupeKey) => {
    const id = dedupeKey !== undefined ? `toast-key-${dedupeKey}` : `toast-${(seq += 1)}`;
    clearTimer(id);
    set((s) => {
      const rest = dedupeKey !== undefined ? s.items.filter((item) => item.id !== id) : s.items;
      return { items: [...rest.slice(-(MAX_TOASTS - 1)), { id, tone, text }] };
    });
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        set((s) => ({ items: s.items.filter((item) => item.id !== id) }));
      }, TOAST_MS),
    );
  },
}));

registerSessionReset(() => {
  for (const timer of timers.values()) {
    clearTimeout(timer);
  }
  timers.clear();
  useToastStore.setState({ items: [] });
});
