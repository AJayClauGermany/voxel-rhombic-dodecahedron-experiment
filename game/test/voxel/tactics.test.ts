import { describe, expect, test } from 'bun:test';
import { cellAtCube, createArena, cubeSize, GROUND } from '../../src/voxel/rules/arena';
import { Lattice, LATTICE_IDS, type LatticeId } from '../../src/voxel/rules/lattice';
import { Fill } from '../../src/voxel/rules/materials';
import { fall, footing, isClinging, reachFrom, stepsFrom, STEP, type World } from '../../src/voxel/rules/movement';
import { normalize, type Vec } from '../../src/voxel/rules/polygon';
import { canSee, coverAgainst } from '../../src/voxel/rules/sight';
import { Space } from '../../src/voxel/rules/space';
import { explode, overhang, settle, unsupported } from '../../src/voxel/rules/structure';

const free = () => false;

/** A small world described in cubes, with a floor of two layers. */
function build(id: LatticeId, filled: (x: number, y: number, z: number) => boolean, fill: number = Fill.Brick): World {
  const size = cubeSize(id);
  const space = Space.covering(new Lattice(id), [16 * size, 12 * size, 16 * size]);
  const cells = Uint8Array.from(space.centers, (center) => {
    const [x, y, z] = center.map((v) => Math.round(v / size)) as [number, number, number];
    return y <= 1 ? Fill.Rock : filled(x, y, z) ? fill : Fill.Air;
  });
  return { space, cells };
}

const cubeOf = ({ space }: World, cell: number) =>
  space.center(cell).map((v) => Math.round(v / cubeSize(space.lattice.id))) as [number, number, number];

describe('footing and steps', () => {
  test('on the rhombic lattice, how many cells hold you says where you stand', () => {
    const world = build('rhombic', (x, y) => x === 8 && y < 8);
    expect(footing(world, cellAtCube(world, 4, 2, 4))).toBe(4);
    expect(footing(world, cellAtCube(world, 8, 8, 4))).toBe(2); // on top of the wall
    expect(footing(world, cellAtCube(world, 7, 5, 4))).toBe(1); // against its side
    expect(isClinging(world, cellAtCube(world, 7, 5, 4))).toBe(true);
    expect(footing(world, cellAtCube(world, 4, 6, 4))).toBe(0);
  });

  test('a wall can be climbed on the rhombic lattice with no rule for it, and not on cubes', () => {
    for (const [id, height] of [
      ['rhombic', 5],
      ['cubic', 0],
    ] as const) {
      const world = build(id, (x, y) => x === 8 && y < 7);
      const reach = reachFrom(world, cellAtCube(world, 4, 2, 8), 40, free);
      const highest = Math.max(...[...reach.costs.keys()].map((cell) => cubeOf(world, cell)[1]));
      expect(highest - GROUND).toBe(height);
    }
  });

  test('every step up a wall costs a climb, and a route is made of neighbouring steps', () => {
    const world = build('rhombic', (x, y) => x === 8 && y < 7);
    const start = cellAtCube(world, 7, 2, 7);
    const reach = reachFrom(world, start, 40, free);
    const top = cellAtCube(world, 8, 7, 7);
    const path = reach.pathTo(top) ?? [];
    expect(path[0]).toBe(start);
    expect(path.at(-1)).toBe(top);
    expect(reach.costs.get(top)).toBe(4 * STEP.climb + STEP.walk);
    for (const [index, cell] of path.slice(1).entries()) {
      const reachable: number[] = [];
      stepsFrom(world, path[index] as number, (next) => reachable.push(next));
      expect(reachable).toContain(cell);
    }
  });

  test('stairs of one cube are ordinary steps on both lattices', () => {
    for (const id of ['cubic', 'rhombic'] as const) {
      const world = build(id, (x, y) => x > 4 && y <= x - 3 && y < 7);
      const reach = reachFrom(world, cellAtCube(world, 2, 2, 8), 14, free);
      expect([...reach.costs.keys()].some((cell) => cubeOf(world, cell)[1] === 7)).toBe(true);
    }
  });

  test('a doorway one cube wide is passable only where a cell happens to be, two wide always', () => {
    const through = (from: number, to: number) => {
      const world = build('rhombic', (x, y, z) => x === 8 && !(y === 2 && z >= from && z <= to));
      const reach = reachFrom(world, cellAtCube(world, 4, 2, 8), 60, free);
      return [...reach.costs.keys()].some((cell) => cubeOf(world, cell)[0] > 8);
    };
    expect(through(8, 8)).toBe(true);
    expect(through(9, 9)).toBe(false);
    expect(through(8, 9)).toBe(true);
    expect(through(9, 10)).toBe(true);
  });

  test('nobody steps into another, and long drops are refused', () => {
    const world = build('rhombic', (x, y) => x > 8 && y < 9);
    const edge = cellAtCube(world, 9, 9, 7);
    const reach = reachFrom(world, edge, 3, (cell) => cubeOf(world, cell)[0] === 11);
    for (const cell of reach.costs.keys()) {
      expect(cubeOf(world, cell)[0]).toBeLessThan(11);
      expect(cubeOf(world, cell)[1]).toBeGreaterThan(5);
    }
    // Straight down ends above a point where four floor cells meet, so it slides one cube aside.
    expect(cubeOf(world, fall(world, cellAtCube(world, 4, 9, 7)))).toEqual([3, 2, 7]);
  });
});

describe('sight and cover', () => {
  test('the shares of cover add up to 1 in every direction, on every lattice', () => {
    for (const id of LATTICE_IDS) {
      const world = build(id, () => true);
      const cell = world.space.index({ i: 5, j: 5, k: 5 });
      const directions: Vec[] = [
        [1, 0, 0],
        [0, -1, 0],
        [1, 1, 1],
        [0.3, -0.8, 0.45],
      ];
      for (const v of directions) expect(coverAgainst(world, cell, normalize(v))).toBeCloseTo(1, 9);
    }
  });

  test('low walls, high walls and high ground come out of the 12 faces', () => {
    const cover = (height: number, toward: Vec) => {
      const world = build('rhombic', (x, y) => x === 9 && y < 2 + height);
      return coverAgainst(world, cellAtCube(world, 8, 2, 8), normalize(toward));
    };
    const level: Vec = [1, 0, 0];
    const above: Vec = [1, 1, 0];
    expect([cover(0, level), cover(1, level), cover(3, level)].map((c) => c.toFixed(2))).toEqual([
      '0.25',
      '0.75',
      '1.00',
    ]);
    expect([cover(0, above), cover(1, above), cover(3, above)].map((c) => c.toFixed(2))).toEqual([
      '0.00',
      '0.25',
      '0.75',
    ]);
  });

  test('sight is mutual, passes over a low wall and round a corner by leaning, and stops at a wall', () => {
    const low = build('rhombic', (x, y) => x === 8 && y === 2);
    const high = build('rhombic', (x) => x === 8);
    const corner = build('rhombic', (x, _y, z) => x === 8 && z < 9);
    const at = (world: World, x: number, z: number) => cellAtCube(world, x, 2, z);
    expect(canSee(low, at(low, 7, 7), at(low, 12, 8))).toBe(true);
    expect(canSee(high, at(high, 7, 7), at(high, 12, 8))).toBe(false);
    expect(canSee(corner, at(corner, 7, 9), at(corner, 12, 4))).toBe(true);
    expect(canSee(corner, at(corner, 12, 4), at(corner, 7, 9))).toBe(true);
    expect(canSee(corner, at(corner, 7, 3), at(corner, 12, 4))).toBe(false);
  });
});

describe('structures', () => {
  test('a wall stands at any height, a beam only as far as its material holds', () => {
    const wall = build('rhombic', (x) => x === 8);
    expect(Math.max(...[...overhang(wall)].filter(Number.isFinite))).toBeLessThanOrEqual(0.5);
    expect(unsupported(wall)).toEqual([]);
    const beam = build('rhombic', (x, y, z) => (x === 3 && z < 4) || (y === 8 && z > 1 && z < 4));
    expect(unsupported(beam).length).toBeGreaterThan(0);
  });

  test('cutting a tower at its foot brings it down as rubble, and what is left stands', () => {
    for (const id of LATTICE_IDS) {
      const tower = build(id, (x, _y, z) => x > 5 && x < 9 && z > 5 && z < 9);
      expect(unsupported(tower)).toEqual([]);
      const cells = tower.cells.slice();
      for (let cell = 0; cell < cells.length; cell++)
        if ([2, 3].includes(cubeOf(tower, cell)[1])) cells[cell] = Fill.Air;
      const { world, fallen } = settle({ space: tower.space, cells });
      expect(fallen.length).toBeGreaterThan(20);
      expect(unsupported(world)).toEqual([]);
      expect(world.cells).toContain(Fill.Rubble);
      // The world given is not the one changed.
      expect(tower.cells).not.toContain(Fill.Rubble);
    }
  });

  test('a charge breaks weak material further out than tough material, and never the bedrock', () => {
    const crater = (fill: number) => {
      const world = build('rhombic', () => true, fill);
      const { world: after, broken } = explode(world, cellAtCube(world, 8, 3, 8), 3, 8);
      expect(broken.every((cell) => after.cells[cell] === Fill.Air && after.space.layer(cell) > 0)).toBe(true);
      return broken.length;
    };
    expect(crater(Fill.Wood)).toBeGreaterThan(crater(Fill.Metal));
    expect(crater(Fill.Metal)).toBeGreaterThan(0);
  });
});

describe('the arena', () => {
  test.each(LATTICE_IDS)('stands up, and can be walked from one side to the other, on %s', (id) => {
    const world = createArena(id);
    expect(unsupported(world).length).toBeLessThan(4);
    const reach = reachFrom(world, cellAtCube(world, 13, GROUND, 1), 60, free);
    expect(reach.costs.has(fall(world, cellAtCube(world, 13, GROUND, 26)))).toBe(true);
  });
});
