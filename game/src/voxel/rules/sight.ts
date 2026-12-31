import { isOpen, isSolid, type World } from './movement';
import { dot, normalize, sub, type Vec } from './polygon';
import { lineBetween } from './ray';

/**
 * Where someone in `cell` can look from: the cell itself, and each open neighbour beside or
 * above it on the side of `toward`. Leaning out is what makes fighting from cover possible,
 * and on a lattice whose neighbours are all alike it needs no more description than that.
 */
function leans(world: World, cell: number, toward: Vec): number[] {
  const { space } = world;
  const cells = [cell];
  for (const d of space.lattice.directions) {
    if (d.rise < 0 || dot(d.unit, toward) < -0.1) continue;
    const next = space.neighbor(cell, d.index);
    if (isOpen(world, next)) cells.push(next);
  }
  return cells;
}

/** Whether two cells can see each other, each leaning out if it helps. Always mutual. */
export function canSee(world: World, a: number, b: number): boolean {
  if (a === b) return true;
  const { space } = world;
  const solid = (cell: number) => isSolid(world, cell);
  const toward = normalize(sub(space.center(b), space.center(a)));
  const fromB = leans(world, b, [-toward[0], -toward[1], -toward[2]]);
  return leans(world, a, toward).some((from) => fromB.some((to) => lineBetween(space, from, to, solid, 'cell').clear));
}

/**
 * How much of someone in `cell` is hidden from an attacker in the direction `toward`: 0 is
 * fully open, 1 fully covered.
 *
 * Each neighbour covers the share cos² of the angle between it and the attacker. On all
 * three lattices those shares add up to exactly 1 for every direction (after dividing by
 * `spread`), so nothing has to be rounded to "half" or "full" cover, and there is no facing
 * in which cover jumps.
 *
 * On a rhombic lattice the neighbours above and below take part, and three rules that are
 * usually written by hand come out by themselves: a low wall covers less than a high one,
 * the ground covers those above from those below, and shooting down takes both away.
 */
export function coverAgainst(world: World, cell: number, toward: Vec): number {
  const { space } = world;
  const { directions } = space.lattice;
  const spread = directions.length / 6;
  let cover = 0;
  for (const d of directions) {
    const facing = dot(d.unit, toward);
    if (facing > 0 && isSolid(world, space.neighbor(cell, d.index))) cover += (facing * facing) / spread;
  }
  return Math.min(1, cover);
}

/** Cover of `target` against someone at `from`. */
export function coverFrom(world: World, target: number, from: number): number {
  const { space } = world;
  return coverAgainst(world, target, normalize(sub(space.center(from), space.center(target))));
}
