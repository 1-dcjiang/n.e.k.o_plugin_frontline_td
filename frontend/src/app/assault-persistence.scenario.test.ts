// Assault director scenario: mid-gather and mid-combat save/restore
// reproduce the uninterrupted run (director + staggered squads + combat).
import { describe, expect, it } from 'vitest';
import { CombatShot } from '../features/combat/protocol';
import type { Serializable } from '../core/index';
import { restoreSimulation } from '../kernel/index';
import { F2, TPS, resolved, run } from './test-world';

describe('assault persistence', () => {
  it('restored mid-gather reproduces the uninterrupted run', () => {
    const a = resolved();
    const tps = TPS;
    run(a.sim, 100 * tps); // mid-gather: created at 90 s, launches ~150 s
    const saved = a.sim.serialize();
    const controllerStates = (saved as unknown as { controllerStates: Record<string, unknown> })
      .controllerStates;
    // The director's private state is part of the save (and the hash).
    expect(controllerStates[String(2)]).toBeDefined();
    // A second resolved instance supplies fresh modules for the restore.
    const b = resolved();
    const restored = restoreSimulation(b.config, b.modules, saved);
    run(a.sim, 100 * tps);
    run(restored, 100 * tps);
    expect(restored.hash()).toBe(a.sim.hash());
  }, 120_000);

  it('mid-combat save/restore across SQUAD_PERIOD ticks matches 1 and 50 ticks later', () => {
    const SPAN = 10; // matches SQUAD_PERIOD
    const a = resolved();
    let sawShot = false;
    for (let t = 0; t < 200 * TPS; t++) {
      a.sim.step();
      if (a.sim.snapshot(F2).events.some((e) => e.type === CombatShot.type)) {
        sawShot = true;
        break;
      }
    }
    expect(sawShot).toBe(true);

    const saves: { tick: number; saved: Serializable }[] = [];
    const hashes = new Map<number, string>();
    for (let k = 0; k < SPAN; k++) {
      saves.push({ tick: Number(a.sim.tick), saved: a.sim.serialize() });
      a.sim.step();
      hashes.set(Number(a.sim.tick), a.sim.hash());
    }
    for (let k = 0; k < 50; k++) {
      a.sim.step();
      hashes.set(Number(a.sim.tick), a.sim.hash());
    }

    for (const { tick, saved } of saves) {
      const b = resolved();
      const restored = restoreSimulation(b.config, b.modules, saved);
      restored.step();
      expect(restored.hash()).toBe(hashes.get(tick + 1));
      run(restored, 49);
      expect(restored.hash()).toBe(hashes.get(tick + 50));
    }
  }, 120_000);
});
