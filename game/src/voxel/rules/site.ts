import { ARENA, arenaAt, createArena, GROUND, type MapAt } from './arena';
import { CubePicture } from './cubes';
import { EDGE, Lattice } from './lattice';
import { Fill, type FillId, MATERIALS } from './materials';
import type { World } from './movement';
import { scale } from './polygon';
import { Space } from './space';
import { settle } from './structure';

/**
 * A map someone digs and builds on, on the `rhombic` lattice.
 *
 * `cubes` is what the player sees, one entry per cube of the arena, and `world` what the
 * rules read. An edit changes cubes; the black ones are the cells, and afterwards the
 * white ones are set to what the picture draws. So the two never drift apart.
 */
export interface Site {
  readonly world: World;
  readonly cubes: Uint8Array;
}

/**
 * What one click changes.
 *
 *   cell   one dodecahedron: its own cube, and whichever white ones appear or go with it
 *   block  two by two by two cubes, which is exactly four dodecahedra
 */
export type Brush = 'cell' | 'block';

/** The arena as plain cubes. */
export const BOARD = new Space(new Lattice('cubic'), ARENA.width, ARENA.depth, ARENA.height);

const mapOf =
  (cubes: Uint8Array): MapAt =>
  (x, y, z) =>
    (cubes[BOARD.index({ i: x, j: z, k: y })] ?? Fill.Air) as FillId;

/** Reads a site's cubes as a map to fight on, on any lattice. */
export const mapFrom = (site: Site): MapAt => mapOf(site.cubes);

function fromMap(at: MapAt): Site {
  const cubes = Uint8Array.from(BOARD.centers, ([x, y, z]) => at(x, y, z));
  return finish(createArena('rhombic', at), cubes);
}

export const arenaSite = (): Site => fromMap(arenaAt);
export const emptySite = (): Site => fromMap((_x, y) => (y === 0 ? Fill.Rock : y < GROUND ? Fill.Grass : Fill.Air));

/** Brings the white cubes in line with the cells. */
function finish(world: World, meant: Uint8Array): Site {
  const picture = new CubePicture(world.space, mapOf(meant));
  return { world, cubes: picture.fill(world.cells, (cell) => world.cells[cell] !== 0) };
}

/** The cubes a brush covers at a cube. Blocks lie on a grid of their own, so that they always fit together. */
export function brushed(brush: Brush, cube: number): number[] {
  const [x, y, z] = BOARD.center(cube);
  if (brush === 'cell') return [cube];
  const [i, k, j] = [x - (x % 2), y - (y % 2), z - (z % 2)];
  return [0, 1].flatMap((c) => [0, 1].flatMap((b) => [0, 1].map((a) => BOARD.index({ i: i + a, j: j + b, k: k + c }))));
}

/** Whether a cube is a cell, and not one of the white ones in between. */
export function isCell(cube: number): boolean {
  const [x, y, z] = BOARD.center(cube);
  return (x + y + z) % 2 === 0;
}

export interface Edit {
  site: Site;
  /** Cells that came down because of it. */
  fallen: readonly number[];
}

/** Fills cubes, or empties them (`Fill.Air`), and lets what no longer holds fall. The lowest layer stays. */
export function edit({ world, cubes }: Site, changed: readonly number[], fill: FillId): Edit {
  const { space } = world;
  const cells = world.cells.slice();
  const meant = cubes.slice();
  for (const cube of changed) {
    if (cube < 0 || BOARD.layer(cube) === 0) continue;
    // Building leaves alone what is there already.
    if (fill !== Fill.Air && meant[cube] !== Fill.Air) continue;
    meant[cube] = fill;
    if (isCell(cube)) cells[space.indexAt(scale(BOARD.center(cube), EDGE))] = fill;
  }
  const { world: after, fallen } = settle({ space, cells });
  return { site: finish(after, meant), fallen: fallen.map(({ from }) => from) };
}

/** Bump when the shape of a save changes. */
const SAVE_VERSION = 1;

export const toSave = (site: Site): string => JSON.stringify({ version: SAVE_VERSION, cubes: site.cubes.join('') });

/** The saved site, or `null` when there is none or it cannot be read. */
export function fromSave(text: string | null): Site | null {
  if (!text) return null;
  try {
    const { version, cubes } = JSON.parse(text) as { version?: unknown; cubes?: unknown };
    if (version !== SAVE_VERSION || typeof cubes !== 'string' || cubes.length !== BOARD.count) return null;
    const fills = Uint8Array.from(cubes, Number);
    return fills.every((fill) => fill < MATERIALS.length) ? fromMap(mapOf(fills)) : null;
  } catch {
    return null;
  }
}
