import { type GameObject, Observable, type Vector3 } from '@synergy/engine';
import type { KindId, Team } from '../rules/battle';
import type { LatticeId } from '../rules/lattice';
import type { MapId } from '../rules/match';
import type { Look } from '../VoxelView';

export type Player = 'human' | 'computer';

export interface UnitTag {
  id: number;
  team: Team;
  kind: KindId;
  hp: number;
  maxHp: number;
  actions: number;
  watching: boolean;
  gameObject: GameObject;
  /** Chance to hit it from where the player is looking, for an enemy in sight. */
  chance: number | null;
}

export interface BattleHudState {
  lattice: LatticeId;
  map: MapId;
  look: Look;
  /** Hide what is above the selected unit, when it is under a roof. */
  openRoofs: boolean;
  players: readonly [Player, Player];
  /** The side played on this machine, in a match with someone on another one. */
  seat: Team | null;
  /** The other player is not there. */
  waiting: boolean;
  seed: number;
  turn: Team;
  round: number;
  /** Rounds in all, when there is a flag to take by then. */
  deadline: number | null;
  winner: Team | 'draw' | null;
  /** Something is being played back: no input. */
  busy: boolean;
  selected: number | null;
  grenades: number;
  mode: 'move' | 'grenade';
  /** One line about what the pointer is on. */
  hint: string;
  log: readonly string[];
}

export const battleHud = new Observable<BattleHudState>({
  lattice: 'rhombic',
  map: 'arena',
  look: 'cubes',
  openRoofs: true,
  players: ['human', 'computer'],
  seat: null,
  waiting: false,
  seed: 1,
  turn: 0,
  round: 1,
  deadline: null,
  winner: null,
  busy: false,
  selected: null,
  grenades: 0,
  mode: 'move',
  hint: '',
  log: [],
});

export const unitTags = new Observable<UnitTag[]>([]);

export interface Popup {
  id: number;
  at: Vector3;
  text: string;
  tone: 'bad' | 'dull' | 'good';
}

export const popups = new Observable<Popup[]>([]);
