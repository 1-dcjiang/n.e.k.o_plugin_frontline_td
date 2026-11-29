// Surface & deposit DataTexture builders for TerrainMesh: encodes
// continuous channel weights per surface visual kind so GPU bilinear
// filtering interpolates coastlines and biome edges smoothly without
// enum-index artifacts.
import * as THREE from 'three';
import type { SecondaryTool } from '../../../client/interaction-store';
import type { ContentDb } from '../../../content/index';

const SHALLOW_WATER_BYTE = 136;

export function buildSurfaceRgba(
  surfaces: ArrayLike<number>,
  width: number,
  height: number,
  db: ContentDb,
): Uint8Array {
  const cells = width * height;
  const out = new Uint8Array(cells * 4);
  for (let i = 0; i < cells; i++) {
    const surf = db.surfaces.byIndex(surfaces[i] ?? 0);
    const visual = surf?.visual ?? 'meadow';
    const base = i * 4;
    out[base] = visual === 'ore' ? 255 : 0;
    out[base + 1] =
      visual === 'deep_water' ? 255 : visual === 'shallow_water' ? SHALLOW_WATER_BYTE : 0;
    out[base + 2] = visual === 'rock' ? 255 : 0;
    out[base + 3] = visual === 'forest' ? 255 : 0;
  }
  return out;
}

export function buildDepositMask(
  surfaces: ArrayLike<number>,
  width: number,
  height: number,
  db: ContentDb,
  cargoIndex: number,
): Uint8Array {
  const cells = width * height;
  const out = new Uint8Array(cells);
  for (let i = 0; i < cells; i++) {
    const surf = db.surfaces.byIndex(surfaces[i] ?? 0);
    out[i] = surf?.deposit === cargoIndex ? 255 : 0;
  }
  return out;
}

export function resolveRequiredDepositCargo(tool: SecondaryTool, db: ContentDb): number | null {
  if (tool.kind !== 'place') {
    return null;
  }
  const st = db.structures.byId(tool.structureKindId);
  if (st?.requiresDeposit === undefined || st.requiresDeposit < 0) {
    return null;
  }
  return st.requiresDeposit;
}

export function createRgbaSurfaceTexture(
  data: Uint8Array,
  width: number,
  height: number,
): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}

export function createRedDepositTexture(width: number, height: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    new Uint8Array(width * height),
    width,
    height,
    THREE.RedFormat,
    THREE.UnsignedByteType,
  );
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = false;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
}
