import {
  Camera,
  Color,
  Debug,
  type IEnumerator,
  Input,
  KeyCode,
  MonoBehaviour,
  Random,
  Vector3,
  WaitForSeconds,
} from '@synergy/engine';
import type { OrbitRig } from '../OrbitRig';
import { ARENA, arenaAt, cubeSize, type MapAt } from '../rules/arena';
import {
  apply,
  type Battle,
  blastDamage,
  canStand,
  canStop,
  canThrow,
  check,
  type Command,
  createBattle,
  cubesBetween,
  destinations,
  type MissionId,
  missions,
  type Shot,
  shotFrom,
  type Unit,
  unitAt,
  unitById,
  unitKinds,
  worldOf,
} from '../rules/battle';
import { chooseCommand } from '../rules/battleAi';
import { keepAt, sealedKeepAt } from '../rules/keep';
import { EDGE } from '../rules/lattice';
import { isClinging, isOpen, type Reach } from '../rules/movement';
import { mapFrom } from '../rules/site';
import { explode, settle } from '../rules/structure';
import { type Tile, TileOverlay } from '../TileOverlay';
import { savedSite } from '../workshop/store';
import type { ViewHit } from '../VoxelView';
import { BattlePlayback } from './BattlePlayback';
import { battleHud, type BattleHudState, type MapId, unitTags } from './hud';

const UNSEEN = Color.fromHex('#4d8fe0');
const COVERED = Color.fromHex('#3ccf7a');
const HALF = Color.fromHex('#f2d264');
const OPEN = Color.fromHex('#ff5a3c');
const ROUTE = Color.fromHex('#ffffff');
const SELECTED = Color.fromHex('#f2d264');
/** A roof this many layers above the feet is taken off, so that the room below shows. */
const ROOM = 3;

/** Green to red: how much of a unit an enemy can hit. */
const toneOf = (exposure: number) =>
  exposure < 0.5 ? Color.lerp(COVERED, HALF, exposure * 2) : Color.lerp(HALF, OPEN, exposure * 2 - 1);

/** The chosen map. Without one from the workshop, the arena. */
function mapFor({ map }: BattleHudState): MapAt {
  if (map === 'keep') return keepAt;
  if (map === 'sealed') return sealedKeepAt;
  const site = map === 'workshop' ? savedSite() : null;
  return site ? mapFrom(site) : arenaAt;
}

const MISSIONS: Record<MapId, MissionId> = { arena: 'fight', workshop: 'fight', keep: 'assault', sealed: 'sealed' };

const newBattle = (setup: BattleHudState): Battle =>
  createBattle(setup.lattice, setup.seed, mapFor(setup), MISSIONS[setup.map]);

/**
 * Runs a battle: clicks and the computer both end in `submit`, which asks the rules, and
 * the playback shows what they answered. The state here is always ahead of the picture.
 */
export class BattleController extends MonoBehaviour {
  static instance: BattleController | null = null;

  rig: OrbitRig | null = null;

  private _playback: BattlePlayback | null = null;
  private _range: TileOverlay | null = null;
  private _route: TileOverlay | null = null;
  private _mark: TileOverlay | null = null;
  private _battle: Battle = newBattle(battleHud.value);
  private _reach: Reach | null = null;
  private _pointed = -1;
  private _press = Vector3.zero;
  private _mind = new Random(1);

  awake() {
    BattleController.instance = this;
    this._playback = this.gameObject.addComponent(BattlePlayback);
    this._range = TileOverlay.create('Range', this.gameObject);
    this._route = TileOverlay.create('Route', this.gameObject, 0.06, 0.4);
    this._mark = TileOverlay.create('Selected', this.gameObject, 0.045, 1);
  }

  start() {
    if (this._playback) this._playback.rig = this.rig;
    this.restart();
  }

  onDestroy() {
    if (BattleController.instance === this) BattleController.instance = null;
    unitTags.value = [];
  }

  // ---- Called by the HUD ----------------------------------------------------------------

  get battle(): Battle {
    return this._battle;
  }

  restart(change: Partial<Pick<BattleHudState, 'lattice' | 'map' | 'seed' | 'players'>> = {}) {
    this.stopAllCoroutines();
    const setup = { ...battleHud.value, ...change };
    this._battle = newBattle(setup);
    this._mind = new Random(setup.seed);
    this.transform.localScale = Vector3.one.mul(EDGE / cubeSize(setup.lattice));
    battleHud.value = { ...setup, busy: false, selected: null, mode: 'move', hint: '', log: ['Round 1: Blue.'] };
    if (!this._playback) return;
    this._playback.look = setup.look;
    this._playback.cutLayer = Number.POSITIVE_INFINITY;
    this._playback.map = mapFor(setup);
    this._playback.reset(this._battle.space, this._battle.state);
    const [first] = this._battle.state.units;
    // Look from behind the side the player has.
    if (this.rig && first) this.rig.yaw = this.feet(first.cell).z < (ARENA.depth * EDGE) / 2 ? -20 : 160;
    this.next();
  }

  setLook(look: BattleHudState['look']) {
    battleHud.update((state) => ({ ...state, look }));
    if (!this._playback) return;
    this._playback.look = look;
    this._playback.draw();
  }

  setOpenRoofs(openRoofs: boolean) {
    battleHud.update((state) => ({ ...state, openRoofs }));
    this.refresh();
  }

  setMode(mode: BattleHudState['mode']) {
    const unit = this.selected;
    const allowed = mode === 'move' || (unit !== undefined && unit.grenades > 0 && unit.actions > 0);
    battleHud.update((state) => ({ ...state, mode: allowed ? mode : 'move' }));
    this.refresh();
  }

  watch() {
    if (this.selected) this.submit({ type: 'watch', unit: this.selected.id });
  }

  endTurn() {
    this.submit({ type: 'endTurn' });
  }

  select(id: number | null) {
    battleHud.update((state) => ({ ...state, selected: id, mode: 'move' }));
    const unit = this.selected;
    if (unit) this.rig?.focusOn(this.feet(unit.cell));
    this.refresh();
  }

  /** The next unit of this side that can still do something. */
  selectNext() {
    const { units, turn } = this._battle.state;
    const able = units.filter((u) => u.team === turn && u.actions > 0);
    const after = able.find((u) => u.id > (battleHud.value.selected ?? -1)) ?? able[0];
    this.select(after?.id ?? null);
  }

  // ---- Turns ------------------------------------------------------------------------------

  private get selected(): Unit | undefined {
    const { selected } = battleHud.value;
    return selected === null ? undefined : unitById(this._battle.state, selected);
  }

  private get humanTurn(): boolean {
    const { players, busy } = battleHud.value;
    const { turn, winner } = this._battle.state;
    return !busy && winner === null && players[turn] === 'human';
  }

  /** Every command, from a click or from the computer, comes through here. */
  submit(command: Command) {
    const { space, state } = this._battle;
    const refusal = battleHud.value.busy ? 'Wait.' : check(space, state, command, state.turn);
    if (refusal) {
      battleHud.update((hud) => ({ ...hud, hint: refusal }));
      return;
    }
    const after = apply(space, state, command);
    this._battle = { space, state: after.state };
    // Without the usual context object: a test run would print it whole, tens of thousands of lines.
    Debug.log(`Applied ${JSON.stringify(command)}`);
    battleHud.update((hud) => ({ ...hud, busy: true, mode: 'move' }));
    this.refresh();
    this.startCoroutine(this.playOut(after.events));
  }

  private *playOut(events: Parameters<BattlePlayback['play']>[0]): IEnumerator {
    if (this._playback) yield* this._playback.play(events);
    this._playback?.plantFlag(this._battle.state.flag);
    battleHud.update((hud) => ({ ...hud, busy: false }));
    this.next();
  }

  /** After a command, or at the start: hand over to whoever acts now. */
  private next() {
    const { state } = this._battle;
    if (state.winner === null && battleHud.value.players[state.turn] === 'computer') {
      battleHud.update((hud) => ({ ...hud, selected: null }));
      this.refresh();
      this.startCoroutine(this.think());
      return;
    }
    const unit = this.selected;
    if (state.winner === null && (!unit || unit.team !== state.turn || unit.actions === 0)) this.selectNext();
    else this.refresh();
  }

  private *think(): IEnumerator {
    yield new WaitForSeconds(0.2);
    this.submit(chooseCommand(this._battle.space, this._battle.state, this._mind));
  }

  // ---- Pointing and clicking ----------------------------------------------------------------

  update() {
    if (Input.getKeyDown(KeyCode.Tab)) this.selectNext();
    if (Input.getKeyDown(KeyCode.G)) this.setMode(battleHud.value.mode === 'grenade' ? 'move' : 'grenade');
    if (Input.getKeyDown(KeyCode.O) && this.humanTurn) this.watch();
    if (Input.getKeyDown(KeyCode.Return) && this.humanTurn) this.endTurn();
    if (Input.getKeyDown(KeyCode.Escape)) this.setMode('move');

    const camera = Camera.main;
    if (!camera || !Input.mousePresent || !this._playback) return;
    if (!this.humanTurn) return;
    const hit = this._playback.view.raycast(camera.screenPointToRay(Input.mousePosition));
    this.point(this.cellUnder(hit));
    if (Input.getMouseButtonDown(0)) this._press = Input.mousePosition;
    if (Input.getMouseButtonUp(0) && Vector3.distance(this._press, Input.mousePosition) < 5) this.click();
  }

  /** The cell the pointer means: a unit's if it is on or near one on screen, else the floor. */
  private cellUnder(hit: ViewHit | null): number {
    const camera = Camera.main;
    const { state } = this._battle;
    let best = -1;
    let nearest = 26;
    for (const unit of state.units) {
      const chest = camera?.worldToScreenPoint(this.feet(unit.cell).add(new Vector3(0, 0.55, 0)));
      if (!chest || chest.z < 0) continue;
      const away = Math.hypot(chest.x - Input.mousePosition.x, chest.y - Input.mousePosition.y);
      if (away < nearest) [nearest, best] = [away, unit.cell];
    }
    if (best >= 0 || !hit || !this._playback) return best;
    const world = worldOf(this._battle.space, state);
    const usable = (cell: number) =>
      battleHud.value.mode === 'grenade'
        ? canStand(world, cell)
        : canStop(this._battle.space, state, cell) && this.canReach(cell);
    return this._playback.view.openCellAt(hit, usable);
  }

  private canReach(cell: number): boolean {
    return this._reach?.costs.has(cell) ?? false;
  }

  private point(cell: number) {
    if (cell === this._pointed) return;
    this._pointed = cell;
    this.preview();
  }

  private click() {
    const cell = this._pointed;
    const unit = this.selected;
    const { state, space } = this._battle;
    if (cell < 0) return;
    if (battleHud.value.mode === 'grenade') {
      if (unit) this.submit({ type: 'grenade', unit: unit.id, at: cell });
      return;
    }
    const there = unitAt(state, cell);
    if (there?.team === state.turn) this.select(there.id);
    else if (there && unit) this.submit({ type: 'shoot', unit: unit.id, target: there.id });
    else if (unit && canStop(space, state, cell)) this.submit({ type: 'move', unit: unit.id, to: cell });
  }

  // ---- What the player sees ------------------------------------------------------------------

  private feet(cell: number): Vector3 {
    return this._playback?.view.feet(cell) ?? Vector3.zero;
  }

  private shots(unit: Unit, from: number): Map<number, Shot> {
    const { space, state } = this._battle;
    const world = worldOf(space, state);
    const found = new Map<number, Shot>();
    for (const enemy of state.units) {
      if (enemy.team === unit.team) continue;
      const shot = shotFrom(world, unit.kind, from, enemy.cell);
      if (shot) found.set(enemy.id, shot);
    }
    return found;
  }

  /** The worst an enemy can do to someone at `cell`: how much of them it can hit, or `null` if none sees it. */
  private worstExposure(unit: Unit, cell: number): number | null {
    const { space, state } = this._battle;
    const world = worldOf(space, state);
    let worst: number | null = null;
    for (const enemy of state.units) {
      if (enemy.team === unit.team) continue;
      const shot = shotFrom(world, enemy.kind, enemy.cell, cell);
      if (shot) worst = Math.max(worst ?? 0, shot.exposure);
    }
    return worst;
  }

  /** Brings the HUD, the range and the roof in line with the state and the selection. */
  private refresh() {
    const { space, state } = this._battle;
    const unit = this.humanTurn ? this.selected : undefined;
    const world = worldOf(space, state);

    this.openRoof(unit);
    this._reach = unit && unit.actions > 0 ? destinations(space, state, unit) : null;
    const tiles: Tile[] = [];
    if (unit && battleHud.value.mode === 'move') {
      for (const cell of this._reach?.costs.keys() ?? []) {
        if (cell === unit.cell || !canStop(space, state, cell)) continue;
        const exposure = this.worstExposure(unit, cell);
        tiles.push({ cell, color: exposure === null ? UNSEEN : toneOf(exposure), small: isClinging(world, cell) });
      }
    }
    this._range?.show(space, tiles);
    this._mark?.show(space, unit ? [{ cell: unit.cell, color: SELECTED }] : []);
    battleHud.update((hud) => ({
      ...hud,
      turn: state.turn,
      round: state.round,
      deadline: state.flag === null ? null : missions.get(state.mission).rounds,
      winner: hud.busy ? null : state.winner,
      grenades: unit?.grenades ?? 0,
    }));
    this.preview();
  }

  private openRoof(unit: Unit | undefined) {
    if (!this._playback) return;
    let cut = Number.POSITIVE_INFINITY;
    const { space, state } = this._battle;
    if (unit && battleHud.value.openRoofs) {
      const [x, y, z] = space.center(unit.cell);
      const layer = space.layer(unit.cell);
      const { layerHeight } = space.lattice;
      for (let up = 2; layer + up < space.layers; up++) {
        const above = space.indexAt([x, y + up * layerHeight, z]);
        if (above >= 0 && state.cells[above] !== 0) cut = layer + ROOM;
      }
    }
    if (cut === this._playback.cutLayer) return;
    this._playback.cutLayer = cut;
    this._playback.draw();
  }

  /** The route, the hint and the chances over the enemies' heads, for where the pointer is. */
  private preview() {
    const { space, state } = this._battle;
    const unit = this.humanTurn ? this.selected : undefined;
    const cell = this._pointed;
    let route: Tile[] = [];
    let hint = '';
    let from = unit?.cell ?? -1;
    const there = cell < 0 ? undefined : unitAt(state, cell);
    if (unit && battleHud.value.mode === 'grenade') {
      hint = 'Pick where to throw.';
      if (cell >= 0) [route, hint] = this.previewBlast(unit, cell);
    } else if (unit && there && there.team !== unit.team) {
      const shot = shotFrom(worldOf(space, state), unit.kind, unit.cell, there.cell);
      const name = unitKinds.get(there.kind).name;
      hint = shot
        ? `Fire at ${name}: ${shot.chance}%. ${Math.round(shot.exposure * 100)}% exposed, ${Math.round(shot.distance)} cubes away${shot.flanked ? ', flanked: +1 damage' : ''}.`
        : `${name}: no line of sight.`;
    } else if (unit && !there && this.canReach(cell)) {
      const path = this._reach?.pathTo(cell) ?? [];
      route = path.slice(1).map((step) => ({ cell: step, color: ROUTE }));
      from = cell;
      const exposure = this.worstExposure(unit, cell);
      hint =
        exposure === null
          ? 'Out of every enemy’s sight.'
          : `${Math.round(exposure * 100)}% exposed to the enemy there.`;
    }
    this._route?.show(space, route);

    const armed = unit && unit.actions > 0 && !(from >= 0 && isClinging(worldOf(space, state), from));
    const shots = unit && armed ? this.shots(unit, from) : new Map<number, Shot>();
    if (battleHud.value.hint !== hint) battleHud.update((hud) => ({ ...hud, hint }));
    const tags = state.units.flatMap((u) => {
      const trooper = this._playback?.trooper(u.id);
      if (!trooper) return [];
      const { hp: maxHp } = unitKinds.get(u.kind);
      const { id, team, kind, hp, actions, watching } = u;
      const chance = shots.get(id)?.chance ?? null;
      return [{ id, team, kind, hp, maxHp, actions, watching, chance, gameObject: trooper.gameObject }];
    });
    if (tags.length > 0 || unitTags.value.length > 0) unitTags.value = tags;
  }

  private previewBlast(unit: Unit, at: number): [Tile[], string] {
    const { space, state } = this._battle;
    if (!canThrow(space, state, unit, at)) return [[], 'Too far, or out of sight.'];
    const world = worldOf(space, state);
    const tiles: Tile[] = [];
    for (let cell = 0; cell < space.count; cell++) {
      const damage = isOpen(world, cell) && canStand(world, cell) ? blastDamage(cubesBetween(space, cell, at)) : 0;
      if (damage > 0) tiles.push({ cell, color: Color.lerp(HALF, OPEN, damage / 4) });
    }
    const caught = state.units.filter((u) => blastDamage(cubesBetween(space, u.cell, at)) > 0);
    const { world: after, broken } = explode(world, at, 3 * cubeSize(space.lattice.id), 7);
    const collapsed = settle(after).fallen.length;
    const names = caught.map((u) => `${u.team === unit.team ? 'your ' : ''}${unitKinds.get(u.kind).name}`);
    const people = names.length > 0 ? `Hits ${names.join(', ')}. ` : '';
    return [
      tiles,
      `${people}Breaks ${broken.length} cells${collapsed > 0 ? `, and ${collapsed} more come down` : ''}.`,
    ];
  }
}
