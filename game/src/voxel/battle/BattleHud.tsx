import { Debug, Vector3 } from '@synergy/engine';
import { useObservable, WorldAnchor } from '@synergy/ui';
import { useEffect, useRef, useState } from 'preact/hooks';
import { network } from '../../hud';
import { Choice, type Option } from '../Choice';
import { LATTICES, LOOKS } from '../latticeOptions';
import { ACTIONS, TEAM_NAMES, unitKinds } from '../rules/battle';
import { BattleController } from './BattleController';
import type { MapId } from '../rules/match';
import { battleHud, type Player, popups, type UnitTag, unitTags } from './hud';
import { hostBattle, joinBattle, testBattleInWindows } from './online';

const OVERHEAD = new Vector3(0, 1.25, 0);

type Match = 'solo' | 'hotseat' | 'watch';
const MATCHES: readonly Option<Match>[] = [
  { id: 'solo', label: 'Against the computer' },
  { id: 'hotseat', label: 'Two players here' },
  { id: 'watch', label: 'Watch' },
];
const MAPS: readonly Option<MapId>[] = [
  { id: 'arena', label: 'Arena' },
  { id: 'keep', label: 'Storm the keep' },
  { id: 'sealed', label: 'Keep without a door' },
  { id: 'workshop', label: 'Built in the workshop' },
];
const PLAYERS: Record<Match, readonly [Player, Player]> = {
  solo: ['human', 'computer'],
  hotseat: ['human', 'human'],
  watch: ['computer', 'computer'],
};

const controller = () => BattleController.instance;

export function BattleHud() {
  const state = useObservable(battleHud);
  const tags = useObservable(unitTags);
  const pops = useObservable(popups);
  const selected = tags.find((tag) => tag.id === state.selected);
  const human =
    state.players[state.turn] === 'human' &&
    (state.seat ?? state.turn) === state.turn &&
    !state.waiting &&
    !state.busy &&
    state.winner === null;
  return (
    <>
      {tags.map((tag) => (
        <WorldAnchor key={tag.id} target={tag.gameObject} offset={OVERHEAD}>
          <Tag tag={tag} selected={tag.id === state.selected} />
        </WorldAnchor>
      ))}
      {pops.map((pop) => (
        <WorldAnchor key={pop.id} target={pop.at}>
          <strong className={`popup ${pop.tone}`}>{pop.text}</strong>
        </WorldAnchor>
      ))}
      <div className="banner" data-team={state.turn}>
        <strong>{TEAM_NAMES[state.turn]}</strong>
        <span>
          Round {state.round}
          {state.deadline !== null && ` of ${state.deadline}: ${state.turn === 0 ? 'take' : 'hold'} the flag`}
          {state.players[state.turn] === 'computer' ? ', thinking' : ''}
          {state.seat !== null && !state.waiting && (state.seat === state.turn ? ': your turn' : ': the other player')}
          {state.waiting && ', waiting for the other player'}
        </span>
      </div>
      <Settings />
      <Log lines={state.log} />
      {state.winner !== null && (
        <div className="verdict" data-interactive data-team={state.winner === 'draw' ? undefined : state.winner}>
          <h2>{state.winner === 'draw' ? 'Nobody wins' : `${TEAM_NAMES[state.winner]} wins`}</h2>
          {state.seat === 1 ? (
            <span className="muted">The host begins the next battle.</span>
          ) : (
            <button type="button" className="primary" onClick={() => controller()?.restart({ seed: state.seed + 1 })}>
              Next battle
            </button>
          )}
        </div>
      )}
      <div className="action-bar orders" data-interactive>
        <div className="order-hint">{state.hint || (human ? 'Pick a tile to move, or an enemy to fire at.' : '')}</div>
        <div className="row">
          {tags
            .filter((tag) => tag.team === state.turn)
            .map((tag) => (
              <button
                key={tag.id}
                type="button"
                disabled={!human}
                aria-pressed={tag.id === state.selected}
                onClick={() => controller()?.select(tag.id)}
              >
                {unitKinds.get(tag.kind).name} <Pips actions={tag.actions} />
              </button>
            ))}
          <span className="divider" />
          <button
            type="button"
            disabled={!human || !selected || selected.actions === 0 || state.grenades === 0}
            aria-pressed={state.mode === 'grenade'}
            onClick={() => controller()?.setMode(state.mode === 'grenade' ? 'move' : 'grenade')}
          >
            Grenade ({state.grenades})
          </button>
          <button
            type="button"
            disabled={!human || !selected || selected.actions === 0}
            onClick={() => controller()?.watch()}
          >
            Overwatch
          </button>
          <button type="button" className="primary" disabled={!human} onClick={() => controller()?.endTurn()}>
            End turn
          </button>
        </div>
      </div>
    </>
  );
}

function Pips({ actions }: { actions: number }) {
  return (
    <span className="pips" title={`${actions} of ${ACTIONS} actions left`}>
      {'●'.repeat(actions)}
      {'○'.repeat(ACTIONS - actions)}
    </span>
  );
}

function Tag({ tag, selected }: { tag: UnitTag; selected: boolean }) {
  return (
    <div className={`tag${selected ? ' selected' : ''}`} data-team={tag.team}>
      {tag.chance !== null && <b>{tag.chance}%</b>}
      {tag.watching && <em>watching</em>}
      <div className="hearts">
        {Array.from({ length: tag.maxHp }, (_, index) => (
          <i key={index} className={index < tag.hp ? 'full' : ''} />
        ))}
      </div>
    </div>
  );
}

function Log({ lines }: { lines: readonly string[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [lines]);
  return (
    <div className="battle-log" data-interactive>
      {lines.map((line, index) => (
        <div key={index}>{line}</div>
      ))}
      <div ref={end} />
    </div>
  );
}

/** A match with someone on another machine. */
function Online() {
  const state = useObservable(network);
  const [code, setCode] = useState('');
  if (state.mode === 'connecting') return <div>Connecting…</div>;
  if (state.mode !== 'local') {
    return (
      <div className="row">
        <span>
          Room <code>{state.roomCode}</code>
          {state.players < 2 && ': share the code'}
        </span>
        <button type="button" onClick={() => controller()?.leave()}>
          Leave
        </button>
      </div>
    );
  }
  return (
    <>
      <span className="muted">Play someone elsewhere</span>
      {state.error && <p className="error">{state.error}</p>}
      <form
        className="row"
        onSubmit={(event) => {
          event.preventDefault();
          if (code.trim()) void joinBattle(code);
        }}
      >
        <button type="button" onClick={() => void hostBattle()}>
          Host
        </button>
        <input
          value={code}
          placeholder="Room code"
          aria-label="Room code"
          onInput={(event) => setCode(event.currentTarget.value)}
        />
        <button type="submit">Join</button>
      </form>
      {Debug.isDebugBuild && (
        <button type="button" onClick={() => void testBattleInWindows()}>
          Test in windows
        </button>
      )}
    </>
  );
}

function Settings() {
  const state = useObservable(battleHud);
  const [open, setOpen] = useState(false);
  const match = MATCHES.find(({ id }) => PLAYERS[id].join() === state.players.join())?.id ?? 'solo';
  return (
    <div className="lab battle-settings" data-interactive>
      <Choice label="Drawn as" options={LOOKS} value={state.look} onPick={(look) => controller()?.setLook(look)} />
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide setup' : 'Setup and help'}
      </button>
      {open && (
        <>
          <Online />
          <Choice
            label="Grid underneath (starts a new battle)"
            options={LATTICES}
            value={state.lattice}
            onPick={(lattice) => controller()?.restart({ lattice })}
          />
          <Choice
            label="Map (starts a new battle)"
            options={MAPS}
            value={state.map}
            onPick={(map) => controller()?.restart({ map })}
          />
          {state.seat === null && (
            <Choice
              label="Who plays (starts a new battle)"
              options={MATCHES}
              value={match}
              onPick={(id) => controller()?.restart({ players: PLAYERS[id] })}
            />
          )}
          <label>
            <input
              type="checkbox"
              checked={state.openRoofs}
              onChange={(event) => controller()?.setOpenRoofs(event.currentTarget.checked)}
            />
            Open the roof over the selected unit
          </label>
          <p>
            Two actions each. Firing, throwing and overwatch end a unit’s turn. Tiles run from green (well covered) to
            red (open to an enemy); blue is out of sight. Walls can be climbed, high ground sees over cover, and a miss
            may break what the target hides behind.
          </p>
          {state.deadline !== null && (
            <p>
              Blue wins with someone at the flag when its turn begins, Red by holding out. Here you may stay hanging on
              a wall (small tiles), but can do nothing else there.
            </p>
          )}
          <p className="muted">
            Right-drag orbit, wheel zoom, WASD pan. Tab next unit, G grenade, O overwatch, Enter end turn.
          </p>
        </>
      )}
    </div>
  );
}
