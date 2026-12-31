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
