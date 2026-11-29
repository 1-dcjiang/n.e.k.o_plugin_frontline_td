// Client-side queued placement markers shown while the sim is paused
// (command arrives in the worker but no tick runs until resume). Auto-pruned
// as soon as a newer snapshot tick arrives, and cleared on session reset.
import { create } from 'zustand';
import { registerSessionReset } from '../../../client/session';

interface PendingPlacement {
  readonly kindId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly queuedAtTick: number;
}

const MAX_PENDING_PLACEMENTS = 32;

interface PendingPlacementStore {
  readonly items: readonly PendingPlacement[];
  enqueue(item: PendingPlacement): void;
  pruneExecuted(currentTick: number): void;
  reset(): void;
}

export const usePendingPlacementStore = create<PendingPlacementStore>((set) => ({
  items: [],
  enqueue: (item) => {
    set((s) => {
      if (
        s.items.some(
          (p) => p.x === item.x && p.y === item.y && p.queuedAtTick === item.queuedAtTick,
        )
      ) {
        return s;
      }
      return { items: [...s.items.slice(-(MAX_PENDING_PLACEMENTS - 1)), item] };
    });
  },
  pruneExecuted: (currentTick) => {
    set((s) => {
      if (s.items.length === 0 || s.items.every((p) => p.queuedAtTick >= currentTick)) {
        return s;
      }
      return { items: s.items.filter((p) => p.queuedAtTick >= currentTick) };
    });
  },
  reset: () => {
    set({ items: [] });
  },
}));

registerSessionReset(() => {
  usePendingPlacementStore.getState().reset();
});
