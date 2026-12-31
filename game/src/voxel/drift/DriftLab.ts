import {
  Camera,
  Color,
  destroy,
  Ease,
  GameObject,
  type IEnumerator,
  Input,
  KeyCode,
  Mathf,
  MonoBehaviour,
  PrimitiveType,
  Quaternion,
  Ray,
  Tween,
  Vector3,
} from '@synergy/engine';
import { glowing, showThrough, stretch } from '../glow';
import type { OrbitRig } from '../OrbitRig';
import { createPuzzle, firstStop, flights, glide, type Puzzle } from '../rules/drift';
import { Trooper } from '../Trooper';
import { VoxelView } from '../VoxelView';
import { drift, type DriftState } from './hud';

const SUIT = Color.fromHex('#f0f3f7');
const SPEED = 11;
/** How near the pointer must be to a landing, in pixels. */
const GRIP = 34;

interface Flight {
  end: number;
  direction: Vector3;
  beam: GameObject;
  landing: GameObject;
}

/** The zero-gravity puzzle: shows the flights open from here, and takes the one that is clicked. */
export class DriftLab extends MonoBehaviour {
  static instance: DriftLab | null = null;

  rig: OrbitRig | null = null;

  private _view: VoxelView | null = null;
  private _puzzle: Puzzle = createPuzzle(drift.value.lattice, drift.value.seed);
  private _flyer: Trooper | null = null;
  private _beacon: GameObject | null = null;
  private _flights: Flight[] = [];
  private _aimed: Flight | null = null;
  /** Where the flyer has been, with the direction it arrived in. The last one is where it is. */
  private _trail: { cell: number; arrived: Vector3 }[] = [];
  private _flying = false;
  private _press = Vector3.zero;

  awake() {
    DriftLab.instance = this;
    this._view = this.gameObject.addComponent(VoxelView);
    this._flyer = Trooper.create('Flyer', SUIT, this.gameObject, { scale: 0.75, bulk: 1, barrel: 0.01 });
    this._beacon = glowing('Beacon', PrimitiveType.Sphere, '#ffd34d', this.gameObject);
    this._beacon.transform.localScale = Vector3.one.mul(0.55);
    showThrough(this._beacon);
  }

  start() {
    this.restart();
  }

  onDestroy() {
    if (DriftLab.instance === this) DriftLab.instance = null;
  }

  // ---- Called by the HUD ----------------------------------------------------------------

  get puzzle(): Puzzle {
    return this._puzzle;
  }

  restart(change: Partial<Pick<DriftState, 'lattice' | 'seed'>> = {}) {
    this.stopAllCoroutines();
    this._flying = false;
    const setup = { ...drift.value, ...change };
    this._puzzle = createPuzzle(setup.lattice, setup.seed);
    const { world, start, beacon, par } = this._puzzle;
    drift.value = { ...setup, par, launches: 0, arrived: false, hint: false };
    this._view?.show(world.space, world.cells, setup.look);
    if (this._beacon) this._beacon.transform.position = this.at(beacon);
    this._trail = [{ cell: start, arrived: this.ground(start) }];
    this.settle();
  }

  setLook(look: DriftState['look']) {
    drift.update((state) => ({ ...state, look }));
    const { space, cells } = this._puzzle.world;
    this._view?.show(space, cells, look);
  }

  toggleHint() {
    drift.update((state) => ({ ...state, hint: !state.hint }));
    this.showFlights();
  }

  undo() {
    if (this._flying || this._trail.length < 2) return;
    this._trail.pop();
    drift.update((state) => ({ ...state, launches: state.launches - 1 }));
    this.settle();
  }

  /** Flies to a cell, if a launch from here ends there. */
  launch(end: number) {
    const flight = this._flights.find((f) => f.end === end);
    if (!flight || this._flying || drift.value.arrived) return;
    this._flying = true;
    this._trail.push({ cell: end, arrived: flight.direction });
    drift.update((state) => ({ ...state, launches: state.launches + 1, hint: false }));
    this.clearFlights();
    this.startCoroutine(this.fly(flight));
  }

  // ---- Flying -------------------------------------------------------------------------------

  private at(cell: number): Vector3 {
    return new Vector3(...this._puzzle.world.space.center(cell));
  }

  private get here(): number {
    return this._trail.at(-1)?.cell ?? this._puzzle.start;
  }

  /** The way to some rock beside a cell. */
  private ground(cell: number): Vector3 {
    const { space, cells } = this._puzzle.world;
    const held = space.lattice.directions.find((d) => {
      const next = space.neighbor(cell, d.index);
      return next >= 0 && cells[next] !== 0;
    });
    return held ? new Vector3(...held.unit) : Vector3.down;
  }

  /** Stands with the feet towards `down`, whichever way that is. */
  private pose(cell: number, down: Vector3): { position: Vector3; rotation: Quaternion } {
    const side = Math.abs(down.y) > 0.9 ? Vector3.forward : Vector3.up;
    const ahead = Vector3.cross(down, side).normalized;
    return {
      position: this.at(cell).add(down.mul(0.5)),
      rotation: Quaternion.lookRotation(ahead, down.mul(-1)),
    };
  }

  private *fly({ end, direction }: Flight): IEnumerator {
    const flyer = this._flyer?.transform;
    if (!flyer) return;
    const { position: from, rotation: before } = flyer;
    const { position: to, rotation: after } = this.pose(end, direction);
    this.rig?.focusOn(to);
    yield Tween.to(0, 1, Math.max(0.35, Vector3.distance(from, to) / SPEED), (t) => {
      flyer.position = Vector3.lerp(from, to, t);
      flyer.rotation = Quaternion.slerp(before, after, t);
    })
      .setEase(Ease.InOutQuad)
      .setTarget(this.gameObject);
    this._flyer?.recoil(0.08);
    this._flying = false;
    this.settle();
  }

  /** Standing still: put the flyer in place, see whether it is over, and show where it can go. */
  private settle() {
    const { cell, arrived } = this._trail.at(-1) ?? { cell: this._puzzle.start, arrived: Vector3.down };
    const { position, rotation } = this.pose(cell, arrived);
    if (this._flyer) {
      this._flyer.transform.position = position;
      this._flyer.transform.rotation = rotation;
    }
    this.rig?.focusOn(position);
    const { world, beacon } = this._puzzle;
    const left = flights(world, cell).get(beacon)?.launches ?? null;
    drift.update((state) => ({ ...state, left, arrived: cell === beacon }));
    this.showFlights();
    this.lookFromTheOpen();
  }

  private clearFlights() {
    for (const { beam, landing } of this._flights) {
      destroy(beam);
      destroy(landing);
    }
    this._flights = [];
    this._aimed = null;
  }

  private showFlights() {
    this.clearFlights();
    const { world, beacon } = this._puzzle;
    const best = drift.value.hint ? firstStop(world, this.here, beacon) : null;
    if (!drift.value.arrived && !this._flying) {
      for (const d of world.space.lattice.directions) {
        const end = glide(world, this.here, d.index)?.at(-1);
        if (end === undefined) continue;
        const color = end === best ? '#4dff9a' : end === beacon ? '#ffd34d' : '#58b6ff';
        const beam = glowing('Beam', PrimitiveType.Cube, color, this.gameObject);
        stretch(beam, this.at(this.here), this.at(end), 0.05);
        const landing = glowing('Landing', PrimitiveType.Sphere, color, this.gameObject);
        landing.transform.position = this.at(end);
        landing.transform.localScale = Vector3.one.mul(0.34);
        showThrough(beam);
        showThrough(landing);
        this._flights.push({ end, direction: new Vector3(...d.unit), beam, landing });
      }
    }
    drift.update((state) => ({ ...state, ways: this._flights.length }));
  }

  /**
   * Turns the camera to a side from which no rock hides the flyer, and as few as possible
   * hide the landings. Among rocks on every side, a fixed angle is wrong most of the time.
   */
  private lookFromTheOpen() {
    const { rig, _view: view } = this;
    if (!rig || !view) return;
    const clear = (point: Vector3, yaw: number, pitch: number) => {
      const back = Quaternion.euler(pitch, yaw, 0).rotate(Vector3.back);
      const eye = this.at(this.here).add(back.mul(rig.distance));
      const hit = view.raycast(new Ray(point, eye.sub(point).normalized));
      return !hit || Vector3.distance(hit.point, point) > Vector3.distance(eye, point);
    };
    const toBeacon = this.at(this._puzzle.beacon).sub(this.at(this.here)).normalized;
    let best = { yaw: rig.yaw, pitch: rig.pitch, value: Number.NEGATIVE_INFINITY };
    for (const pitch of [10, 28, 46, -12]) {
      for (let turn = -180; turn < 180; turn += 20) {
        const yaw = rig.yaw + turn;
        const seen = this._flights.filter((f) => clear(this.at(f.end), yaw, pitch)).length;
        const strain = Math.abs(turn) / 90 + Math.abs(pitch - rig.pitch) / 60;
        const ahead = Quaternion.euler(pitch, yaw, 0).rotate(Vector3.forward);
        // Best with the beacon somewhere beyond the flyer, where it is on screen.
        const beaconAhead = Vector3.dot(ahead, toBeacon) > 0.75 ? 1.5 : 0;
        const value = (clear(this.at(this.here), yaw, pitch) ? 6 : 0) + seen + beaconAhead - strain;
        if (value > best.value) best = { yaw, pitch, value };
      }
    }
    const from = { yaw: rig.yaw, pitch: rig.pitch };
    Tween.to(0, 1, 0.6, (t) => {
      rig.yaw = Mathf.lerp(from.yaw, best.yaw, t);
      rig.pitch = Mathf.lerp(from.pitch, best.pitch, t);
    })
      .setEase(Ease.InOutQuad)
      .setTarget(rig.gameObject);
  }

  // ---- Pointing and clicking -------------------------------------------------------------------

  update() {
    if (Input.getKeyDown(KeyCode.Z)) this.undo();
    if (Input.getKeyDown(KeyCode.H)) this.toggleHint();
    // A hand on the camera outranks it turning by itself.
    if (Input.getMouseButtonDown(1) && this.rig) Tween.kill(this.rig.gameObject);
    if (!Input.mousePresent || this._flying) return;
    this.aim(this.flightUnderPointer());
    if (Input.getMouseButtonDown(0)) this._press = Input.mousePosition;
    if (Input.getMouseButtonUp(0) && this._aimed && Vector3.distance(this._press, Input.mousePosition) < 5)
      this.launch(this._aimed.end);
  }

  private flightUnderPointer(): Flight | null {
    const camera = Camera.main;
    if (!camera) return null;
    let best: Flight | null = null;
    let nearest = GRIP;
    for (const flight of this._flights) {
      const at = camera.worldToScreenPoint(flight.landing.transform.position);
      const away = Math.hypot(at.x - Input.mousePosition.x, at.y - Input.mousePosition.y);
      if (at.z > 0 && away < nearest) [nearest, best] = [away, flight];
    }
    return best;
  }

  private aim(flight: Flight | null) {
    if (flight === this._aimed) return;
    this._aimed = flight;
    for (const f of this._flights) {
      f.landing.transform.localScale = Vector3.one.mul(f === flight ? 0.6 : 0.34);
      f.beam.transform.localScale = f.beam.transform.localScale
        .withX(f === flight ? 0.12 : 0.05)
        .withY(f === flight ? 0.12 : 0.05);
    }
  }
}
