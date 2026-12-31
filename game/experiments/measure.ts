/**
 * Measures the lattices against each other and prints the tables in
 * game/docs/experiments.md: `bun run experiments`. Everything is seeded, so a run repeats.
 */
import { Random } from '@synergy/engine/math';
import { findReachable } from '@synergy/engine/grid';
import { arenaAt, cellAtCube, createArena, cubeSize, GROUND } from '../src/voxel/rules/arena';
import { CubePicture } from '../src/voxel/rules/cubes';
import { createField, isAnchored } from '../src/voxel/rules/drift';
import { EDGE, Lattice, LATTICE_IDS, type LatticeId } from '../src/voxel/rules/lattice';
import { footing, isOpen, isSolid, reachFrom, stepsFrom, type World } from '../src/voxel/rules/movement';
import { distance, dot, length, scale, sub, type Vec } from '../src/voxel/rules/polygon';
import { lineBetween } from '../src/voxel/rules/ray';
import { coverAgainst } from '../src/voxel/rules/sight';
import { arenaSite, BOARD, edit } from '../src/voxel/rules/site';
import { Fill } from '../src/voxel/rules/materials';
import { Space } from '../src/voxel/rules/space';
import { explode, settle } from '../src/voxel/rules/structure';

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function table(title: string, head: readonly string[], rows: readonly (readonly (string | number)[])[]) {
  console.log(`\n### ${title}\n\n| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${row.join(' | ')} |`);
}

/** Cells that touch a cell in a whole face, only along an edge, and only at a corner. */
function contacts(id: LatticeId): [number, number, number] {
  const lattice = new Lattice(id);
  const faces = lattice.faces('cell');
  const corners: Vec[] = [];
  for (const p of faces.flatMap((face) => face.polygon)) {
    if (!corners.some((q) => distance(p, q) < 1e-6)) corners.push(p);
  }
  const count: [number, number, number] = [0, 0, 0];
  for (let k = -3; k <= 3; k++) {
    for (let j = -3; j <= 3; j++) {
      for (let i = -3; i <= 3; i++) {
        if (i === 0 && j === 0 && k === 0) continue;
        const at = lattice.center({ i, j, k });
        const shared = corners.filter((p) =>
          faces.every((face) => dot(sub(p, at), face.normal) <= face.offset + 1e-6),
        ).length;
        if (shared >= 3) count[0]++;
        else if (shared === 2) count[1]++;
        else if (shared === 1) count[2]++;
      }
    }
  }
  return count;
}

type Metric = (x: number, y: number, z: number) => number;

/** Path length over straight distance, for every direction: the mean, and the worst direction against the best. */
function detour(steps: Metric, flat: boolean): string[] {
  const random = new Random(1);
  let sum = 0;
  let [best, worst] = [Number.POSITIVE_INFINITY, 0];
  const samples = 20000;
  for (let n = 0; n < samples; n++) {
    let v: Vec;
    do v = [random.range(-1, 1), flat ? 0 : random.range(-1, 1), random.range(-1, 1)];
    while (length(v) > 1 || length(v) < 0.1);
    const ratio = steps(Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])) / length(v);
    sum += ratio;
    worst = Math.max(worst, ratio);
    best = Math.min(best, ratio);
  }
  return [(sum / samples).toFixed(2), (worst / best).toFixed(2)];
}

const sorted = (...v: number[]) => v.sort((a, b) => b - a) as [number, number, number];
const dodecahedral: Metric = (x, y, z) => Math.SQRT2 * Math.max(x, y, z, (x + y + z) / 2);
/** Each way of moving, in space and on a flat floor. */
const METRICS: [name: string, space: Metric, floor: Metric][] = [
  ['cubic, 6 faces', (x, y, z) => x + y + z, (x, _y, z) => x + z],
  ['cubic, 26 ways, each costs 1', (x, y, z) => Math.max(x, y, z), (x, _y, z) => Math.max(x, z)],
  [
    'cubic, 26 ways, costs 1, √2, √3',
    (x, y, z) => {
      const [a, b, c] = sorted(x, y, z);
      return Math.sqrt(3) * c + Math.SQRT2 * (b - c) + (a - b);
    },
    (x, _y, z) => Math.SQRT2 * Math.min(x, z) + Math.abs(x - z),
  ],
  // In cubes: a step is a diagonal, two axes at once, √2 long.
  ['rhombic, 12 faces, each costs 1', dodecahedral, dodecahedral],
  [
    'rhombicHex, 12 faces, each costs 1',
    dodecahedral,
    (x, _y, z) => (2 / Math.sqrt(3)) * Math.max(z, (Math.sqrt(3) * x + z) / 2),
  ],
];

/** How often the line between two cells runs exactly along an edge, and how often that decides whether they see each other. */
function sight(id: LatticeId): { ambiguous: number; undecided: number } {
  const space = new Space(new Lattice(id), 13, 13, 13);
  const random = new Random(7);
  const middle = space.index({ i: 6, j: 6, k: 6 });
  let lines = 0;
  let ambiguous = 0;
  let undecided = 0;
  for (let round = 0; round < 12; round++) {
    const cells = Uint8Array.from({ length: space.count }, () => (random.chance(0.12) ? 1 : 0));
    const mirrored: World = { space, cells };
    for (let cell = 0; cell < space.count; cell++) {
      if (cell === middle || distance(space.center(cell), space.center(middle)) > 5) continue;
      lines++;
      const loose = lineBetween(space, middle, cell, (c) => isSolid(mirrored, c), 'cell');
      if (!loose.ambiguous) continue;
      ambiguous++;
      // The same line, nudged off the edge four ways: do the verdicts differ?
      const verdicts = new Set(NUDGES.map((nudge) => clearNudged(mirrored, middle, cell, nudge)));
      if (verdicts.size > 1) undecided++;
    }
  }
  return { ambiguous: ambiguous / lines, undecided: undecided / lines };
}

const NUDGES: readonly Vec[] = [
  [0.013, 0.021, 0.034],
  [-0.021, 0.034, -0.013],
  [0.034, -0.013, -0.021],
  [-0.013, -0.034, 0.021],
];

/** Whether a line shifted sideways by `nudge` is clear, by sampling it. */
function clearNudged({ space, cells }: World, a: number, b: number, nudge: Vec): boolean {
  const from = space.center(a);
  const to = space.center(b);
  const samples = Math.ceil(distance(from, to) * 60);
  for (let n = 0; n <= samples; n++) {
    const t = n / samples;
    const at = space.indexAt([
      from[0] + (to[0] - from[0]) * t + nudge[0],
      from[1] + (to[1] - from[1]) * t + nudge[1],
      from[2] + (to[2] - from[2]) * t + nudge[2],
    ]);
    if (at !== a && at !== b && at >= 0 && cells[at]) return false;
  }
  return true;
}

/** Where the picture of cubes and the rules on dodecahedra disagree, on the arena. */
function honesty() {
  const world = createArena('rhombic');
  const { space, cells } = world;
  const picture = new CubePicture(space, arenaAt);
  const { board } = picture;
  const cubes = picture.fill(cells, () => true);
  const cubeOf = (cell: number) => board.indexAt(scale(space.center(cell), 1 / EDGE));

  const standing: number[] = [];
  for (let cell = 0; cell < space.count; cell++)
    if (isOpen(world, cell) && footing(world, cell) > 1) standing.push(cell);

  let steps = 0;
  let squeezes = 0;
  for (const cell of standing) {
    stepsFrom(world, cell, (next) => {
      const [a, b] = [board.center(cubeOf(cell)), board.center(cubeOf(next))];
      if (distance(a, b) > 1.5) return;
      steps++;
      // A step crosses the edge between two white cubes. If both are drawn, it goes through a solid corner.
      const between = space.lattice.id === 'rhombic' ? whitesBetween(a, b) : [];
      if (between.every((cube) => cubes[board.indexAt(cube)] !== 0)) squeezes++;
    });
  }

  const random = new Random(11);
  let lines = 0;
  const wrong = { seenThroughCubes: 0, blockedByNothing: 0 };
  for (let n = 0; n < 40000; n++) {
    const a = random.pick(standing);
    const b = random.pick(standing);
    if (a === b || distance(space.center(a), space.center(b)) > 12) continue;
    lines++;
    const real = lineBetween(space, a, b, (c) => cells[c] !== 0, 'cell').clear;
    const drawn = lineBetween(board, cubeOf(a), cubeOf(b), (c) => cubes[c] !== 0, 'cell').clear;
    if (real && !drawn) wrong.seenThroughCubes++;
    if (!real && drawn) wrong.blockedByNothing++;
  }
  return { steps: squeezes / steps, through: wrong.seenThroughCubes / lines, nothing: wrong.blockedByNothing / lines };
}

function whitesBetween(a: Vec, b: Vec): Vec[] {
  const step = sub(b, a);
  return [0, 1, 2]
    .filter((axis) => Math.abs(step[axis] as number) > 0.5)
    .map((axis) => a.map((value, at) => (at === axis ? value + (step[axis] as number) : value)) as unknown as Vec);
}

/** The arena on a lattice: how much of it can be walked, and what charges do to it. */
function arena(id: LatticeId) {
  const world = createArena(id);
  const start = cellAtCube(world, 13, GROUND, 1);
  const all = reachFrom(world, start, 400, () => false);
  let standing = 0;
  let clinging = 0;
  for (let cell = 0; cell < world.space.count; cell++) {
    if (!isOpen(world, cell)) continue;
    const held = footing(world, cell);
    if (held > 0) standing++;
    if (held === 1 && id !== 'cubic') clinging++;
  }
  const roof = [...all.costs].filter(([cell]) => {
    const [x, y, z] = world.space.center(cell).map((v) => v / cubeSize(id)) as [number, number, number];
    return x > 8 && x < 13 && z > 10 && z < 15 && Math.round(y) === 7;
  });
  const random = new Random(5);
  let broken = 0;
  let fell = 0;
  const charges = 60;
  for (let n = 0; n < charges; n++) {
    // Against the house's walls, at the height of someone's chest.
    const side = random.rangeInt(0, 4);
    const along = random.rangeInt(0, 9);
    const [x, z] = [
      [4, 9 + along],
      [14, 9 + along],
      [5 + along, 9],
      [5 + along, 18],
    ][side] as [number, number];
    const blast = explode(world, cellAtCube(world, x, 3, z), 3 * cubeSize(id), 7);
    broken += blast.broken.length / (id === 'cubic' ? 2 : 1);
    fell += settle(blast.world).fallen.length / (id === 'cubic' ? 2 : 1);
  }
  return {
    standing,
    clinging,
    reached: all.costs.size / standing,
    roof: Math.min(...roof.map(([, cost]) => cost)),
    broken: broken / charges,
    fell: fell / charges,
  };
}

/** Cover behind a wall one cube high and one three high, on open ground, against a level and a raised attacker. */
function coverCases(id: LatticeId): string[] {
  const size = cubeSize(id);
  const space = Space.covering(new Lattice(id), [16 * size, 10 * size, 16 * size]);
  const world = (height: number): World => ({
    space,
    cells: Uint8Array.from(space.centers, ([x, y]) => {
      const [cx, cy] = [Math.round(x / size), Math.round(y / size)];
      return cy <= 1 || (cx === 9 && cy < 2 + height) ? 1 : 0;
    }),
  });
  const level: Vec = [1, 0, 0];
  const raised: Vec = [Math.SQRT1_2, Math.SQRT1_2, 0];
  return [0, 1, 3].flatMap((height) => {
    const place = world(height);
    const cell = cellAtCube(place, 8, 2, 8);
    return [level, raised].map((toward) => percent(coverAgainst(place, cell, toward)));
  });
}

/** Milliseconds for one movement range, with the engine's search and with ours. */
function searchCost(): [number, number, number] {
  const world = createArena('rhombic');
  const { space } = world;
  const start = cellAtCube(world, 9, GROUND, 7);
  const budget = 10;
  const time = (run: () => number): [number, number] => {
    let found = run();
    const began = performance.now();
    for (let n = 0; n < 40; n++) found = run();
    return [(performance.now() - began) / 40, found];
  };
  const [ours, cells] = time(() => reachFrom(world, start, budget, () => false).costs.size - 1);
  const costs = new Map<string, number>();
  const [engine] = time(() => {
    const at = space.cell(start);
    return findReachable({ x: at.i, y: at.j, z: at.k }, budget, {
      neighbors: (from) => {
        const next: { x: number; y: number; z: number }[] = [];
        costs.clear();
        stepsFrom(world, space.index({ i: from.x, j: from.y, k: from.z }), (to, cost) => {
          const { i, j, k } = space.cell(to);
          next.push({ x: i, y: j, z: k });
          costs.set(`${i},${j},${k}`, cost);
        });
        return next;
      },
      cost: (_from, to) => costs.get(to.key) ?? 1,
    }).cells.length;
  });
  return [cells, ours, engine];
}

/** What one click with the smallest brush does to the picture: how many cubes appear or vanish, all over the arena's walls. */
function surprise(what: 'dig' | 'build'): string[] {
  const start = arenaSite();
  const { space, cells } = start.world;
  const random = new Random(3);
  const shell = space.centers.flatMap((_center, cell) => {
    if (space.layer(cell) < GROUND) return [];
    const [solid, open] = [isSolid(start.world, cell), isOpen(start.world, cell)];
    const beside = space.lattice.directions.map((d) => space.neighbor(cell, d.index)).filter((next) => next >= 0);
    if (what === 'dig') return solid && beside.some((next) => cells[next] === 0) ? [cell] : [];
    return open && beside.some((next) => cells[next] !== 0) ? [cell] : [];
  });
  const counts = [0, 0, 0, 0, 0];
  const clicks = 300;
  let sum = 0;
  for (let n = 0; n < clicks; n++) {
    const cube = BOARD.indexAt(scale(space.center(random.pick(shell)), 1 / EDGE));
    const { site } = edit(start, [cube], what === 'dig' ? Fill.Air : Fill.Brick);
    // Without what fell down afterwards, which is no surprise.
    const near = BOARD.lattice.directions.map((d) => BOARD.neighbor(cube, d.index));
    const changed = [cube, ...near].filter((at) => (site.cubes[at] === 0) !== (start.cubes[at] === 0)).length;
    sum += changed;
    counts[Math.min(4, changed)] = (counts[Math.min(4, changed)] ?? 0) + 1;
  }
  return [...counts.map((count) => percent(count / clicks)), (sum / clicks).toFixed(1)];
}

/** The ways out of a cube: its 6 faces, then its 12 edges, then its 8 corners. */
const CUBE_WAYS = [-1, 0, 1]
  .flatMap((i) => [-1, 0, 1].flatMap((j) => [-1, 0, 1].map((k) => ({ i, j, k }))))
  .map((way) => ({ ...way, axes: Math.abs(way.i) + Math.abs(way.j) + Math.abs(way.k) }))
  .filter(({ axes }) => axes > 0)
  .sort((a, b) => a.axes - b.axes);

/** Launching from rock to rock without gravity: how well a field hangs together. `ways` counts the ways out of a cube. */
function drifting(id: LatticeId, ways: number | null, rocks: number): string[] {
  let options = 0;
  let reached = 0;
  let farthest = 0;
  let starts = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const world = createField(id, seed, rocks);
    const { space } = world;
    const step = (cell: number, way: number): number => {
      if (ways === null) return space.neighbor(cell, way);
      const { i, j, k } = space.cell(cell);
      const by = CUBE_WAYS[way] ?? { i: 0, j: 0, k: 0 };
      return space.index({ i: i + by.i, j: j + by.j, k: k + by.k });
    };
    const land = (from: number, way: number): number | null => {
      for (let at = from; ;) {
        const next = step(at, way);
        if (isSolid(world, next)) return at === from ? null : at;
        if (!isOpen(world, next)) return null;
        at = next;
      }
    };
    const places = space.centers.flatMap((_center, cell) => (isAnchored(world, cell) ? [cell] : []));
    const random = new Random(seed);
    for (let n = 0; n < 12; n++) {
      const start = random.pick(places);
      const found = new Map([[start, 0]]);
      for (const [cell, launches] of found) {
        for (let way = 0; way < (ways ?? space.directionCount); way++) {
          const end = land(cell, way);
          if (end === null) continue;
          if (cell === start) options++;
          if (!found.has(end)) found.set(end, launches + 1);
        }
      }
      starts++;
      reached += (found.size - 1) / places.length;
      farthest += Math.max(...found.values());
    }
  }
  return [(options / starts).toFixed(1), percent(reached / starts), (farthest / starts).toFixed(1)];
}

table(
  'What a cell touches',
  ['Lattice', 'Across a face', 'Only along an edge', 'Only at a corner'],
  LATTICE_IDS.map((id) => [id, ...contacts(id)]),
);
table(
  'Path length over straight distance',
  ['Way of moving', 'In space: mean', 'worst against best', 'On a flat floor: mean', 'worst against best'],
  METRICS.map(([name, space, floor]) => [name, ...detour(space, false), ...detour(floor, true)]),
);
table(
  'Lines of sight within 5 cells, 12% of cells filled at random',
  ['Lattice', 'Run exactly along an edge or corner', 'and what they hit depends on a hair'],
  LATTICE_IDS.map((id) => {
    const { ambiguous, undecided } = sight(id);
    return [id, percent(ambiguous), percent(undecided)];
  }),
);
table(
  'Cover against someone level with you, and 45° above you',
  ['Lattice', 'Open: level', 'above', 'Low wall: level', 'above', 'High wall: level', 'above'],
  (['cubic', 'rhombic'] as const).map((id) => [id, ...coverCases(id)]),
);
table(
  'The arena (volumes counted in dodecahedra)',
  [
    'Lattice',
    'Places to stand',
    'of them clinging',
    'Reachable',
    'Cheapest way to the roof',
    'Broken per charge',
    'Collapsed after it',
  ],
  LATTICE_IDS.map((id) => {
    const a = arena(id);
    return [id, a.standing, a.clinging, percent(a.reached), a.roof, a.broken.toFixed(1), a.fell.toFixed(1)];
  }),
);
const honest = honesty();
table(
  'Rules on dodecahedra, picture of cubes: where they disagree on the arena',
  ['Case', 'Share'],
  [
    ['Steps that pass through a corner drawn solid', percent(honest.steps)],
    ['Lines of sight that pass through a drawn cube', percent(honest.through)],
    ['Lines of sight blocked where nothing is drawn', percent(honest.nothing)],
  ],
);
const [cells, ours, engine] = searchCost();
table(
  'One movement range in the arena',
  ['Search', 'Cells found', 'Time'],
  [
    ['numbered cells, lookup table', cells, `${ours.toFixed(2)} ms`],
    ["the engine's findReachable", cells, `${engine.toFixed(2)} ms`],
  ],
);
table(
  'Launching from rock to rock without gravity',
  ['Rocks', 'Ways to launch', 'Open from a rock', 'Places reached', 'Launches to the farthest'],
  [20, 34].flatMap((rocks) => [
    [rocks, 'cubic, 6 faces', ...drifting('cubic', 6, rocks)],
    [rocks, 'cubic, 18: faces and edges', ...drifting('cubic', 18, rocks)],
    [rocks, 'cubic, 26: corners too', ...drifting('cubic', 26, rocks)],
    [rocks, 'rhombic, 12 faces', ...drifting('rhombic', null, rocks)],
    [rocks, 'rhombicHex, 12 faces', ...drifting('rhombicHex', null, rocks)],
  ]),
);
table(
  'One click on one cell of the arena, as cubes that change in the picture',
  ['Click', 'None: it fell at once', '1 cube', '2', '3', '4 or more', 'Mean'],
  [
    ['dig', ...surprise('dig')],
    ['build', ...surprise('build')],
  ],
);
