import { describe, expect, it } from 'vitest';
import { loadContent } from '../../../content/index';
import { buildDepositMask, buildSurfaceRgba, resolveRequiredDepositCargo } from './surface-texture';

const db = loadContent();
const map = db.maps.byId('frontline_td:proto_01');
const oreCargo = db.cargos.byId('frontline_td:ore');
if (map === undefined || oreCargo === undefined) {
  throw new Error('required content missing');
}

describe('surface-texture', () => {
  it('encodes all 6 surface visual categories into continuous RGBA channel weights', () => {
    const surfaceIds = [
      'frontline_td:ground',
      'frontline_td:ore_field',
      'frontline_td:shallow_water',
      'frontline_td:deep_water',
      'frontline_td:rock',
      'frontline_td:forest',
    ];
    const indices = surfaceIds.map((id) => {
      const s = db.surfaces.byId(id);
      if (s === undefined) {
        throw new Error(`missing surface ${id}`);
      }
      return s.index;
    });
    const rgba = buildSurfaceRgba(indices, 6, 1, db);
    // ground -> (0, 0, 0, 0)
    expect(Array.from(rgba.slice(0, 4))).toEqual([0, 0, 0, 0]);
    // ore_field -> (255, 0, 0, 0)
    expect(Array.from(rgba.slice(4, 8))).toEqual([255, 0, 0, 0]);
    // shallow_water -> (0, 136, 0, 0)
    expect(Array.from(rgba.slice(8, 12))).toEqual([0, 136, 0, 0]);
    // deep_water -> (0, 255, 0, 0)
    expect(Array.from(rgba.slice(12, 16))).toEqual([0, 255, 0, 0]);
    // rock -> (0, 0, 255, 0)
    expect(Array.from(rgba.slice(16, 20))).toEqual([0, 0, 255, 0]);
    // forest -> (0, 0, 0, 255)
    expect(Array.from(rgba.slice(20, 24))).toEqual([0, 0, 0, 255]);
  });

  it('builds a deposit mask matching proto_01 ore_field cells such as (6..8, 46..48)', () => {
    const { width, height, surfaces } = map.grid;
    const rgba = buildSurfaceRgba(surfaces, width, height, db);
    const mask = buildDepositMask(surfaces, width, height, db, oreCargo.index);

    const oreCell = 46 * width + 6;
    expect(rgba[oreCell * 4]).toBe(255);
    expect(mask[oreCell]).toBe(255);

    // Adjacent ground cell (5, 46) must not be marked as ore
    const groundCell = 46 * width + 5;
    expect(rgba[groundCell * 4]).toBe(0);
    expect(mask[groundCell]).toBe(0);
  });

  it('resolves required deposit cargo only for requiresDeposit placement tools', () => {
    expect(resolveRequiredDepositCargo({ kind: 'none' }, db)).toBeNull();
    expect(resolveRequiredDepositCargo({ kind: 'demolish' }, db)).toBeNull();
    expect(
      resolveRequiredDepositCargo({ kind: 'place', structureKindId: 'frontline_td:turret' }, db),
    ).toBeNull();
    expect(
      resolveRequiredDepositCargo({ kind: 'place', structureKindId: 'frontline_td:miner' }, db),
    ).toBe(oreCargo.index);
  });
});
