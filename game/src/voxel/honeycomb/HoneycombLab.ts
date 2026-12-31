import { Camera, Color, Input, MonoBehaviour, Vector3 } from '@synergy/engine';
import { CellMarker } from '../CellMarker';
import type { OrbitRig } from '../OrbitRig';
import { buildExhibit, centerCell, EXHIBIT_SIZE } from '../rules/exhibits';
import { Lattice } from '../rules/lattice';
import { Space } from '../rules/space';
import { VoxelView } from '../VoxelView';
import { honeycomb, type HoneycombState } from './hud';

/** The first experiment: the same shapes on each lattice, drawn each way, to be pulled apart and poked at. */
export class HoneycombLab extends MonoBehaviour {
  static instance: HoneycombLab | null = null;

  rig: OrbitRig | null = null;

  private _view: VoxelView | null = null;
  private _hover: CellMarker | null = null;
  private _touching: CellMarker | null = null;
  private _space: Space | null = null;
  private _hovered = -1;

  awake() {
    HoneycombLab.instance = this;
    this._view = this.gameObject.addComponent(VoxelView);
    // Markers follow the true shape on cubes too: it is what the rules see.
    this._hover = CellMarker.create('Hover', new Color(1, 1, 1, 0.55), this.gameObject);
    this._touching = CellMarker.create('Touching', new Color(1, 0.8, 0.2, 0.3), this.gameObject);
  }

  start() {
    this.set({});
  }

  onDestroy() {
    if (HoneycombLab.instance === this) HoneycombLab.instance = null;
  }

  /** Changes what is shown. Called by the panel. */
  set(change: Partial<Pick<HoneycombState, 'lattice' | 'look' | 'exhibit' | 'apart'>>) {
    const before = honeycomb.value;
    const next = { ...before, ...change };
    if (!this._space || this._space.lattice.id !== next.lattice) {
      this._space = Space.covering(new Lattice(next.lattice), EXHIBIT_SIZE);
    }
    const space = this._space;
    const view = this._view;
    if (!view) return;
    const cells = buildExhibit(space, next.exhibit);
    const middle = centerCell(space);
    const close = next.exhibit === 'neighbours';
    const started = performance.now();
    view.show(space, cells, next.look, close ? { from: space.center(middle), apart: next.apart } : undefined);
    const buildMs = performance.now() - started;
    if (this.rig) {
      this.rig.focusOn(new Vector3(...space.center(middle)).add(new Vector3(0, close ? 0 : -1.5, 0)));
      if (change.exhibit || !change.look) this.rig.zoomTo(close ? 8 : 24);
    }
    this.point(-1);
    const { lattice } = space;
    honeycomb.value = {
      ...next,
      neighbours: { up: lattice.up.length, level: lattice.level.length, down: lattice.down.length },
      cells: cells.reduce((sum, fill) => sum + (fill ? 1 : 0), 0),
      triangles: view.triangles,
      buildMs,
    };
  }

  update() {
    const camera = Camera.main;
    if (!camera || !Input.mousePresent || honeycomb.value.exhibit === 'neighbours') return;
    this.point(this._view?.raycast(camera.screenPointToRay(Input.mousePosition))?.cell ?? -1);
  }

  /** Marks a cell and the cells it touches. */
  private point(cell: number) {
    if (cell === this._hovered || !this._space || !this._view) return;
    this._hovered = cell;
    const space = this._space;
    const touching = space.lattice.directions.map((d) => space.neighbor(cell, d.index)).filter((next) => next >= 0);
    this._hover?.show(space, cell < 0 ? [] : [cell], this._view.skin);
    this._touching?.show(space, cell < 0 ? [] : touching, this._view.skin);
  }
}
