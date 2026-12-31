import type { Direction } from './lattice';
import { OUTSIDE, type Space } from './space';

/** A space and what fills it. The array is never changed in place: a changed world gets a new one. */
export interface World {
  readonly space: Space;
  readonly cells: Uint8Array;
}

export const isSolid = (world: World, cell: number): boolean => cell !== OUTSIDE && world.cells[cell] !== 0;
export const isOpen = (world: World, cell: number): boolean => cell !== OUTSIDE && world.cells[cell] === 0;

/**
 * How many of the cells below hold someone up here: 0 is thin air. A cube rests on one
 * cell, so its answer is only yes or no. A rhombic cell rests on four (or three), and the
 * number means something:
 *
 *   4, 3   firm ground, the edge of a roof
 *   2      balancing on top of a wall, or wedged into a corner
 *   1      clinging to the side of a wall
 */
export function footing({ space, cells }: World, cell: number): number {
  let count = 0;
  for (const d of space.lattice.down) {
    const below = space.neighbor(cell, d.index);
    if (below === OUTSIDE ? space.layer(cell) === 0 : cells[below] !== 0) count++;
  }
  return count;
}

/** Clinging: held by a single cell of several. It never happens on cubes. */
export function isClinging(world: World, cell: number): boolean {
  return world.space.lattice.down.length > 1 && footing(world, cell) === 1;
}

/** Where something let go at `cell` comes to rest. */
export function fall(world: World, cell: number): number {
  const { space } = world;
  const { down } = space.lattice;
  let at = cell;
  while (footing(world, at) === 0) {
    // Straight down. Under a rhombic cell that is two layers, past the point where four
    // cells meet; if only that point is in the way, slide off it to the side.
    const straight = down.length === 1 ? space.neighbor(at, (down[0] as Direction).index) : twoDown(space, at);
    const next = isOpen(world, straight)
      ? straight
      : (down.map((d) => space.neighbor(at, d.index)).find((side) => isOpen(world, side)) ?? OUTSIDE);
    if (next === OUTSIDE) break;
    at = next;
  }
  return at;
}

function twoDown(space: Space, cell: number): number {
  // Only the square-floored lattice has a cell straight below, two layers down.
  const [x, y, z] = space.center(cell);
  const below = space.indexAt([x, y - 2 * space.lattice.layerHeight, z]);
  return below !== OUTSIDE && Math.abs(space.center(below)[0] - x) < 1e-6 ? below : OUTSIDE;
}

/** What each kind of step costs. */
export const STEP = {
  /** Any step onto firm ground, whichever of the lattice's directions it takes. */
  walk: 1,
  /** A step that ends clinging to a wall. */
  climb: 2,
  /** Letting go of a ledge. */
  drop: 2,
  /** Diagonal steps on cubes, whose cells are √2 away. */
  diagonal: 1.5,
} as const;

/** Layers one can drop without harm. */
export const SAFE_DROP = 4;

type Visit = (to: number, cost: number) => void;

/**
 * Every step someone standing at `cell` can take, with its cost.
 *
 * On a rhombic lattice this is one rule: any of the 12 neighbours that is open and has
 * something under it. Steps, slopes and climbing need no case of their own, because going
 * up is a face like any other. On cubes the usual patches are needed: hop up or down a step
 * while moving sideways, and move diagonally if no corner is cut.
 */
export function stepsFrom(world: World, cell: number, visit: Visit): void {
  if (world.space.lattice.id === 'cubic') cubicSteps(world, cell, visit);
  else rhombicSteps(world, cell, visit);
}

function rhombicSteps(world: World, cell: number, visit: Visit): void {
  const { space } = world;
  for (const d of space.lattice.directions) {
    const next = space.neighbor(cell, d.index);
    if (!isOpen(world, next)) continue;
    const held = footing(world, next);
    if (held > 1) visit(next, STEP.walk);
    else if (held === 1) visit(next, STEP.climb);
    else if (d.rise <= 0) letGo(world, cell, next, visit);
  }
}

function cubicSteps(world: World, cell: number, visit: Visit): void {
  const { space } = world;
  const { level } = space.lattice;
  const up = space.neighbor(cell, (space.lattice.up[0] as Direction).index);
  const down = (space.lattice.down[0] as Direction).index;
  level.forEach((d, index) => {
    const side = space.neighbor(cell, d.index);
    if (isOpen(world, side)) {
      if (footing(world, side) > 0) visit(side, STEP.walk);
      else if (footing(world, space.neighbor(side, down)) > 0) visit(space.neighbor(side, down), STEP.walk);
      else letGo(world, cell, side, visit);
    } else if (isOpen(world, up)) {
      const step = space.neighbor(up, d.index);
      if (isOpen(world, step)) visit(step, STEP.walk);
    }
    const turn = level[(index + 1) % level.length] as Direction;
    const other = space.neighbor(cell, turn.index);
    if (!isOpen(world, side) || !isOpen(world, other)) return;
    const corner = space.neighbor(side, turn.index);
    if (isOpen(world, corner) && footing(world, corner) > 0) visit(corner, STEP.diagonal);
  });
}

function letGo(world: World, from: number, over: number, visit: Visit): void {
  const landing = fall(world, over);
  const drop = world.space.layer(from) - world.space.layer(landing);
  if (footing(world, landing) > 0 && drop <= SAFE_DROP) visit(landing, STEP.drop);
}

/** Everywhere that can be reached, with the cheapest way there. */
export class Reach {
  constructor(
    readonly start: number,
    readonly costs: ReadonlyMap<number, number>,
    private readonly previous: ReadonlyMap<number, number>,
  ) {}

  /** The cells of the route, from the start to `cell`, or `null`. */
  pathTo(cell: number): number[] | null {
    if (!this.costs.has(cell)) return null;
    const path = [cell];
    for (let at = cell; at !== this.start;) {
      at = this.previous.get(at) as number;
      path.push(at);
    }
    return path.reverse();
  }
}

/**
 * Everywhere reachable for at most `budget`. The engine's `findReachable` does the same on
 * any grid; this one works on cell numbers instead of `Vector3Int`s and text keys, because
 * a computer player asks for it hundreds of times a turn (see game/docs/experiments.md).
 * Costs are multiples of a half, so a bucket per half replaces the sorted queue.
 */
export function reachFrom(world: World, start: number, budget: number, blocked: (cell: number) => boolean): Reach {
  const costs = new Map<number, number>([[start, 0]]);
  const previous = new Map<number, number>();
  const buckets: number[][] = [[start]];
  for (let half = 0; half <= budget * 2; half++) {
    for (const cell of buckets[half] ?? []) {
      if (costs.get(cell) !== half / 2) continue;
      stepsFrom(world, cell, (next, step) => {
        const cost = half / 2 + step;
        if (cost > budget || cost >= (costs.get(next) ?? Number.POSITIVE_INFINITY) || blocked(next)) return;
        costs.set(next, cost);
        previous.set(next, cell);
        (buckets[cost * 2] ??= []).push(next);
      });
    }
  }
  return new Reach(start, costs, previous);
}

/**
 * What it costs to get to `goal` from every cell, `Infinity` where there is no way. Not
 * the same as `reachFrom(goal)`: one can drop off a wall that cannot be climbed.
 */
export function costsTo(world: World, goal: number): Float32Array {
  const { count } = world.space;
  // Every step there is, by where it ends.
  const into: { from: number; cost: number }[][] = Array.from({ length: count }, () => []);
  for (let cell = 0; cell < count; cell++) {
    if (!isOpen(world, cell) || footing(world, cell) === 0) continue;
    stepsFrom(world, cell, (to, cost) => into[to]?.push({ from: cell, cost }));
  }
  const costs = new Float32Array(count).fill(Number.POSITIVE_INFINITY);
  costs[goal] = 0;
  // Costs are whole or half numbers: one bucket for each half.
  const buckets: number[][] = [[goal]];
  for (let half = 0; half < buckets.length; half++) {
    for (const cell of buckets[half] ?? []) {
      if (costs[cell] !== half / 2) continue;
      for (const { from, cost } of into[cell] ?? []) {
        const total = half / 2 + cost;
        if (total >= (costs[from] as number)) continue;
        costs[from] = total;
        (buckets[total * 2] ??= []).push(from);
      }
    }
  }
  return costs;
}
