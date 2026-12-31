import { useObservable } from '@synergy/ui';
import { Choice } from '../Choice';
import { LATTICES, LOOKS } from '../latticeOptions';
import { DriftLab } from './DriftLab';
import { drift } from './hud';

const lab = () => DriftLab.instance;

function verdict(launches: number, par: number): string {
  if (launches === par) return `Done in ${launches}. It cannot be done in fewer.`;
  return `Done in ${launches}. It can be done in ${par}.`;
}

export function DriftHud() {
  const state = useObservable(drift);
  const { launches, par, ways, left, arrived } = state;
  return (
    <div className="lab" data-interactive>
      <h2>Drift</h2>
      <p>
        Nothing is down here. Let go of a rock and you fly straight until the next one. Reach the yellow beacon in as
        few launches as you can.
      </p>
      <dl className="facts">
        <dt>Launches</dt>
        <dd>
          {launches} (best possible: {par})
        </dd>
        <dt>Ways to go from here</dt>
        <dd>{ways}</dd>
      </dl>
      {arrived ? (
        <strong>{verdict(launches, par)}</strong>
      ) : (
        left === null && <strong>The beacon is out of reach from here. Take a launch back.</strong>
      )}
      <div className="row">
        <button type="button" disabled={launches === 0} onClick={() => lab()?.undo()}>
          Undo
        </button>
        <button type="button" aria-pressed={state.hint} disabled={arrived} onClick={() => lab()?.toggleHint()}>
          Hint
        </button>
        <button type="button" className="primary" onClick={() => lab()?.restart({ seed: state.seed + 1 })}>
          Next field
        </button>
      </div>
      <Choice label="Grid" options={LATTICES} value={state.lattice} onPick={(lattice) => lab()?.restart({ lattice })} />
      <Choice label="Drawn as" options={LOOKS} value={state.look} onPick={(look) => lab()?.setLook(look)} />
      <p className="muted">Click a blue landing point. Right-drag orbit, wheel zoom, WASD pan. Z undo, H hint.</p>
    </div>
  );
}
