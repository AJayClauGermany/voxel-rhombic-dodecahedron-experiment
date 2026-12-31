import { describe, expect, test } from 'bun:test';
import { Lattice, LATTICE_IDS } from '../../src/voxel/rules/lattice';
import { add, normalize, scale, sub } from '../../src/voxel/rules/polygon';
import { lineBetween, pick } from '../../src/voxel/rules/ray';
import { Space } from '../../src/voxel/rules/space';

describe.each(LATTICE_IDS.map((id) => [id, new Space(new Lattice(id), 9, 9, 9)] as const))('%s', (_id, space) => {
  const middle = space.index({ i: 4, j: 4, k: 4 });

  test('an empty space blocks nothing, and one filled cell blocks the line through it both ways', () => {
    for (const d of space.lattice.directions) {
      const wall = space.neighbor(middle, d.index);
      const beyond = space.neighbor(wall, d.index);
      expect(lineBetween(space, middle, beyond, () => false, 'cell').clear).toBe(true);
      const line = lineBetween(space, middle, beyond, (cell) => cell === wall, 'cell');
      expect(line).toMatchObject({ clear: false, blocker: wall });
      expect(lineBetween(space, beyond, middle, (cell) => cell === wall, 'cell').clear).toBe(false);
    }
  });

  test.each(['cell', 'block'] as const)(
    'a ray at the middle of a visible %s face picks that cell and that face',
    (skin) => {
      for (const face of space.lattice.faces(skin)) {
        const target = add(space.center(middle), face.center);
        const slant = normalize(add(face.normal, [0.05, 0.03, 0.04]));
        const origin = add(target, scale(slant, 30));
        const hit = pick(space, (cell) => cell === middle, skin, origin, normalize(sub(target, origin)));
        expect(hit?.cell).toBe(middle);
        expect(hit?.toward.index).toBe(face.direction);
        expect(hit?.distance).toBeCloseTo(30, 6);
      }
    },
  );

  test('a ray that misses returns null', () => {
    expect(pick(space, () => true, 'block', [-5, 20, -5], [0, 1, 0], 40)).toBeNull();
    expect(pick(space, () => false, 'block', [4, 20, 4], [0, -1, 0])).toBeNull();
  });
});
