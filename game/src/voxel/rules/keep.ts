import { GROUND, type MapAt } from './arena';
import { Fill, type FillId } from './materials';

/** Walls of the keep, in cubes: outer faces at these x and z, a floor halfway up, a roof to stand on. */
const WALL = { from: 9, to: 18 } as const;
const FLOOR = 5;
export const ROOF = 8;
/** Middle of the roof, where the flag stands. */
export const FLAG_AT = [14, ROOF + 1, 14] as const;

const between = (value: number, from: number, to: number) => value >= from && value <= to;

/**
 * A keep on open ground, for the assault: one door, one way up inside (stairs along the
 * east wall, then along the west one), and a flag on the roof. Things to hide behind lie on the
 * way there. Described in cubes, like `arenaAt`.
 */
export const keepAt: MapAt = (x, y, z) => keep(x, y, z, true);

/** The same keep with its door walled up: the only way in is over the walls, or through them. */
export const sealedKeepAt: MapAt = (x, y, z) => keep(x, y, z, false);

function keep(x: number, y: number, z: number, door: boolean): FillId {
  if (y === 0) return Fill.Rock;
  if (y < GROUND) return Fill.Grass;
  const { from, to } = WALL;
  if (between(x, from, to) && between(z, from, to) && y <= ROOF + 1) return insideKeep(x, y, z, door);

  // Low walls and crates, the same towards every side.
  const [dx, dz] = [Math.abs(x - 13.5), Math.abs(z - 13.5)];
  const [near, far] = [Math.min(dx, dz), Math.max(dx, dz)];
  if (y === GROUND && between(far, 7.5, 7.5) && between(near, 2, 5)) return Fill.Dirt;
  if (y <= GROUND + 1 && between(far, 9, 11) && between(near, 5.5, 6.5)) return Fill.Metal;
  if (y === GROUND && between(far, 10.5, 10.5) && near < 3) return Fill.Dirt;
  return Fill.Air;
}

function insideKeep(x: number, y: number, z: number, door: boolean): FillId {
  const { from, to } = WALL;
  const edge = x === from || x === to || z === from || z === to;
  // A parapet with gaps, wide enough for the grid of every second cube.
  if (y === ROOF + 1) return edge && (x + z) % 5 < 3 ? Fill.Rock : Fill.Air;
  if (edge) {
    if (door && z === from && between(x, 13, 14) && y < FLOOR) return Fill.Air;
    // Windows on the upper floor, one towards each side.
    if (door && y === FLOOR + 1 && (between(x, 13, 14) || between(z, 13, 14))) return Fill.Air;
    return Fill.Rock;
  }
  // Stairs: up along the east wall going north, then along the west wall going south.
  if (between(x, 16, 17) && y <= FLOOR && z >= 11 && y <= z - 9) return Fill.Wood;
  if (between(x, 10, 11) && between(y, FLOOR + 1, ROOF) && y <= FLOOR + 16 - z && z >= 13) return Fill.Wood;
  if (y === FLOOR) return between(x, 16, 17) && between(z, 10, 13) ? Fill.Air : Fill.Metal;
  if (y === ROOF) return between(x, 10, 11) && between(z, 14, 17) ? Fill.Air : Fill.Metal;
  if (between(x, 13, 14) && between(z, 13, 14)) return Fill.Rock;
  return Fill.Air;
}
