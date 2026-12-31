import { arenaAt, type MapAt } from './arena';
import { type Battle, type Command, createBattle, type MissionId } from './battle';
import { keepAt, sealedKeepAt } from './keep';
import type { LatticeId } from './lattice';
import { fromSave, mapFrom } from './site';

/** The open battlefield, the keep to storm, with its door open or walled up, or what was built in the workshop. */
export type MapId = 'arena' | 'keep' | 'sealed' | 'workshop';

/** All it takes to begin the same battle on another machine. */
export interface Setup {
  lattice: LatticeId;
  seed: number;
  map: MapId;
  /** The map from the workshop, as it is saved. Another player does not have it. */
  site: string | null;
}

/** What players send each other: a battle to begin, then what they do in it. */
export type MatchCommand = Command | { type: 'start'; setup: Setup };

const MISSIONS: Record<MapId, MissionId> = { arena: 'fight', workshop: 'fight', keep: 'assault', sealed: 'sealed' };

/** The map to fight on. Without one from the workshop, the arena. */
export function mapOf({ map, site }: Setup): MapAt {
  if (map === 'keep') return keepAt;
  if (map === 'sealed') return sealedKeepAt;
  const built = map === 'workshop' ? fromSave(site) : null;
  return built ? mapFrom(built) : arenaAt;
}

export const beginBattle = (setup: Setup): Battle =>
  createBattle(setup.lattice, setup.seed, mapOf(setup), MISSIONS[setup.map]);
