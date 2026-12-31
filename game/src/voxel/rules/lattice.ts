import {
  centroid,
  clip,
  distance,
  dot,
  faceToward,
  length,
  normalize,
  planePolygon,
  scale,
  sub,
  type Vec,
} from './polygon';

/**
 * Ways to divide space into identical cells. Everything else in the experiment (movement,
 * sight, cover, collapse, meshes) is written against this one description, so the same
 * game runs on each and they can be compared.
 *
 *   cubic       cubes, 6 neighbours: the usual voxel grid, and the baseline here
 *   rhombic     rhombic dodecahedra, 12 neighbours, standing on a square layer:
 *               4 beside, 4 above, 4 below
 *   rhombicHex  the same honeycomb tipped onto a triangular layer:
 *               6 beside, 3 above, 3 below
 *
 * The two rhombic ones are the same honeycomb (its centres are the face-centred cubic
 * lattice) seen with a different axis pointing up. That choice decides how it plays.
 */
export type LatticeId = 'cubic' | 'rhombic' | 'rhombicHex';

export const LATTICE_IDS: readonly LatticeId[] = ['cubic', 'rhombic', 'rhombicHex'];

/**
 * How a cell is drawn. The rules never read this: they see only neighbours.
 *
 *   cell   the cell's true shape (a cube, or a rhombic dodecahedron)
 *   block  a box (or a hexagonal prism for `rhombicHex`) in place of the true shape
 */
export type Skin = 'cell' | 'block';

/** A cell: `i` and `j` within its layer, `k` the layer (up). Every whole-number triple is a cell. */
export interface Cell {
  readonly i: number;
  readonly j: number;
  readonly k: number;
}

/** One of the steps from a cell to a neighbour it shares a face with. */
export interface Direction {
  readonly index: number;
  /** From the cell's centre to the neighbour's. */
  readonly vector: Vec;
  readonly unit: Vec;
  /** Layers gained: 1 up, 0 level, -1 down. */
  readonly rise: -1 | 0 | 1;
  /** Index of the step back. */
  readonly opposite: number;
}

/** The part of a cell's surface it shares with the neighbour in one direction. */
export interface Face {
  readonly direction: number;
  /** Relative to the cell's centre, clockwise seen from outside. */
  readonly polygon: readonly Vec[];
  readonly normal: Vec;
  /** Distance from the centre to the face's plane. */
  readonly offset: number;
  readonly center: Vec;
}

const HEX_ROW = Math.sqrt(3) / 2;
/** The edge of the small cubes behind `rhombic`: the length that puts all 12 neighbours 1 apart. */
export const EDGE = Math.SQRT1_2;
const HEX_LAYER = Math.sqrt(2 / 3);

const mod = (value: number, by: number) => ((value % by) + by) % by;

/** Where each layer of the hex lattice sits relative to the one below, as (x, z). Repeats every 3 layers. */
const HEX_SHIFTS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.5, HEX_ROW / 3],
  [0, (HEX_ROW * 2) / 3],
];

/**
 * World distance from one `i`, `k` and `j` to the next, as (x, y, z). For `rhombic`, think of
 * a 3D chessboard of small cubes, `EDGE` wide: its cells are the black ones. Going along
 * `j` therefore skips every second cube.
 */
const SPACING: Record<LatticeId, Vec> = {
  cubic: [1, 1, 1],
  rhombic: [EDGE, EDGE, EDGE * 2],
  rhombicHex: [1, HEX_LAYER, HEX_ROW],
};

const LEVEL_STEPS: Record<LatticeId, readonly Vec[]> = {
  cubic: [
    [1, 0, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, 0, -1],
  ],
  rhombic: [
    [EDGE, 0, EDGE],
    [-EDGE, 0, EDGE],
    [-EDGE, 0, -EDGE],
    [EDGE, 0, -EDGE],
  ],
  rhombicHex: [
    [1, 0, 0],
    [0.5, 0, HEX_ROW],
    [-0.5, 0, HEX_ROW],
    [-1, 0, 0],
    [-0.5, 0, -HEX_ROW],
    [0.5, 0, -HEX_ROW],
  ],
};

const UP_STEPS: Record<LatticeId, readonly Vec[]> = {
  cubic: [[0, 1, 0]],
  rhombic: [
    [EDGE, EDGE, 0],
    [0, EDGE, EDGE],
    [-EDGE, EDGE, 0],
    [0, EDGE, -EDGE],
  ],
  rhombicHex: [
    [0.5, HEX_LAYER, HEX_ROW / 3],
    [-0.5, HEX_LAYER, HEX_ROW / 3],
    [0, HEX_LAYER, (-HEX_ROW * 2) / 3],
  ],
};

export class Lattice {
  /** Vertical distance between layers. Neighbours within a layer are always 1 apart. */
  readonly layerHeight: number;
  readonly directions: readonly Direction[];
  /** The directions that go up, level and down. */
  readonly up: readonly Direction[];
  readonly level: readonly Direction[];
  readonly down: readonly Direction[];

  /** World distance between consecutive `i` (x), `k` (y) and `j` (z). */
  readonly spacing: Vec;

  private readonly shapes: Record<Skin, readonly Face[]>;

  constructor(readonly id: LatticeId) {
    this.spacing = SPACING[id];
    this.layerHeight = this.spacing[1];
    const up = UP_STEPS[id];
    const vectors = [...LEVEL_STEPS[id], ...up, ...up.map((v) => scale(v, -1))];
    this.directions = vectors.map((vector, index) => ({
      index,
      vector,
      unit: normalize(vector),
      rise: vector[1] > 0.01 ? 1 : vector[1] < -0.01 ? -1 : 0,
      opposite: vectors.findIndex((other) => distance(other, scale(vector, -1)) < 1e-6),
    }));
    this.up = this.directions.filter((d) => d.rise === 1);
    this.level = this.directions.filter((d) => d.rise === 0);
    this.down = this.directions.filter((d) => d.rise === -1);
    this.shapes = { cell: this.cellFaces(), block: this.blockFaces() };
  }

  /** World position of a cell's centre. */
  center({ i, j, k }: Cell): Vec {
    switch (this.id) {
      case 'cubic':
        return [i, k, j];
      case 'rhombic':
        return [i * EDGE, k * EDGE, (j * 2 + mod(i + k, 2)) * EDGE];
      case 'rhombicHex': {
        const [x, z] = HEX_SHIFTS[mod(k, 3)] as readonly [number, number];
        return [i + mod(j, 2) * 0.5 + x, k * HEX_LAYER, j * HEX_ROW + z];
      }
    }
  }

  /** The cell whose centre is nearest to a point: the cell the point is in. */
  cellAt(point: Vec): Cell {
    switch (this.id) {
      case 'cubic':
        return { i: Math.round(point[0]), j: Math.round(point[2]), k: Math.round(point[1]) };
      case 'rhombic': {
        // The nearest small cube, or, when that is a white one, the black one across its nearest face.
        const p = point.map((value) => value / EDGE) as [number, number, number];
        const cube = p.map((value) => Math.round(value)) as [number, number, number];
        if (mod(cube[0] + cube[1] + cube[2], 2) === 1) {
          const off = p.map((value, axis) => value - (cube[axis] as number));
          const axis = off.reduce(
            (best, value, at) => (Math.abs(value) > Math.abs(off[best] ?? 0) + 1e-9 ? at : best),
            0,
          );
          cube[axis] = (cube[axis] as number) + ((off[axis] as number) < 0 ? -1 : 1);
        }
        const [i, k, z] = cube;
        return { i, j: (z - mod(i + k, 2)) / 2, k };
      }
      case 'rhombicHex':
        return this.nearestHex(point);
    }
  }

  private nearestHex(point: Vec): Cell {
    const layer = Math.round(point[1] / HEX_LAYER);
    let best: Cell = { i: 0, j: 0, k: layer };
    let nearest = Number.POSITIVE_INFINITY;
    for (let k = layer - 1; k <= layer + 1; k++) {
      const [x, z] = HEX_SHIFTS[mod(k, 3)] as readonly [number, number];
      const row = Math.round((point[2] - z) / HEX_ROW);
      for (let j = row - 1; j <= row + 1; j++) {
        const candidate = { i: Math.round(point[0] - x - mod(j, 2) * 0.5), j, k };
        const away = distance(this.center(candidate), point);
        if (away < nearest - 1e-9) {
          nearest = away;
          best = candidate;
        }
      }
    }
    return best;
  }

  neighbor(cell: Cell, direction: Direction): Cell {
    const c = this.center(cell);
    const v = direction.vector;
    return this.cellAt([c[0] + v[0], c[1] + v[1], c[2] + v[2]]);
  }

  /** The faces of a cell, one per direction, for a way of drawing it. */
  faces(skin: Skin): readonly Face[] {
    return this.shapes[skin];
  }

  /** Volume of one cell. Every skin of a lattice fills the same volume. */
  get volume(): number {
    return this.spacing[0] * this.spacing[1] * this.spacing[2];
  }

  /** The cell's true shape: all points nearer to its centre than to any neighbour's. */
  private cellFaces(): Face[] {
    return this.directions.map((d) => {
      const middle = scale(d.vector, 0.5);
      let polygon: readonly Vec[] = planePolygon(middle, d.unit);
      for (const other of this.directions) {
        if (other !== d) polygon = clip(polygon, other.unit, length(other.vector) / 2);
      }
      return this.face(d, polygon, d.unit);
    });
  }

  /**
   * An upright prism over the cell's footprint, cut so that each piece of its surface
   * belongs to one direction: a side for each level neighbour, and the piece of the top (or
   * bottom) under each upper (or lower) one. The layers above and below are shifted, so
   * each covers only part of the top: a quarter of a square, a third of a hexagon.
   */
  private blockFaces(): Face[] {
    const half = this.layerHeight / 2;
    return this.directions.map((d) => {
      const normal: Vec = d.rise === 0 ? d.unit : [0, d.rise, 0];
      const point: Vec = d.rise === 0 ? scale(d.vector, 0.5) : [0, d.rise * half, 0];
      let polygon: readonly Vec[] = planePolygon(point, normal);
      for (const side of this.level) {
        if (side === d) continue;
        polygon = clip(polygon, side.unit, 0.5);
        // The upper block's own footprint, shifted by the step that leads to it.
        if (d.rise !== 0) polygon = clip(polygon, side.unit, 0.5 + dot(d.vector, side.unit));
      }
      if (d.rise === 0) {
        polygon = clip(polygon, [0, 1, 0], half);
        polygon = clip(polygon, [0, -1, 0], half);
      }
      return this.face(d, polygon, normal);
    });
  }

  private face(direction: Direction, polygon: readonly Vec[], normal: Vec): Face {
    return {
      direction: direction.index,
      polygon: faceToward(polygon, normal),
      normal,
      offset: dot(polygon[0] as Vec, normal),
      center: centroid(polygon),
    };
  }

  /** The direction whose heading is closest to `vector`. */
  directionToward(vector: Vec): Direction {
    let best = this.directions[0] as Direction;
    for (const d of this.directions) if (dot(d.unit, vector) > dot(best.unit, vector)) best = d;
    return best;
  }

  /** Straight-line distance between two cells' centres. */
  distance(a: Cell, b: Cell): number {
    return length(sub(this.center(a), this.center(b)));
  }
}
