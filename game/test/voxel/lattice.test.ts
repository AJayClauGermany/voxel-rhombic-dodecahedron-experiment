import { describe, expect, test } from 'bun:test';
import { Lattice, LATTICE_IDS, type LatticeId, type Skin } from '../../src/voxel/rules/lattice';
import { distance, dot, length, polygonArea, scale, type Vec } from '../../src/voxel/rules/polygon';
import { OUTSIDE, Space } from '../../src/voxel/rules/space';

const SKINS: readonly Skin[] = ['cell', 'block'];
const each = LATTICE_IDS.map((id) => [id, new Lattice(id)] as const);

/** Volume of the solid whose surface is `faces`: a pyramid from the centre to each face. */
function volumeOf(lattice: Lattice, skin: Skin): number {
  return lattice.faces(skin).reduce((sum, face) => sum + (polygonArea(face.polygon) * face.offset) / 3, 0);
}

describe.each(each)('%s', (id: LatticeId, lattice: Lattice) => {
  test('has the neighbours its description promises, all equally far away', () => {
    const counts = [lattice.level.length, lattice.up.length, lattice.down.length];
    expect(counts).toEqual({ cubic: [4, 1, 1], rhombic: [4, 4, 4], rhombicHex: [6, 3, 3] }[id]);
    for (const d of lattice.directions) {
      expect(length(d.vector)).toBeCloseTo(1, 9);
      expect(lattice.directions[d.opposite]?.opposite).toBe(d.index);
    }
  });

  test('stepping is reversible and lands on the centre the direction points at, on every kind of layer and row', () => {
    for (let k = -3; k <= 3; k++) {
      for (let j = -2; j <= 2; j++) {
        const cell = { i: 1, j, k };
        expect(lattice.cellAt(lattice.center(cell))).toEqual(cell);
        for (const d of lattice.directions) {
          const next = lattice.neighbor(cell, d);
          const c = lattice.center(cell);
          expect(
            distance(lattice.center(next), [c[0] + d.vector[0], c[1] + d.vector[1], c[2] + d.vector[2]]),
          ).toBeLessThan(1e-9);
          expect(lattice.neighbor(next, lattice.directions[d.opposite] ?? d)).toEqual(cell);
        }
      }
    }
  });

  test.each(SKINS)(
    'the %s skin has one four-sided face per neighbour, facing outwards, and fills the volume',
    (skin) => {
      const faces = lattice.faces(skin);
      expect(faces.map((face) => face.direction)).toEqual(lattice.directions.map((d) => d.index));
      for (const face of faces) {
        expect(face.polygon).toHaveLength(4);
        expect(face.offset).toBeGreaterThan(0);
      }
      expect(volumeOf(lattice, skin)).toBeCloseTo(lattice.volume, 9);
    },
  );

  test.each(SKINS)('neighbouring %s faces coincide, so an inner face is never seen', (skin) => {
    for (const face of lattice.faces(skin)) {
      const d = lattice.directions[face.direction];
      const back = lattice.faces(skin)[d?.opposite ?? 0];
      const step = d?.vector ?? [0, 0, 0];
      for (const p of face.polygon) {
        const seen: Vec = [p[0] - step[0], p[1] - step[1], p[2] - step[2]];
        expect(Math.min(...(back?.polygon ?? []).map((q) => distance(q, seen)))).toBeLessThan(1e-9);
      }
    }
  });
});

test('the rhombic cell is a rhombic dodecahedron: 12 equal rhombi with diagonals in the ratio √2', () => {
  for (const id of ['rhombic', 'rhombicHex'] as const) {
    const faces = new Lattice(id).faces('cell');
    expect(faces).toHaveLength(12);
    for (const { polygon } of faces) {
      const [a, b, c, d] = polygon as [Vec, Vec, Vec, Vec];
      const diagonals = [distance(a, c), distance(b, d)].sort((x, y) => x - y) as [number, number];
      expect(diagonals[1] / diagonals[0]).toBeCloseTo(Math.SQRT2, 9);
      expect(distance(a, b)).toBeCloseTo(distance(b, c), 9);
    }
  }
});

test('a block shows the same 12 faces as a dodecahedron: 4 whole sides and 4 quarters above and below', () => {
  const faces = new Lattice('rhombic').faces('block');
  const areas = faces.map((face) => polygonArea(face.polygon));
  for (const [index, area] of areas.entries()) expect(area).toBeCloseTo(index < 4 ? Math.SQRT1_2 : 0.25, 9);
});

test('a space numbers its cells and knows where it ends', () => {
  const space = new Space(new Lattice('rhombicHex'), 4, 5, 6);
  expect(space.count).toBe(120);
  for (const index of [0, 37, 119]) {
    expect(space.index(space.cell(index))).toBe(index);
    expect(space.indexAt(space.center(index))).toBe(index);
  }
  for (const d of space.lattice.down) expect(space.neighbor(0, d.index)).toBe(OUTSIDE);
  const inside = space.index({ i: 2, j: 2, k: 2 });
  for (const d of space.lattice.directions) {
    const next = space.neighbor(inside, d.index);
    expect(space.neighbor(next, d.opposite)).toBe(inside);
    expect(dot(scale(d.unit, 1), d.vector)).toBeCloseTo(1, 9);
  }
});
