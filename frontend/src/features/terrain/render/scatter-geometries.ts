// Low-poly scatter prop geometries: grass clumps, irregular rocks,
// faceted mineral crystal clusters, and compact forest shrubs.
import * as THREE from 'three';

export const U32 = 1 / 4294967296;

export function cellHash(x: number, y: number, salt: number): number {
  let h = (x * 73856093) ^ (y * 19349663) ^ (salt * 83492791);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

// Irregular low-poly rock: icosahedron with deterministic per-vertex jitter
// and a flattened base so props read as stone, not dice.
export function createRockGeometry(radius: number, seed: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, 0);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const h = cellHash(i + seed, i * 7 + seed, 11) * U32;
    const h2 = cellHash(i * 3 + seed, i + seed, 13) * U32;
    const f = 0.78 + h * 0.4;
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * (0.62 + h2 * 0.28), pos.getZ(i) * f);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

// Grass clump: six thin tapered blades fanned around the origin,
// ~0.2–0.34 cells tall (far below a robot). Vertex colors carry a
// dark-root → light-tip gradient; wind sway displaces tips in the
// material shader by instance world position.
export function createGrassGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const BLADES = 6;
  for (let i = 0; i < BLADES; i++) {
    const a = (i / BLADES) * Math.PI * 2 + i * 0.73;
    const lean = 0.16 + (i % 3) * 0.12;
    const h = 0.2 + (i % 4) * 0.045;
    const w = 0.022;
    const dx = Math.cos(a) * 0.05;
    const dz = Math.sin(a) * 0.05;
    const px = -Math.sin(a) * w;
    const pz = Math.cos(a) * w;
    const lx = Math.cos(a) * lean;
    const lz = Math.sin(a) * lean;
    const base = pos.length / 3;
    pos.push(
      dx - px,
      0,
      dz - pz,
      dx + px,
      0,
      dz + pz,
      dx + lx - px * 0.3,
      h,
      dz + lz - pz * 0.3,
      dx + lx + px * 0.3,
      h,
      dz + lz + pz * 0.3,
    );
    col.push(0.4, 0.4, 0.4, 0.4, 0.4, 0.4, 1.15, 1.15, 1.15, 1.15, 1.15, 1.15);
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function pushFlatTri(
  out: number[],
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  cx: number,
  cy: number,
  cz: number,
): void {
  out.push(ax, ay, az, bx, by, bz, cx, cy, cz);
}

// Mineral crystal cluster: 4 angled, tapered 5-sided prisms radiating from a
// compact stone base (height ~0.24..0.35 cells, safely below robot height).
// Emits unshared triangle vertices so computeVertexNormals() produces crisp
// faceted planes under sunlight.
export function createOreClusterGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const specs = [
    { ox: 0.0, oz: 0.0, rBase: 0.095, rTop: 0.025, h: 0.34, tiltX: 0.08, tiltZ: -0.05 },
    { ox: 0.09, oz: 0.05, rBase: 0.072, rTop: 0.018, h: 0.25, tiltX: 0.28, tiltZ: 0.18 },
    { ox: -0.08, oz: 0.06, rBase: 0.068, rTop: 0.018, h: 0.24, tiltX: -0.26, tiltZ: 0.22 },
    { ox: -0.02, oz: -0.09, rBase: 0.065, rTop: 0.016, h: 0.22, tiltX: -0.08, tiltZ: -0.3 },
  ] as const;
  const SIDES = 5;
  for (const [s, sp] of specs.entries()) {
    const rot = s * 0.9;
    const tipX = sp.ox + sp.tiltX * sp.h;
    const tipY = sp.h + sp.rTop * 1.4;
    const tipZ = sp.oz + sp.tiltZ * sp.h;
    const topCenterX = sp.ox + sp.tiltX * sp.h * 0.78;
    const topCenterY = sp.h * 0.88;
    const topCenterZ = sp.oz + sp.tiltZ * sp.h * 0.78;
    for (let i = 0; i < SIDES; i++) {
      const a0 = rot + (i / SIDES) * Math.PI * 2;
      const a1 = rot + ((i + 1) / SIDES) * Math.PI * 2;
      const bx0 = sp.ox + Math.cos(a0) * sp.rBase;
      const bz0 = sp.oz + Math.sin(a0) * sp.rBase;
      const bx1 = sp.ox + Math.cos(a1) * sp.rBase;
      const bz1 = sp.oz + Math.sin(a1) * sp.rBase;
      const tx0 = topCenterX + Math.cos(a0) * sp.rTop;
      const tz0 = topCenterZ + Math.sin(a0) * sp.rTop;
      const tx1 = topCenterX + Math.cos(a1) * sp.rTop;
      const tz1 = topCenterZ + Math.sin(a1) * sp.rTop;
      // Side quad (2 tris, outward CCW winding)
      pushFlatTri(pos, bx0, 0, bz0, tx1, topCenterY, tz1, bx1, 0, bz1);
      pushFlatTri(pos, bx0, 0, bz0, tx0, topCenterY, tz0, tx1, topCenterY, tz1);
      // Pyramidal cap facet
      pushFlatTri(pos, tx0, topCenterY, tz0, tipX, tipY, tipZ, tx1, topCenterY, tz1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

// Compact forest shrub: 3 clustered low-poly foliage lobes merged into a
// single non-indexed BufferGeometry (height ~0.28..0.38 cells — never obscures units).
export function createShrubGeometry(): THREE.BufferGeometry {
  const lobes = [
    { x: 0, y: 0.14, z: 0, r: 0.18, sy: 0.92, seed: 31 },
    { x: 0.11, y: 0.1, z: 0.06, r: 0.13, sy: 0.85, seed: 47 },
    { x: -0.1, y: 0.11, z: -0.05, r: 0.14, sy: 0.88, seed: 61 },
  ] as const;
  const positions: number[] = [];
  for (const lobe of lobes) {
    const src = new THREE.IcosahedronGeometry(lobe.r, 0);
    const nonIdx = src.index !== null ? src.toNonIndexed() : src;
    const attr = nonIdx.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      const vx = attr.getX(i);
      const vy = attr.getY(i);
      const vz = attr.getZ(i);
      const j = 0.85 + cellHash(i + lobe.seed, lobe.seed, 19) * U32 * 0.3;
      const wy = Math.max(0, lobe.y + vy * lobe.sy * j);
      positions.push(lobe.x + vx * j, wy, lobe.z + vz * j);
    }
    if (nonIdx !== src) {
      nonIdx.dispose();
    }
    src.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}
