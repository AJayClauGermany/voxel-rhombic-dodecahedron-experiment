/**
 * Lets the computer play itself on every lattice and prints the tables in section 4 of
 * game/docs/experiments.md: `bun run experiments:battles 240`. Seeded, so a run repeats.
 * 60 battles per matchup take a minute on four cores, and 240 four or more. Each matchup
 * runs in a worker of its own.
 */
import { Random } from '@synergy/engine/math';
import { apply, createBattle, shotFrom, type Team, type Unit, unitById, worldOf } from '../src/voxel/rules/battle';
import { chooseCommand, type Habits, heightOf } from '../src/voxel/rules/battleAi';
import { LATTICE_IDS, type LatticeId } from '../src/voxel/rules/lattice';

const BATTLES = Number(process.argv[2] ?? 60);
const FULL: Habits = { climbs: true, takesCover: true };
const RIVALS = {
  'the same player': FULL,
  'one that never climbs': { climbs: false, takesCover: true },
  'one that ignores cover': { climbs: true, takesCover: false },
} satisfies Record<string, Habits>;
type Rival = keyof typeof RIVALS;

interface Job {
  id: LatticeId;
  rival: Rival;
  battles: number;
}

/** Sums over all battles of a job. */
interface Tally {
  /** Battles won by the side that moves first, by the side that starts at the near end, and by the full player. */
  first: number;
  near: number;
  full: number;
  draws: number;
  rounds: number;
  shots: number;
  reactions: number;
  hits: number;
  chance: number;
  /** Shots from at least two cubes higher, and shots at someone without cover. */
  fromAbove: number;
  flanked: number;
  grenades: number;
  collapsed: number;
  falls: number;
  moves: number;
  /** Moves that end at another height than they began. */
  climbs: number;
}

function run({ id, rival, battles }: Job): Tally {
  const tally: Tally = {
    first: 0,
    near: 0,
    full: 0,
    draws: 0,
    rounds: 0,
    shots: 0,
    reactions: 0,
    hits: 0,
    chance: 0,
    fromAbove: 0,
    flanked: 0,
    grenades: 0,
    collapsed: 0,
    falls: 0,
    moves: 0,
    climbs: 0,
  };
  for (let seed = 1; seed <= battles; seed++) {
    const { space, state: start } = createBattle(id, seed);
    // Four seeds in a row give each player both ends and both turns.
    const full: Team = seed % 4 < 2 ? 0 : 1;
    const nearTeam = ((seed + 1) % 2) as Team;
    const dice = new Random(seed);
    let state = start;
    while (state.winner === null) {
      const command = chooseCommand(space, state, dice, state.turn === full ? FULL : RIVALS[rival]);
      const world = worldOf(space, state);
      const { state: next, events } = apply(space, state, command);
      for (const event of events) {
        if (event.type === 'shot') {
          tally.shots++;
          tally.chance += event.chance;
          if (event.hit) tally.hits++;
          if (event.reaction) tally.reactions++;
          else {
            const from = unitById(state, event.unit) as Unit;
            const target = unitById(state, event.target) as Unit;
            if (heightOf(space, from.cell) >= heightOf(space, target.cell) + 2) tally.fromAbove++;
            if (shotFrom(world, from.kind, from.cell, target.cell)?.flanked) tally.flanked++;
          }
        } else if (event.type === 'blast') tally.grenades++;
        else if (event.type === 'broke') tally.collapsed += event.fallen.length / (id === 'cubic' ? 2 : 1);
        else if (event.type === 'fell') tally.falls++;
      }
      if (command.type === 'move') {
        tally.moves++;
        const from = unitById(state, command.unit) as Unit;
        if (heightOf(space, from.cell) !== heightOf(space, command.to)) tally.climbs++;
      }
      state = next;
    }
    tally.rounds += state.round;
    if (state.winner === 'draw') tally.draws++;
    else {
      if (state.winner === 0) tally.first++;
      if (state.winner === nearTeam) tally.near++;
      if (state.winner === full) tally.full++;
    }
  }
  return tally;
}

const percent = (part: number, whole: number) => `${((part / whole) * 100).toFixed(0)}%`;
const each = (sum: number) => (sum / BATTLES).toFixed(1);

function table(title: string, head: readonly string[], rows: readonly (readonly (string | number)[])[]) {
  console.log(`\n### ${title}\n\n| ${head.join(' | ')} |\n|${head.map(() => '---').join('|')}|`);
  for (const row of rows) console.log(`| ${row.join(' | ')} |`);
}

function inWorker(job: Job): Promise<Tally> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(import.meta.url);
    worker.onmessage = (event: MessageEvent<Tally>) => {
      resolve(event.data);
      worker.terminate();
    };
    worker.onerror = (event) => reject(new Error(event.message));
    worker.postMessage(job);
  });
}

async function main() {
  const jobs = (Object.keys(RIVALS) as Rival[]).flatMap((rival) =>
    LATTICE_IDS.map((id): Job => ({ id, rival, battles: BATTLES })),
  );
  const waiting = [...jobs.entries()];
  const tallies: Tally[] = [];
  const hands = Math.max(1, Math.min(4, navigator.hardwareConcurrency - 1));
  await Promise.all(
    Array.from({ length: hands }, async () => {
      for (let next = waiting.shift(); next; next = waiting.shift()) tallies[next[0]] = await inWorker(next[1]);
    }),
  );
  const even = LATTICE_IDS.map((id, index) => [id, tallies[index] as Tally] as const);
  table(
    `Computer against itself, ${BATTLES} battles on each lattice, per battle`,
    ['Lattice', 'Rounds', 'Shots', 'of them reactions', 'Grenades', 'Cells collapsed', 'Falls'],
    even.map(([id, t]) => [
      id,
      each(t.rounds),
      each(t.shots),
      each(t.reactions),
      each(t.grenades),
      each(t.collapsed),
      each(t.falls),
    ]),
  );
  table(
    'The same battles: shots, moves and fairness',
    [
      'Lattice',
      'Mean chance',
      'Shots from 2+ cubes above',
      'Shots at someone open',
      'Moves that change height',
      'Won by the side that starts',
      'Won from the near end',
    ],
    even.map(([id, t]) => [
      id,
      percent(t.chance / 100, t.shots),
      percent(t.fromAbove, t.shots - t.reactions),
      percent(t.flanked, t.shots - t.reactions),
      percent(t.climbs, t.moves),
      percent(t.first, BATTLES - t.draws),
      percent(t.near, BATTLES - t.draws),
    ]),
  );
  table(
    `What a habit is worth: battles won by the full player, of ${BATTLES}`,
    ['Against', ...LATTICE_IDS],
    (Object.keys(RIVALS) as Rival[]).map((rival, row) => [
      rival,
      ...LATTICE_IDS.map((_id, column) => {
        const { full, draws } = tallies[row * LATTICE_IDS.length + column] as Tally;
        return percent(full, BATTLES - draws);
      }),
    ]),
  );
}

if (Bun.isMainThread) await main();
else {
  self.onmessage = (event: MessageEvent<Job>) => {
    postMessage(run(event.data));
  };
}
