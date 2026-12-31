import { expect, test } from 'bun:test';
import { CubePicture } from '../../src/voxel/rules/cubes';
import { EDGE, Lattice } from '../../src/voxel/rules/lattice';
import { Space } from '../../src/voxel/rules/space';

const space = new Space(new Lattice('rhombic'), 10, 5, 10);
const picture = new CubePicture(space);
const { board } = picture;

function draw(filled: (x: number, y: number, z: number) => boolean) {
  const cells = Uint8Array.from(space.centers, ([x, y, z]) =>
    filled(Math.round(x / EDGE), Math.round(y / EDGE), Math.round(z / EDGE)) ? 1 : 0,
  );
  const cubes = picture.fill(cells, () => true);
  return { cells, at: (i: number, k: number, j: number) => cubes[board.index({ i, j, k })] };
}

test('half of the cubes are cells', () => {
  let own = 0;
  for (let cube = 0; cube < board.count; cube++) if (picture.isOwn(cube)) own++;
  expect(own).toBe(space.count);
  expect(board.count).toBe(space.count * 2);
});

test('a floor and walls along the axes are drawn flat, one cube thick, with the corners of the room left empty', () => {
  const { at } = draw((x, y, z) => y === 1 || (x === 2 && y < 8) || (z === 2 && y < 8));
  for (let a = 3; a < 9; a++) {
    for (let b = 3; b < 9; b++) {
      expect(at(a, 1, b)).toBe(1);
      if (b < 8) {
        expect(at(2, b, a)).toBe(1);
        expect(at(a, b, 2)).toBe(1);
      }
      if (b < 8) for (let c = 3; c < 9; c++) expect(at(a, b === 3 ? 2 : b, c)).toBe(0);
    }
  }
});

test('one cell alone is one cube, and a white cube is picked as the filled cell nearest the pointer', () => {
  const alone = draw((x, y, z) => x === 4 && y === 4 && z === 4);
  expect(alone.at(4, 4, 4)).toBe(1);
  expect(alone.at(5, 4, 4)).toBe(0);

  const floor = draw((_x, y) => y === 1);
  const white = board.index({ i: 4, k: 1, j: 4 });
  expect(picture.isOwn(white)).toBe(false);
  const cell = picture.cellOf(white, [4.4, 1.5, 4.1], (c) => floor.cells[c] === 1);
  expect(space.center(cell).map((v) => Math.round(v / EDGE))).toEqual([5, 1, 4]);
});

test('a crate has all its corners when the level says so, and a room keeps its corner empty', () => {
  const crate = (x: number, y: number, z: number) => x > 3 && x < 6 && y > 3 && y < 6 && z > 3 && z < 6;
  const cells = (filled: (x: number, y: number, z: number) => boolean) =>
    Uint8Array.from(space.centers, ([x, y, z]) =>
      filled(Math.round(x / EDGE), Math.round(y / EDGE), Math.round(z / EDGE)) ? 1 : 0,
    );
  const count = (cubes: Uint8Array) => cubes.reduce((sum, cube) => sum + (cube ? 1 : 0), 0);
  expect(count(picture.fill(cells(crate), () => true))).toBe(4);
  const told = new CubePicture(space, (x, y, z) => (crate(x, y, z) ? 1 : 0));
  expect(count(told.fill(cells(crate), () => true))).toBe(8);
});
