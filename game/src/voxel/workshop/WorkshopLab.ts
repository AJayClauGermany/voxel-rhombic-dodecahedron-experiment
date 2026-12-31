import { Camera, Color, Input, KeyCode, MonoBehaviour, Vector3 } from '@synergy/engine';
import { CellMarker } from '../CellMarker';
import { Debris } from '../Debris';
import { stopAt } from '../routes';
import { cellAtCube, GROUND } from '../rules/arena';
import { EDGE } from '../rules/lattice';
import { Fill } from '../rules/materials';
import { fall, isClinging, isOpen, type Reach, reachFrom } from '../rules/movement';
import { arenaSite, BOARD, brushed, edit, emptySite, type Site } from '../rules/site';
import { OUTSIDE } from '../rules/space';
import { TileOverlay } from '../TileOverlay';
import { Trooper } from '../Trooper';
import { type ViewHit, VoxelView } from '../VoxelView';
import { workshop, type WorkshopState } from './hud';
import { loadSite, saveSite } from './store';

const HOLDS = new Color(0.45, 0.95, 0.6, 0.45);
const FALLS = new Color(1, 0.3, 0.2, 0.5);
const GOES = new Color(1, 0.85, 0.35, 0.5);
const BUDGET = 9;
const UNDOS = 50;

/** Digging and building on the grid while seeing cubes, and walking on what was built. */
export class WorkshopLab extends MonoBehaviour {
  static instance: WorkshopLab | null = null;

  private _view: VoxelView | null = null;
  private _ghost: CellMarker | null = null;
  private _tiles: TileOverlay | null = null;
  private _trooper: Trooper | null = null;
  private _site: Site = loadSite();
  private _before: Site[] = [];
  private _at = 0;
  private _reach: Reach | null = null;
  /** The cubes the brush covers now. */
  private _brushed: readonly number[] = [];
  private _press = Vector3.zero;

  awake() {
    WorkshopLab.instance = this;
    this._view = this.gameObject.addComponent(VoxelView);
    this._view.authored = (x, y, z) => this._site.cubes[BOARD.index({ i: x, j: z, k: y })] ?? 0;
    this._ghost = CellMarker.create('Ghost', HOLDS, this.gameObject);
    this._ghost.transform.localScale = Vector3.one.mul(EDGE);
    this._tiles = TileOverlay.create('Tiles', this.gameObject);
    this._trooper = Trooper.create('Visitor', Color.fromHex('#3d7dd8'), this.gameObject);
  }

  start() {
    this._at = cellAtCube(this._site.world, 10, GROUND, 2);
    workshop.update((state) => ({ ...state, undos: 0, last: null }));
    this.redraw();
  }

  onDestroy() {
    if (WorkshopLab.instance === this) WorkshopLab.instance = null;
  }

  // ---- Called by the HUD ----------------------------------------------------------------

  get site(): Site {
    return this._site;
  }

  set(change: Partial<Pick<WorkshopState, 'tool' | 'brush' | 'fill' | 'look' | 'cut'>>) {
    workshop.update((state) => ({ ...state, ...change }));
    this.redraw();
  }

  clear(to: 'arena' | 'empty') {
    this.change(to === 'arena' ? arenaSite() : emptySite());
    workshop.update((state) => ({ ...state, last: null }));
  }

  undo() {
    const site = this._before.pop();
    if (!site) return;
    this._site = site;
    saveSite(site);
    workshop.update((state) => ({ ...state, undos: this._before.length, last: null }));
    this.redraw();
  }

  // ---- Changing the map -----------------------------------------------------------------------

  private change(site: Site) {
    this._before = [...this._before.slice(1 - UNDOS), this._site];
    this._site = site;
    saveSite(site);
    workshop.update((state) => ({ ...state, undos: this._before.length }));
    this.redraw();
  }

  private redraw() {
    if (!this._view) return;
    const { look, cut } = workshop.value;
    const { world } = this._site;
    this._view.cutLayer = cut;
    this._view.show(world.space, world.cells, look);
    // Whoever stands where something was built is put on top of it, and falls if the floor went.
    while (!isOpen(world, this._at)) this._at = world.space.neighbor(this._at, world.space.lattice.up[0]?.index ?? 0);
    this._at = fall(world, this._at);
    this._trooper?.place(stopAt(world, this._view, this._at));
    this._brushed = [];
    this._ghost?.show(BOARD, [], 'cell');
    this.showReach();
  }

  private showReach() {
    const { world } = this._site;
    const walking = workshop.value.tool === 'walk';
    this._reach = walking ? reachFrom(world, this._at, BUDGET, () => false) : null;
    const cells = [...(this._reach?.costs.keys() ?? [])].filter((cell) => cell !== this._at);
    const color = Color.fromHex('#58b8ff');
    this._tiles?.show(
      world.space,
      cells.map((cell) => ({ cell, color, small: isClinging(world, cell) })),
    );
  }

  private apply() {
    const { tool, fill } = workshop.value;
    const view = this._view;
    if (!view || this._brushed.length === 0) return;
    const before = this._site;
    const { site, fallen } = edit(before, this._brushed, tool === 'dig' ? Fill.Air : fill);
    const differ = (a: Uint8Array, b: Uint8Array) => a.reduce((sum, value, at) => sum + (value === b[at] ? 0 : 1), 0);
    const cells = differ(before.world.cells, site.world.cells);
    if (cells === 0) return;
    const pieces = fallen.map((cell) => ({ at: view.feet(cell), fill: before.world.cells[cell] || fill }));
    Debris.burst(pieces, pieces[0]?.at ?? Vector3.zero, 0.5, this.gameObject);
    this.change(site);
    const last = { cells, cubes: differ(before.cubes, site.cubes), fallen: fallen.length };
    workshop.update((state) => ({ ...state, last }));
  }

  // ---- Pointing and clicking -------------------------------------------------------------------

  update() {
    if (Input.getKeyDown(KeyCode.Z)) this.undo();
    if (Input.getKeyDown(KeyCode.B)) this.set({ tool: 'build' });
    if (Input.getKeyDown(KeyCode.X)) this.set({ tool: 'dig' });
    const camera = Camera.main;
    if (!camera || !this._view || !Input.mousePresent) return;
    const hit = this._view.raycast(camera.screenPointToRay(Input.mousePosition));
    if (workshop.value.tool !== 'walk') this.aim(hit);
    if (Input.getMouseButtonDown(0)) this._press = Input.mousePosition;
    if (!Input.getMouseButtonUp(0) || !hit || Vector3.distance(this._press, Input.mousePosition) >= 5) return;
    if (workshop.value.tool === 'walk') this.walk(hit);
    else this.apply();
  }

  /** The cubes the brush would change: in front of the surface when building, behind it when digging. */
  private aim(hit: ViewHit | null) {
    const { tool, brush } = workshop.value;
    let cubes: number[] = [];
    if (hit) {
      const into = tool === 'dig' ? -1 : 1;
      const { x, y, z } = hit.point.add(hit.normal.mul(0.3 * into));
      if (brush === 'block') {
        const cube = BOARD.indexAt([x / EDGE, y / EDGE, z / EDGE]);
        if (cube !== OUTSIDE) cubes = brushed('block', cube);
      } else {
        // A white cube belongs to nobody: take the nearest cell.
        const { space } = this._site.world;
        const cell = tool === 'dig' ? hit.cell : space.indexAt([x, y, z]);
        if (cell !== OUTSIDE) cubes = brushed('cell', BOARD.indexAt(space.center(cell).map((v) => v / EDGE) as never));
      }
    }
    if (cubes.join() === this._brushed.join()) return;
    this._brushed = cubes;
    const fallen =
      cubes.length > 0 ? edit(this._site, cubes, tool === 'dig' ? Fill.Air : workshop.value.fill).fallen : [];
    if (this._ghost) this._ghost.color = fallen.length > 0 ? FALLS : tool === 'dig' ? GOES : HOLDS;
    this._ghost?.show(BOARD, cubes, 'cell');
    if (workshop.value.loose !== fallen.length > 0)
      workshop.update((state) => ({ ...state, loose: fallen.length > 0 }));
  }

  private walk(hit: ViewHit) {
    const view = this._view;
    const trooper = this._trooper;
    const { world } = this._site;
    const cell = view?.openCellAt(hit, (at) => this._reach?.costs.has(at) ?? false) ?? OUTSIDE;
    if (!view || !trooper || cell === OUTSIDE) return;
    const path = this._reach?.pathTo(cell) ?? [];
    this._at = cell;
    trooper.stopAllCoroutines();
    trooper.startCoroutine(trooper.walk(path.slice(1).map((step) => stopAt(world, view, step))));
    this.showReach();
  }
}
