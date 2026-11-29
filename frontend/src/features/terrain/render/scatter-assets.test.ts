import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { loadContent } from '../../../content/index';
import { InstanceWriter } from '../../../render/instance-writer';
import {
  applyScatter,
  computeProps,
  createScatterTransitionUniforms,
  SCATTER_MESH_PREFIX,
  type PropKind,
} from './scatter-assets';
import { createOreClusterGeometry, createShrubGeometry } from './scatter-geometries';

const db = loadContent();

function surfIdx(id: string): number {
  const s = db.surfaces.byId(id);
  if (s === undefined) {
    throw new Error(`missing surface ${id}`);
  }
  return s.index;
}

describe('createScatterTransitionUniforms', () => {
  it('initializes scatter transition uniforms to visible 3D state', () => {
    const uniforms = createScatterTransitionUniforms();
    expect(uniforms.presence.value).toBe(1);
    expect(uniforms.info2d.value).toBe(0);
  });
});

describe('computeProps & applyScatter across surfaces', () => {
  it('places surface-matched props and suppresses grass/flowers on ore, water, and rock', () => {
    const grid = {
      width: 10,
      height: 1,
      surfaces: new Uint16Array([
        surfIdx('frontline_td:ground'),
        surfIdx('frontline_td:ore_field'),
        surfIdx('frontline_td:shallow_water'),
        surfIdx('frontline_td:deep_water'),
        surfIdx('frontline_td:rock'),
        surfIdx('frontline_td:forest'),
        surfIdx('frontline_td:forest'),
        surfIdx('frontline_td:forest'),
        surfIdx('frontline_td:forest'),
        surfIdx('frontline_td:forest'),
      ]),
    };
    const props = computeProps(1.0, grid, db);

    const oreCells = new Set(props.ore.map((p) => p.cell));
    expect(oreCells).toEqual(new Set([1]));

    const shrubCells = new Set(props.shrub.map((p) => p.cell));
    expect(shrubCells.size).toBeGreaterThan(0);
    for (const c of shrubCells) {
      expect(c).toBeGreaterThanOrEqual(5);
    }

    const grassCells = new Set(props.grass.map((p) => p.cell));
    expect(grassCells.has(1)).toBe(false);
    expect(grassCells.has(2)).toBe(false);
    expect(grassCells.has(3)).toBe(false);
    expect(grassCells.has(4)).toBe(false);

    const flowerCells = new Set(props.flower.map((p) => p.cell));
    for (let c = 1; c <= 9; c++) {
      expect(flowerCells.has(c)).toBe(false);
    }

    // Rock cell (4) always spawns boulders
    expect(props.stone.some((p) => p.cell === 4)).toBe(true);
    // Deep water cell (3) never spawns props
    for (const kind of Object.keys(props) as PropKind[]) {
      expect(props[kind].some((p) => p.cell === 3)).toBe(false);
    }
  });

  it('hides scatter props on occupied cells and in unexplored fog', () => {
    const grid = {
      width: 2,
      height: 1,
      surfaces: new Uint16Array([
        surfIdx('frontline_td:ore_field'),
        surfIdx('frontline_td:ore_field'),
      ]),
    };
    const props = computeProps(1.0, grid, db);
    expect(props.ore.length).toBeGreaterThanOrEqual(4);

    const group = new THREE.Group();
    const kinds: PropKind[] = ['grass', 'flower', 'stone', 'ore', 'shrub'];
    const geo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const mat = new THREE.MeshBasicMaterial();
    for (const kind of kinds) {
      const m = new THREE.InstancedMesh(geo, mat, Math.max(1, props[kind].length));
      m.name = `${SCATTER_MESH_PREFIX}${kind}`;
      group.add(m);
    }

    const occupied = new Uint8Array([1, 0]);
    const vision = new Uint8Array([2, 2]);
    const heights = new Uint8Array([0, 0]);
    applyScatter(
      group,
      props,
      occupied,
      vision,
      heights,
      2,
      1,
      new InstanceWriter(),
      new THREE.Color(),
      1,
      null,
      0,
      0,
    );

    const oreMesh = group.getObjectByName(`${SCATTER_MESH_PREFIX}ore`) as THREE.InstancedMesh;
    const expectedCell1OreCount = props.ore.filter((p) => p.cell === 1).length;
    expect(oreMesh.count).toBe(expectedCell1OreCount);

    // Unexplored vision hides remaining cell
    vision[1] = 0;
    applyScatter(
      group,
      props,
      occupied,
      vision,
      heights,
      2,
      1,
      new InstanceWriter(),
      new THREE.Color(),
      1,
      null,
      0,
      0,
    );
    expect(oreMesh.count).toBe(0);

    geo.dispose();
    mat.dispose();
  });

  it('builds non-empty ore cluster and shrub geometries under robot height', () => {
    const oreGeo = createOreClusterGeometry();
    oreGeo.computeBoundingBox();
    expect(oreGeo.getAttribute('position').count).toBeGreaterThan(0);
    expect(oreGeo.boundingBox?.max.y ?? Infinity).toBeLessThan(0.5);
    oreGeo.dispose();

    const shrubGeo = createShrubGeometry();
    shrubGeo.computeBoundingBox();
    expect(shrubGeo.getAttribute('position').count).toBeGreaterThan(0);
    expect(shrubGeo.boundingBox?.max.y ?? Infinity).toBeLessThan(0.5);
    shrubGeo.dispose();
  });
});
