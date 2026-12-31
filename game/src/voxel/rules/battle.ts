import { Catalog } from '@synergy/engine/data';
import { Random } from '@synergy/engine/math';
import { arenaAt, cellAtCube, createArena, cubeSize, GROUND, type MapAt } from './arena';
import { FLAG_AT, ROOF } from './keep';
import type { LatticeId } from './lattice';
import { Fill, type MaterialType, MATERIALS } from './materials';
import { fall, footing, isClinging, isOpen, isSolid, type Reach, reachFrom, type World } from './movement';
import { distance, dot, normalize, sub } from './polygon';
import { canSee, coverFrom } from './sight';
import { OUTSIDE, type Space } from './space';
import { explode, settle } from './structure';

/**
 * A firefight between two squads, as plain rules: `check` says whether a command is
 * allowed, `apply` gives the state after it and what happened on the way. Nothing here
 * knows which lattice it runs on. Distances are in cubes, the unit the player sees.
 */
export type Team = 0 | 1;
export const TEAM_NAMES = ['Blue', 'Red'] as const;
export const ACTIONS = 2;

export type KindId = 'rifle' | 'scout' | 'heavy' | 'marksman';

export interface UnitKind {
  id: KindId;
  name: string;
  hp: number;
  /** Cubes it can walk with one action, along the lattice's own steps. */
  move: number;
  /** Added to every chance to hit, in percent. */
  aim: number;
  damage: readonly [min: number, max: number];
  /** Beyond this many cubes, shots lose 3% per cube. */
  range: number;
  grenades: number;
}

export const unitKinds = new Catalog<UnitKind>('unit kind', [
  { id: 'rifle', name: 'Rifleman', hp: 7, move: 9, aim: 0, damage: [2, 3], range: 12, grenades: 1 },
  { id: 'scout', name: 'Scout', hp: 6, move: 12, aim: 0, damage: [2, 3], range: 9, grenades: 0 },
  { id: 'heavy', name: 'Heavy', hp: 9, move: 7, aim: -6, damage: [3, 4], range: 10, grenades: 2 },
  { id: 'marksman', name: 'Marksman', hp: 6, move: 8, aim: 8, damage: [3, 4], range: 24, grenades: 0 },
]);

export interface Unit {
  readonly id: number;
  readonly team: Team;
  readonly kind: KindId;
  readonly cell: number;
  readonly hp: number;
  readonly actions: number;
  readonly grenades: number;
  /** Will fire at the first enemy that moves in its sight. */
  readonly watching: boolean;
}

export interface BattleState {
  readonly mission: MissionId;
  /** The cell of the flag, if the mission has one. It comes down with the roof. */
  readonly flag: number | null;
  /** What fills each cell of the space. */
  readonly cells: Uint8Array;
  /** The living. */
  readonly units: readonly Unit[];
  readonly turn: Team;
  readonly round: number;
  readonly winner: Team | 'draw' | null;
  /** The dice, so that the same commands give the same battle. */
  readonly random: number;
}

export type Command =
  | { type: 'move'; unit: number; to: number }
  | { type: 'shoot'; unit: number; target: number }
  | { type: 'grenade'; unit: number; at: number }
  | { type: 'watch'; unit: number }
  | { type: 'endTurn' };

/** What a command led to, in order, for the view to play back. */
export type BattleEvent =
  | { type: 'step'; unit: number; path: readonly number[] }
  | { type: 'shot'; unit: number; target: number; chance: number; hit: boolean; damage: number; reaction: boolean }
  | { type: 'blast'; cell: number; thrower: number }
  /** The world changed: cells broken outright, and cells that came down after them. */
  | { type: 'broke'; before: Uint8Array; cells: Uint8Array; broken: readonly number[]; fallen: readonly number[] }
  | { type: 'hurt'; unit: number; damage: number; cause: 'blast' | 'fall' | 'rubble' }
  | { type: 'fell'; unit: number; to: number }
  | { type: 'died'; unit: number }
  | { type: 'turn'; team: Team; round: number }
  | { type: 'over'; winner: Team | 'draw' };

/** Who starts where, as x, y and z in cubes. They drop from there to whatever is below. */
type Squad = readonly (readonly [kind: KindId, x: number, y: number, z: number])[];

export type MissionId = 'fight' | 'assault' | 'sealed';

interface Mission {
  id: MissionId;
  /** The two squads. Where `swaps` is set, the seed decides which side gets which end. */
  squads: readonly [Squad, Squad];
  swaps: boolean;
  /** What Blue has to hold at the start of its turn to win, in cubes. */
  flag: readonly [x: number, y: number, z: number] | null;
  /**
   * Everyone carries climbing gear: they may stay hanging on a wall at the end of a move. Hands
   * full, they can do nothing else there. Without it a wall must be climbed in one go. On
   * cubes there is nowhere to hang, so it makes no difference.
   */
  gear: boolean;
  /** After this many rounds it is over: a draw, or Red's win if there was a flag to take. */
  rounds: number;
}

const ATTACKERS: Squad = [
  ['scout', 8, 8, 1],
  ['scout', 19, 8, 1],
  ['rifle', 11, 8, 1],
  ['rifle', 16, 8, 1],
  ['heavy', 13, 8, 2],
  ['marksman', 14, 8, 1],
];
/** Two on the roof, one on the floor below, one at the door. */
const GUARDS: Squad = [
  ['marksman', 13, ROOF + 1, 11],
  ['rifle', 16, ROOF + 1, 15],
  ['heavy', 13, ROOF - 1, 11],
  ['rifle', 14, GROUND, 11],
];

export const missions = new Catalog<Mission>('mission', [
  {
    id: 'fight',
    squads: [
      [
        ['scout', 4, 8, 1],
        ['rifle', 9, 8, 2],
        ['heavy', 14, 8, 2],
        ['marksman', 18, 8, 1],
      ],
      [
        ['scout', 20, 8, 27],
        ['rifle', 14, 8, 26],
        ['heavy', 10, 8, 26],
        ['marksman', 6, 8, 27],
      ],
    ],
    swaps: true,
    flag: null,
    gear: false,
    rounds: 25,
  },
  {
    id: 'assault',
    squads: [ATTACKERS, [...GUARDS, ['scout', 11, ROOF + 1, 13]]],
    swaps: false,
    flag: FLAG_AT,
    gear: true,
    rounds: 9,
  },
  // Nobody can come through a door here, so four are enough to hold it.
  { id: 'sealed', squads: [ATTACKERS, GUARDS], swaps: false, flag: FLAG_AT, gear: true, rounds: 9 },
]);
/** How near the flag counts as holding it, in cubes. */
const FLAG_REACH = 1.6;
const GRENADE = { range: 11, radius: 3, power: 7 } as const;

export interface Battle {
  /** The grid. It never changes, so it is kept beside the state and not in it. */
  readonly space: Space;
  readonly state: BattleState;
}

export function createBattle(
  lattice: LatticeId,
  seed: number,
  map: MapAt = arenaAt,
  missionId: MissionId = 'fight',
): Battle {
  const mission = missions.get(missionId);
  // What a map leaves hanging in the air has come down before anyone arrives.
  const { world } = settle(createArena(lattice, map));
  const units: Unit[] = [];
  const landing = (at: readonly [number, number, number]) =>
    freeCell(world, fall(world, cellAtCube(world, ...at)), units);
  for (const team of [0, 1] as const) {
    const squad = mission.squads[mission.swaps ? (((team + seed + 1) % 2) as Team) : team];
    squad.forEach(([kind, ...at], index) => {
      const { hp, grenades } = unitKinds.get(kind);
      // Three of the side that moves first have one action less in their first turn, which makes up for moving first.
      const actions = mission.swaps && team === 0 && index < 3 ? ACTIONS - 1 : ACTIONS;
      units.push({ id: units.length, team, kind, cell: landing(at), hp, actions, grenades, watching: false });
    });
  }
  const state: BattleState = {
    mission: missionId,
    flag: mission.flag && fall(world, cellAtCube(world, ...mission.flag)),
    cells: world.cells,
    units,
    turn: 0,
    round: 1,
    winner: null,
    random: new Random(seed).state,
  };
  return { space: world.space, state };
}

/** Where someone who comes down at a cell ends up: there, or beside it if it is taken or no place to stand. */
function freeCell(world: World, first: number, units: readonly Unit[], self?: Unit): number {
  const { space } = world;
  const free = (cell: number) => !units.some((other) => other.id !== self?.id && other.cell === cell);
  const queue = [first];
  for (const cell of queue) {
    if (free(cell) && footing(world, cell) > 0) return cell;
    for (const d of space.lattice.directions) {
      const next = space.neighbor(cell, d.index);
      if (isOpen(world, next) && !queue.includes(next) && queue.length < 200) queue.push(next);
    }
  }
  return first;
}

/** Whether a cell is close enough to the flag to hold it. */
export function atFlag(space: Space, state: BattleState, cell: number): boolean {
  return state.flag !== null && cubesBetween(space, cell, state.flag) <= FLAG_REACH;
}

export const worldOf = (space: Space, state: BattleState): World => ({ space, cells: state.cells });
export const unitById = (state: BattleState, id: number): Unit | undefined => state.units.find((u) => u.id === id);
export const unitAt = (state: BattleState, cell: number): Unit | undefined => state.units.find((u) => u.cell === cell);

/** Straight distance between two cells, in cubes. */
export function cubesBetween(space: Space, a: number, b: number): number {
  return distance(space.center(a), space.center(b)) / cubeSize(space.lattice.id);
}

/** Steps a kind can take with one action. A rhombic step is a diagonal of the cubes, √2 long. */
export function stepsPerAction(space: Space, kind: KindId): number {
  const { move } = unitKinds.get(kind);
  return Math.round(move * cubeSize(space.lattice.id));
}

/** Where a unit can go with one action. It may climb through cells it clings in, but not stop there. */
export function destinations(space: Space, state: BattleState, unit: Unit): Reach {
  const taken = new Set(state.units.map((u) => u.cell));
  return reachFrom(worldOf(space, state), unit.cell, stepsPerAction(space, unit.kind), (cell) => taken.has(cell));
}

/** Whether someone can stay and fight in a cell. */
export function canStand(world: World, cell: number): boolean {
  return isOpen(world, cell) && footing(world, cell) > 0 && !isClinging(world, cell);
}

/** Whether a unit may end a move in a cell: where it can stand, and with climbing gear also on a wall. */
export function canStop(space: Space, state: BattleState, cell: number): boolean {
  const world = worldOf(space, state);
  return canStand(world, cell) || (missions.get(state.mission).gear && isOpen(world, cell) && isClinging(world, cell));
}

/**
 * How much of someone in `target` a shooter at `from` can hit, 0 to 1.
 *
 * On cubes a low wall would hide a unit completely, since only the one neighbour counts, so
 * they need the rule XCOM has: a wall one cube high is half cover.
 */
export function exposure(world: World, target: number, from: number): number {
  const { space } = world;
  if (space.lattice.id !== 'cubic') return 1 - coverFrom(world, target, from);
  const toward = normalize(sub(space.center(from), space.center(target)));
  const up = space.lattice.up[0]?.index ?? 0;
  let cover = 0;
  for (const d of space.lattice.directions) {
    const facing = dot(d.unit, toward);
    const wall = space.neighbor(target, d.index);
    if (facing <= 0 || !isSolid(world, wall)) continue;
    cover += facing * facing * (d.rise === 0 && !isSolid(world, space.neighbor(wall, up)) ? 0.5 : 1);
  }
  // Open ground gives the same 25% that the faces below give on a rhombic lattice.
  return 1 - Math.max(cover, 0.25 * (1 - Math.max(0, toward[1])));
}

export interface Shot {
  /** Percent. */
  chance: number;
  exposure: number;
  /** Cubes. */
  distance: number;
  /** Caught without cover: one more point of damage. */
  flanked: boolean;
}

/** What a shot from one cell at another is worth, or `null` without a line of sight. */
export function shotFrom(world: World, kind: KindId, from: number, target: number): Shot | null {
  if (!canSee(world, from, target)) return null;
  const { aim, range } = unitKinds.get(kind);
  const open = exposure(world, target, from);
  const away = cubesBetween(world.space, from, target);
  const chance = Math.round(18 + 77 * open + aim - Math.max(0, away - range) * 3);
  return { chance: Math.min(95, Math.max(5, chance)), exposure: open, distance: away, flanked: open >= 0.7 };
}

export function canThrow(space: Space, state: BattleState, unit: Unit, at: number): boolean {
  const world = worldOf(space, state);
  return isOpen(world, at) && cubesBetween(space, unit.cell, at) <= GRENADE.range && canSee(world, unit.cell, at);
}

/** Damage a grenade does at a distance in cubes: 4 at the centre, nothing outside. */
export function blastDamage(away: number): number {
  return away > GRENADE.radius + 0.5 ? 0 : Math.max(1, 4 - Math.floor(away));
}

/** Why `team` may not do this now, or `null` when it may. */
export function check(space: Space, state: BattleState, command: Command, team: Team): string | null {
  if (state.winner !== null) return 'The battle is over.';
  if (team !== state.turn) return `It is ${TEAM_NAMES[state.turn]}'s turn.`;
  if (command.type === 'endTurn') return null;
  const unit = unitById(state, command.unit);
  if (!unit || unit.team !== team) return 'That is not one of your units.';
  if (unit.actions === 0) return 'That unit has no actions left.';
  const world = worldOf(space, state);
  if (command.type !== 'move' && isClinging(world, unit.cell)) return 'Both hands are on the wall.';
  switch (command.type) {
    case 'move':
      if (command.to === unit.cell || !destinations(space, state, unit).costs.has(command.to)) return 'Too far.';
      return canStop(space, state, command.to) ? null : 'There is nowhere to stand.';
    case 'shoot': {
      const target = unitById(state, command.target);
      if (!target || target.team === team) return 'That is not an enemy.';
      return canSee(world, unit.cell, target.cell) ? null : 'No line of sight.';
    }
    case 'grenade':
      if (unit.grenades === 0) return 'No grenades left.';
      return canThrow(space, state, unit, command.at) ? null : 'Too far, or out of sight.';
    case 'watch':
      return null;
  }
}

/** The state while a command is being worked out, and the record of what happened. */
class Draft {
  readonly events: BattleEvent[] = [];
  units: Unit[];
  world: World;
  readonly dice: Random;

  constructor(
    readonly space: Space,
    private readonly before: BattleState,
  ) {
    this.units = [...before.units];
    this.world = worldOf(space, before);
    this.dice = new Random(before.random);
  }

  unit(id: number): Unit | undefined {
    return this.units.find((u) => u.id === id);
  }

  change(id: number, change: Partial<Unit>) {
    this.units = this.units.map((u) => (u.id === id ? { ...u, ...change } : u));
  }

  hurt(id: number, damage: number) {
    const unit = this.unit(id);
    if (!unit) return;
    if (unit.hp > damage) {
      this.change(id, { hp: unit.hp - damage });
      return;
    }
    this.units = this.units.filter((u) => u.id !== id);
    this.events.push({ type: 'died', unit: id });
  }

  fire(shooter: Unit, target: Unit, reaction: boolean) {
    const shot = shotFrom(this.world, shooter.kind, shooter.cell, target.cell);
    if (!shot) return;
    const chance = Math.max(5, shot.chance - (reaction ? 15 : 0));
    const hit = this.dice.range(0, 100) < chance;
    const [least, most] = unitKinds.get(shooter.kind).damage;
    const power = this.dice.rangeInt(least, most + 1) + (shot.flanked ? 1 : 0);
    this.events.push({
      type: 'shot',
      unit: shooter.id,
      target: target.id,
      chance,
      hit,
      damage: hit ? power : 0,
      reaction,
    });
    if (hit) this.hurt(target.id, power);
    else this.chip(target.cell, shooter.cell, power);
  }

  /** A miss hits what the target hides behind, and may break it. */
  private chip(target: number, from: number, power: number) {
    const { space, world } = this;
    const toward = normalize(sub(space.center(from), space.center(target)));
    let struck = OUTSIDE;
    let straightest = 0.3;
    for (const d of space.lattice.directions) {
      const wall = space.neighbor(target, d.index);
      const facing = dot(d.unit, toward);
      if (d.rise < 0 || facing <= straightest || !isSolid(world, wall)) continue;
      [struck, straightest] = [wall, facing];
    }
    if (struck === OUTSIDE) return;
    if ((MATERIALS[world.cells[struck] as number] as MaterialType).toughness > power) return;
    const cells = world.cells.slice();
    cells[struck] = Fill.Air;
    this.reshape({ space, cells }, [struck]);
  }

  /** The world after something broke: what hangs in the air comes down, and so do the people on it. */
  reshape(damaged: World, broken: readonly number[]) {
    const { space } = this;
    const before = this.world.cells;
    const { world, fallen } = settle(damaged);
    const cells = world.cells === before ? before.slice() : world.cells;
    const buried = this.units.filter((unit) => cells[unit.cell] !== 0);
    for (const unit of buried) cells[unit.cell] = Fill.Air;
    this.world = { space, cells };
    this.events.push({ type: 'broke', before, cells, broken, fallen: fallen.map(({ from }) => from) });
    for (const unit of buried) {
      this.events.push({ type: 'hurt', unit: unit.id, damage: 2, cause: 'rubble' });
      this.hurt(unit.id, 2);
    }
    for (const unit of this.units) {
      // Down to the ground if theirs is gone, and beside whoever is already there.
      const landing = freeCell(this.world, fall(this.world, unit.cell), this.units, unit);
      if (landing === unit.cell) continue;
      const drop = space.layer(unit.cell) - space.layer(landing);
      this.change(unit.id, { cell: landing, watching: false });
      this.events.push({ type: 'fell', unit: unit.id, to: landing });
      const damage = Math.trunc(drop / 2);
      if (damage === 0) continue;
      this.events.push({ type: 'hurt', unit: unit.id, damage, cause: 'fall' });
      this.hurt(unit.id, damage);
    }
  }

  finish(change: Partial<BattleState> = {}): Applied {
    const alive = new Set(this.units.map((u) => u.team));
    let winner: BattleState['winner'] = null;
    if (alive.size === 1) winner = [...alive][0] as Team;
    else if (alive.size === 0) winner = 'draw';
    const { mission, flag } = this.before;
    const now: BattleState = { ...this.before, ...change, flag: flag === null ? null : fall(this.world, flag) };
    // Blue holds the flag if it still has someone there after Red's turn.
    const blueToMove = change.turn === 0;
    if (winner === null && blueToMove && this.units.some((u) => u.team === 0 && atFlag(this.space, now, u.cell)))
      winner = 0;
    if (winner === null && now.round > missions.get(mission).rounds) winner = flag === null ? 'draw' : 1;
    if (winner !== null) this.events.push({ type: 'over', winner });
    const state: BattleState = {
      ...now,
      cells: this.world.cells,
      units: this.units,
      random: this.dice.state,
      winner,
    };
    return { state, events: this.events };
  }
}

export interface Applied {
  state: BattleState;
  events: readonly BattleEvent[];
}

/** The state after `command`, which `check` must have allowed. Never changes its input. */
export function apply(space: Space, state: BattleState, command: Command): Applied {
  const draft = new Draft(space, state);
  if (command.type === 'endTurn') {
    const turn: Team = state.turn === 0 ? 1 : 0;
    const round = state.round + (turn === 0 ? 1 : 0);
    draft.units = draft.units.map((u) => (u.team === turn ? { ...u, actions: ACTIONS, watching: false } : u));
    draft.events.push({ type: 'turn', team: turn, round });
    return draft.finish({ turn, round });
  }
  const unit = unitById(state, command.unit) as Unit;
  switch (command.type) {
    case 'move':
      walk(draft, state, unit, command.to);
      break;
    case 'shoot':
      draft.change(unit.id, { actions: 0 });
      draft.fire(unit, unitById(state, command.target) as Unit, false);
      break;
    case 'grenade':
      draft.change(unit.id, { actions: 0, grenades: unit.grenades - 1 });
      detonate(draft, unit, command.at);
      break;
    case 'watch':
      draft.change(unit.id, { actions: 0, watching: true });
      break;
  }
  return draft.finish();
}

/** Walks step by step, because anyone watching may fire at each of them. */
function walk(draft: Draft, state: BattleState, unit: Unit, to: number) {
  const path = destinations(draft.space, state, unit).pathTo(to) ?? [];
  draft.change(unit.id, { actions: unit.actions - 1 });
  let walked = [unit.cell];
  const show = () => {
    if (walked.length > 1) draft.events.push({ type: 'step', unit: unit.id, path: walked });
  };
  for (const cell of path.slice(1)) {
    draft.change(unit.id, { cell });
    walked.push(cell);
    for (const guard of draft.units.filter((u) => u.watching && u.team !== unit.team)) {
      const now = draft.unit(unit.id);
      if (!now || !draft.unit(guard.id)?.watching) continue;
      const shot = shotFrom(draft.world, guard.kind, guard.cell, cell);
      // Nobody wastes the one shot on a glimpse.
      if (!shot || shot.chance < 35) continue;
      show();
      walked = [cell];
      draft.change(guard.id, { watching: false });
      draft.fire(guard, now, true);
    }
    // Killed, or the ground went with a stray shot: the walk ends here.
    if (draft.unit(unit.id)?.cell !== cell) {
      show();
      return;
    }
  }
  show();
}

function detonate(draft: Draft, thrower: Unit, at: number) {
  const { space } = draft;
  draft.events.push({ type: 'blast', cell: at, thrower: thrower.id });
  const inBlast = draft.units.map((unit) => ({ unit, damage: blastDamage(cubesBetween(space, unit.cell, at)) }));
  for (const { unit, damage } of inBlast) {
    if (damage === 0) continue;
    draft.events.push({ type: 'hurt', unit: unit.id, damage, cause: 'blast' });
    draft.hurt(unit.id, damage);
  }
  const { world, broken } = explode(draft.world, at, GRENADE.radius * cubeSize(space.lattice.id), GRENADE.power);
  if (broken.length > 0) draft.reshape(world, broken);
}
