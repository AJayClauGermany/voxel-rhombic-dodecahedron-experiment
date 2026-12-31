/** A point or direction in world space: x right, y up, z forward (Unity's axes). */
export type Vec = readonly [x: number, y: number, z: number];

export const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: Vec): number => Math.sqrt(dot(a, a));
export const distance = (a: Vec, b: Vec): number => length(sub(a, b));
export const normalize = (a: Vec): Vec => scale(a, 1 / (length(a) || 1));
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const EPSILON = 1e-9;

/** The part of a convex polygon where `dot(p, normal) <= offset`. */
export function clip(polygon: readonly Vec[], normal: Vec, offset: number): Vec[] {
  const kept: Vec[] = [];
  polygon.forEach((a, index) => {
    const b = polygon[(index + 1) % polygon.length] as Vec;
    const da = dot(a, normal) - offset;
    const db = dot(b, normal) - offset;
    if (da <= EPSILON) kept.push(a);
    if ((da < -EPSILON && db > EPSILON) || (da > EPSILON && db < -EPSILON)) {
      kept.push(add(a, scale(sub(b, a), da / (da - db))));
    }
  });
  return kept.filter((p, index) => distance(p, kept[(index + 1) % kept.length] as Vec) > 1e-6);
}

/** A large square on the plane through `point` facing `normal`, to be clipped into a face. */
export function planePolygon(point: Vec, normal: Vec, size = 10): Vec[] {
  const helper: Vec = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = scale(normalize(cross(normal, helper)), size);
  const v = scale(normalize(cross(normal, u)), size);
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  return corners.map(([a, b]) => add(point, add(scale(u, a), scale(v, b))));
}

/** Orders a convex polygon the way a mesh here wants it: clockwise seen from the side `normal` points to. */
export function faceToward(polygon: readonly Vec[], normal: Vec): Vec[] {
  const [a, b, c] = polygon as [Vec, Vec, Vec];
  return dot(cross(sub(b, a), sub(c, a)), normal) >= 0 ? [...polygon] : [...polygon].reverse();
}

export function polygonArea(polygon: readonly Vec[]): number {
  let total: Vec = [0, 0, 0];
  const origin = polygon[0] as Vec;
  for (let i = 1; i + 1 < polygon.length; i++) {
    total = add(total, cross(sub(polygon[i] as Vec, origin), sub(polygon[i + 1] as Vec, origin)));
  }
  return length(total) / 2;
}

export function centroid(polygon: readonly Vec[]): Vec {
  return scale(
    polygon.reduce((sum, p) => add(sum, p), [0, 0, 0] as Vec),
    1 / polygon.length,
  );
}
