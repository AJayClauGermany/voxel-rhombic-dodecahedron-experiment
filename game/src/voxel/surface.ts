import { Color, Mesh, Vector3 } from '@synergy/engine';
import type { Face, Lattice, Skin } from './rules/lattice';
import { add, distance, dot, length, scale, sub, type Vec } from './rules/polygon';
import { OUTSIDE, type Space } from './rules/space';

export interface SurfaceOptions {
  skin: Skin;
  /** Which cells to draw. */
  shown: (cell: number) => boolean;
  color: (cell: number, direction: number) => Color;
  /** Moves every cell away from this point by `apart` times its distance, to look inside. */
  explode?: { from: Vec; apart: number };
}

/**
 * For each corner of each face, the cells that touch the corner on the outer side of the
 * face, as steps to walk from the cell. How many are filled is how dark the corner is:
 * the usual baked ambient occlusion of voxel games, for a cell of any shape.
 */
type Corners = readonly (readonly (readonly number[])[])[];

function cornersOf(lattice: Lattice, skin: Skin): Corners[] {
  // Every cell within three steps, with one way to walk there.
  const reached: { at: Vec; path: readonly number[] }[] = [{ at: [0, 0, 0], path: [] }];
  for (let from = 0; from < reached.length; from++) {
    const { at, path } = reached[from] as (typeof reached)[0];
    if (path.length === 3) break;
    for (const d of lattice.directions) {
      const next = add(at, d.vector);
      if (!reached.some((r) => distance(r.at, next) < 1e-6)) reached.push({ at: next, path: [...path, d.index] });
    }
  }
  const faces = lattice.faces(skin);
  const touches = (center: Vec, p: Vec) => faces.every((f) => dot(sub(p, center), f.normal) <= f.offset + 1e-6);
  return faces.map((face) =>
    face.polygon.map((corner) =>
      reached
        .filter((r) => r.path.length > 0 && touches(r.at, corner) && dot(sub(r.at, corner), face.normal) > 1e-6)
        .map((r) => r.path),
    ),
  );
}

/** Builds the visible surface of the filled cells: one quad where a shown cell meets one that is not. */
export class SurfaceBuilder {
  private readonly corners: Record<Skin, Corners[]>;

  constructor(readonly space: Space) {
    this.corners = { cell: cornersOf(space.lattice, 'cell'), block: cornersOf(space.lattice, 'block') };
  }

  private walk(cell: number, path: readonly number[]): number {
    let at = cell;
    for (const step of path) {
      if (at === OUTSIDE) return OUTSIDE;
      at = this.space.neighbor(at, step);
    }
    return at;
  }

  /** Writes the surface into `mesh`. Detach the mesh from its MeshFilter first: each array assigned redraws it. */
  build(mesh: Mesh, options: SurfaceOptions): number {
    const { space } = this;
    const { skin, shown, color, explode } = options;
    const faces = space.lattice.faces(skin);
    const corners = this.corners[skin];
    const vertices: Vector3[] = [];
    const normals: Vector3[] = [];
    const colors: Color[] = [];
    const triangles: number[] = [];
    const facing = faces.map((face) => new Vector3(...face.normal));

    for (let cell = 0; cell < space.count; cell++) {
      if (!shown(cell)) continue;
      let center = space.center(cell);
      if (explode) center = add(center, scale(sub(center, explode.from), explode.apart));
      for (const face of faces) {
        const next = space.neighbor(cell, face.direction);
        if (!explode?.apart && (next === OUTSIDE ? space.layer(cell) === 0 && face.normal[1] < 0 : shown(next)))
          continue;
        const base = color(cell, face.direction);
        const first = vertices.length;
        const light = face.polygon.map((_, corner) => {
          const paths = corners[face.direction]?.[corner] ?? [];
          if (explode?.apart) return 1;
          let filled = 0;
          for (const path of paths) {
            const at = this.walk(cell, path);
            if (at !== OUTSIDE && shown(at)) filled++;
          }
          return 1 - 0.55 * (filled / Math.max(1, paths.length));
        });
        face.polygon.forEach((p, corner) => {
          vertices.push(new Vector3(center[0] + p[0], center[1] + p[1], center[2] + p[2]));
          normals.push(facing[face.direction] as Vector3);
          const shade = light[corner] as number;
          colors.push(new Color(base.r * shade, base.g * shade, base.b * shade, 1));
        });
        triangles.push(...split(face, light).map((corner) => first + corner));
      }
    }
    mesh.vertices = vertices;
    mesh.normals = normals;
    mesh.colors = colors;
    mesh.triangles = triangles;
    return triangles.length / 3;
  }
}

/** Splits a four-sided face along the diagonal with the more even light, so shadows in corners look the same on every side. */
function split(face: Face, light: readonly number[]): readonly number[] {
  const [a, b, c, d] = light as [number, number, number, number];
  const [p, q, r, s] = face.polygon as [Vec, Vec, Vec, Vec];
  const even = Math.abs(a - c) - Math.abs(b - d);
  const along = Math.abs(even) > 1e-6 ? even < 0 : length(sub(p, r)) <= length(sub(q, s)) + 1e-6;
  return along ? [0, 1, 2, 0, 2, 3] : [1, 2, 3, 1, 3, 0];
}
