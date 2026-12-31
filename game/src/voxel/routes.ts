import { Vector3 } from '@synergy/engine';
import { isClinging, isSolid, type World } from './rules/movement';
import type { Stop } from './Trooper';
import type { VoxelView } from './VoxelView';

/** Which way the wall is that someone clinging at `cell` hangs on. */
function wallAt({ space, cells }: World, cell: number): Vector3 | null {
  for (const d of space.lattice.down) {
    if (!isSolid({ space, cells }, space.neighbor(cell, d.index))) continue;
    return new Vector3(d.vector[0], 0, d.vector[2]).normalized;
  }
  return null;
}

export function stopAt(world: World, view: VoxelView, cell: number): Stop {
  return { at: view.feet(cell), wall: isClinging(world, cell) ? wallAt(world, cell) : null };
}
