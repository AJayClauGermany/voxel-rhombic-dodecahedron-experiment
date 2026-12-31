import { EDGE, Lattice } from './lattice';
import { distance, scale, type Vec } from './polygon';
import { OUTSIDE, Space } from './space';

/**
 * Shows a `rhombic` world as ordinary cubes.
 *
 * The centres of the rhombic honeycomb are the black cubes of a 3D chessboard, and one of
 * its cells has the volume of two cubes: its own black one, and a sixth of each of the six
 * white ones around it. So the black cubes are drawn as the cells say, and each white cube
 * is drawn when the cells around it make it part of something:
 *
 *   at least 3 of its 6 cells are filled, two of them on opposite sides
 *
 * That makes floors and walls along the axes perfectly flat, with straight edges, and
 * leaves the inner corners of a room empty. White cubes are only a picture: no rule reads them.
 *
 * One case cannot be told from the cells: the outer corner of a crate and the inner corner
 * of a room both have exactly three filled cells around them, one per axis. There `authored`,
 * what the level's maker put at each cube, decides. It also gives white cubes their material.
 */
export class CubePicture {
  /** The chessboard, in units of one cube. Scale by `EDGE` to lay it over the rhombic space. */
  readonly board: Space;
  /** For each cube, its cell (black), or `OUTSIDE` (white). */
  private readonly owner: Int32Array;

  constructor(
    readonly space: Space,
    private readonly authored: ((x: number, y: number, z: number) => number) | null = null,
  ) {
    this.board = new Space(new Lattice('cubic'), space.width, space.depth * 2, space.layers);
    this.owner = new Int32Array(this.board.count).fill(OUTSIDE);
    for (let cell = 0; cell < space.count; cell++) {
      this.owner[this.board.indexAt(scale(space.center(cell), 1 / EDGE))] = cell;
    }
  }

  isOwn(cube: number): boolean {
    return this.owner[cube] !== OUTSIDE;
  }

  /** The filling of every cube, given that of every cell. `shown` leaves cells out. */
  fill(cells: Uint8Array, shown: (cell: number) => boolean): Uint8Array {
    const { board, owner } = this;
    const filling = (cube: number) => {
      const cell = cube === OUTSIDE ? OUTSIDE : (owner[cube] as number);
      return cell !== OUTSIDE && shown(cell) ? (cells[cell] as number) : 0;
    };
    const cubes = new Uint8Array(board.count);
    for (let cube = 0; cube < board.count; cube++) {
      if (this.isOwn(cube)) {
        cubes[cube] = filling(cube);
        continue;
      }
      let around = 0;
      let paired = false;
      let last = 0;
      for (const d of board.lattice.directions) {
        const next = board.neighbor(cube, d.index);
        const material = filling(next);
        if (!material) continue;
        around++;
        // Take the look of the cell above if there is one, so that grass stays on top.
        if (!last || d.rise > 0) last = material;
        if (filling(board.neighbor(cube, d.opposite))) paired = true;
      }
      if (around < 3) continue;
      const [x, y, z] = board.center(cube);
      const meant = this.authored?.(x, y, z) ?? 0;
      if (paired || meant) cubes[cube] = meant || last;
    }
    return cubes;
  }

  /** The filled cell a cube belongs to, seen from a point on its surface: itself, or the nearest that fills a white one. */
  cellOf(cube: number, near: Vec, filled: (cell: number) => boolean): number {
    if (this.isOwn(cube)) return this.owner[cube] as number;
    let best = OUTSIDE;
    let nearest = Number.POSITIVE_INFINITY;
    for (const d of this.board.lattice.directions) {
      const next = this.board.neighbor(cube, d.index);
      const cell = next === OUTSIDE ? OUTSIDE : (this.owner[next] as number);
      if (cell === OUTSIDE || !filled(cell)) continue;
      const away = distance(this.board.center(next), near);
      if (away < nearest) {
        nearest = away;
        best = cell;
      }
    }
    return best;
  }
}
