import {
  Color,
  Ease,
  GameObject,
  type IEnumerator,
  Material,
  MeshRenderer,
  MonoBehaviour,
  PrimitiveType,
  Quaternion,
  Tween,
  Vector3,
} from '@synergy/engine';

/** A stop on a route: where the feet are, and whether the body hangs on a wall there. */
export interface Stop {
  at: Vector3;
  /** Seen from above, the way to the wall being climbed, or `null` when standing. */
  wall: Vector3 | null;
}

/** What sets one kind of trooper apart at a glance. */
export interface Build {
  /** Overall size. */
  scale: number;
  /** How wide the body is. */
  bulk: number;
  /** Length of the rifle. */
  barrel: number;
}

const PLAIN: Build = { scale: 1, bulk: 1, barrel: 1 };

const PARTS: readonly [name: string, position: Vector3, size: Vector3, team: boolean][] = [
  ['Left leg', new Vector3(-0.1, 0.2, 0), new Vector3(0.14, 0.4, 0.17), false],
  ['Right leg', new Vector3(0.1, 0.2, 0), new Vector3(0.14, 0.4, 0.17), false],
  ['Torso', new Vector3(0, 0.6, 0), new Vector3(0.4, 0.42, 0.24), true],
  ['Pack', new Vector3(0, 0.63, -0.17), new Vector3(0.26, 0.28, 0.12), false],
  ['Head', new Vector3(0, 0.94, 0), new Vector3(0.24, 0.24, 0.24), true],
  ['Visor', new Vector3(0, 0.95, 0.1), new Vector3(0.2, 0.08, 0.08), false],
  ['Rifle', new Vector3(0.17, 0.6, 0.24), new Vector3(0.07, 0.09, 0.5), false],
];

/** A small figure made of boxes. It only shows a unit; the rules own where it is. */
export class Trooper extends MonoBehaviour {
  /** Seconds per step. */
  pace = 0.16;

  private _body: GameObject | null = null;
  private _materials: Material[] = [];
  /** Where the body rests on its feet: forward against the wall while climbing. */
  private _rest = Vector3.zero;

  static create(name: string, color: Color, parent: GameObject, build: Build = PLAIN): Trooper {
    const go = new GameObject(name);
    go.transform.setParent(parent.transform, true);
    const trooper = go.addComponent(Trooper);
    trooper.paint(color);
    trooper.shape(build);
    return trooper;
  }

  awake() {
    const body = new GameObject('Body');
    body.transform.setParent(this.transform, false);
    this._body = body;
    const uniform = new Material();
    const gear = new Material();
    gear.color = Color.fromHex('#2a313b');
    this._materials = [uniform, gear];
    for (const [name, position, size, team] of PARTS) {
      const part = GameObject.createPrimitive(PrimitiveType.Cube);
      part.name = name;
      part.transform.setParent(body.transform, false);
      part.transform.localPosition = position;
      part.transform.localScale = size;
      const renderer = part.getComponent(MeshRenderer);
      if (renderer) renderer.sharedMaterial = team ? uniform : gear;
    }
  }

  paint(color: Color) {
    const [uniform] = this._materials;
    if (uniform) uniform.color = color;
  }

  private shape({ scale, bulk, barrel }: Build) {
    if (!this._body) return;
    this._body.transform.localScale = new Vector3(scale * bulk, scale, scale);
    const rifle = this._body.transform.find('Rifle');
    if (!rifle) return;
    const { localPosition, localScale } = rifle;
    rifle.localScale = localScale.withZ(localScale.z * barrel);
    rifle.localPosition = localPosition.withZ(localPosition.z * barrel);
  }

  /** Falls over and is gone. */
  *die(): IEnumerator {
    const from = this.transform.rotation;
    const down = from.mul(Quaternion.euler(-88, 0, 0));
    yield Tween.to(0, 1, 0.35, (t) => {
      this.transform.rotation = Quaternion.slerp(from, down, t);
    })
      .setEase(Ease.InQuad)
      .setTarget(this.gameObject);
    yield Tween.scale(this.transform, new Vector3(0.01, 0.01, 0.01), 0.25);
  }

  /** Drops to a stop below. */
  *drop(stop: Stop): IEnumerator {
    this.lean(stop.wall);
    yield Tween.move(this.transform, stop.at, 0.3).setEase(Ease.InQuad);
  }

  place(stop: Stop) {
    this.stopAllCoroutines();
    this.transform.position = stop.at;
    this.lean(stop.wall);
  }

  /** Turns to face a point, staying upright. */
  face(point: Vector3) {
    const flat = point.sub(this.transform.position).withY(0);
    if (flat.sqrMagnitude > 1e-4) this.transform.rotation = Quaternion.lookRotation(flat, Vector3.up);
  }

  /** Walks a route, stop by stop. */
  *walk(route: readonly Stop[]): IEnumerator {
    for (const stop of route) {
      this.face(stop.wall ? stop.at.add(stop.wall) : stop.at);
      this.lean(stop.wall);
      const from = this.transform.position;
      const rise = Math.abs(stop.at.y - from.y);
      yield Tween.to(0, 1, this.pace * (1 + rise * 0.4), (t) => {
        // A little hop, higher when stepping up or down.
        const hop = Math.sin(t * Math.PI) * (0.04 + rise * 0.16);
        this.transform.position = Vector3.lerp(from, stop.at, t).add(new Vector3(0, hop, 0));
      }).setTarget(this.gameObject);
    }
  }

  /** A jolt backwards, for firing and being hit. */
  recoil(strength: number) {
    if (!this._body) return;
    const body = this._body.transform;
    Tween.kill(this._body);
    body.localPosition = this._rest.add(new Vector3(0, 0, -strength));
    Tween.moveLocal(body, this._rest, 0.22).setEase(Ease.OutCubic);
  }

  /** Hangs the body against a wall, or stands it up again. */
  private lean(wall: Vector3 | null) {
    if (!this._body) return;
    Tween.kill(this._body);
    if (wall) this.transform.rotation = Quaternion.lookRotation(wall, Vector3.up);
    this._rest = new Vector3(0, 0, wall ? 0.12 : 0);
    this._body.transform.localPosition = this._rest;
  }
}
