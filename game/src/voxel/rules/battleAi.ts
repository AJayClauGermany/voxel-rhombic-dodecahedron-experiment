import type { Random } from '@synergy/engine/math';
import { cubeSize, GROUND } from './arena';
import {
  atFlag,
  type BattleState,
  blastDamage,
  canStand,
  canStop,
  canThrow,
  type Command,
  cubesBetween,
  destinations,
  shotFrom,
  stepsPerAction,
  type Unit,
  unitKinds,
  worldOf,
} from './battle';
import { costsTo, isClinging, reachFrom } from './movement';
import type { Space } from './space';

/** What the computer weighs. Damage is in points of health. */
const WEIGHTS = {
  /** Damage it expects to take against damage it expects to do. */
  danger: 0.45,
  /** Worth of each cube closer to the enemy, when there is nobody to shoot. */
  approach: 0.12,
  /** Worth of each step closer to the flag, for those who must take it and for those who guard it. */
  attack: 0.35,
  guard: 0.12,
  /** Worth of holding the flag. */
  hold: 4,
  /** Least it must gain to bother moving. */
  worthMoving: 0.25,
};

/** What a computer player makes use of. Leaving one out shows what it is worth (game/experiments/battles.ts). */
export interface Habits {
  /** Goes up on things: roofs, hills, crates. */
  climbs: boolean;
  /** Stays hanging on walls to get up them in several goes, where the mission's gear allows it. */
  hangs: boolean;
  /** Thinks of what the enemy can do to it where it stands. */
  takesCover: boolean;
}

/** Steps to the flag from where there is no way to it. */
const NO_WAY = 90;

const ALL_HABITS: Habits = { climbs: true, hangs: true, takesCover: true };

/** The next command of the side to move. It uses only what a player could, and ends its turn when every unit has acted. */
export function chooseCommand(space: Space, state: BattleState, random: Random, habits = ALL_HABITS): Command {
  const enemies = state.units.filter((u) => u.team !== state.turn);
  for (const unit of state.units) {
    if (unit.team !== state.turn || unit.actions === 0) continue;
    const command = plan(space, state, unit, enemies, random, habits);
    // Someone hanging on a wall with nowhere better to go does nothing: on to the next.
    if (command) return command;
  }
  return { type: 'endTurn' };
}

/** Damage a unit of this kind expects to do with a shot. */
function expected(kind: Unit['kind'], chance: number, flanked: boolean, hp: number): number {
  const [least, most] = unitKinds.get(kind).damage;
  const damage = (least + most) / 2 + (flanked ? 1 : 0);
  // Finishing someone off is worth more than the points.
  return (chance / 100) * (damage >= hp ? damage + 2 : damage);
}

function bestShot(space: Space, state: BattleState, unit: Unit, from: number, enemies: readonly Unit[]) {
  const world = worldOf(space, state);
  let best: { target: Unit; value: number; chance: number } | null = null;
  for (const target of enemies) {
    const shot = shotFrom(world, unit.kind, from, target.cell);
    if (!shot) continue;
    const value = expected(unit.kind, shot.chance, shot.flanked, target.hp);
    if (!best || value > best.value) best = { target, value, chance: shot.chance };
  }
  return best;
}

/** Damage to expect next turn when standing at `cell`. */
function danger(space: Space, state: BattleState, unit: Unit, cell: number, enemies: readonly Unit[]): number {
  const world = worldOf(space, state);
  let total = 0;
  for (const enemy of enemies) {
    const shot = shotFrom(world, enemy.kind, enemy.cell, cell);
    if (shot) total += expected(enemy.kind, shot.chance, shot.flanked, unit.hp);
  }
  return total;
}

function plan(
  space: Space,
  state: BattleState,
  unit: Unit,
  enemies: readonly Unit[],
  random: Random,
  habits: Habits,
): Command | null {
  const world = worldOf(space, state);
  const hanging = isClinging(world, unit.cell);
  const here = hanging ? null : bestShot(space, state, unit, unit.cell, enemies);

  const grenade = hanging ? null : bestGrenade(space, state, unit, enemies);
  if (grenade && grenade.value > (here?.value ?? 0) + 0.5) return { type: 'grenade', unit: unit.id, at: grenade.at };

  // The last action: a shot if there is one worth taking, unless there is a flag to reach.
  const rushing = state.flag !== null && unit.team === 0;
  if (!rushing && unit.actions === 1 && here && here.chance >= 20)
    return { type: 'shoot', unit: unit.id, target: here.target.id };

  const walkTo = state.flag === null ? walkingDistances(space, state, unit, enemies) : null;
  const toFlag = state.flag === null ? null : costsTo(world, state.flag);
  // What a place is worth for the mission, apart from the fighting.
  const purpose = (cell: number, canShoot: boolean): number => {
    if (walkTo) return canShoot ? 0 : -WEIGHTS.approach * (walkTo.get(cell) ?? 60);
    const away = Math.min(NO_WAY, toFlag?.[cell] ?? NO_WAY);
    if (unit.team === 1) return -WEIGHTS.guard * away;
    return -WEIGHTS.attack * away + (atFlag(space, state, cell) ? WEIGHTS.hold : 0);
  };
  const worth = (cell: number): number => {
    const shot = isClinging(world, cell) ? null : bestShot(space, state, unit, cell, enemies);
    // With one action left, a shot has to wait a turn.
    const offence = (shot?.value ?? 0) * (unit.actions === 1 ? 0.3 : 1);
    const risk = habits.takesCover ? WEIGHTS.danger * danger(space, state, unit, cell, enemies) : 0;
    return offence - risk + purpose(cell, shot !== null);
  };

  const standing = worth(unit.cell);
  let best = { cell: unit.cell, value: standing + WEIGHTS.worthMoving };
  for (const cell of destinations(space, state, unit).costs.keys()) {
    if (cell === unit.cell || !(habits.hangs ? canStop(space, state, cell) : canStand(world, cell))) continue;
    if (!habits.climbs && heightOf(space, cell) > 0) continue;
    const value = worth(cell) + random.range(0, 0.02);
    if (value > best.value) best = { cell, value };
  }
  if (best.cell !== unit.cell) return { type: 'move', unit: unit.id, to: best.cell };
  if (here && here.chance >= 20) return { type: 'shoot', unit: unit.id, target: here.target.id };
  return hanging ? null : { type: 'watch', unit: unit.id };
}

/** Cubes above the ground, for someone standing in a cell. */
export const heightOf = (space: Space, cell: number): number =>
  Math.max(0, Math.round(space.center(cell)[1] / cubeSize(space.lattice.id)) - GROUND);

/** Steps from each cell to the nearest enemy, so that walking round a house counts as progress. */
function walkingDistances(space: Space, state: BattleState, unit: Unit, enemies: readonly Unit[]): Map<number, number> {
  const world = worldOf(space, state);
  const nearest = new Map<number, number>();
  const reach = stepsPerAction(space, unit.kind) * 6;
  for (const enemy of enemies) {
    for (const [cell, cost] of reachFrom(world, enemy.cell, reach, () => false).costs) {
      if (cost < (nearest.get(cell) ?? Number.POSITIVE_INFINITY)) nearest.set(cell, cost);
    }
  }
  return nearest;
}

function bestGrenade(space: Space, state: BattleState, unit: Unit, enemies: readonly Unit[]) {
  if (unit.grenades === 0) return null;
  let best: { at: number; value: number } | null = null;
  for (const enemy of enemies) {
    if (!canThrow(space, state, unit, enemy.cell)) continue;
    let value = 0;
    for (const other of state.units) {
      const damage = blastDamage(cubesBetween(space, other.cell, enemy.cell));
      value += (other.team === unit.team ? -1.5 : 1) * (damage >= other.hp ? other.hp + 2 : damage);
    }
    if (!best || value > best.value) best = { at: enemy.cell, value };
  }
  return best;
}
