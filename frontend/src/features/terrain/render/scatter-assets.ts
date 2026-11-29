// Scatter prop assets (split from ScatterLayer): deterministic per-cell
// prop placement keyed on surface visual kind, wind-swaying grass material,
// per-theme prop palettes and the per-frame instanced-matrix writer.
import * as THREE from 'three';
import { InstanceWriter } from '../../../render/instance-writer';
import { injectFog, type FogUniforms } from '../../../render/shaders';
import { renderNowMs } from '../../../client/capture-mode';
import type { ContentDb } from '../../../content/index';
import type { RenderVisual } from '../../../render/theme/index';
import { terrainY } from '../../../client/world';
import { cellHash, U32 } from './scatter-geometries';

export interface PropInstance {
  x: number;
  z: number;
  cell: number;
  rotY: number;
  lean: number;
  scale: number;
  tint: number;
  yOffset: number;
}

export type PropKind = 'grass' | 'flower' | 'stone' | 'ore' | 'shrub';

export const SCATTER_MESH_PREFIX = 'scatter-';
const FLOWER_COLORS = ['#f4f2e8', '#ffd94d', '#e8ecf4', '#d7e8ff'] as const;
// Spawn cap is generous — the per-frame camera-distance cull decides how
// many instances actually get written, so dense fields don't truncate
// partway through the scan order.
const MAX_MEADOW_PROPS = 64000;
// Explored-but-not-visible cells dim props to roughly match the fog film;
// unexplored cells hide them entirely (state 0/1/2 mirrors the fog texture).
const EXPLORED_DIM = 0.45;
// Meadow grass is culled by distance from the camera focus so dense
// fields stay cheap; tactical landmarks (ore, stones, shrubs) stay visible everywhere.
const MEADOW_VIEW_DIST = 85;

export interface MeadowTint {
  rampLow: THREE.Color;
  rampHigh: THREE.Color;
  hMin: number;
  hMax: number;
}

export function applyScatter(
  group: THREE.Group,
  props: Readonly<Record<PropKind, PropInstance[]>>,
  occupied: Uint8Array,
  vision: ArrayLike<number> | undefined,
  heights: ArrayLike<number>,
  mapWidth: number,
  mapHeight: number,
  writer: InstanceWriter,
  scratchColor: THREE.Color,
  grassScale: number,
  meadowTint: MeadowTint | null,
  camX: number,
  camZ: number,
): void {
  const hSpan = meadowTint === null ? 1 : Math.max(meadowTint.hMax - meadowTint.hMin, 1e-3);
  for (const kind of Object.keys(props) as PropKind[]) {
    const mesh = group.getObjectByName(`${SCATTER_MESH_PREFIX}${kind}`);
    if (mesh === undefined || !(mesh instanceof THREE.InstancedMesh)) {
      continue;
    }
    let count = 0;
    for (const p of props[kind]) {
      if (occupied[p.cell] !== 0) {
        continue;
      }
      if (kind === 'grass' && p.rotY > grassScale * Math.PI * 2) {
        continue;
      }
      const scale = p.scale;
      if (kind === 'grass' || kind === 'flower') {
        const ddx = p.x - camX;
        const ddz = p.z - camZ;
        const d2 = ddx * ddx + ddz * ddz;
        if (d2 > MEADOW_VIEW_DIST * MEADOW_VIEW_DIST) {
          continue;
        }
      }
      const state = vision?.[p.cell] ?? 2;
      if (state === 0) {
        continue;
      }
      const dim = state === 1 ? EXPLORED_DIM : 1;
      writer.setEuler(
        mesh,
        count,
        p.x,
        terrainY(heights, mapWidth, mapHeight, p.x, p.z) + p.yOffset,
        p.z,
        p.lean,
        p.rotY,
        0,
        scale,
        scale,
        scale,
      );
      const t = p.tint * dim;
      if (kind === 'flower') {
        const ci = Math.floor((p.rotY / (Math.PI * 2)) * FLOWER_COLORS.length);
        scratchColor.set(FLOWER_COLORS[ci % FLOWER_COLORS.length] ?? '#ffffff');
        scratchColor.multiplyScalar(t);
      } else if (kind === 'grass' && meadowTint !== null) {
        // Match the terrain ramp at the prop's height so blades grow out
        // of the same ground colour, then keep the vertex root→tip shade.
        const hNorm = Math.min(1, Math.max(0, ((heights[p.cell] ?? 0) - meadowTint.hMin) / hSpan));
        scratchColor.copy(meadowTint.rampLow).lerp(meadowTint.rampHigh, hNorm);
        scratchColor.multiplyScalar(t);
      } else {
        scratchColor.setRGB(t, t, t);
      }
      mesh.setColorAt(count, scratchColor);
      count += 1;
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) {
      mesh.instanceColor.needsUpdate = true;
    }
  }
}

// Deterministic prop placement driven by each cell's SurfaceVisual kind:
// deep water is bare; shallow water gets stepping stones; ore fields get
// faceted mineral clusters; rock gets boulders; forests get low shrubs + dark tufts;
// meadows get grass, sparse stones, and clustered flowers.
export function computeProps(
  density: number,
  grid: { width: number; height: number; surfaces: ArrayLike<number> },
  db: ContentDb,
): Record<PropKind, PropInstance[]> {
  const empty: Record<PropKind, PropInstance[]> = {
    grass: [],
    flower: [],
    stone: [],
    ore: [],
    shrub: [],
  };
  const surfaces = grid.surfaces;
  const list = db.surfaces.list;
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      const cell = y * grid.width + x;
      const surface = list[surfaces[cell] ?? 0];
      if (surface === undefined) {
        continue;
      }
      const visual = surface.visual ?? 'meadow';
      if (visual === 'deep_water') {
        continue;
      }
      const h1 = cellHash(x, y, 1) * U32;
      const h2 = cellHash(x, y, 2) * U32;
      const h3 = cellHash(x, y, 3) * U32;
      const h4 = cellHash(x, y, 4) * U32;
      const px = x + 0.5 + (h2 - 0.5) * 0.6;
      const pz = y + 0.5 + (h3 - 0.5) * 0.6;
      const rotY = h4 * Math.PI * 2;
      const tint = 0.92 + cellHash(x, y, 6) * U32 * 0.16;

      if (visual === 'shallow_water') {
        if (h1 < 0.42) {
          empty.stone.push({
            x: px,
            z: pz,
            cell,
            rotY,
            lean: 0,
            scale: 0.85 + h4 * 0.45,
            tint: 0.6 + (h2 - 0.5) * 0.14,
            yOffset: 0.03,
          });
        }
        continue;
      }

      if (visual === 'ore') {
        const clusters = 2 + (h2 > 0.5 ? 1 : 0);
        for (let oi = 0; oi < clusters; oi++) {
          const jx = cellHash(x, y, 121 + oi) * U32;
          const jz = cellHash(x, y, 141 + oi) * U32;
          const jr = cellHash(x, y, 161 + oi) * U32;
          const lh = cellHash(x, y, 181 + oi) * U32;
          empty.ore.push({
            x: x + 0.16 + jx * 0.68,
            z: y + 0.16 + jz * 0.68,
            cell,
            rotY: jr * Math.PI * 2,
            lean: (lh - 0.5) * 0.25,
            scale: 0.8 + jx * 0.45,
            tint: 0.92 + jr * 0.18,
            yOffset: 0.01,
          });
        }
        empty.stone.push({
          x: px,
          z: pz,
          cell,
          rotY,
          lean: 0,
          scale: 0.75 + h4 * 0.45,
          tint: 0.52,
          yOffset: 0.06,
        });
        continue;
      }

      if (visual === 'rock') {
        const boulders = 2 + (h2 > 0.45 ? 1 : 0);
        for (let ri = 0; ri < boulders; ri++) {
          const jx = cellHash(x, y, 201 + ri) * U32;
          const jz = cellHash(x, y, 221 + ri) * U32;
          const jr = cellHash(x, y, 241 + ri) * U32;
          const lh = cellHash(x, y, 261 + ri) * U32;
          empty.stone.push({
            x: x + 0.18 + jx * 0.64,
            z: y + 0.18 + jz * 0.64,
            cell,
            rotY: jr * Math.PI * 2,
            lean: (lh - 0.5) * 0.25,
            scale: 1.85 + jx * 0.95,
            tint: 0.78 + jr * 0.2,
            yOffset: 0.06,
          });
        }
        continue;
      }

      if (visual === 'forest') {
        if (h1 < 0.72) {
          const shrubs = 1 + (h2 > 0.55 ? 1 : 0);
          for (let si = 0; si < shrubs; si++) {
            const jx = cellHash(x, y, 281 + si) * U32;
            const jz = cellHash(x, y, 301 + si) * U32;
            const jr = cellHash(x, y, 321 + si) * U32;
            empty.shrub.push({
              x: x + 0.2 + jx * 0.6,
              z: y + 0.2 + jz * 0.6,
              cell,
              rotY: jr * Math.PI * 2,
              lean: 0,
              scale: 0.8 + jx * 0.45,
              tint: 0.86 + jr * 0.24,
              yOffset: 0.02,
            });
          }
        }
        if (empty.grass.length < MAX_MEADOW_PROPS) {
          const tufts = 2 + Math.floor(h3 * 3);
          for (let ti = 0; ti < tufts && empty.grass.length < MAX_MEADOW_PROPS; ti++) {
            const jx = cellHash(x, y, 21 + ti) * U32;
            const jz = cellHash(x, y, 41 + ti) * U32;
            const jr = cellHash(x, y, 61 + ti) * U32;
            empty.grass.push({
              x: x + 0.14 + jx * 0.72,
              z: y + 0.14 + jz * 0.72,
              cell,
              rotY: jr * Math.PI * 2,
              lean: (cellHash(x, y, 81 + ti) * U32 - 0.5) * 0.22,
              scale: 0.75 + jx * 0.5,
              tint: (0.85 + jr * 0.3) * 0.78,
              yOffset: 0.02,
            });
          }
        }
        continue;
      }

      const walkable = surface.costs.some((c) => c >= 0);
      if (!walkable || h1 >= density) {
        continue;
      }
      const bucket = cellHash(x, y, 5) * U32;
      const scale = 0.7 + h4 * 0.6;
      if (empty.grass.length < MAX_MEADOW_PROPS) {
        if (bucket < 0.8) {
          const tufts = 3 + Math.floor(h2 * 3);
          for (let ti = 0; ti < tufts; ti++) {
            if (empty.grass.length >= MAX_MEADOW_PROPS) {
              break;
            }
            const jx = cellHash(x, y, 21 + ti) * U32;
            const jz = cellHash(x, y, 41 + ti) * U32;
            const jr = cellHash(x, y, 61 + ti) * U32;
            empty.grass.push({
              x: x + 0.12 + jx * 0.76,
              z: y + 0.12 + jz * 0.76,
              cell,
              rotY: jr * Math.PI * 2,
              lean: (cellHash(x, y, 81 + ti) * U32 - 0.5) * 0.22,
              scale: 0.75 + jx * 0.55,
              tint: 0.85 + jr * 0.3,
              yOffset: 0.02,
            });
          }
        } else if (bucket < 0.92) {
          empty.stone.push({ x: px, z: pz, cell, rotY, lean: 0, scale, tint, yOffset: 0.1 });
        } else {
          const fx = x + 0.3 + h2 * 0.4;
          const fz = y + 0.3 + h3 * 0.4;
          const specks = 2 + Math.floor(h4 * 3);
          for (let fi = 0; fi < specks; fi++) {
            if (empty.flower.length >= MAX_MEADOW_PROPS) {
              break;
            }
            const fjx = cellHash(x, y, 91 + fi) * U32;
            const fjz = cellHash(x, y, 111 + fi) * U32;
            empty.flower.push({
              x: fx + (fjx - 0.5) * 0.5,
              z: fz + (fjz - 0.5) * 0.5,
              cell,
              rotY: fjx * Math.PI * 2,
              lean: 0,
              scale: 0.5 + fjz * 0.45,
              tint: 0.9 + fjx * 0.2,
              yOffset: 0.02,
            });
          }
        }
      }
    }
  }
  return empty;
}

export interface PropPalette {
  stone: string;
  grass: string;
  ore: string;
  shrub: string;
}

// Prop palette from the theme: rocks/tufts take the terrain ramp; ore and
// shrubs carry distinct surface-tuned accents.
export function propPalette(theme: RenderVisual): PropPalette {
  const mid = new THREE.Color(theme.terrain.rampLow).lerp(
    new THREE.Color(theme.terrain.rampHigh),
    0.5,
  );
  return {
    stone: `#${mid.clone().multiplyScalar(0.85).getHexString()}`,
    grass: `#${new THREE.Color(theme.terrain.rampHigh).multiplyScalar(1.08).getHexString()}`,
    ore: '#e29b22',
    shrub: '#36642d',
  };
}

export interface ScatterTransitionUniforms {
  presence: { value: number };
  info2d: { value: number };
}

export function createScatterTransitionUniforms(): ScatterTransitionUniforms {
  return {
    presence: { value: 1 },
    info2d: { value: 0 },
  };
}

// Meadow grass material: vertex-colored tapered blades with a wind-sway
// vertex displacement keyed on the instance's world offset; the uTime
// uniform is fed per frame via material.userData.
export function createGrassMaterial(
  tint: string,
  fog: FogUniforms,
  transition: ScatterTransitionUniforms = createScatterTransitionUniforms(),
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    // White base: the per-instance color carries the terrain-matched
    // tint and the vertex color carries the root→tip gradient.
    color: '#ffffff',
    vertexColors: true,
    roughness: 1,
    side: THREE.DoubleSide,
    // Slight self-illumination keeps the backlit side of thin blades
    // from reading as black spikes against the bright terrain.
    emissive: tint,
    emissiveIntensity: 0.3,
  });
  mat.onBeforeCompile = (shader) => {
    // Seed with the render clock (not 0): recompiles create a fresh
    // uniform object, and the per-frame ref may still point at the old
    // one — starting at the live time keeps every compile on the same
    // phase instead of jumping to a zeroed wind.
    shader.uniforms['uTime'] = { value: renderNowMs() / 1000 };
    shader.uniforms['uScatterPresence'] = transition.presence;
    shader.uniforms['uInfo2D'] = transition.info2d;
    mat.userData['uTime'] = shader.uniforms['uTime'];
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uScatterPresence;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed *= uScatterPresence;
        transformed.y -= (1.0 - uScatterPresence) * 0.03;
        #ifdef USE_INSTANCING
          float swayPh = instanceMatrix[3][0] * 2.31 + instanceMatrix[3][2] * 1.73;
          float swayW = smoothstep(0.05, 0.25, position.y) * uScatterPresence * uScatterPresence;
          transformed.x += sin(uTime * 1.9 + swayPh) * 0.07 * swayW;
          transformed.z += cos(uTime * 1.35 + swayPh * 1.7) * 0.05 * swayW;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uScatterPresence;\nuniform float uInfo2D;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance *= uScatterPresence;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          float grey = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(grey) * vec3(0.2, 0.26, 0.22), uInfo2D);
        }`,
      );
  };
  injectFog(mat, fog);
  mat.customProgramCacheKey = () => 'meadow-grass-fog-v2';
  return mat;
}

interface PropMatSpec {
  color?: string;
  roughness: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  sink: number;
}

// Solid prop materials (stone/flower/ore/shrub) as owned objects; callers
// dispose the map's values.
export function createPropMaterials(
  palette: PropPalette,
  fog: FogUniforms,
  transition: ScatterTransitionUniforms = createScatterTransitionUniforms(),
): Record<'stone' | 'flower' | 'ore' | 'shrub', THREE.MeshStandardMaterial> {
  const mk = (spec: PropMatSpec): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial({
      roughness: spec.roughness,
      metalness: spec.metalness ?? 0,
    });
    if (spec.color !== undefined) {
      mat.color.set(spec.color);
    }
    if (spec.emissive !== undefined) {
      mat.emissive.set(spec.emissive);
      mat.emissiveIntensity = spec.emissiveIntensity ?? 0;
    }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uScatterPresence'] = transition.presence;
      shader.uniforms['uInfo2D'] = transition.info2d;
      shader.uniforms['uScatterSink'] = { value: spec.sink };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uScatterPresence;\nuniform float uScatterSink;',
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          transformed *= uScatterPresence;
          transformed.y -= (1.0 - uScatterPresence) * uScatterSink;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uScatterPresence;\nuniform float uInfo2D;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance *= uScatterPresence;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>
          {
            float grey = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(grey) * vec3(0.2, 0.26, 0.22), uInfo2D);
          }`,
        );
    };
    injectFog(mat, fog);
    mat.customProgramCacheKey = () => 'scatter-prop-fog-v3';
    return mat;
  };
  return {
    stone: mk({ color: palette.stone, roughness: 1, sink: 0.12 }),
    flower: mk({ roughness: 0.8, sink: 0.04 }),
    ore: mk({
      color: palette.ore,
      roughness: 0.35,
      metalness: 0.22,
      emissive: '#8f580a',
      emissiveIntensity: 0.25,
      sink: 0.14,
    }),
    shrub: mk({ color: palette.shrub, roughness: 0.92, sink: 0.14 }),
  };
}
