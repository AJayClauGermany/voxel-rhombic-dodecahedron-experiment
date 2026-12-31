import type { Cell, Direction, Face, Lattice, Skin } from './lattice';
import { distance, dot, scale, sub, type Vec } from './polygon';
import { OUTSIDE, type Space } from './space';

const EPSILON = 1e-9;

/** The faces a ray leaves a cell through: one, or several when it passes exactly along an edge or corner. */
interface Exit {
  at: number;
  faces: Face[];
}

/**
 * Where a ray leaves the cell centred on `center`. This is the only geometry a voxel walk
 * needs, and it is the same for every lattice: the nearest face plane ahead. In the block
 * skin several faces share the top plane; the piece whose middle is nearest is the one hit.
 */
function exitOf(faces: readonly Face[], center: Vec, origin: Vec, heading: Vec): Exit {
  const from = sub(origin, center);
  let at = Number.POSITIVE_INFINITY;
  let hit: Face[] = [];
  for (const face of faces) {
    const speed = dot(face.normal, heading);
    if (speed <= EPSILON) continue;
    const t = (face.offset - dot(from, face.normal)) / speed;
    if (t < at - EPSILON) {
      at = t;
      hit = [face];
    } else if (t <= at + EPSILON) hit.push(face);
  }
  if (hit.length < 2) return { at, faces: hit };
  const point: Vec = [from[0] + heading[0] * at, from[1] + heading[1] * at, from[2] + heading[2] * at];
  const nearest = Math.min(...hit.map((face) => distance(face.center, point)));
  // Faces on one plane compete by distance; faces on different planes really are both touched.
  const flat = hit.every((face) => dot(face.normal, (hit[0] as Face).normal) > 1 - EPSILON);
  if (flat) hit = hit.filter((face) => distance(face.center, point) <= nearest + EPSILON);
  return { at, faces: hit };
}

/** What a line between two cells met on the way. */
export interface Line {
  clear: boolean;
  /** The line ran exactly along an edge or through a corner, so which cells it crosses is a matter of taste. */
  ambiguous: boolean;
  /** The first cell in the way, or `OUTSIDE`. */
  blocker: number;
}

/**
 * Walks from the centre of one cell to the centre of another. The ends never block. Where
 * the line touches an edge or corner it takes an open cell if there is one, so sight
 * passes a corner it only grazes; and it always walks from the lower-numbered cell, so
 * that A sees B exactly when B sees A.
 */
export function lineBetween(space: Space, a: number, b: number, solid: (cell: number) => boolean, skin: Skin): Line {
  const start = Math.min(a, b);
  const goal = Math.max(a, b);
  const origin = space.center(start);
  const heading = sub(space.center(goal), origin);
  const faces = space.lattice.faces(skin);
  let ambiguous = false;
  let cell = start;
  for (let steps = 0; cell !== goal && steps < 1000; steps++) {
    const exit = exitOf(faces, space.center(cell), origin, heading);
    if (exit.at >= 1) break;
    if (exit.faces.length > 1) ambiguous = true;
    const options = exit.faces.map((face) => space.neighbor(cell, face.direction)).filter((next) => next !== OUTSIDE);
    const next = options.find((option) => option === goal || !solid(option)) ?? options[0];
    if (next === undefined) break;
    if (next !== goal && solid(next)) return { clear: false, ambiguous, blocker: next };
    cell = next;
  }
  return { clear: true, ambiguous, blocker: OUTSIDE };
}

export interface Hit {
  cell: number;
  /** The step from the cell hit to the empty one in front of it: where something built here would go. */
  toward: Direction;
  /** The way the face hit is turned. */
  normal: Vec;
  distance: number;
}

/**
 * The first solid cell a ray meets, using the shape the cells are drawn with, so that a
 * click picks what is under the pointer. The ray may start outside the space.
 */
export function pick(
  space: Space,
  solid: (cell: number) => boolean,
  skin: Skin,
  origin: Vec,
  heading: Vec,
  reach = 200,
): Hit | null {
  const lattice: Lattice = space.lattice;
  const faces = lattice.faces(skin);
  // The cell nearest the origin may not be the block that contains it (blocks are not the
  // nearest-centre shapes), but its exit is at most a cell off, and the camera is far away.
  let cell: Cell = lattice.cellAt(origin);
  for (let steps = 0; steps < 2000; steps++) {
    const exit = exitOf(faces, lattice.center(cell), origin, heading);
    const face = exit.faces[0];
    if (!face || exit.at > reach) return null;
    const direction = lattice.directions[face.direction] as Direction;
    cell = lattice.neighbor(cell, direction);
    const index = space.index(cell);
    if (index !== OUTSIDE && solid(index)) {
      return {
        cell: index,
        toward: lattice.directions[direction.opposite] as Direction,
        normal: scale(face.normal, -1),
        distance: exit.at,
      };
    }
    if (cell.k < -1 && heading[1] < 0) return null;
  }
  return null;
}
