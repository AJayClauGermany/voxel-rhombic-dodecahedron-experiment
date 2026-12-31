import { Random } from '@synergy/engine/math';
import { Lattice, type LatticeId } from './lattice';
import { Fill } from './materials';
import { isOpen, isSolid, type World } from './movement';
import { distance, type Vec } from './polygon';
import { Space } from './space';

/**
 * Weightlessness. Nothing is down, so whoever lets go of a rock flies in a straight line
 * until the next one, and may only leave along one of the lattice's own directions: 6 on
 * cubes, 12 on dodecahedra. The aim is to reach a beacon in as few launches as possible.
 */
const FIELD: Vec = [17, 17, 17];

const ROCKS = 34;
/** A puzzle should take about this many launches. */
const PAR = 5;
const ATTEMPTS = 60;

/** Rocks as balls, in world units, so that every lattice samples the same field. */
function rocks(random: Random, count: number): { at: Vec; radius: number; fill: number }[] {
  return Array.from({ length: count }, () => ({
    at: [random.range(1, FIELD[0] - 2), random.range(1, FIELD[1] - 2), random.range(1, FIELD[2] - 2)] as Vec,
    radius: random.range(0.8, 2.1),
    fill: random.chance(0.25) ? Fill.Metal : random.chance(0.3) ? Fill.Dirt : Fill.Rock,
  }));
}

export function createField(id: LatticeId, seed: number, count = ROCKS): World {
  const balls = rocks(new Random(seed), count);
  const space = Space.covering(new Lattice(id), FIELD);
  const cells = Uint8Array.from(
    space.centers,
    (center) => balls.find(({ at, radius }) => distance(center, at) <= radius)?.fill ?? Fill.Air,
  );
  return { space, cells };
}

/** Whether someone in a cell has a rock to hold on to. */
export function isAnchored(world: World, cell: number): boolean {
  if (!isOpen(world, cell)) return false;
  return world.space.lattice.directions.some((d) => isSolid(world, world.space.neighbor(cell, d.index)));
}

/** The cells flown through after letting go in a direction, the last one being where the flight ends, or `null` if it is blocked at once or leads out into the dark. */
export function glide(world: World, from: number, direction: number): number[] | null {
  const path: number[] = [];
  let at = from;
  for (;;) {
    const next = world.space.neighbor(at, direction);
    if (isSolid(world, next)) return path.length > 0 ? path : null;
    if (!isOpen(world, next)) return null;
    path.push(next);
    at = next;
  }
}

/** In how many directions a launch from here ends at a rock. */
export function waysFrom(world: World, cell: number): number {
  return world.space.lattice.directions.filter((d) => glide(world, cell, d.index)).length;
}

/** The first launch of a shortest way from `start` to `goal`, as the cell it ends in, or `null` if there is none. */
export function firstStop(world: World, start: number, goal: number): number | null {
  const found = flights(world, start);
  let at = found.get(goal) ? goal : null;
  while (at !== null && at !== start) {
    const from: number = found.get(at)?.from ?? start;
    if (from === start) return at;
    at = from;
  }
  return null;
}

/** Every place launches can lead to from `start`: how many it takes, and where the last one started. */
export function flights(world: World, start: number): Map<number, { launches: number; from: number }> {
  const found = new Map([[start, { launches: 0, from: start }]]);
  // A map can grow while it is walked: this is the queue of a breadth-first search.
  for (const [cell, { launches }] of found) {
    for (const d of world.space.lattice.directions) {
      const end = glide(world, cell, d.index)?.at(-1);
      if (end !== undefined && !found.has(end)) found.set(end, { launches: launches + 1, from: cell });
    }
  }
  return found;
}

export interface Puzzle {
  readonly world: World;
  readonly start: number;
  readonly beacon: number;
  /** The fewest launches it can be done in. */
  readonly par: number;
}

/** A field with a start and a beacon about `PAR` launches apart. On cubes the best there is may be nearer. */
export function createPuzzle(id: LatticeId, seed: number): Puzzle {
  const world = createField(id, seed);
  const random = new Random(seed);
  const places = world.space.centers.flatMap((_center, cell) => (isAnchored(world, cell) ? [cell] : []));
  let best: Puzzle = { world, start: places[0] ?? 0, beacon: places[0] ?? 0, par: 0 };
  let most = 0;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const start = random.pick(places);
    const found = flights(world, start);
    const farthest = Math.max(...[...found.values()].map(({ launches }) => launches));
    const par = Math.min(PAR, farthest);
    if (par === 0) continue;
    const [beacon] = random.pick([...found].filter(([, { launches }]) => launches === par));
    // The more ways lead off along the shortest route, the more there is to think about.
    let choices = 0;
    for (let at = beacon; at !== start; at = found.get(at)?.from ?? start)
      choices += waysFrom(world, found.get(at)?.from ?? start);
    const value = par * 10 + choices / par;
    if (value > most) [most, best] = [value, { world, start, beacon, par }];
  }
  return best;
}
