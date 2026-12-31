import { useObservable } from '@synergy/ui';
import { openScreen } from '../../flow';
import { battleHud } from '../battle/hud';
import { Choice, type Option } from '../Choice';
import { LOOKS } from '../latticeOptions';
import { Fill, type FillId, MATERIALS } from '../rules/materials';
import type { Brush } from '../rules/site';
import { workshop, type WorkshopTool } from './hud';
import { WorkshopLab } from './WorkshopLab';

const TOOLS: readonly Option<WorkshopTool>[] = [
  { id: 'build', label: 'Build' },
  { id: 'dig', label: 'Dig' },
  { id: 'walk', label: 'Walk' },
];
const BRUSHES: readonly Option<Brush>[] = [
  { id: 'block', label: 'Block, 2×2×2 cubes' },
  { id: 'cell', label: 'One cell' },
];
const FILLS: readonly FillId[] = [Fill.Brick, Fill.Wood, Fill.Metal, Fill.Rock, Fill.Dirt, Fill.Grass];
const lab = () => WorkshopLab.instance;

function fight() {
  battleHud.update((state) => ({ ...state, map: 'workshop' }));
  void openScreen('Battle');
}

export function WorkshopHud() {
  const state = useObservable(workshop);
  const { last } = state;
  return (
    <div className="lab" data-interactive>
      <h2>Workshop</h2>
      <Choice label="Tool" options={TOOLS} value={state.tool} onPick={(tool) => lab()?.set({ tool })} />
      {state.tool !== 'walk' && (
        <Choice
          label="Each click changes"
          options={BRUSHES}
          value={state.brush}
          onPick={(brush) => lab()?.set({ brush })}
        />
      )}
      {state.tool === 'build' && (
        <Choice
          label="Material"
          options={FILLS.map((fill) => ({ id: String(fill), label: MATERIALS[fill]?.name ?? '' }))}
          value={String(state.fill)}
          onPick={(id) => lab()?.set({ fill: Number(id) as FillId })}
        />
      )}
      <Choice label="Drawn as" options={LOOKS} value={state.look} onPick={(look) => lab()?.set({ look })} />
      <label className="choice">
        <span className="muted">Look inside: hide what is above</span>
        <input
          type="range"
          min="1"
          max="11"
          value={Math.min(11, state.cut)}
          onInput={(event) => {
            const cut = Number(event.currentTarget.value);
            lab()?.set({ cut: cut === 11 ? 99 : cut });
          }}
        />
      </label>
      <p>
        {state.loose
          ? 'Red: this would not hold.'
          : last
            ? `Changed ${last.cells} cells, which is ${last.cubes} cubes in the picture.${last.fallen ? ` ${last.fallen} cells fell.` : ''}`
            : 'What hangs out too far falls. Walls can be climbed, which Walk shows.'}
      </p>
      <div className="row">
        <button type="button" disabled={state.undos === 0} onClick={() => lab()?.undo()}>
          Undo
        </button>
        <button type="button" onClick={() => lab()?.clear('empty')}>
          Empty field
        </button>
        <button type="button" onClick={() => lab()?.clear('arena')}>
          Arena
        </button>
      </div>
      <button type="button" className="primary" onClick={fight}>
        Fight here
      </button>
      <p className="muted">Right-drag orbit, wheel zoom, WASD pan. B build, X dig, Z undo. Kept in this browser.</p>
    </div>
  );
}
