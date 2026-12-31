import { Observable } from '@synergy/engine';
import type { LatticeId } from '../rules/lattice';
import type { Look } from '../VoxelView';

export type Tool = 'move' | 'exposure' | 'charge';

export interface FieldworkState {
  lattice: LatticeId;
  look: Look;
  tool: Tool;
  /** Steps the trooper may spend. */
  budget: number;
  /** Highest layer drawn, to look into the house. */
  cut: number;
  layers: number;
  reachable: number;
  /** What the last charge did. */
  blast: { broken: number; fallen: number } | null;
  /** The cell under the pointer. */
  pointed: { cost: number | null; footing: number; exposure: number | null } | null;
}

export const fieldwork = new Observable<FieldworkState>({
  lattice: 'rhombic',
  look: 'cubes',
  tool: 'move',
  budget: 7,
  cut: 99,
  layers: 12,
  reachable: 0,
  blast: null,
  pointed: null,
});
