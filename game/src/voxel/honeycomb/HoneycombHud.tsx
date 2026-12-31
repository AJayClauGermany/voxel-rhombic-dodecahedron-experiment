import { useObservable } from '@synergy/ui';
import { Choice, type Option } from '../Choice';
import type { ExhibitId } from '../rules/exhibits';
import type { LatticeId } from '../rules/lattice';
import type { Look } from '../VoxelView';
import { HoneycombLab } from './HoneycombLab';
import { honeycomb } from './hud';

const LATTICES: readonly Option<LatticeId>[] = [
  { id: 'cubic', label: 'Cubic' },
  { id: 'rhombic', label: 'Rhombic, square floor' },
  { id: 'rhombicHex', label: 'Rhombic, hex floor' },
];

const LOOKS: readonly Option<Look>[] = [
  { id: 'cell', label: 'True shape' },
  { id: 'block', label: 'Blocks' },
  { id: 'cubes', label: 'Cubes' },
];

const EXHIBITS: readonly Option<ExhibitId>[] = [
  { id: 'neighbours', label: 'Neighbours' },
  { id: 'hills', label: 'Hills' },
  { id: 'walls', label: 'Walls' },
  { id: 'ball', label: 'Ball' },
];

const ABOUT: Record<ExhibitId, string> = {
  neighbours:
    'One cell and every cell it shares a face with: green above, yellow beside, orange below. Blocks touch the same neighbours as the true shape. Cubes show the honeycomb as a 3D chessboard: cells are the black squares.',
  hills:
    'The same hills on each lattice. Every upward step on a rhombic lattice is also a step sideways, so slopes come naturally.',
  walls: 'Two straight walls and one at 45°. Point at a cell to see what it touches.',
  ball: 'A ball four cells across. Its surface shows how evenly a lattice treats every direction.',
};

export function HoneycombHud() {
  const state = useObservable(honeycomb);
  const lab = () => HoneycombLab.instance;
  const { up, level, down } = state.neighbours;
  return (
    <div className="lab" data-interactive>
      <h2>Honeycomb</h2>
      <Choice label="Lattice" options={LATTICES} value={state.lattice} onPick={(lattice) => lab()?.set({ lattice })} />
      <Choice label="Drawn as" options={LOOKS} value={state.look} onPick={(look) => lab()?.set({ look })} />
      <Choice label="Exhibit" options={EXHIBITS} value={state.exhibit} onPick={(exhibit) => lab()?.set({ exhibit })} />
      {state.exhibit === 'neighbours' && (
        <label className="choice">
          <span className="muted">Pull apart</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={state.apart}
            onInput={(event) => lab()?.set({ apart: Number(event.currentTarget.value) })}
          />
        </label>
      )}
      <p>{ABOUT[state.exhibit]}</p>
      <dl className="facts">
        <dt>Neighbours</dt>
        <dd>
          {up + level + down}: {up} above, {level} beside, {down} below
        </dd>
        <dt>Cells</dt>
        <dd>{state.cells}</dd>
        <dt>Triangles</dt>
        <dd>{state.triangles}</dd>
        <dt>Mesh built in</dt>
        <dd>{state.buildMs.toFixed(0)} ms</dd>
      </dl>
      <p className="muted">Right-drag to orbit, wheel to zoom, WASD to pan.</p>
    </div>
  );
}
