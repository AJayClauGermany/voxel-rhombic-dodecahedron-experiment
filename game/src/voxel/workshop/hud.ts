import { Observable } from '@synergy/engine';
import type { FillId } from '../rules/materials';
import { Fill } from '../rules/materials';
import type { Brush } from '../rules/site';
import type { Look } from '../VoxelView';

export type WorkshopTool = 'build' | 'dig' | 'walk';

export interface WorkshopState {
  tool: WorkshopTool;
  brush: Brush;
  fill: FillId;
  look: Look;
  /** Highest layer drawn. */
  cut: number;
  undos: number;
  /** What the last click changed: cells of the grid, cubes in the picture, and cells that fell. */
  last: { cells: number; cubes: number; fallen: number } | null;
  /** What the brush would do here cannot hold. */
  loose: boolean;
}

export const workshop = new Observable<WorkshopState>({
  tool: 'build',
  brush: 'block',
  fill: Fill.Brick,
  look: 'cubes',
  cut: 99,
  undos: 0,
  last: null,
  loose: false,
});
