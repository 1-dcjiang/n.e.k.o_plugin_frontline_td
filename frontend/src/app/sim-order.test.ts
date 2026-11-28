// Module registration order is load-bearing (ADR 0043): within a phase
// systems run in registration order, onStart hooks run in registration
// order, and restoreState loads module states in registration order.
// These assertions pin all four invariants the sim depends on.
import { describe, expect, it } from 'vitest';
import { loadContent } from '../content/index';
import type { ResolvedMap } from '../content/index';
import { toFactionId } from '../core/index';
import { createSimulation } from '../kernel/index';
import type { SimConfig } from '../kernel/index';
import type { TerrainGrid } from '../features/terrain/content';
import { must } from '../testing/index';
import { createSimModules, RNG_STREAMS } from './sim-registry';

const F1 = toFactionId(1);
const F2 = toFactionId(2);
const DB = loadContent();

const W = 4;
const H = 4;
const GROUND = must(DB.surfaces.byId('frontline_td:ground'), 'ground').index;
const MAP: ResolvedMap = {
  id: 'frontline_td:test.order' as ResolvedMap['id'],
  index: 998,
  width: W,
  height: H,
  points: {},
  grid: {
    width: W,
    height: H,
    heights: new Uint8Array(W * H),
    surfaces: new Uint16Array(W * H).fill(GROUND),
    ramps: new Uint8Array(W * H),
  } satisfies TerrainGrid,
};

type Manifest = ReturnType<ReturnType<typeof createSimulation>['describe']>;
type ExecPos = readonly [moduleIdx: number, systemIdx: number];

function createManifest(): Manifest {
  const sim = createSimulation(
    {
      seed: 1,
      factions: [{ id: F1 }, { id: F2 }],
      relations: [],
      grid: { width: W, height: H },
      rngStreams: [...RNG_STREAMS],
      controllers: [],
    } satisfies SimConfig,
    createSimModules(DB, MAP, []).modules,
  );
  return sim.describe();
}

function moduleIndex(manifest: Manifest, moduleId: string): number {
  const m = manifest.modules.findIndex((mod) => mod.id === moduleId);
  if (m === -1) {
    throw new Error(`module ${moduleId} not in manifest`);
  }
  return m;
}

function stateModuleIndex(manifest: Manifest, stateId: string): number {
  for (let m = 0; m < manifest.modules.length; m++) {
    if (manifest.modules[m]?.states.includes(stateId)) {
      return m;
    }
  }
  throw new Error(`state ${stateId} not in manifest`);
}

// Global execution position of a system: modules are registered in array
// order, systems inside a module in builder order — the same order the
// kernel executes within a shared phase.
function systemInfo(manifest: Manifest, systemId: string): { pos: ExecPos; phase: string } {
  for (let m = 0; m < manifest.modules.length; m++) {
    const systems = manifest.modules[m]?.systems ?? [];
    for (let s = 0; s < systems.length; s++) {
      const sys = systems[s];
      if (sys?.id === systemId) {
        return { pos: [m, s], phase: sys.phase };
      }
    }
  }
  throw new Error(`system ${systemId} not in manifest`);
}

// Numeric tuple comparator: avoid JS `<` on arrays, which stringifies
// `[10, 0] < [2, 0]` as `"10,0" < "2,0"` (true lexicographically).
function precedes(a: ExecPos, b: ExecPos): boolean {
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
}

describe('sim module order', () => {
  it('loads terrain blocked_overlay state before pathing goals state', () => {
    const manifest = createManifest();
    const terrainMod = moduleIndex(manifest, 'frontline_td:terrain');
    const pathingMod = moduleIndex(manifest, 'frontline_td:pathing');
    const terrainStateMod = stateModuleIndex(manifest, 'frontline_td:terrain.blocked_overlay');
    const pathingStateMod = stateModuleIndex(manifest, 'frontline_td:pathing.goals');

    expect(
      terrainStateMod,
      'frontline_td:terrain.blocked_overlay state must belong to frontline_td:terrain',
    ).toBe(terrainMod);
    expect(
      pathingStateMod,
      'frontline_td:pathing.goals state must belong to frontline_td:pathing',
    ).toBe(pathingMod);
    expect(
      terrainMod < pathingMod,
      `expected terrain (${terrainMod}) to precede pathing (${pathingMod}) in modules[] so restoreState loads blocked_overlay before pathing.load resets derived caches`,
    ).toBe(true);
  });

  it('runs construction onStart before units onStart', () => {
    const manifest = createManifest();
    const constructionMod = moduleIndex(manifest, 'frontline_td:construction');
    const unitsMod = moduleIndex(manifest, 'frontline_td:units');

    expect(
      constructionMod < unitsMod,
      `expected construction (${constructionMod}) to precede units (${unitsMod}) in modules[] so initial structure footprints block before units spiral-spawn`,
    ).toBe(true);
  });

  it('runs capture.progress before vision.recompute within capture_fog', () => {
    const manifest = createManifest();
    const captureProgress = systemInfo(manifest, 'frontline_td:capture.progress');
    const visionRecompute = systemInfo(manifest, 'frontline_td:vision.recompute');

    expect(captureProgress.phase).toBe('capture_fog');
    expect(visionRecompute.phase).toBe('capture_fog');
    expect(
      precedes(captureProgress.pos, visionRecompute.pos),
      `expected capture.progress (${captureProgress.pos.join(':')}) to precede vision.recompute (${visionRecompute.pos.join(':')}) within capture_fog`,
    ).toBe(true);
  });

  it('runs cleanup readers of combat.died before combat.despawn', () => {
    const manifest = createManifest();
    const despawn = systemInfo(manifest, 'frontline_td:combat.despawn');
    const releaseDead = systemInfo(manifest, 'frontline_td:movement.release_dead');
    const freeDead = systemInfo(manifest, 'frontline_td:construction.free_dead');

    expect(despawn.phase).toBe('cleanup');
    expect(releaseDead.phase).toBe('cleanup');
    expect(freeDead.phase).toBe('cleanup');
    expect(
      precedes(releaseDead.pos, despawn.pos),
      `expected movement.release_dead (${releaseDead.pos.join(':')}) to precede combat.despawn (${despawn.pos.join(':')}) within cleanup`,
    ).toBe(true);
    expect(
      precedes(freeDead.pos, despawn.pos),
      `expected construction.free_dead (${freeDead.pos.join(':')}) to precede combat.despawn (${despawn.pos.join(':')}) within cleanup`,
    ).toBe(true);
  });
});
