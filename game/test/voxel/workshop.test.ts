import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Camera, Engine, GameObject, SceneManager, Vector3 } from '@synergy/engine';
import { createBattle } from '../../src/voxel/rules/battle';
import { EDGE, LATTICE_IDS } from '../../src/voxel/rules/lattice';
import { Fill } from '../../src/voxel/rules/materials';
import {
  arenaSite,
  BOARD,
  brushed,
  edit,
  emptySite,
  fromSave,
  isCell,
  mapFrom,
  type Site,
  toSave,
} from '../../src/voxel/rules/site';
import { workshop } from '../../src/voxel/workshop/hud';
import { buildWorkshopScene } from '../../src/voxel/workshop/scene';
import { WorkshopLab } from '../../src/voxel/workshop/WorkshopLab';

const cube = (x: number, y: number, z: number) => BOARD.index({ i: x, j: z, k: y });
const filled = (site: Site) => site.cubes.reduce((sum, fill) => sum + (fill ? 1 : 0), 0);

describe('building with cubes on dodecahedra', () => {
  test('a block of two by two by two is eight cubes and four cells, and shows as exactly that', () => {
    const empty = emptySite();
    const block = brushed('block', cube(11, 3, 9));
    expect(block).toHaveLength(8);
    expect(block.filter(isCell)).toHaveLength(4);
    const { site, fallen } = edit(empty, block, Fill.Brick);
    expect(fallen).toHaveLength(0);
    expect(filled(site) - filled(empty)).toBe(8);
    expect(block.every((at) => site.cubes[at] === Fill.Brick)).toBe(true);
    // And digging it out leaves nothing behind.
    expect(edit(site, block, Fill.Air).site.cubes).toEqual(empty.cubes);
  });

  test('a single cell is one cube, and brings white ones with it once it is part of something', () => {
    const empty = emptySite();
    const one = edit(empty, brushed('cell', cube(10, 2, 10)), Fill.Brick).site;
    expect(filled(one) - filled(empty)).toBe(1);
    const row = [12, 14, 16].reduce((site, x) => edit(site, [cube(x, 2, 10)], Fill.Brick).site, one);
    const wall = [11, 13, 15].reduce((site, x) => edit(site, [cube(x, 3, 10)], Fill.Brick).site, row);
    // Seven cells laid as a chessboard; the white cubes between them close the wall.
    expect(filled(wall) - filled(empty)).toBeGreaterThan(7);
  });

  test('what hangs out too far falls, and the bottom layer cannot be dug away', () => {
    let site = emptySite();
    for (const y of [2, 4, 6]) ({ site } = edit(site, brushed('block', cube(10, y, 10)), Fill.Brick));
    let fell = 0;
    for (const x of [12, 14, 16, 18, 20]) {
      const next = edit(site, brushed('block', cube(x, 6, 10)), Fill.Brick);
      site = next.site;
      fell += next.fallen.length;
    }
    expect(fell).toBeGreaterThan(0);
    expect(edit(site, [cube(3, 0, 3)], Fill.Air).site.cubes[cube(3, 0, 3)]).toBe(Fill.Rock);
  });
});

describe('saves', () => {
  test('a map survives being saved', () => {
    const { site } = edit(arenaSite(), brushed('block', cube(20, 2, 8)), Fill.Metal);
    const again = fromSave(toSave(site)) as Site;
    expect(again.cubes).toEqual(site.cubes);
    expect(again.world.cells).toEqual(site.world.cells);
  });

  test('a file that is not a map is refused', () => {
    for (const text of [null, '', '{', '{"version":1,"cubes":"123"}', '{"version":9,"cubes":""}', 'null'])
      expect(fromSave(text)).toBeNull();
    expect(fromSave(toSave(emptySite()).replace('"cubes":"3', '"cubes":"9'))).toBeNull();
  });

  test('a built map can be fought on, on every lattice', () => {
    const { site } = edit(emptySite(), brushed('block', cube(14, 2, 14)), Fill.Metal);
    for (const id of LATTICE_IDS) {
      const { space, state } = createBattle(id, 1, mapFrom(site));
      expect(state.units).toHaveLength(8);
      expect(state.cells).toHaveLength(space.count);
      expect(state.cells.some((fill) => fill === Fill.Metal)).toBe(true);
    }
  });
});

describe('the scene', () => {
  let engine: Engine;

  beforeEach(async () => {
    workshop.update((state) => ({ ...state, tool: 'build', brush: 'block', fill: Fill.Brick, look: 'cubes', cut: 99 }));
    engine = Engine.createHeadless();
    SceneManager.register('Workshop', buildWorkshopScene);
    await SceneManager.loadScene('Workshop');
    engine.stepFrames(2);
  });

  afterEach(() => {
    engine.dispose();
  });

  function click(x: number, y: number, z: number) {
    const at = (Camera.main as Camera).worldToScreenPoint(new Vector3(x, y, z).mul(EDGE));
    engine.input.moveMouse(at.x, at.y);
    engine.step();
    engine.input.pressMouseButton(0);
    engine.step();
    engine.input.releaseMouseButton(0);
    engine.step();
  }

  test('a click builds a block on the ground, a second one digs it out, and undo brings it back', () => {
    const lab = GameObject.find('Workshop')?.getComponent(WorkshopLab) as WorkshopLab;
    lab.clear('empty');
    engine.stepFrames(30);
    const before = filled(lab.site);
    click(12.5, 1.5, 6.5);
    expect(filled(lab.site) - before).toBe(8);
    expect(workshop.value.last).toEqual({ cells: 4, cubes: 8, fallen: 0 });
    lab.set({ tool: 'dig' });
    click(12.5, 3.5, 6.5);
    expect(filled(lab.site)).toBe(before);
    lab.undo();
    expect(filled(lab.site) - before).toBe(8);
  });
});
