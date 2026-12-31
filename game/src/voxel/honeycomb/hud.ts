import { Observable } from '@synergy/engine';
import type { ExhibitId } from '../rules/exhibits';
import type { LatticeId } from '../rules/lattice';
import type { Look } from '../VoxelView';

export interface HoneycombState {
  lattice: LatticeId;
  look: Look;
  exhibit: ExhibitId;
  /** 0: together, 1: pulled apart. */
  apart: number;
  /** Neighbours above, beside and below each cell. */
  neighbours: { up: number; level: number; down: number };
  cells: number;
  triangles: number;
  buildMs: number;
}

export const honeycomb = new Observable<HoneycombState>({
  lattice: 'rhombic',
  look: 'cell',
  exhibit: 'neighbours',
  apart: 0.35,
  neighbours: { up: 4, level: 4, down: 4 },
  cells: 0,
  triangles: 0,
  buildMs: 0,
});
