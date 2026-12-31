import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Camera, Engine, GameObject, SceneManager, Vector3 } from '@synergy/engine';
import { Random } from '@synergy/engine/math';
import { BattleController } from '../../src/voxel/battle/BattleController';
import { battleHud } from '../../src/voxel/battle/hud';
import { buildBattleScene } from '../../src/voxel/battle/scene';
import { cellAtCube, cubeSize } from '../../src/voxel/rules/arena';
import {
  apply,
  type Battle,
  type BattleEvent,
  type BattleState,
  canStand,
  canStop,
  canThrow,
  check,
  type Command,
  createBattle,
  cubesBetween,
  destinations,
  exposure,
  type KindId,
  missions,
  shotFrom,
  type Team,
  type Unit,
  unitById,
  unitKinds,
  worldOf,
} from '../../src/voxel/rules/battle';
import { chooseCommand } from '../../src/voxel/rules/battleAi';
import { keepAt, sealedKeepAt } from '../../src/voxel/rules/keep';
import { Lattice, LATTICE_IDS, type LatticeId } from '../../src/voxel/rules/lattice';
import { Fill } from '../../src/voxel/rules/materials';
import { costsTo, isClinging, reachFrom } from '../../src/voxel/rules/movement';
import { Space } from '../../src/voxel/rules/space';

type Where = readonly [x: number, y: number, z: number];

/** A field with a floor two layers deep, what `filled` adds to it, and units at the given cubes. */
function field(
  id: LatticeId,
  filled: (x: number, y: number, z: number) => number,
  squad: readonly (readonly [team: Team, kind: KindId, at: Where])[],
): Battle {
  const size = cubeSize(id);
  const space = Space.covering(new Lattice(id), [24 * size, 12 * size, 16 * size]);
  const cells = Uint8Array.from(space.centers, (center) => {
    const [x, y, z] = center.map((v) => Math.round(v / size)) as [number, number, number];
    return y <= 1 ? Fill.Rock : filled(x, y, z);
  });
  const units = squad.map(([team, kind, [x, y, z]], index): Unit => {
    const { hp, grenades } = unitKinds.get(kind);
    const cell = cellAtCube({ space, cells }, x, y, z);
    return { id: index, team, kind, cell, hp, actions: 2, grenades, watching: false };
  });
  return { space, state: { mission: 'fight', flag: null, cells, units, turn: 0, round: 1, winner: null, random: 1 } };
}

const nothing = () => Fill.Air;

/** Plays a command that must be allowed. */
function play({ space, state }: Battle, command: Command): { battle: Battle; events: readonly BattleEvent[] } {
  expect(check(space, state, command, state.turn)).toBeNull();
  const after = apply(space, state, command);
  return { battle: { space, state: after.state }, events: after.events };
}

/** The same battle with other dice, until the first shot goes the way that is wanted. */
function withDice(battle: Battle, command: Command, hit: boolean): Battle {
  for (let seed = 1; seed < 200; seed++) {
    const state: BattleState = { ...battle.state, random: new Random(seed).state };
    const shot = apply(battle.space, state, command).events.find((event) => event.type === 'shot');
    if (shot?.hit === hit) return { space: battle.space, state };
  }
  throw new Error('No dice give that.');
}

describe('cover', () => {
  test('a wall in front hides more than open ground, on every lattice', () => {
    for (const id of LATTICE_IDS) {
      const wall = (x: number, y: number) => (x >= 10 && x <= 11 && y < 4 ? Fill.Wood : Fill.Air);
      const { space, state } = field(id, wall, []);
      const world = worldOf(space, state);
      const beside = [...space.centers.keys()].filter(
        (cell) => canStand(world, cell) && space.layer(cell) === space.layer(cellAtCube(world, 4, 2, 8)),
      );
      const [east] = [cellAtCube(world, 20, 2, 8)];
      const west = beside.filter((cell) => (space.center(cell)[0] as number) < 10 * cubeSize(id));
      const best = Math.min(...west.map((cell) => exposure(world, cell, east)));
      const open = exposure(world, cellAtCube(world, 4, 2, 8), cellAtCube(world, 8, 2, 8));
      expect(best).toBeLessThan(open - 0.2);
    }
  });

  test('range beyond the weapon’s own costs accuracy, and damage follows the lack of cover', () => {
    const { space, state } = field('rhombic', nothing, []);
    const world = worldOf(space, state);
    const near = shotFrom(world, 'scout', cellAtCube(world, 14, 2, 8), cellAtCube(world, 8, 2, 8));
    const far = shotFrom(world, 'scout', cellAtCube(world, 22, 2, 8), cellAtCube(world, 8, 2, 8));
    expect(near?.flanked).toBe(true);
    expect(far?.chance).toBeLessThan(near?.chance ?? 0);
  });
});

describe('commands', () => {
  const duel = () =>
    field('rhombic', nothing, [
      [0, 'rifle', [6, 2, 8]],
      [1, 'rifle', [14, 2, 8]],
    ]);

  test('a move costs one action, and out of reach or out of turn is refused', () => {
    const start = duel();
    const { space, state } = start;
    const unit = unitById(state, 0) as Unit;
    const to = cellAtCube(worldOf(space, state), 6, 2, 12);
    const { battle, events } = play(start, { type: 'move', unit: 0, to });
    expect(unitById(battle.state, 0)).toMatchObject({ cell: to, actions: 1 });
    expect(events[0]).toMatchObject({ type: 'step', unit: 0 });
    expect(destinations(space, state, unit).costs.has(to)).toBe(true);
    const far = cellAtCube(worldOf(space, state), 22, 2, 14);
    expect(check(space, state, { type: 'move', unit: 0, to: far }, 0)).toBe('Too far.');
    expect(check(space, state, { type: 'move', unit: 1, to }, 0)).toBe('That is not one of your units.');
    expect(check(space, state, { type: 'endTurn' }, 1)).toBe("It is Blue's turn.");
    // The state that went in is untouched.
    expect(unitById(state, 0)).toBe(unit);
  });

  test('a hit takes health and ends the shooter’s turn; the last death ends the battle', () => {
    const start = duel();
    const command: Command = { type: 'shoot', unit: 0, target: 1 };
    const wounded = { ...start.state, units: start.state.units.map((u) => (u.id === 1 ? { ...u, hp: 1 } : u)) };
    const { battle, events } = play(withDice({ ...start, state: wounded }, command, true), command);
    expect(events.map((event) => event.type)).toEqual(['shot', 'died', 'over']);
    expect(battle.state.winner).toBe(0);
    expect(unitById(battle.state, 0)?.actions).toBe(0);
    expect(check(battle.space, battle.state, { type: 'endTurn' }, 0)).toBe('The battle is over.');
  });

  test('a miss breaks wooden cover', () => {
    const crate = (x: number, y: number) => (x >= 12 && x <= 13 && y === 2 ? Fill.Wood : Fill.Air);
    const start = field('rhombic', crate, [
      [0, 'heavy', [6, 2, 8]],
      [1, 'rifle', [14, 2, 8]],
    ]);
    const command: Command = { type: 'shoot', unit: 0, target: 1 };
    const { battle, events } = play(withDice(start, command, false), command);
    const broke = events.find((event) => event.type === 'broke');
    expect(broke?.broken).toHaveLength(1);
    expect(battle.state.cells[broke?.broken[0] as number]).toBe(Fill.Air);
    expect(start.state.cells[broke?.broken[0] as number]).toBe(Fill.Wood);
  });

  test('overwatch fires once at someone who walks into view, where they are', () => {
    const start = duel();
    const watching = play(start, { type: 'watch', unit: 0 }).battle;
    const theirs = play(watching, { type: 'endTurn' }).battle;
    const to = cellAtCube(worldOf(theirs.space, theirs.state), 14, 2, 14);
    const { battle, events } = play(theirs, { type: 'move', unit: 1, to });
    expect(events.filter((event) => event.type === 'shot' && event.reaction)).toHaveLength(1);
    expect(unitById(battle.state, 0)?.watching).toBe(false);
    expect(events[0]).toMatchObject({ type: 'step' });
  });

  test('a grenade under a roof brings down whoever stands on it', () => {
    // A platform on one thick post.
    const tower = (x: number, y: number, z: number) => {
      const post = x >= 12 && x <= 13 && z >= 8 && z <= 9 && y < 6;
      const roof = x >= 11 && x <= 14 && z >= 7 && z <= 10 && y >= 6 && y <= 7;
      return post || roof ? Fill.Wood : Fill.Air;
    };
    const start = field('rhombic', tower, [
      [0, 'heavy', [5, 2, 8]],
      [1, 'rifle', [13, 8, 8]],
    ]);
    const post = cellAtCube(worldOf(start.space, start.state), 11, 2, 8);
    const thrower = unitById(start.state, 0) as Unit;
    const near = (cell: number) => cubesBetween(start.space, cell, post);
    const [at = post] = [...start.space.centers.keys()]
      .filter((cell) => canThrow(start.space, start.state, thrower, cell))
      .sort((a, b) => near(a) - near(b));
    const { battle, events } = play(start, { type: 'grenade', unit: 0, at });
    const kinds = events.map((event) => event.type);
    expect(kinds.slice(0, 1)).toEqual(['blast']);
    expect(kinds).toContain('broke');
    expect(kinds).toContain('fell');
    const before = start.space.layer(unitById(start.state, 1)?.cell as number);
    expect(start.space.layer(unitById(battle.state, 1)?.cell as number)).toBeLessThan(before);
    expect(unitById(battle.state, 0)?.grenades).toBe(1);
  });
});

describe('storming the keep', () => {
  const storm = (id: LatticeId, map = keepAt) => createBattle(id, 1, map, map === keepAt ? 'assault' : 'sealed');
  const toFlag = ({ space, state }: Battle) => {
    const from = (state.units[0] as Unit).cell;
    return costsTo(worldOf(space, state), state.flag as number)[from] as number;
  };

  test('the flag can be reached through the door on every lattice, and without a door only by climbing', () => {
    for (const id of LATTICE_IDS) {
      expect(toFlag(storm(id))).toBeLessThan(40);
      expect(Number.isFinite(toFlag(storm(id, sealedKeepAt)))).toBe(id !== 'cubic');
    }
  });

  test('costs to a goal agree with the search that starts at the other end', () => {
    for (const id of LATTICE_IDS) {
      const { space, state } = storm(id);
      const world = worldOf(space, state);
      const costs = costsTo(world, state.flag as number);
      for (const { cell } of state.units)
        expect(costs[cell]).toBe(reachFrom(world, cell, 200, () => false).costs.get(state.flag as number) as number);
    }
  });

  test('with climbing gear one may stay on a wall, and do nothing else there', () => {
    const { space, state: start } = storm('rhombic', sealedKeepAt);
    const world = worldOf(space, start);
    const wall = [...space.centers.keys()].find(
      (cell) => start.cells[cell] === Fill.Air && isClinging(world, cell) && space.layer(cell) === 5,
    ) as number;
    expect(canStand(world, wall)).toBe(false);
    expect(canStop(space, start, wall)).toBe(true);
    expect(canStop(space, { ...start, mission: 'fight' }, wall)).toBe(false);
    const state = { ...start, units: start.units.map((u) => (u.id === 0 ? { ...u, cell: wall } : u)) };
    expect(check(space, state, { type: 'watch', unit: 0 }, 0)).toBe('Both hands are on the wall.');
  });

  test('Blue wins by still being at the flag after Red’s turn, and Red by holding out', () => {
    const { space, state: start } = storm('rhombic');
    const flag = start.flag as number;
    const blue = { ...(start.units[0] as Unit), cell: flag };
    const red = start.units.find((u) => u.team === 1) as Unit;
    const state: BattleState = { ...start, units: [blue, red] };
    const theirs = play({ space, state }, { type: 'endTurn' }).battle;
    expect(theirs.state.winner).toBeNull();
    expect(play(theirs, { type: 'endTurn' }).battle.state.winner).toBe(0);

    const away = { ...state, units: [start.units[0] as Unit, red], round: missions.get('assault').rounds };
    const last = play({ space, state: away }, { type: 'endTurn' }).battle;
    expect(play(last, { type: 'endTurn' }).battle.state.winner).toBe(1);
  });
});

describe('the computer', () => {
  /** Plays a whole battle and gives back everything that was done. */
  function wholeBattle(id: LatticeId, seed: number) {
    const { space, state: start } = createBattle(id, seed);
    const dice = new Random(seed);
    const commands: Command[] = [];
    let state = start;
    while (state.winner === null) {
      const command = chooseCommand(space, state, dice);
      expect(check(space, state, command, state.turn)).toBeNull();
      ({ state } = apply(space, state, command));
      commands.push(command);
      const world = worldOf(space, state);
      const cells = state.units.map((u) => u.cell);
      expect(new Set(cells).size).toBe(cells.length);
      expect(cells.every((cell) => world.cells[cell] === Fill.Air)).toBe(true);
    }
    return { space, start, state, commands };
  }

  test.each([...LATTICE_IDS])(
    'plays a legal battle to its end on %s, and the commands replay to the same end',
    (id) => {
      const { space, start, state, commands } = wholeBattle(id, 3);
      const replayed = commands.reduce((now, command) => apply(space, now, command).state, start);
      expect(replayed).toEqual(state);
      expect(state.winner).not.toBeNull();
    },
  );
});

describe('the scene', () => {
  let engine: Engine;

  beforeEach(async () => {
    battleHud.update((state) => ({ ...state, lattice: 'rhombic', seed: 1, players: ['human', 'computer'] }));
    engine = Engine.createHeadless();
    SceneManager.register('Battle', buildBattleScene);
    await SceneManager.loadScene('Battle');
    engine.stepFrames(2);
  });

  afterEach(() => {
    engine.dispose();
  });

  const controller = () => GameObject.find('Battle')?.getComponent(BattleController) as BattleController;

  /** Lets everything that is being played back finish. */
  function settleDown() {
    for (let frame = 0; frame < 6000 && (battleHud.value.busy || battleHud.value.turn === 1); frame++)
      engine.step(1 / 30);
  }

  test('a click on a tile walks the selected unit there', () => {
    const { space, state } = controller().battle;
    const scout = unitById(state, 0) as Unit;
    expect(battleHud.value.selected).toBe(scout.id);
    engine.stepFrames(60);
    const to = cellAtCube(worldOf(space, state), 7, 2, 4);
    const [x, y, z] = space.center(to);
    const screen = (Camera.main as Camera).worldToScreenPoint(new Vector3(x, y - 0.35, z));
    engine.input.moveMouse(screen.x, screen.y);
    engine.step();
    engine.input.pressMouseButton(0);
    engine.step();
    engine.input.releaseMouseButton(0);
    engine.step();
    expect(unitById(controller().battle.state, 0)?.cell).toBe(to);
    settleDown();
    const [figure] = [GameObject.find('Blue Scout')];
    expect(Vector3.distance(figure?.transform.position ?? Vector3.zero, new Vector3(x, y, z))).toBeLessThan(1);
  });

  test('the computer answers a turn, then hands it back', () => {
    controller().endTurn();
    expect(battleHud.value.busy).toBe(true);
    settleDown();
    expect(battleHud.value).toMatchObject({ turn: 0, busy: false, round: 2 });
    expect(battleHud.value.log.length).toBeGreaterThan(2);
  });
});
