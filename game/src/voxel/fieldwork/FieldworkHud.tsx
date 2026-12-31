import { useObservable } from '@synergy/ui';
import { Choice, type Option } from '../Choice';
import { LATTICES, LOOKS } from '../latticeOptions';
import { FieldworkLab } from './FieldworkLab';
import { fieldwork, type Tool } from './hud';

const TOOLS: readonly Option<Tool>[] = [
  { id: 'move', label: 'Move' },
  { id: 'exposure', label: 'Sight and cover' },
  { id: 'charge', label: 'Charge' },
];

const ABOUT: Record<Tool, string> = {
  move: 'Click to walk. Blue is near to far; small purple ones hang on a wall. On a rhombic lattice walls can be climbed without a rule for it.',
  exposure: 'Every place the scout can see, from green (hidden by cover) to red (exposed). Click to move the scout.',
  charge: 'Click anything to blow it up. What loses its support comes down.',
};

export function FieldworkHud() {
  const state = useObservable(fieldwork);
  const lab = () => FieldworkLab.instance;
  const { pointed, blast } = state;
  return (
    <div className="lab" data-interactive>
      <h2>Fieldwork</h2>
      <Choice label="Lattice" options={LATTICES} value={state.lattice} onPick={(lattice) => lab()?.set({ lattice })} />
      <Choice label="Drawn as" options={LOOKS} value={state.look} onPick={(look) => lab()?.set({ look })} />
      <Choice label="Tool" options={TOOLS} value={state.tool} onPick={(tool) => lab()?.set({ tool })} />
      <p>{ABOUT[state.tool]}</p>
      <label className="choice">
        <span className="muted">Steps to spend: {state.budget}</span>
        <input
          type="range"
          min="2"
          max="14"
          value={state.budget}
          onInput={(event) => lab()?.set({ budget: Number(event.currentTarget.value) })}
        />
      </label>
      <label className="choice">
        <span className="muted">Cut away above layer {Math.min(state.cut, state.layers)}</span>
        <input
          type="range"
          min="1"
          max={state.layers}
          value={Math.min(state.cut, state.layers)}
          onInput={(event) => lab()?.set({ cut: Number(event.currentTarget.value) })}
        />
      </label>
      <dl className="facts">
        <dt>Within reach</dt>
        <dd>{state.reachable} cells</dd>
        <dt>Pointing at</dt>
        <dd>{pointed ? (pointed.cost === null ? 'out of reach' : `${pointed.cost} steps`) : '–'}</dd>
        <dt>Held by</dt>
        <dd>{pointed ? `${pointed.footing} ${pointed.footing === 1 ? 'cell' : 'cells'}` : '–'}</dd>
        <dt>Exposed to scout</dt>
        <dd>{pointed ? (pointed.exposure === null ? 'not seen' : `${Math.round(pointed.exposure * 100)}%`) : '–'}</dd>
        <dt>Last charge</dt>
        <dd>{blast ? `${blast.broken} broken, ${blast.fallen} fell` : '–'}</dd>
      </dl>
      <button type="button" onClick={() => lab()?.reset()}>
        Rebuild
      </button>
      <p className="muted">Right-drag to orbit, wheel to zoom, WASD to pan.</p>
    </div>
  );
}
