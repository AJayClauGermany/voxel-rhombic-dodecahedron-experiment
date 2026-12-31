import { Fill, type FillId } from './materials';
import type { Vec } from './polygon';
import type { Space } from './space';

/** What fills the world at a point. The same function carves the same shape on every lattice. */
export type Shape = (point: Vec) => FillId;

/** Fills a space from a shape, by asking about the middle of each cell. */
export function carve(space: Space, shape: Shape): Uint8Array {
  return Uint8Array.from(space.centers, (center) => shape(center));
}

export type ExhibitId = 'neighbours' | 'hills' | 'walls' | 'ball';

export const EXHIBIT_SIZE: Vec = [16, 9, 16];
const MIDDLE: Vec = [EXHIBIT_SIZE[0] / 2 - 0.5, 0, EXHIBIT_SIZE[2] / 2 - 0.5];

/** Exactly one sheet of cells of the rhombic lattice; on the others, one or none. */
const THICKNESS = 0.99;

const hills: Shape = ([x, y, z]) => {
  const height = 3 + 1.5 * Math.sin(x * 0.55) + 1.4 * Math.cos(z * 0.5 + x * 0.15);
  if (y > height) return Fill.Air;
  return y > height - 0.9 ? Fill.Grass : y > height - 2.2 ? Fill.Dirt : Fill.Rock;
};

/** Two walls along the axes and one at 45 degrees, each one cell thick: which way can a wall run and stay flat? */
const walls: Shape = ([x, y, z]) => {
  if (y < 0.4) return Fill.Grass;
  if (y > 4.6) return Fill.Air;
  const dx = x - MIDDLE[0];
  const dz = z - MIDDLE[2];
  const door = y < 2.6;
  if (Math.abs(dz - 5) < THICKNESS / 2 && Math.abs(dx) < 6 && !(door && Math.abs(dx - 2) < 1)) return Fill.Brick;
  if (Math.abs(dx + 6) < THICKNESS / 2 && dz > -4 && dz < 5.4) return Fill.Brick;
  const across = (dx - dz) * Math.SQRT1_2;
  const along = (dx + dz) * Math.SQRT1_2;
  if (Math.abs(across - 3.6) < THICKNESS / 2 && Math.abs(along + 1) < 4) return Fill.Rock;
  return Fill.Air;
};

const ball: Shape = ([x, y, z]) => {
  const [dx, dy, dz] = [x - MIDDLE[0], y - 4.3, z - MIDDLE[2]];
  return dx * dx + dy * dy + dz * dz < 3.9 * 3.9 ? Fill.Metal : Fill.Air;
};

/** One cell in the middle of the space, with every cell it touches. */
function neighbours(space: Space): Uint8Array {
  const cells = new Uint8Array(space.count);
  const center = centerCell(space);
  cells[center] = Fill.Metal;
  for (const d of space.lattice.directions) {
    cells[space.neighbor(center, d.index)] = d.rise === 0 ? Fill.Wood : d.rise > 0 ? Fill.Grass : Fill.Brick;
  }
  return cells;
}

export function centerCell(space: Space): number {
  return space.indexAt([MIDDLE[0], 4.3, MIDDLE[2]]);
}

export function buildExhibit(space: Space, id: ExhibitId): Uint8Array {
  if (id === 'neighbours') return neighbours(space);
  return carve(space, { hills, walls, ball }[id]);
}
