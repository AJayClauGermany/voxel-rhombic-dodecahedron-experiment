import { Camera, Color, GameObject, Input, MonoBehaviour, Vector3 } from '@synergy/engine';
import { Debris } from '../Debris';
import type { OrbitRig } from '../OrbitRig';
import { arenaAt, cellAtCube, createArena, cubeSize, GROUND } from '../rules/arena';
import { EDGE } from '../rules/lattice';
import { fall, footing, isOpen, type Reach, reachFrom, type World } from '../rules/movement';
import { canSee, coverFrom } from '../rules/sight';
import { explode, settle } from '../rules/structure';
import { stopAt } from '../routes';
import { type Tile, TileOverlay } from '../TileOverlay';
import { Trooper } from '../Trooper';
import { type ViewHit, VoxelView } from '../VoxelView';
import { fieldwork, type FieldworkState } from './hud';

const NEAR = Color.fromHex('#58b8ff');
const FAR = Color.fromHex('#2f4f9e');
const CLIMB = Color.fromHex('#c07be8');
const ROUTE = Color.fromHex('#fff3b0');
const EXPOSED = Color.fromHex('#ff5a3c');
const HIDDEN = Color.fromHex('#3ccf7a');

/** The second experiment: movement, sight, cover and collapse, one at a time, on a battlefield. */
export class FieldworkLab extends MonoBehaviour {
  static instance: FieldworkLab | null = null;

  rig: OrbitRig | null = null;

  private _view: VoxelView | null = null;
  private _tiles: TileOverlay | null = null;
  private _route: TileOverlay | null = null;
  private _trooper: Trooper | null = null;
  private _world: World = createArena(fieldwork.value.lattice);
  private _at = 0;
  private _reach: Reach | null = null;
  private _pointed = -1;
  private _press = Vector3.zero;

  awake() {
    FieldworkLab.instance = this;
    this._view = this.gameObject.addComponent(VoxelView);
    this._view.authored = arenaAt;
    this._tiles = TileOverlay.create('Tiles', this.gameObject);
    this._route = TileOverlay.create('Route', this.gameObject, 0.06, 0.5);
    this._trooper = Trooper.create('Scout', Color.fromHex('#3d7dd8'), new GameObject('Figures'));
  }

  start() {
    this.reset();
  }

  onDestroy() {
    if (FieldworkLab.instance === this) FieldworkLab.instance = null;
  }

  /** Puts the battlefield back as it was. */
  reset() {
    const { lattice } = fieldwork.value;
    this._world = createArena(lattice);
    this.transform.localScale = Vector3.one.mul(EDGE / cubeSize(lattice));
    this._at = fall(this._world, cellAtCube(this._world, 9, GROUND, 6));
    fieldwork.update((state) => ({ ...state, blast: null, layers: this._world.space.layers }));
    this.redraw();
  }

  set(change: Partial<Pick<FieldworkState, 'lattice' | 'look' | 'tool' | 'budget' | 'cut'>>) {
    fieldwork.update((state) => ({ ...state, ...change }));
    if (change.lattice) this.reset();
    else if (change.look || change.cut !== undefined) this.redraw();
    else this.measure();
  }

  private redraw() {
    if (!this._view) return;
    const { look, cut } = fieldwork.value;
    this._view.cutLayer = cut;
    this._view.show(this._world.space, this._world.cells, look);
    this._trooper?.place(stopAt(this._world, this._view, this._at));
    this.measure();
  }

  /** Lays out the tiles for the chosen tool. */
  private measure() {
    const { tool, budget } = fieldwork.value;
    const world = this._world;
    this._reach = reachFrom(world, this._at, budget, () => false);
    const tiles: Tile[] = [];
    if (tool === 'move') {
      for (const [cell, cost] of this._reach.costs) {
        if (cell === this._at) continue;
        const small = this.isWall(cell);
        tiles.push({ cell, color: small ? CLIMB : Color.lerp(NEAR, FAR, cost / budget), small });
      }
    } else if (tool === 'exposure') {
      for (let cell = 0; cell < world.space.count; cell++) {
        const exposure = this.exposureAt(cell);
        if (exposure !== null) tiles.push({ cell, color: Color.lerp(HIDDEN, EXPOSED, exposure) });
      }
    }
    this._tiles?.show(
      world.space,
      tiles.filter(({ cell }) => world.space.layer(cell) <= fieldwork.value.cut + 1),
    );
    this._route?.show(world.space, []);
    this._pointed = -1;
    fieldwork.update((state) => ({ ...state, reachable: (this._reach?.costs.size ?? 1) - 1, pointed: null }));
  }

  private isWall(cell: number): boolean {
    return this._world.space.lattice.id !== 'cubic' && footing(this._world, cell) === 1;
  }

  /** How exposed someone standing there would be to the trooper, or `null` if out of sight or no place to stand. */
  private exposureAt(cell: number): number | null {
    const world = this._world;
    if (!isOpen(world, cell) || footing(world, cell) === 0 || cell === this._at) return null;
    if (this.isWall(cell) || !canSee(world, this._at, cell)) return null;
    return 1 - coverFrom(world, cell, this._at);
  }

  update() {
    const view = this._view;
    const camera = Camera.main;
    if (!view || !camera || !Input.mousePresent) return;
    const hit = view.raycast(camera.screenPointToRay(Input.mousePosition));
    this.point(hit);
    // A click, not the start of a drag.
    if (Input.getMouseButtonDown(0)) this._press = Input.mousePosition;
    if (Input.getMouseButtonUp(0) && hit && Vector3.distance(this._press, Input.mousePosition) < 5) this.click(hit);
  }

  private point(hit: ViewHit | null) {
    const world = this._world;
    const { tool } = fieldwork.value;
    const usable = (cell: number) =>
      isOpen(world, cell) && footing(world, cell) > 0 && (tool !== 'move' || (this._reach?.costs.has(cell) ?? false));
    const cell = hit && this._view ? this._view.openCellAt(hit, usable) : -1;
    if (cell === this._pointed) return;
    this._pointed = cell;
    const path = cell >= 0 && tool === 'move' ? (this._reach?.pathTo(cell) ?? []) : [];
    this._route?.show(
      world.space,
      path.slice(1).map((step) => ({ cell: step, color: ROUTE })),
    );
    fieldwork.update((state) => ({
      ...state,
      pointed:
        cell < 0
          ? null
          : {
              cost: this._reach?.costs.get(cell) ?? null,
              footing: footing(world, cell),
              exposure: this.exposureAt(cell),
            },
    }));
  }

  private click(hit: ViewHit) {
    if (fieldwork.value.tool === 'charge') this.detonate(hit.cell);
    else if (this._pointed >= 0) this.walkTo(this._pointed);
  }

  private walkTo(cell: number) {
    const view = this._view;
    const trooper = this._trooper;
    if (!view || !trooper) return;
    const path = this._reach?.pathTo(cell);
    this._at = cell;
    const stops = (path ?? [cell]).map((step) => stopAt(this._world, view, step));
    trooper.stopAllCoroutines();
    trooper.startCoroutine(trooper.walk(stops.slice(path ? 1 : 0)));
    this.measure();
  }

  private detonate(cell: number) {
    const view = this._view;
    if (!view) return;
    const before = this._world;
    const { broken, world } = explode(before, cell, 2.6 / (EDGE / cubeSize(before.space.lattice.id)), 7);
    const after = settle(world);
    this._world = after.world;
    const center = view.feet(cell);
    const pieces = (cells: readonly number[]) =>
      cells.map((at) => ({ at: view.feet(at), fill: before.cells[at] as number }));
    const debris = GameObject.find('Figures') ?? this.gameObject;
    Debris.burst(pieces(broken), center, 5, debris);
    Debris.burst(pieces(after.fallen.map(({ from }) => from)), center, 0.3, debris);
    this._at = fall(this._world, this._at);
    fieldwork.update((state) => ({ ...state, blast: { broken: broken.length, fallen: after.fallen.length } }));
    this.redraw();
  }
}
