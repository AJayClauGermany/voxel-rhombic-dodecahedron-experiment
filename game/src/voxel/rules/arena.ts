import { EDGE, Lattice, type LatticeId } from './lattice';
import { Fill, type FillId } from './materials';
import type { World } from './movement';
import { Space } from './space';

/** The battlefield, in cubes: the units the player counts in, whatever lattice the rules use. */
export const ARENA = { width: 28, depth: 28, height: 12 } as const;
/** The first layer above the ground. */
export const GROUND = 2;

type Box = readonly [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];
const within = (x: number, y: number, z: number, [x0, x1, y0, y1, z0, z1]: Box) =>
  x >= x0 && x <= x1 && y >= y0 && y <= y1 && z >= z0 && z <= z1;

/** Holes in the house: doors two cubes wide (one is not enough, see game/docs/experiments.md), windows, the stairwell. */
const OPENINGS: readonly Box[] = [
  [8, 9, 2, 4, 9, 9], // south door
  [14, 14, 2, 4, 13, 14], // east door
  [10, 11, 2, 4, 18, 18], // north door
  [6, 6, 3, 4, 9, 9],
  [12, 12, 3, 4, 9, 9],
  [4, 4, 3, 4, 12, 15], // west window
  [7, 7, 3, 4, 18, 18],
  [5, 9, 6, 6, 16, 17], // stairwell
];

/** Sandbags one cube high, and crates two high. */
const SANDBAGS: readonly Box[] = [
  [5, 9, 2, 2, 5, 5],
  [15, 18, 2, 2, 6, 6],
  [20, 20, 2, 2, 11, 15],
  [6, 10, 2, 2, 22, 22],
  [15, 18, 2, 2, 21, 21],
  [1, 1, 2, 2, 12, 16],
];
const CRATES: readonly Box[] = [
  [11, 12, 2, 3, 5, 6],
  [2, 3, 2, 3, 6, 7],
  [17, 18, 2, 3, 13, 14],
  [12, 13, 2, 3, 22, 23],
  [2, 3, 2, 3, 20, 21],
  [23, 24, 2, 3, 14, 15],
];

/** What is at a cube of the battlefield. */
export function arenaAt(x: number, y: number, z: number): FillId {
  if (y === 0) return Fill.Rock;
  // A hill in the south-east corner, and a lower one in the north-west.
  const hill = Math.max(5.5 - Math.hypot(x - 24, z - 4) * 0.8, 4 - Math.hypot(x - 2, z - 26) * 0.75);
  if (y <= 1 || y <= 1 + hill) return y > hill || y === 1 ? Fill.Grass : Fill.Dirt;

  // The house: brick walls, a wooden upper floor with a parapet, stairs along the north wall.
  if (within(x, y, z, [4, 14, 2, 7, 9, 18]) && !OPENINGS.some((hole) => within(x, y, z, hole))) {
    const wall = x === 4 || x === 14 || z === 9 || z === 18;
    if (wall && y !== 6) return y === 7 && (x + z) % 5 === 0 ? Fill.Air : Fill.Brick;
    if (y === 6) return Fill.Wood;
    // A pillar of two by two: a single cube is not even connected to itself on the rhombic lattice.
    if (within(x, y, z, [10, 11, 2, 5, 13, 14])) return Fill.Brick;
  }
  if (within(x, y, z, [5, 9, 2, 6, 16, 17]) && y <= x - 3) return Fill.Wood;

  // A watchtower on four legs, with stairs up its west side.
  if (within(x, y, z, [20, 25, 6, 6, 20, 25])) return Fill.Wood;
  if (within(x, y, z, [20, 25, 7, 7, 20, 25]) && (z === 20 || x === 25) && x !== 22) return Fill.Wood;
  if (within(x, y, z, [20, 25, 2, 5, 20, 25]) && (x < 22 || x > 23) && (z < 22 || z > 23)) return Fill.Wood;
  if (within(x, y, z, [15, 19, 2, 6, 24, 25]) && y <= x - 13) return Fill.Wood;

  if (SANDBAGS.some((box) => within(x, y, z, box))) return Fill.Dirt;
  if (CRATES.some((box) => within(x, y, z, box))) return Fill.Metal;
  return Fill.Air;
}

/** How many world units one cube of the arena is on a lattice. Cubic cells are one unit wide already. */
export const cubeSize = (id: LatticeId): number => (id === 'cubic' ? 1 : EDGE);

/** What is at each cube of a battlefield: `arenaAt`, or a map someone built (`site.ts`). */
export type MapAt = (x: number, y: number, z: number) => FillId;

/** A battlefield on a lattice. On `rhombic` every second cube is a cell; on `cubic` every one is. */
export function createArena(id: LatticeId, at: MapAt = arenaAt): World {
  const lattice = new Lattice(id);
  const size = cubeSize(id);
  const space = Space.covering(lattice, [ARENA.width * size, ARENA.height * size, ARENA.depth * size]);
  const cells = Uint8Array.from(space.centers, ([x, y, z]) =>
    at(Math.round(x / size), Math.round(y / size), Math.round(z / size)),
  );
  return { space, cells };
}

/** The cell at a cube of the arena, or the one beside it when the cube is a white one. */
export function cellAtCube(world: World, x: number, y: number, z: number): number {
  const size = cubeSize(world.space.lattice.id);
  return world.space.indexAt([(x + 0.01) * size, y * size, z * size]);
}
