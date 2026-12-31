import {
  Color,
  destroy,
  Ease,
  GameObject,
  type IEnumerator,
  isAlive,
  MonoBehaviour,
  PrimitiveType,
  Tween,
  Vector3,
  WaitForSeconds,
} from '@synergy/engine';
import { Debris } from '../Debris';
import { glowing, stretch } from '../glow';
import type { OrbitRig } from '../OrbitRig';
import { stopAt } from '../routes';
import { ARENA, arenaAt, type MapAt } from '../rules/arena';
import { type BattleEvent, type BattleState, type KindId, TEAM_NAMES, type Unit, unitKinds } from '../rules/battle';
import { EDGE } from '../rules/lattice';
import type { Space } from '../rules/space';
import { type Build, Trooper } from '../Trooper';
import { type Look, VoxelView } from '../VoxelView';
import { battleHud, type Popup, popups } from './hud';

const TEAM_COLORS = [Color.fromHex('#3d7dd8'), Color.fromHex('#d8503d')] as const;
const BUILDS: Record<KindId, Build> = {
  scout: { scale: 0.92, bulk: 0.85, barrel: 0.7 },
  rifle: { scale: 1, bulk: 1, barrel: 1 },
  heavy: { scale: 1.12, bulk: 1.3, barrel: 1 },
  marksman: { scale: 1, bulk: 0.9, barrel: 1.7 },
};
const CHEST = new Vector3(0, 0.6, 0);

/** Shows a battle: the world, the troopers, and everything that happens to them, one event after another. */
export class BattlePlayback extends MonoBehaviour {
  rig: OrbitRig | null = null;
  look: Look = 'cubes';
  cutLayer = Number.POSITIVE_INFINITY;
  /** What the map's maker put at each cube. */
  map: MapAt = arenaAt;

  private _view: VoxelView | null = null;
  private _figures: GameObject | null = null;
  private _troopers = new Map<number, Trooper>();
  private _names = new Map<number, string>();
  private _space: Space | null = null;
  private _cells: Uint8Array = new Uint8Array(0);
  private _popup = 0;
  private _flag: GameObject | null = null;

  get view(): VoxelView {
    return this._view as VoxelView;
  }

  trooper(id: number): Trooper | undefined {
    return this._troopers.get(id);
  }

  awake() {
    this._view = this.gameObject.addComponent(VoxelView);
    this._view.authored = (x, y, z) => this.map(x, y, z);
    // Beside the world and not in it: the world may be scaled, people are not.
    this._figures = new GameObject('Figures');
  }

  onDestroy() {
    popups.value = [];
    if (isAlive(this._figures)) destroy(this._figures);
  }

  /** Shows a state as it is, without playing anything. */
  reset(space: Space, state: BattleState) {
    this._space = space;
    for (const trooper of this._troopers.values()) destroy(trooper.gameObject);
    this._troopers = new Map();
    this._names = new Map();
    popups.value = [];
    this.draw(state.cells);
    for (const unit of state.units) this.enlist(unit);
    this.plantFlag(state.flag);
  }

  /** Puts the flag where the rules have it: it comes down when the roof does. */
  plantFlag(cell: number | null) {
    if (isAlive(this._flag)) destroy(this._flag);
    this._flag = null;
    if (cell === null) return;
    const flag = new GameObject('Flag');
    flag.transform.setParent((this._figures as GameObject).transform, true);
    flag.transform.position = this.view.feet(cell);
    const pole = glowing('Pole', PrimitiveType.Cube, '#e8e2d0', flag);
    pole.transform.localPosition = new Vector3(0, 1, 0);
    pole.transform.localScale = new Vector3(0.06, 2, 0.06);
    const cloth = glowing('Cloth', PrimitiveType.Cube, '#ffd34d', flag);
    cloth.transform.localPosition = new Vector3(0.4, 1.7, 0);
    cloth.transform.localScale = new Vector3(0.75, 0.45, 0.04);
    this._flag = flag;
  }

  private enlist(unit: Unit) {
    const name = `${TEAM_NAMES[unit.team]} ${unitKinds.get(unit.kind).name}`;
    const trooper = Trooper.create(name, TEAM_COLORS[unit.team], this._figures as GameObject, BUILDS[unit.kind]);
    trooper.place(this.stop(unit.cell));
    trooper.transform.forward =
      trooper.transform.position.z < (ARENA.depth * EDGE) / 2 ? Vector3.forward : Vector3.back;
    this._troopers.set(unit.id, trooper);
    this._names.set(unit.id, name);
  }

  /** Redraws the world, with the look and the cut now set. */
  draw(cells: Uint8Array = this._cells) {
    if (!this._space) return;
    this._cells = cells;
    this.view.cutLayer = this.cutLayer;
    this.view.show(this._space, cells, this.look);
  }

  private stop(cell: number) {
    return stopAt({ space: this._space as Space, cells: this._cells }, this.view, cell);
  }

  private nameOf(id: number): string {
    return this._names.get(id) ?? 'Someone';
  }

  /** Plays what a command led to. Start it as a coroutine; it ends when everything has been shown. */
  *play(events: readonly BattleEvent[]): IEnumerator {
    for (const event of events) yield* this.show(event);
  }

  private *show(event: BattleEvent): IEnumerator {
    switch (event.type) {
      case 'step': {
        const trooper = this._troopers.get(event.unit);
        const last = event.path.at(-1);
        if (!trooper || last === undefined) return;
        this.rig?.focusOn(this.view.feet(last));
        yield* trooper.walk(event.path.slice(1).map((cell) => this.stop(cell)));
        return;
      }
      case 'shot': {
        const shooter = this._troopers.get(event.unit);
        const target = this._troopers.get(event.target);
        if (!shooter || !target) return;
        const from = shooter.transform.position.add(CHEST);
        const to = target.transform.position.add(CHEST);
        this.rig?.focusOn(Vector3.lerp(from, to, 0.5));
        shooter.face(to);
        if (event.reaction) this.pop(from, 'Overwatch', 'good');
        yield new WaitForSeconds(0.3);
        shooter.recoil(0.12);
        this.tracer(from, event.hit ? to : to.add(new Vector3(0.35, 0.3, 0.2)));
        const verb = event.reaction ? 'reacts, firing at' : 'fires at';
        const outcome = event.hit ? `${event.damage} damage` : 'miss';
        this.log(`${this.nameOf(event.unit)} ${verb} ${this.nameOf(event.target)} (${event.chance}%): ${outcome}.`);
        if (event.hit) target.recoil(0.25);
        this.pop(to, event.hit ? `−${event.damage}` : 'Miss', event.hit ? 'bad' : 'dull');
        yield new WaitForSeconds(0.45);
        return;
      }
      case 'blast': {
        const at = this.view.feet(event.cell);
        this.rig?.focusOn(at);
        const thrower = this._troopers.get(event.thrower);
        thrower?.face(at);
        this.log(`${this.nameOf(event.thrower)} throws a grenade.`);
        if (thrower) yield* this.lob(thrower.transform.position.add(CHEST), at);
        this.flash(at);
        return;
      }
      case 'broke': {
        const pieces = (cells: readonly number[]) =>
          cells.map((cell) => ({ at: this.view.feet(cell), fill: event.before[cell] as number }));
        const all = pieces(event.broken);
        const middle = all.reduce((sum, { at }) => sum.add(at), Vector3.zero).div(Math.max(1, all.length));
        this.draw(event.cells);
        const parent = this._figures as GameObject;
        Debris.burst(all, middle, all.length > 1 ? 4.5 : 1.5, parent);
        Debris.burst(pieces(event.fallen), middle, 0.3, parent);
        if (event.fallen.length > 0) this.log(`${event.fallen.length} cells collapse.`);
        yield new WaitForSeconds(all.length > 1 ? 0.35 : 0.1);
        return;
      }
      case 'hurt': {
        const trooper = this._troopers.get(event.unit);
        if (!trooper) return;
        trooper.recoil(0.2);
        this.pop(trooper.transform.position.add(CHEST), `−${event.damage}`, 'bad');
        const cause = { blast: 'the blast', fall: 'the fall', rubble: 'falling rubble' }[event.cause];
        this.log(`${this.nameOf(event.unit)} takes ${event.damage} from ${cause}.`);
        yield new WaitForSeconds(0.15);
        return;
      }
      case 'fell': {
        const trooper = this._troopers.get(event.unit);
        if (trooper) yield* trooper.drop(this.stop(event.to));
        return;
      }
      case 'died': {
        const trooper = this._troopers.get(event.unit);
        this._troopers.delete(event.unit);
        this.log(`${this.nameOf(event.unit)} is down.`);
        if (!trooper) return;
        yield* trooper.die();
        destroy(trooper.gameObject);
        return;
      }
      case 'turn':
        this.log(`Round ${event.round}: ${TEAM_NAMES[event.team]}.`);
        yield new WaitForSeconds(0.35);
        return;
      case 'over':
        this.log(event.winner === 'draw' ? 'Nobody wins.' : `${TEAM_NAMES[event.winner]} wins.`);
        return;
    }
  }

  private log(line: string) {
    battleHud.update((state) => ({ ...state, log: [...state.log.slice(-40), line] }));
  }

  /** A word over a spot, for a moment. */
  private pop(at: Vector3, text: string, tone: Popup['tone']) {
    const id = ++this._popup;
    popups.value = [...popups.value, { id, at: at.add(new Vector3(0, 0.7, 0)), text, tone }];
    Tween.delayedCall(1.1, () => {
      popups.value = popups.value.filter((popup) => popup.id !== id);
    }).setTarget(this.gameObject);
  }

  private tracer(from: Vector3, to: Vector3) {
    const beam = glowing('Tracer', PrimitiveType.Cube, '#ffe08a', this._figures as GameObject);
    stretch(beam, from, to, 0.05);
    Tween.scale(beam.transform, beam.transform.localScale.withX(0.001).withY(0.001), 0.25).onComplete(() =>
      destroy(beam),
    );
  }

  private *lob(from: Vector3, to: Vector3): IEnumerator {
    const grenade = glowing('Grenade', PrimitiveType.Sphere, '#3b4a35', this._figures as GameObject);
    grenade.transform.localScale = Vector3.one.mul(0.18);
    const height = 1 + Vector3.distance(from, to) * 0.25;
    yield Tween.to(0, 1, 0.5, (t) => {
      grenade.transform.position = Vector3.lerp(from, to, t).add(new Vector3(0, Math.sin(t * Math.PI) * height, 0));
    }).setTarget(grenade);
    destroy(grenade);
  }

  private flash(at: Vector3) {
    const ball = glowing('Flash', PrimitiveType.Sphere, '#ffb347', this._figures as GameObject);
    ball.transform.position = at.add(new Vector3(0, 0.3, 0));
    ball.transform.localScale = Vector3.one.mul(0.3);
    Tween.scale(ball.transform, Vector3.one.mul(3.2), 0.16)
      .setEase(Ease.OutCubic)
      .onComplete(() => destroy(ball));
  }
}
