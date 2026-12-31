import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Camera, Engine, GameObject, SceneManager, Vector3 } from '@synergy/engine';
import { DriftLab } from '../../src/voxel/drift/DriftLab';
import { drift } from '../../src/voxel/drift/hud';
import { buildDriftScene } from '../../src/voxel/drift/scene';
import {
  createField,
  createPuzzle,
  firstStop,
  flights,
  glide,
  isAnchored,
  waysFrom,
} from '../../src/voxel/rules/drift';
import { Lattice, LATTICE_IDS } from '../../src/voxel/rules/lattice';
import { Fill } from '../../src/voxel/rules/materials';
import type { World } from '../../src/voxel/rules/movement';
import { Space } from '../../src/voxel/rules/space';

describe('gliding', () => {
  test('a flight goes straight, stops against a rock, and is refused into the dark', () => {
    for (const id of LATTICE_IDS) {
      const space = new Space(new Lattice(id), 12, 12, 12);
      const start = space.index({ i: 6, j: 6, k: 6 });
      for (const d of space.lattice.directions) {
        const world: World = { space, cells: new Uint8Array(space.count) };
        expect(glide(world, start, d.index)).toBeNull();
        const line = [start];
        for (let n = 0; n < 4; n++) line.push(space.neighbor(line.at(-1) as number, d.index));
        world.cells[line[4] as number] = Fill.Rock;
        expect(glide(world, start, d.index)).toEqual(line.slice(1, 4));
        expect(isAnchored(world, line[3] as number)).toBe(true);
        expect(isAnchored(world, start)).toBe(false);
        // Already against it: there is nowhere to fly.
        expect(glide(world, line[3] as number, d.index)).toBeNull();
      }
    }
  });
});

describe('puzzles', () => {
  test('the beacon is as far as the par says, and following the hints gets there in par', () => {
    for (const id of LATTICE_IDS) {
      for (const seed of [1, 2, 3]) {
        const { world, start, beacon, par } = createPuzzle(id, seed);
        expect(par).toBeGreaterThan(0);
        expect(flights(world, start).get(beacon)?.launches).toBe(par);
        let at = start;
        for (let launch = 0; launch < par; launch++) {
          const next = firstStop(world, at, beacon) as number;
          expect(world.space.lattice.directions.some((d) => glide(world, at, d.index)?.at(-1) === next)).toBe(true);
          at = next;
        }
        expect(at).toBe(beacon);
      }
    }
  });

  test('twelve ways to launch connect a field that six leave in pieces', () => {
    const connected = (id: 'cubic' | 'rhombic') => {
      const world = createField(id, 1);
      const places = world.space.centers.flatMap((_center, cell) => (isAnchored(world, cell) ? [cell] : []));
      const sample = places.filter((_cell, index) => index % 40 === 0);
      const mean = (of: (cell: number) => number) => sample.reduce((sum, cell) => sum + of(cell), 0) / sample.length;
      return {
        reach: mean((cell) => (flights(world, cell).size - 1) / places.length),
        ways: mean((cell) => waysFrom(world, cell)),
      };
    };
    const [cubic, rhombic] = [connected('cubic'), connected('rhombic')];
    expect(rhombic.ways).toBeGreaterThan(cubic.ways * 1.5);
    expect(rhombic.reach).toBeGreaterThan(cubic.reach * 3);
  });
});

describe('the scene', () => {
  let engine: Engine;

  beforeEach(async () => {
    drift.update((state) => ({ ...state, lattice: 'rhombic', seed: 1 }));
    engine = Engine.createHeadless();
    SceneManager.register('Drift', buildDriftScene);
    await SceneManager.loadScene('Drift');
    engine.stepFrames(2);
  });

  afterEach(() => {
    engine.dispose();
  });

  test('clicking the hinted landings reaches the beacon in par, and undo goes back', () => {
    const lab = GameObject.find('Drift')?.getComponent(DriftLab) as DriftLab;
    const { world, start, beacon, par } = lab.puzzle;
    let at = start;
    for (let launch = 0; launch < par; launch++) {
      // Until the camera has turned.
      engine.stepFrames(90);
      at = firstStop(world, at, beacon) as number;
      const target = (Camera.main as Camera).worldToScreenPoint(new Vector3(...world.space.center(at)));
      engine.input.moveMouse(target.x, target.y);
      engine.step();
      engine.input.pressMouseButton(0);
      engine.step();
      engine.input.releaseMouseButton(0);
      engine.step();
      expect(drift.value.launches).toBe(launch + 1);
    }
    engine.stepFrames(150);
    expect(drift.value).toMatchObject({ arrived: true, left: 0, launches: par });
    lab.undo();
    expect(drift.value).toMatchObject({ arrived: false, left: 1, launches: par - 1 });
  });
});
