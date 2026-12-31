# Rhombic dodecahedra for a voxel tactics game: what we found

Eight experiments, playable at
https://ajayclaugermany.github.io/voxel-rhombic-dodecahedron-experiment/ and written up with their
measurements in [experiments.md](experiments.md). This page is the short version.

## Is it worth it?

**Yes, for a tactics game about buildings and height, and only with maps made for it.** On open
ground it plays like a square grid. What it adds appears where there are walls, roofs and
ledges, and there it adds things that cubes do not have without extra rules.

| | Cubes | Rhombic dodecahedra |
|---|---|---|
| Neighbours | 6 across a face, 12 across an edge, 8 at a corner, each needing a rule | 12, all across a face, all equally far |
| Going up | a rule for steps; walls need ladders or a rule of their own | the same rule as walking; every wall can be climbed |
| Cover | low walls need a "half cover" rule | comes in degrees, by direction and height, from the 12 faces |
| What minding cover is worth (experiment 4) | wins 55% of battles | wins 68% (`rhombic`; `rhombicHex` 55%) |
| Ways onto a keep's roof (experiment 7) | the stairs | anywhere along the wall |
| Attackers take the keep | 5% of battles | 55% (`rhombic`; `rhombicHex` 20%) |
| What collapses after an explosion | the most | a third as much on `rhombic`, nearly as much on `rhombicHex` |
| Zero gravity (experiment 5): rocks one can get to | under 1%; 59% if edges count as directions too | 26% |
| Open floor | four ways, or eight with diagonal rules | four ways (`rhombic`), six (`rhombicHex`) |
| Smallest door or pillar | 1 cube | 2 cubes |

**Read the table fairly.** "Cubes" are plain cubes: six neighbours and no added rules. Most of what the
new grid gives can be had on cubes with special cases: edge moves, half cover, climbable walls. The gain is
that one rule does it all and the pieces agree with each other. The keep's percentages also depend
on the number of guards, which was chosen to make `rhombic` even.

## What a player sees

- **Ordinary cubes work.** The grid's cells are every second cube of a normal voxel world, and the cubes
  in between are drawn when the cells around them ask for it. Nobody has to be told.
- **The true shape is for looking under the hood.** A floor of dodecahedra is a field of
  spikes. It suits zero gravity, where there is no floor.
- **Build with blocks of 2×2×2 cubes**, exactly four cells. That removes every odd-and-even problem.
- **Show, do not leave to the eye.** About 3% of sight lines differ from what the cubes suggest,
  so the game has to say what a move or a shot will do.

## Recommended direction

1. The `rhombic` lattice, drawn as cubes, with maps made of 2×2×2 blocks. Keep `rhombicHex` for
   natural terrain: it has rounder movement on the flat, but no straight walls.
2. Make missions about climbing: roofs to hold, walls to scale, floors to drop through. Height
   alone was worth no more than on cubes (experiment 4); a goal up there makes the difference
   (experiment 7).
3. Treat climbing as equipment. Everyone being able to go over every wall is the
   grid's most distinctive feature, so who can do it, and how far, is a design lever.
4. A zero-gravity mode is the most unusual game here, and needs a camera that finds its own angle.

## How the template held up

It carried all eight experiments. Tests that run real scenes without a browser, `bun run check` and
the screenshot tool caught most mistakes early, and its command sessions put the battle online with
no change to the rules. Where it did not fit:

| Issue | What we did |
|---|---|
| `Mesh` had no vertex colours | Added `mesh.colors` and `material.vertexColors` to the engine, with a test |
| `Grid` and `Tilemap` are flat: no neighbour above or below | Wrote our own lattice and space (`game/src/voxel/rules/lattice.ts`, `space.ts`) |
| `findReachable` makes objects and text keys per cell: 1.4 ms against 0.25 ms | Own search over numbered cells; a computer player asks hundreds of times a turn |
| Setting a visible mesh's arrays uploads it once for each | `VoxelView` detaches the mesh first |
| `Material` cannot draw through what is in front | Reached for PlayCanvas in `game/src/voxel/glow.ts` |
| `Debug.log(message, object)` prints the whole object in headless tests, 20,000 lines | Left the object out |
| Opening an online room was written into the Skirmish sample | Moved to `game/src/rooms.ts`, for any game on commands |
| The turn banner covered the Menu button on narrow screens | Moved it |

## Not answered

- **Nobody but us has played it.** Every number comes from computer players that look one move ahead. Whether
  people enjoy it, or notice the grid, needs people.
- **How fast it runs on real machines.** Four of the scenes were looked at in both WebGPU and WebGL2, but with software
  rendering; no graphics card or phone was measured. Every edit rebuilds the whole mesh, which is
  fine for a map of this size and would need chunks for a large one.
- **Online play between two homes.** It works between two browsers on one computer, over PeerJS.
