import { Fill, type MaterialType, MATERIALS } from './materials';
import { fall, footing, isSolid, type World } from './movement';
import { distance } from './polygon';

const materialOf = (world: World, cell: number) => MATERIALS[world.cells[cell] as number] as MaterialType;

/**
 * How far each filled cell is from solid support, counted sideways: 0 stands on something
 * that stands, 1 is one cell out from it, and so on. Infinity is attached to nothing.
 *
 * Load goes down for free. A rhombic cell held by only one of the cells below it leans, and
 * that counts half a step. So a wall may stand as high as it likes, while a leaning stack
 * can only go so far.
 */
export function overhang(world: World): Float32Array {
  const { space } = world;
  const { directions, down } = space.lattice;
  const strain = new Float32Array(space.count).fill(Number.POSITIVE_INFINITY);
  const buckets: number[][] = [[]];
  for (let cell = 0; cell < space.width * space.depth; cell++) {
    if (!isSolid(world, cell)) continue;
    strain[cell] = 0;
    buckets[0]?.push(cell);
  }
  for (let half = 0; half < buckets.length; half++) {
    // The bucket grows while it is read: steps straight up cost nothing.
    for (const cell of buckets[half] ?? []) {
      if (strain[cell] !== half / 2) continue;
      for (const d of directions) {
        const next = space.neighbor(cell, d.index);
        if (!isSolid(world, next)) continue;
        let step = 1;
        if (d.rise === 1) {
          const held = down.reduce((sum, b) => sum + (isSolid(world, space.neighbor(next, b.index)) ? 1 : 0), 0);
          step = held > 1 || down.length === 1 ? 0 : 0.5;
        }
        const total = half / 2 + step;
        if (total >= (strain[next] as number)) continue;
        strain[next] = total;
        (buckets[total * 2] ??= []).push(next);
      }
    }
  }
  return strain;
}

/** Filled cells that hang further out than their material can hold. Rubble (reach 0) only lies on what is under it. */
export function unsupported(world: World): number[] {
  const strain = overhang(world);
  const loose: number[] = [];
  for (let cell = 0; cell < world.space.count; cell++) {
    if (!isSolid(world, cell)) continue;
    const { reach } = materialOf(world, cell);
    if (reach === 0 ? footing(world, cell) === 0 : (strain[cell] as number) > reach) loose.push(cell);
  }
  return loose;
}

export interface Collapse {
  world: World;
  /** Every cell that came down, with where it landed. */
  fallen: { from: number; to: number }[];
}

/** Lets everything unsupported fall, again and again until the world stands. What falls lands as rubble. */
export function settle(world: World): Collapse {
  const { space } = world;
  const fallen: Collapse['fallen'] = [];
  let current = world;
  for (let round = 0; round < 20; round++) {
    const loose = unsupported(current);
    if (loose.length === 0) break;
    const cells = current.cells.slice();
    for (const cell of loose) cells[cell] = Fill.Air;
    current = { space, cells };
    // Lowest first (cells are numbered from the bottom), so that each lands on the ones before it.
    for (const from of loose) {
      const to = fall(current, from);
      fallen.push({ from, to });
      // Half of it is dust: otherwise a house would leave a heap as tall as itself.
      if (from % 2 === 0) cells[to] = Fill.Rubble;
    }
  }
  return { world: current, fallen };
}

/** An explosion: damage falls off with straight-line distance, and breaks each cell that is not tough enough. */
export function explode(
  world: World,
  center: number,
  radius: number,
  power: number,
): { world: World; broken: number[] } {
  const { space } = world;
  const middle = space.center(center);
  const cells = world.cells.slice();
  const broken: number[] = [];
  for (let cell = 0; cell < space.count; cell++) {
    if (!isSolid(world, cell) || space.layer(cell) === 0) continue;
    const away = distance(space.center(cell), middle);
    if (away > radius) continue;
    if (power * (1 - away / (radius + 1)) < materialOf(world, cell).toughness) continue;
    cells[cell] = Fill.Air;
    broken.push(cell);
  }
  return { world: { space, cells }, broken };
}
