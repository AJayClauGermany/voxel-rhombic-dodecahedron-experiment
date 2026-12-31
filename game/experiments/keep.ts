/**
 * Lets the computer storm the keep on every lattice and prints the tables in section 7 of
 * game/docs/experiments.md: `bun run experiments:keep 80`. Seeded, so a run repeats. The
 * 20 battles it plays without a number take about a minute on four cores.
 */
import { Random } from '@synergy/engine/math';
import { cubeSize } from '../src/voxel/rules/arena';
import { apply, atFlag, createBattle, destinations, type Unit, unitById, worldOf } from '../src/voxel/rules/battle';
import { chooseCommand } from '../src/voxel/rules/battleAi';
import { keepAt, ROOF, sealedKeepAt } from '../src/voxel/rules/keep';
import { LATTICE_IDS, type LatticeId } from '../src/voxel/rules/lattice';
import { reachFrom, stepsFrom } from '../src/voxel/rules/movement';
import { inWorkers, percent, table } from './report';

const BATTLES = Number(process.argv[2] ?? 20);
const MAPS = { assault: keepAt, sealed: sealedKeepAt } as const;

interface Job {
  id: LatticeId;
  mission: keyof typeof MAPS;
  /** Whether Blue uses its climbing gear. */
  gear: boolean;
  battles: number;
}

/** Outside the walls and above the first floor: only a climber gets there. */
function onOuterWall(id: LatticeId, center: readonly [number, number, number]): boolean {
  const [x, y, z] = center.map((v) => v / cubeSize(id)) as [number, number, number];
  return y > 4.5 && (x < 8.8 || x > 18.2 || z < 8.8 || z > 18.2);
}

function run({ id, mission, gear, battles }: Job) {
  const tally = { won: 0, byFlag: 0, rounds: 0, climbs: 0 };
  for (let seed = 1; seed <= battles; seed++) {
    const { space, state: start } = createBattle(id, seed, MAPS[mission], mission);
    const dice = new Random(seed);
    let state = start;
    while (state.winner === null) {
      const habits = { climbs: true, hangs: gear || state.turn === 1, takesCover: true };
      const command = chooseCommand(space, state, dice, habits);
      if (command.type === 'move' && state.turn === 0) {
        const path = destinations(space, state, unitById(state, command.unit) as Unit).pathTo(command.to) ?? [];
        if (path.some((cell) => onOuterWall(id, space.center(cell)))) tally.climbs++;
      }
      ({ state } = apply(space, state, command));
    }
    tally.rounds += state.round;
    if (state.winner !== 0) continue;
    tally.won++;
    if (state.units.some((u) => u.team === 0 && atFlag(space, state, u.cell))) tally.byFlag++;
  }
  return tally;
}

/** Cells of the roof one can step onto from somewhere that is not the roof, coming from outside. */
function waysOntoRoof(id: LatticeId, mission: keyof typeof MAPS): number {
  const { space, state } = createBattle(id, 1, MAPS[mission], mission);
  const world = worldOf(space, state);
  const isRoof = (cell: number) => {
    const [x, y, z] = space.center(cell).map((v) => v / cubeSize(id)) as [number, number, number];
    return y > ROOF + 0.5 && x > 8.8 && x < 18.2 && z > 8.8 && z < 18.2;
  };
  const ways = new Set<number>();
  for (const cell of reachFrom(world, (state.units[0] as Unit).cell, 500, () => false).costs.keys()) {
    if (!isRoof(cell)) stepsFrom(world, cell, (to) => isRoof(to) && ways.add(to));
  }
  return ways.size;
}

const MISSIONS = ['assault', 'sealed'] as const;
const jobs: Job[] = MISSIONS.flatMap((mission) => [
  ...LATTICE_IDS.map((id): Job => ({ id, mission, gear: true, battles: BATTLES })),
  { id: 'rhombic', mission, gear: false, battles: BATTLES },
]);
const results = await inWorkers(import.meta.url, jobs, run);
table(
  `Storming the keep, ${BATTLES} battles each`,
  [
    'Keep',
    'Lattice',
    'Ways onto the roof',
    'Won by the attackers',
    'with someone at the flag',
    'Rounds',
    'Moves over the outer wall',
  ],
  jobs.map(({ id, mission, gear }, index) => {
    const { won, byFlag, rounds, climbs } = results[index] as ReturnType<typeof run>;
    return [
      mission === 'assault' ? 'door open, 5 guards' : 'no door, 4 guards',
      gear ? id : `${id}, no climbing gear`,
      waysOntoRoof(id, mission),
      percent(won / BATTLES, 0),
      percent(byFlag / BATTLES, 0),
      (rounds / BATTLES).toFixed(1),
      (climbs / BATTLES).toFixed(1),
    ];
  }),
);
