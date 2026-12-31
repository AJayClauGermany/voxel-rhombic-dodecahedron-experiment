import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Engine, GameObject, SceneManager } from '@synergy/engine';
import { Random } from '@synergy/engine/math';
import { CommandSession, LoopbackHub, type Session } from '@synergy/net';
import { network } from '../../src/hud';
import { BattleController } from '../../src/voxel/battle/BattleController';
import { battleHud } from '../../src/voxel/battle/hud';
import { buildBattleScene } from '../../src/voxel/battle/scene';
import { apply, type Battle, check, type Team } from '../../src/voxel/rules/battle';
import { chooseCommand } from '../../src/voxel/rules/battleAi';
import { beginBattle, type MatchCommand, mapOf, type Setup } from '../../src/voxel/rules/match';
import { edit, emptySite, toSave } from '../../src/voxel/rules/site';

const SETUP: Setup = { lattice: 'rhombic', seed: 1, map: 'arena', site: null };

/** The other machine, without a picture: it knows only what the session tells it. */
class Mirror {
  battle: Battle | null = null;
  refusals: string[] = [];

  constructor(readonly session: Session<MatchCommand>) {
    session.onRejected.add((_command, reason) => this.refusals.push(reason));
    session.onCommand.add(({ command }) => {
      if (command.type === 'start') this.battle = beginBattle(command.setup);
      else if (this.battle) {
        const { space, state } = this.battle;
        expect(check(space, state, command, state.turn)).toBeNull();
        this.battle = { space, state: apply(space, state, command).state };
      }
    });
  }
}

describe('a match between two machines', () => {
  let engine: Engine;
  let hub: LoopbackHub;

  beforeEach(async () => {
    battleHud.update((hud) => ({ ...hud, lattice: 'rhombic', seed: 1, map: 'arena', players: ['human', 'computer'] }));
    engine = Engine.createHeadless();
    SceneManager.register('Battle', buildBattleScene);
    await SceneManager.loadScene('Battle');
    engine.stepFrames(2);
    hub = new LoopbackHub({ manual: true });
  });

  afterEach(() => {
    engine.dispose();
  });

  const controller = () => GameObject.find('Battle')?.getComponent(BattleController) as BattleController;

  function hostHere(): void {
    const { validate } = controller();
    const session = CommandSession.host<MatchCommand>(hub.connect('host'), { validate, maxPlayers: 2 });
    controller().useSession(session, 'windows', 'ROOM');
  }

  const joinAs = (id: string) => {
    const mirror = new Mirror(CommandSession.join<MatchCommand>(hub.connect(id), 'host'));
    hub.flush();
    return mirror;
  };

  /** Plays on until `turns` turns have ended, this machine as `seat` and `other` as the rest. */
  function playOn(other: Mirror, seat: Team, turns: number) {
    const dice = new Random(5);
    let ended = 0;
    for (let step = 0; step < 20_000 && ended < turns; step++) {
      hub.flush();
      engine.step(1 / 30);
      const { space, state } = controller().battle;
      if (battleHud.value.busy || state.winner !== null) continue;
      const command = chooseCommand(space, state, dice);
      if (command.type === 'endTurn') ended++;
      if (state.turn === seat) controller().submit(command);
      else other.session.submit(command);
    }
    hub.flush();
    expect(ended).toBe(turns);
  }

  test('both see the same battle, and it waits for the second player', () => {
    hostHere();
    expect(battleHud.value).toMatchObject({ seat: 0, waiting: true });
    controller().endTurn();
    expect(controller().battle.state.turn).toBe(0);

    const guest = joinAs('guest');
    expect(battleHud.value.waiting).toBe(false);
    playOn(guest, 0, 4);
    expect(controller().battle.state.round).toBe(3);
    expect(guest.battle?.state).toEqual(controller().battle.state);
    expect(guest.refusals).toEqual([]);
  });

  test('the host refuses what the guest may not do', () => {
    hostHere();
    const guest = joinAs('guest');
    const before = controller().battle.state;
    guest.session.submit({ type: 'endTurn' });
    guest.session.submit({ type: 'start', setup: { ...SETUP, seed: 9 } });
    guest.session.submit({ type: 'win' } as unknown as MatchCommand);
    hub.flush();
    controller().endTurn();
    hub.flush();
    guest.session.submit({ type: 'watch', unit: 0 });
    guest.session.submit({ type: 'win', unit: 4 } as unknown as MatchCommand);
    guest.session.submit({ type: 'move', unit: 4 } as unknown as MatchCommand);
    hub.flush();
    expect(guest.refusals).toEqual([
      "It is Blue's turn.",
      'Only the host can begin a battle.',
      "It is Blue's turn.",
      'That is not one of your units.',
      'There is no such command.',
      'Too far.',
    ]);
    expect(controller().battle.state.units.map((u) => u.cell)).toEqual(before.units.map((u) => u.cell));
    expect(controller().battle.state.turn).toBe(1);
  });

  test('someone who leaves can come back to the battle as it stands', () => {
    hostHere();
    const first = joinAs('guest');
    playOn(first, 0, 2);
    first.session.close();
    hub.flush();
    expect(battleHud.value.waiting).toBe(true);
    const second = joinAs('guest again');
    expect(battleHud.value.waiting).toBe(false);
    expect(second.battle?.state).toEqual(controller().battle.state);
    playOn(second, 0, 1);
    expect(second.battle?.state).toEqual(controller().battle.state);
  });

  test('a guest has Red, catches up at once, and plays alone again when the host leaves', () => {
    const host = new Mirror(CommandSession.host<MatchCommand>(hub.connect('host')));
    const site = toSave(edit(emptySite(), [2000], 3).site);
    host.session.submit({ type: 'start', setup: { ...SETUP, map: 'workshop', site } });
    const dice = new Random(3);
    while (host.battle?.state.round === 1) {
      host.session.submit(chooseCommand(host.battle.space, host.battle.state, dice));
    }
    controller().useSession(CommandSession.join<MatchCommand>(hub.connect('guest'), 'host'), 'windows', 'ROOM');
    hub.flush();
    engine.stepFrames(2);
    expect(battleHud.value).toMatchObject({ seat: 1, busy: false, map: 'workshop', round: 2, selected: null });
    expect(controller().battle.state).toEqual(host.battle?.state as Battle['state']);
    playOn(host, 1, 2);
    expect(controller().battle.state).toEqual(host.battle?.state as Battle['state']);

    host.session.close();
    hub.flush();
    expect(battleHud.value).toMatchObject({ seat: null, waiting: false, players: ['human', 'computer'] });
    expect(network.value.error).toBe('The host left the session.');
  });
});

test('a map from the workshop travels with the setup, and a broken one becomes the arena', () => {
  const { site } = edit(emptySite(), [2000], 3);
  const sent = mapOf({ ...SETUP, map: 'workshop', site: toSave(site) });
  const broken = mapOf({ ...SETUP, map: 'workshop', site: 'nonsense' });
  const arena = mapOf(SETUP);
  expect(sent(5, 1, 5)).toBe(mapOf({ ...SETUP, map: 'workshop', site: toSave(emptySite()) })(5, 1, 5));
  expect(broken).toBe(arena);
});
