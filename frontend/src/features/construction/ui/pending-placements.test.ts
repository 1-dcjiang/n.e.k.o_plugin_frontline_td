import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasInputEnv } from '../../../client/canvas-input';
import { useInteractionStore } from '../../../client/interaction-store';
import { useRuntimeStore } from '../../../client/runtime-store';
import { resetClientState } from '../../../client/session';
import type { SimClient, SnapshotPair } from '../../../client/sim-client';
import { loadContent } from '../../../content/index';
import { proto01 } from '../../../content/frontline_td/maps/proto_01';
import { toFactionId, toTick, type Snapshot } from '../../../core/index';
import { useToastStore } from '../../../ui/toast-store';
import { SERVICE_LAYER_ID } from '../../logistics/protocol';
import { TERRAIN_HEIGHT_LAYER_ID, TERRAIN_SURFACE_LAYER_ID } from '../../terrain/protocol';
import { constructionCanvasIntents } from './canvas-intents';
import { computeGhostState } from './ghost-sync';
import { usePendingPlacementStore } from './pending-placements';

const db = loadContent();
const mapOrUndef = db.maps.byId(proto01.id);
if (mapOrUndef === undefined) {
  throw new Error('proto_01 missing');
}
const map = mapOrUndef;
const OBSERVER = 1;
const isHostile = (observer: number, faction: number): boolean =>
  faction !== 0 && faction !== observer;

function coveredSnapshot(tick: number, cx: number, cy: number): Snapshot {
  const service = new Uint8Array(map.grid.width * map.grid.height);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const gx = cx + dx;
      const gy = cy + dy;
      if (gx >= 0 && gy >= 0 && gx < map.grid.width && gy < map.grid.height) {
        service[gy * map.grid.width + gx] = 1;
      }
    }
  }
  return {
    tick: toTick(tick),
    observer: toFactionId(OBSERVER),
    channels: {},
    events: [],
    layers: {
      [TERRAIN_HEIGHT_LAYER_ID]: map.grid.heights,
      [TERRAIN_SURFACE_LAYER_ID]: map.grid.surfaces,
      [`${SERVICE_LAYER_ID}#${OBSERVER}`]: service,
    },
    changedLayers: [],
  };
}

function makeFakeEnv(
  snapshot: Snapshot,
  gx: number,
  gy: number,
): {
  env: CanvasInputEnv;
  submit: ReturnType<typeof vi.fn>;
} {
  const submit = vi.fn();
  const client: SimClient = {
    start: vi.fn(),
    restart: vi.fn(),
    submit,
    setSpeedIndex: vi.fn(),
    togglePause: vi.fn(),
    snapshots: (): SnapshotPair => ({
      previous: null,
      latest: snapshot,
      receivedAt: 0,
      intervalMs: 0,
    }),
    inspect: vi.fn(),
    inspection: () => null,
    eventsSince: () => ({ events: [], cursor: 0 }),
    subscribe: () => () => undefined,
  };
  const env: CanvasInputEnv = {
    client,
    db,
    map,
    heights: map.grid.heights,
    rayAt: () => ({ origin: { x: 0, y: 10, z: 0 }, dir: { x: 0, y: -1, z: 0 } }),
    groundAt: () => ({ x: gx, y: gy }),
    project: () => ({ x: 0, y: 0, inFront: true }),
  };
  return { env, submit };
}

describe('pending-placements (paused build feedback)', () => {
  beforeEach(() => {
    resetClientState();
  });

  afterEach(() => {
    resetClientState();
  });

  it('enqueues unique paused placements, prunes after tick advances, and resets on session reset', () => {
    const store = usePendingPlacementStore.getState();
    store.enqueue({
      kindId: 'frontline_td:turret',
      x: 15,
      y: 52,
      w: 1,
      h: 1,
      queuedAtTick: 10,
    });
    // Same (x, y, queuedAtTick) is ignored.
    store.enqueue({
      kindId: 'frontline_td:turret',
      x: 15,
      y: 52,
      w: 1,
      h: 1,
      queuedAtTick: 10,
    });
    expect(usePendingPlacementStore.getState().items).toHaveLength(1);

    // Same tick preserves the marker; newer tick prunes it.
    store.pruneExecuted(10);
    expect(usePendingPlacementStore.getState().items).toHaveLength(1);
    store.pruneExecuted(11);
    expect(usePendingPlacementStore.getState().items).toHaveLength(0);

    store.enqueue({
      kindId: 'frontline_td:turret',
      x: 16,
      y: 52,
      w: 1,
      h: 1,
      queuedAtTick: 11,
    });
    expect(usePendingPlacementStore.getState().items).toHaveLength(1);
    resetClientState();
    expect(usePendingPlacementStore.getState().items).toHaveLength(0);
  });

  it('marks cursor ghost as reserved when hovering over a pending paused placement', () => {
    const snap = coveredSnapshot(5, 16, 52);
    const okGhost = computeGhostState(
      db,
      map,
      isHostile,
      { kind: 'place', structureKindId: 'frontline_td:turret' },
      snap,
      { x: 16.5, y: 52.5, valid: true },
      [],
    );
    expect(okGhost).toEqual({ x: 16, y: 52, code: 'ok' });

    const reservedGhost = computeGhostState(
      db,
      map,
      isHostile,
      { kind: 'place', structureKindId: 'frontline_td:turret' },
      snap,
      { x: 16.5, y: 52.5, valid: true },
      [{ x: 16, y: 52, w: 1, h: 1 }],
    );
    expect(reservedGhost).toEqual({ x: 16, y: 52, code: 'reserved' });
  });

  it('enqueues a pending ghost + deduplicated toast on paused placement and warns on overlap', () => {
    const buildPlace = constructionCanvasIntents.find((h) => h.kind === 'build.place');
    if (buildPlace === undefined) {
      throw new Error('missing build.place handler');
    }
    const snap = coveredSnapshot(7, 16, 52);
    const { env, submit } = makeFakeEnv(snap, 16.5, 52.5);

    useRuntimeStore.getState().setStats({
      tick: toTick(7),
      speedIndex: 0,
      paused: true,
      tickRate: 0,
      entityCount: 1,
      systems: [],
      probes: {},
    });

    // Blueprint click stays in place tool so we can immediately test overlapping second click.
    useInteractionStore.getState().enterPlace('frontline_td:turret');
    buildPlace.handle({ kind: 'build.place', x: 100, y: 100, blueprint: true }, env, 1000);

    expect(submit).toHaveBeenCalledTimes(1);
    expect(usePendingPlacementStore.getState().items).toHaveLength(1);
    expect(usePendingPlacementStore.getState().items[0]).toMatchObject({
      kindId: 'frontline_td:turret',
      x: 16,
      y: 52,
      queuedAtTick: 7,
    });
    expect(useToastStore.getState().items).toHaveLength(1);
    expect(useToastStore.getState().items[0]?.tone).toBe('info');

    // Second click on the same spot while paused hits the pending reservation and warns cleanly.
    buildPlace.handle({ kind: 'build.place', x: 100, y: 100, blueprint: true }, env, 1100);
    expect(usePendingPlacementStore.getState().items).toHaveLength(1);
    const toasts = useToastStore.getState().items;
    expect(toasts.some((t) => t.tone === 'warn')).toBe(true);
  });
});
