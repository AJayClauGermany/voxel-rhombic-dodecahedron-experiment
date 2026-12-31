import { Observable } from '@synergy/engine';
import type { LatticeId } from '../rules/lattice';
import type { Look } from '../VoxelView';

export interface DriftState {
  lattice: LatticeId;
  look: Look;
  seed: number;
  par: number;
  launches: number;
  /** Launches possible from here, and how many the beacon is away, or `null` if it is out of reach. */
  ways: number;
  left: number | null;
  arrived: boolean;
  /** Show the best launch. */
  hint: boolean;
}

export const drift = new Observable<DriftState>({
  lattice: 'rhombic',
  look: 'cell',
  seed: 1,
  par: 0,
  launches: 0,
  ways: 0,
  left: null,
  arrived: false,
  hint: false,
});
