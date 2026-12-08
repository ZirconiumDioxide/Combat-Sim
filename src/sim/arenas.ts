// Pluggable arena presets with static cover, elevated ring-out platform, and dynamic props

import type { ArenaConfig, ArenaId } from './types';

export const ARENAS: Record<ArenaId, ArenaConfig> = {
  flat_duel: {
    id: 'flat_duel',
    name: 'Flat Duel Floor',
    description: 'Clean 8m × 8m dueling piste for pure footwork, measure, and blade-mechanics verification.',
    floorY: 0,
    playableHalfWidth: 4.0,
    playableHalfDepth: 4.0,
    spawnDistance: 1.72,
    staticBoxes: [
      {
        id: 'duel_floor',
        kind: 'floor',
        position: { x: 0, y: -0.25, z: 0 },
        halfExtents: { x: 24, y: 0.25, z: 24 },
        friction: 1.1,
        restitution: 0.05,
      },
    ],
    dynamicProps: [],
  },

  pillars_obstacles: {
    id: 'pillars_obstacles',
    name: 'Pillars & Low Obstacles',
    description: 'Four stone pillars for line-of-sight cover plus stepped plinths for elevation footwork.',
    floorY: 0,
    playableHalfWidth: 5.0,
    playableHalfDepth: 5.0,
    spawnDistance: 2.2,
    staticBoxes: [
      {
        id: 'duel_floor',
        kind: 'floor',
        position: { x: 0, y: -0.25, z: 0 },
        halfExtents: { x: 24, y: 0.25, z: 24 },
        friction: 1.1,
        restitution: 0.05,
      },
      {
        id: 'pillar_nw',
        kind: 'pillar',
        position: { x: -2.4, y: 1.4, z: -2.2 },
        halfExtents: { x: 0.42, y: 1.4, z: 0.42 },
        friction: 0.7,
        restitution: 0.1,
      },
      {
        id: 'pillar_ne',
        kind: 'pillar',
        position: { x: 2.4, y: 1.4, z: -2.2 },
        halfExtents: { x: 0.42, y: 1.4, z: 0.42 },
        friction: 0.7,
        restitution: 0.1,
      },
      {
        id: 'pillar_sw',
        kind: 'pillar',
        position: { x: -2.4, y: 1.4, z: 2.2 },
        halfExtents: { x: 0.42, y: 1.4, z: 0.42 },
        friction: 0.7,
        restitution: 0.1,
      },
      {
        id: 'pillar_se',
        kind: 'pillar',
        position: { x: 2.4, y: 1.4, z: 2.2 },
        halfExtents: { x: 0.42, y: 1.4, z: 0.42 },
        friction: 0.7,
        restitution: 0.1,
      },
      {
        id: 'step_north',
        kind: 'step',
        position: { x: 0, y: 0.1, z: -2.5 },
        halfExtents: { x: 1.25, y: 0.1, z: 0.55 },
        friction: 1.0,
        restitution: 0.05,
      },
      {
        id: 'step_south',
        kind: 'step',
        position: { x: 0, y: 0.1, z: 2.5 },
        halfExtents: { x: 1.25, y: 0.1, z: 0.55 },
        friction: 1.0,
        restitution: 0.05,
      },
    ],
    dynamicProps: [],
  },

  elevated_ring: {
    id: 'elevated_ring',
    name: 'Elevated Ring-Out Platform',
    description: 'Raised 6.4m × 6.4m stone dais suspended 1.2m above the lower courtyard floor.',
    floorY: 1.2,
    playableHalfWidth: 3.2,
    playableHalfDepth: 3.2,
    ringOutYThreshold: 0.55,
    ringOutRadius: 3.55,
    spawnDistance: 2.0,
    staticBoxes: [
      {
        id: 'lower_courtyard',
        kind: 'floor',
        position: { x: 0, y: -0.25, z: 0 },
        halfExtents: { x: 26, y: 0.25, z: 26 },
        friction: 0.9,
        restitution: 0.05,
      },
      {
        id: 'ring_platform',
        kind: 'platform',
        position: { x: 0, y: 0.6, z: 0 },
        halfExtents: { x: 3.2, y: 0.6, z: 3.2 },
        friction: 1.15,
        restitution: 0.05,
      },
    ],
    dynamicProps: [],
  },

  interactive_props: {
    id: 'interactive_props',
    name: 'Interactive Props Arena',
    description: 'Knockable dynamic wooden crates, banded oak barrels, and a tavern trestle table with real mass and friction.',
    floorY: 0,
    playableHalfWidth: 4.5,
    playableHalfDepth: 4.5,
    spawnDistance: 2.1,
    staticBoxes: [
      {
        id: 'duel_floor',
        kind: 'floor',
        position: { x: 0, y: -0.25, z: 0 },
        halfExtents: { x: 24, y: 0.25, z: 24 },
        friction: 1.1,
        restitution: 0.05,
      },
    ],
    dynamicProps: [
      {
        id: 'table_center_n',
        kind: 'table',
        position: { x: 0, y: 0.42, z: -1.65 },
        halfExtents: { x: 0.85, y: 0.42, z: 0.4 },
        mass: 24,
        friction: 0.72,
        restitution: 0.12,
      },
      {
        id: 'crate_1',
        kind: 'crate',
        position: { x: -1.6, y: 0.32, z: 1.45 },
        halfExtents: { x: 0.32, y: 0.32, z: 0.32 },
        mass: 11,
        friction: 0.68,
        restitution: 0.15,
      },
      {
        id: 'crate_2',
        kind: 'crate',
        position: { x: -1.62, y: 0.96, z: 1.45 },
        halfExtents: { x: 0.3, y: 0.3, z: 0.3 },
        mass: 8,
        friction: 0.68,
        restitution: 0.15,
      },
      {
        id: 'crate_3',
        kind: 'crate',
        position: { x: 1.85, y: 0.32, z: 1.35 },
        halfExtents: { x: 0.32, y: 0.32, z: 0.32 },
        mass: 11,
        friction: 0.68,
        restitution: 0.15,
      },
      {
        id: 'barrel_1',
        kind: 'barrel',
        position: { x: -2.15, y: 0.46, z: -0.8 },
        halfExtents: { x: 0.28, y: 0.46, z: 0.28 },
        radius: 0.28,
        halfHeight: 0.46,
        mass: 14,
        friction: 0.6,
        restitution: 0.18,
      },
      {
        id: 'barrel_2',
        kind: 'barrel',
        position: { x: 2.15, y: 0.46, z: -0.75 },
        halfExtents: { x: 0.28, y: 0.46, z: 0.28 },
        radius: 0.28,
        halfHeight: 0.46,
        mass: 14,
        friction: 0.6,
        restitution: 0.18,
      },
    ],
  },
};

export const ARENA_LIST: ArenaConfig[] = Object.values(ARENAS);

export function getArena(id: ArenaId): ArenaConfig {
  return ARENAS[id];
}

/**
 * Analytical ground height query at world (x, z) for fast heightmap sampling and grounding.
 */
export function sampleArenaHeightAt(arena: ArenaConfig, x: number, z: number): number {
  let maxY = -10;
  for (const box of arena.staticBoxes) {
    const minX = box.position.x - box.halfExtents.x;
    const maxX = box.position.x + box.halfExtents.x;
    const minZ = box.position.z - box.halfExtents.z;
    const maxZ = box.position.z + box.halfExtents.z;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      const topY = box.position.y + box.halfExtents.y;
      if (topY > maxY) {
        maxY = topY;
      }
    }
  }
  return maxY > -9 ? maxY : arena.floorY;
}
