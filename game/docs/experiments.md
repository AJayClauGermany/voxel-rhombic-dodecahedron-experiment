# Rhombic voxels: the experiments

The question: can a tactics game in the style of XCOM run on a honeycomb of **rhombic
dodecahedra** instead of cubes, and does that give it something cubes cannot? The player
may still see cubes; the grid underneath is what changes.

Everything is in `game/src/voxel/`. The rules (`game/src/voxel/rules/`) are written against
one description of a lattice, so the same code runs on three of them:

| Lattice | Cell | Neighbours sharing a face |
|---------|------|---------------------------|
| `cubic` | cube, the baseline | 6: 1 above, 4 beside, 1 below |
| `rhombic` | rhombic dodecahedron on a square floor | 12: 4 above, 4 beside, 4 below |
| `rhombicHex` | the same honeycomb, tipped onto a triangular floor | 12: 3 above, 6 beside, 3 below |

Play them at https://ajayclaugermany.github.io/voxel-rhombic-dodecahedron-experiment/
The short version of what they showed is in [findings.md](findings.md).

## 1. Honeycomb: what does it look like?

`?scene=Honeycomb`. The same shapes on each lattice, drawn three ways.

**The player can see cubes, and nothing is lost.** There are two exact ways to do it:

- **Cubes** (`game/src/voxel/rules/cubes.ts`). The centres of the honeycomb are the black
  squares of a 3D chessboard of cubes. One dodecahedron has the volume of two of those cubes:
  its own black one, and a sixth of each of the six white ones around it. Drawing a white cube
  when at least 3 of its 6 cells are filled, two of them opposite each other, turns the
  honeycomb into an ordinary voxel world: floors and walls along the axes are flat, one cube
  thick, with straight edges. In these terms a unit stands on black squares, and its 12 moves
  are the diagonals of the cubes: it moves like a **bishop in 3D**.
- **Blocks.** Each cell is a square block, and each layer sits half a block over, both ways.
  A block touches 4 beside it and a quarter of 4 above and 4 below: exactly the 12 neighbours.
  For `rhombicHex` the same works with hexagonal prisms, each touching a third of 3 above and
  3 below. The tests check that the faces match one to one and fill the same volume.

**What went wrong, or at least differently**

- **A lattice has directions in which a wall is flat, and blocks have others.** One sheet of
  rhombic cells along the axes is a flat wall as cubes, and a zigzag as blocks. Turned 45°, it
  is ragged as cubes and corrugated as blocks. A level has to be built along the axes.
- **`rhombicHex` has no flat vertical wall in any look**, because its layers repeat every
  three, not every two. It is a terrain lattice, not an architecture lattice.
- **The true shape is hard to read.** A floor of dodecahedra is a field of spikes. It shows
  what the rules see, so it is worth having as an overlay, not as the game's picture.
- A dodecahedron is √2 times as tall as it is wide, standing on its point: closer to the
  proportions of a person than a cube is.

**What the template needed**

- `Mesh` had no vertex colours, which voxels need for material and baked shadow in one draw
  call. Added as Unity has it: `mesh.colors`, with `material.vertexColors`.
- Assigning `vertices`, `normals`, `colors` and `triangles` one after the other to a mesh that
  is on screen uploads it once per assignment. `game/src/voxel/VoxelView.ts` detaches the mesh first.

## 2. Fieldwork: how does it play?

`?scene=Fieldwork`. One battlefield on each lattice: a house, a watchtower, a hill, crates and
sandbags. Walk, see how exposed every spot is, blow holes in things. The tables below come
from `bun run experiments` (`game/experiments/measure.ts`), which is seeded.

**What the 12 faces give for free**

- **Steps, slopes and climbing are one rule**: *enter any open neighbour that has something
  under it.* Cubes need separate cases for hopping up, dropping down and cutting corners
  (compare `rhombicSteps` and `cubicSteps` in `game/src/voxel/rules/movement.ts`). Nobody wrote
  a rule for climbing walls: next to a wall there is always a cell held up by one cell of it.
- **Footing is a number, not a yes or no.** A cell rests on four others. Held by 4 or 3 is firm,
  2 is balancing on a wall or wedged into a corner, 1 is clinging.
- **Cover is graded, and high ground works by itself.** Each neighbour hides you by cos² of its
  angle to the attacker, and on these lattices the shares always add up to exactly 1. Cubes
  cannot tell a low wall from a high one without looking further than their neighbours;
  dodecahedra can, because the faces above take part:

| Lattice | Open: level | above | Low wall: level | above | High wall: level | above |
|---|---|---|---|---|---|---|
| cubic | 0% | 0% | 100% | 50% | 100% | 50% |
| rhombic | 25% | 0% | 75% | 25% | 100% | 75% |

  (Share hidden from an attacker level with you, and from one 45° above.)

- **No two cells touch along an edge only.** On cubes 12 neighbours do, and every one is a
  question: can I walk, see or leak between them? Here there is nothing to decide.

| Lattice | Across a face | Only along an edge | Only at a corner |
|---|---|---|---|
| cubic | 6 | 12 | 8 |
| rhombic, rhombicHex | 12 | 0 | 6 |

- **Buildings are masonry.** Each cell rests on several, so load finds a way round a hole. The
  same charges against the same house bring down about a third as much as on cubes, although
  they break slightly more directly:

| Lattice | Places to stand | of them clinging | Reachable | Cheapest way to the roof | Broken per charge | Collapsed after it |
|---|---|---|---|---|---|---|
| cubic | 875 | 0 | 97.7% | 24.5 | 12.1 | 5.1 |
| rhombic | 833 | 379 | 99.9% | 17 | 15.2 | 1.8 |
| rhombicHex | 765 | 260 | 100.0% | 18 | 18.7 | 4.6 |

**What does not get better, or gets worse**

- **On a flat floor `rhombic` is only a four-way grid.** Its range is a square, reaching √2
  further towards the corners. `rhombicHex` has six ways and is much rounder. In open space
  dodecahedra beat plain cubes, but cubes that move in all 26 directions at 1, √2 and √3 are
  rounder than either. "All neighbours are equally far" makes rules simple, not circles round.

| Way of moving | In space: mean | worst against best | On a flat floor: mean | worst against best |
|---|---|---|---|---|
| cubic, 6 faces | 1.50 | 1.72 | 1.27 | 1.41 |
| cubic, 26 ways, each costs 1 | 0.83 | 1.73 | 0.90 | 1.41 |
| cubic, 26 ways, costs 1, √2, √3 | 1.09 | 1.13 | 1.06 | 1.08 |
| rhombic, 12 faces, each costs 1 | 1.22 | 1.41 | 1.27 | 1.41 |
| rhombicHex, 12 faces, each costs 1 | 1.22 | 1.41 | 1.10 | 1.15 |

  (Length of the path over the straight distance.)

- **Sight lines still graze edges**, nearly as often as on cubes: 45% against 56% of lines
  run exactly along an edge or corner, and for 13.5% against 16.5% it matters. The rule here
  lets such a line pass if either side is open, and is the same in both directions.
- **Everything has a parity.** A doorway one cube wide can be walked through at every second
  position only, and a pillar one cube thick does not hold together. Doors, windows and pillars
  must be two cubes wide. A level editor would have to enforce it.
- **Walls everywhere are climbable**, whether or not the design wants it. A game that needs
  sheer walls has to add a rule to forbid them.

**Are the cubes an honest picture?** Nearly. No step ever passes through a corner that is drawn
solid. Of straight lines between places to stand, 3.2% pass through a drawn cube and 3.1% are
blocked where nothing is drawn. So the game must show what a shot will do, not leave the
player to judge it by eye.

**What the template needed**

- The engine's `findReachable` works on this grid unchanged, but takes 1.4 ms where a search
  over numbered cells takes 0.25 ms: every cell is a `Vector3Int` and a text key. That is
  fine for a player's click, not for a computer player that asks hundreds of times a turn.
- `Grid` and `Tilemap` are flat: cells have a layer, but no notion of a neighbour above. None
  of the tile system could be used for this.

## 3. Firefight

*Menu, "3. Firefight". `game/src/voxel/battle`, rules in `game/src/voxel/rules/battle.ts` and `battleAi.ts`.*

The question: do the systems of experiment 2 add up to a game? Two squads of four (scout,
rifleman, heavy, marksman), two actions each, with shots, grenades, overwatch, falling
masonry and a computer opponent. Every rule is the same on every lattice, and all distances
are given in cubes, so the grid underneath can be swapped with one button and compared.

Tiles show the worst that an enemy in sight could do to someone there: green is well covered,
red is open, blue is out of sight. That one picture replaces XCOM's shields, because cover
here has a direction and a height and is rarely just "half" or "full".

**What works**

- **The rules stayed small.** There is no rule for climbing, flanking, shooting from above,
  or which wall protects from where. They all come out of "neighbour with something under it"
  and "how much of the twelve faces towards the shooter is solid". On cubes, one extra rule was
  needed: a wall one cube high has to be declared half cover, or it hides a unit completely.
- **The world is part of the fight.** A miss may break what the target hides behind, and a
  grenade takes the floor from under a marksman on a roof.
- **Nobody has to know about the grid.** With the cubes look it plays as a normal voxel tactics
  game. What gives the grid away is that only every second cube is a place to stand, so the
  tiles are turned by 45° against the cubes.

**What needs care**

- **A step is √2 cubes long**, and half as many tiles cover the same ground. A map has to be
  about 1.4 times as wide in cubes to feel as roomy as one made of cubes.
- **Moving first is worth a lot**, on every lattice: it won about three battles in four between
  two computer players until some of that side got one action less in the first turn (section 4).
- **Roofs hide rooms.** Whoever is selected under a roof gets it taken off, like in XCOM.

**What the template needed**

- `Debug.log(message, this.gameObject)` is what the guide recommends, but in a headless test
  it prints the whole object, over 20,000 lines here. A test that logs should leave it out.
- On a narrow screen the turn banner sat under the Menu button. It is on the right now.
- `Observable.update` warns when it is given the same object back, which caught a needless
  update here.

## 4. Computer against itself

*`bun run experiments:battles 240`, in `game/experiments/battles.ts`. No screen of its own; "Watch" in
the firefight's setup shows the same players.*

The question: does the grid change how a battle goes, or only how it looks? The same two
computer players fight the same map on each lattice, 240 times per matchup. That pins a percentage
down to about 6 points either way, so two of them have to be 9 apart to mean anything.

| Per battle | Rounds | Shots | of them reactions | Grenades | Cells collapsed | Falls |
|---|---|---|---|---|---|---|
| cubic | 4.8 | 17.1 | 0.1 | 2.7 | 8.6 | 1.6 |
| rhombic | 5.7 | 23.3 | 0.7 | 1.4 | 2.5 | 0.8 |
| rhombicHex | 4.9 | 18.8 | 1.1 | 1.8 | 7.8 | 1.2 |

| | Mean chance to hit | Shots from 2+ cubes above | Shots at someone open | Moves that change height | Won by the side that starts | Won from the near end |
|---|---|---|---|---|---|---|
| cubic | 65% | 15% | 75% | 18% | 55% | 47% |
| rhombic | 56% | 15% | 68% | 28% | 57% | 56% |
| rhombicHex | 63% | 3% | 65% | 17% | 47% | 61% |

What is a habit worth? The full player against one that lacks it, battles won by the full one:

| Against | cubic | rhombic | rhombicHex |
|---|---|---|---|
| the same player | 51% | 48% | 46% |
| one that never climbs | 57% | 55% | 47% |
| one that ignores cover | 55% | 68% | 55% |

- **Where you stand matters more on `rhombic`.** Minding cover wins 68% of battles against a
  player that does not, and on the other two only 55%. Cover there is a matter of degree, so there is
  nearly always a better place within reach, and shots hit less often.
- **Height does not matter more.** Units on `rhombic` go up and down half as often again, but
  being able to is worth no more than on cubes. Easy climbing is
  movement, not yet an advantage. A game that wants the third dimension to decide battles has
  to give it a reason: a longer sight line, a goal on a roof, enemies that come over walls.
- **Battles are longer and hold together better.** A quarter of the rubble, half the grenades.
- **The map suits some lattices better.** On `rhombicHex` hardly anyone fires from above, probably because its
  layers are higher (0.82 against 0.71) and the arena, drawn in cubes, gives it uneven roofs.
  A real game should build its maps for the lattice it uses.
- **Moving first**: three of the four units on the starting side now have one action less in
  the first round. That leaves 47% to 57%.

These numbers were taken again after experiment 7 changed the computer player and forbade shooting from a
wall. The first run agreed, except that `rhombicHex` got 63% for cover. That did not hold up.

The computer player is simple: it looks one move ahead and does not work as a team. A better one
may use height better, so read the second point as "not by itself".

## 5. Drift

*Menu, "5. Drift". `game/src/voxel/drift`, rules in `game/src/voxel/rules/drift.ts`. The table is part of `bun run experiments`.*

The question: experiments 2 to 4 have a floor, and a floor uses only some of the twelve
directions. What if nothing is down? Someone who lets go of a rock flies straight on, along one of
the grid's own directions, until the next rock stops them. Reach the beacon in as few
launches as possible.

| Rocks | Ways to launch | Open from a rock | Places reached | Launches to the farthest |
|---|---|---|---|---|
| 20 | cubic, 6 faces | 0.9 | 0.4% | 1.5 |
| 20 | cubic, 18: faces and edges | 2.2 | 34.9% | 11.0 |
| 20 | cubic, 26: corners too | 3.0 | 62.0% | 11.2 |
| 20 | rhombic, 12 faces | 1.4 | 9.9% | 11.5 |
| 20 | rhombicHex, 12 faces | 1.3 | 6.8% | 9.4 |
| 34 | cubic, 6 faces | 1.0 | 0.6% | 2.7 |
| 34 | cubic, 18: faces and edges | 2.9 | 59.2% | 13.3 |
| 34 | cubic, 26: corners too | 4.2 | 81.1% | 10.7 |
| 34 | rhombic, 12 faces | 2.5 | 25.9% | 13.8 |
| 34 | rhombicHex, 12 faces | 2.1 | 23.3% | 12.1 |

  (The same rocks, sampled on each lattice; 72 starts each. "Open" counts launches that end at a rock.)

- **Twelve directions make a game where six do not.** With six, a launch leads on to about one
  other place, so the way soon ends and under 1% of the field can be reached. With twelve it
  is a network, with routes a dozen launches long.
- **Cubes can catch up, at a price.** Let them fly through edges, 18 ways, and they connect more
  of the field than dodecahedra do. But then flights slip between two rocks that touch along an
  edge, and a diagonal step is 1.4 times a straight one. On dodecahedra every flight
  leaves through a face, and all steps are equally long.
- **It is the purest use of the grid so far.** No direction is special, so the lattice shows what
  it is, and the true shape is the better picture: a flight leaves through the middle of a face.
- **Seeing is the hard part.** Rocks on all sides hide the player from any fixed camera angle.
  The camera tries 72 angles after each flight and takes the one that shows the most, and
  flight lines are drawn through the rocks. A tactics game out here would need both.

**What the template needed**: `Material` has no way to draw something through what is in front of
it, so `showThrough` in `game/src/voxel/glow.ts` reaches for PlayCanvas's `depthTest`.

## 6. Workshop

*Menu, "6. Workshop". `game/src/voxel/workshop`, rules in `game/src/voxel/rules/site.ts`. The table is part of `bun run experiments`.*

The question: placing and removing blocks is what voxel games are about. Can a player do that
while seeing cubes, when only every second cube is a cell of the grid? You can dig and build on
the arena or an empty field, walk on the result, and fight on it on any lattice.

Two brushes are there to compare. **One cell** is the smallest change the grid knows: one cube, and
whichever white cubes appear or vanish with it. **A block** is two by two by two cubes, which
holds exactly four cells. What one click with the small brush does to the picture:

| Click | None: it fell at once | 1 cube | 2 | 3 | 4 or more | Mean |
|---|---|---|---|---|---|---|
| dig | 0.0% | 49.3% | 30.0% | 20.0% | 0.7% | 1.7 |
| build | 1.3% | 57.0% | 37.7% | 4.0% | 0.0% | 1.4 |

- **The unit to build with is the block of 2×2×2.** Blocks fit together without gaps, stand up,
  are wide enough for doors and pillars, and on open ground show as exactly the eight cubes that
  were asked for. So every parity problem of experiment 2 disappears for the player: they see a
  voxel game with half-size detail on each block. Where a block meets a slope, a white cube
  beside it may still appear.
- **The single cell is honest and confusing.** Half the clicks change more than one cube, and two
  cells beside each other touch only along an edge in the picture. It is a tool for the level's
  maker, best with the true shape shown.
- **Maps can be kept as cubes.** A map is one number per cube, and each lattice reads the cubes it
  needs. The same save can be fought on with all three.
- **Showing what will fall is needed.** The brush turns red where the result would not hold.

**What the template needed**: nothing. It has no save API on purpose, and its `save-load` guide was
enough: a version number, a checked load, and a round-trip test.

## 7. Storming the keep

*Menu, "3. Firefight", then "Storm the keep" or "Keep without a door" under Map. The keep is in
`game/src/voxel/rules/keep.ts`; the table comes from `bun run experiments:keep 80`.*

The question: experiment 4 found that being able to climb was worth no more than on cubes. Was that the
grid, or the map? Here six attackers must hold a flag on the roof of a keep, seven cubes up, within nine
rounds. One keep has a door and stairs inside. The other has no way in at all.

One rule was added: **climbing gear**. With it, a unit may end its move hanging on a wall, where it
can do nothing else. Without it, a wall has to be climbed in one move, and this one is too high.

| Keep | Lattice | Ways onto the roof | Won by the attackers | with someone at the flag | Rounds | Moves over the outer wall |
|---|---|---|---|---|---|---|
| door open, 5 guards | cubic | 4 | 5% | 5% | 4.5 | 0.0 |
| door open, 5 guards | rhombic | 32 | 55% | 55% | 3.5 | 7.4 |
| door open, 5 guards | rhombicHex | 33 | 20% | 20% | 3.1 | 2.3 |
| door open, 5 guards | rhombic, no climbing gear | 32 | 0% | 0% | 3.3 | 0.0 |
| no door, 4 guards | cubic | 0 | 13% | 0% | 6.1 | 0.0 |
| no door, 4 guards | rhombic | 32 | 56% | 56% | 4.2 | 12.2 |
| no door, 4 guards | rhombicHex | 33 | 100% | 100% | 3.0 | 7.8 |
| no door, 4 guards | rhombic, no climbing gear | 32 | 0% | 0% | 3.7 | 0.0 |

  (80 battles each, computer against computer; a percentage is pinned down to about 11 points either way.
  "Ways onto the roof" are the cells of the roof one can step onto from elsewhere.)

- **It was the map.** Give height a purpose and the grid decides the battle. The guards on cubes
  watch one staircase. On dodecahedra they have a whole wall to watch, on every side.
- **It takes the grid and the gear.** The same squad on the same grid without gear never won.
  That makes climbing a good thing to hand out, take away or limit in a game.
- **A keep without a door is a level only this grid has**, with no ladder, rope or special tile.
  On cubes nobody reached the flag in 80 battles; the 13% there were won by shooting all the guards.
- **Read the percentages against each other, not alone.** The number of guards was chosen so
  that `rhombic` comes out near even. With other numbers all rows move. `rhombicHex` swings
  between 20% and 100%, so its keep would need its own balance.

Cubes could be given a rule for climbing walls too. What the grid saves is having to: which
cells are on a wall, what holds a climber up, how exposed they are and where they get over the top
all come from the rules that were already there.

**A mistake worth knowing about**: the computer first looked for the way to the flag by searching
outwards from it. One can drop off a wall that cannot be climbed, so that search finds
ways which do not exist the other way round. `costsTo` in `game/src/voxel/rules/movement.ts` follows every step
backwards instead.

## 8. Two machines

*Menu, "3. Firefight", then "Play someone elsewhere" in the setup: one hosts and has Blue, the other joins with the
code and has Red. `game/src/voxel/battle/online.ts`, `game/src/voxel/rules/match.ts`.*

The question is about the template: does a game with its own 3D grid still fit its multiplayer?

**It fitted almost without work**, because the battle was written as the template asks: state as
plain data, changed only by commands, with the dice inside. The rules did not change. What was new:

- **The setup is a command too.** Whoever hosts sends the lattice, the seed and the map, a map built
  in the workshop included, so that the other machine can begin the same battle.
- **The picture runs behind the state.** Commands change the battle at once and are played back
  afterwards. A player who falls more than three commands behind sees the present instead.
- **Leaving is not the end.** Whoever comes back gets every command so far and carries on. If the
  host leaves, the match is over; the template has no way round that.

The tests play a match between the scene and a second machine that knows only the commands, and
compare every cell and unit. The rules use no trigonometry, which browsers may round differently; adding,
multiplying and square roots give the same result everywhere.

**Tried**: two windows of one browser, and two separate browsers over the internet service
PeerJS, both on one computer. Not tried: two computers behind different routers.

**What the template needed**: opening a room was written into the Skirmish sample. It is now in
`game/src/rooms.ts`, and both games use it. The Convex rooms were not connected to this game.
