import type { Option } from './Choice';
import type { LatticeId } from './rules/lattice';
import type { Look } from './VoxelView';

export const LATTICES: readonly Option<LatticeId>[] = [
  { id: 'cubic', label: 'Cubic' },
  { id: 'rhombic', label: 'Rhombic' },
  { id: 'rhombicHex', label: 'Rhombic hex' },
];

export const LOOKS: readonly Option<Look>[] = [
  { id: 'cell', label: 'True shape' },
  { id: 'block', label: 'Blocks' },
  { id: 'cubes', label: 'Cubes' },
];
