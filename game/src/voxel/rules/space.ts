import type { Cell, Lattice } from './lattice';
import type { Vec } from './polygon';

/** No cell: the neighbour of a cell on the edge, or a point outside. */
export const OUTSIDE = -1;

/**
 * A finite box of cells, each known by one number, with every neighbour looked up once and
 * kept in a table. Searches and meshes over thousands of cells then do no geometry at
 * all, and cost the same on every lattice (per neighbour).
 *
 * It holds no contents: what fills the cells is an array beside it, one entry per cell.
 */
export class Space {
  readonly count: number;
  readonly directionCount: number;
  /** World position of each cell's centre. */
  readonly centers: readonly Vec[];
  /** `directionCount` entries per cell: the neighbour's number, or `OUTSIDE`. */
  private readonly table: Int32Array;

  constructor(
    readonly lattice: Lattice,
    readonly width: number,
    readonly depth: number,
    readonly layers: number,
  ) {
    this.count = width * depth * layers;
    this.directionCount = lattice.directions.length;
    this.centers = Array.from({ length: this.count }, (_, index) => lattice.center(this.cell(index)));
    this.table = new Int32Array(this.count * this.directionCount);
    for (let index = 0; index < this.count; index++) {
      const cell = this.cell(index);
      for (const d of lattice.directions) {
        this.table[index * this.directionCount + d.index] = this.index(lattice.neighbor(cell, d));
      }
    }
  }

  /** A space covering about `size` world units, whatever the lattice, so that worlds can be compared. */
  static covering(lattice: Lattice, size: Vec): Space {
    const [x, y, z] = lattice.spacing;
    return new Space(lattice, Math.round(size[0] / x), Math.round(size[2] / z), Math.round(size[1] / y));
  }

  index(cell: Cell): number {
    const { i, j, k } = cell;
    if (i < 0 || j < 0 || k < 0 || i >= this.width || j >= this.depth || k >= this.layers) return OUTSIDE;
    return i + this.width * (j + this.depth * k);
  }

  cell(index: number): Cell {
    return {
      i: index % this.width,
      j: Math.trunc(index / this.width) % this.depth,
      k: this.layer(index),
    };
  }

  layer(index: number): number {
    return Math.trunc(index / (this.width * this.depth));
  }

  center(index: number): Vec {
    return this.centers[index] as Vec;
  }

  neighbor(index: number, direction: number): number {
    return this.table[index * this.directionCount + direction] as number;
  }

  /** The cell containing a world point, or `OUTSIDE`. */
  indexAt(point: Vec): number {
    return this.index(this.lattice.cellAt(point));
  }
}
