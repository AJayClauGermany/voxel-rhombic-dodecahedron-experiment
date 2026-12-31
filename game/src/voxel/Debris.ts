import {
  Color,
  destroy,
  GameObject,
  Material,
  Mathf,
  MeshRenderer,
  MonoBehaviour,
  PrimitiveType,
  Random,
  Time,
  Vector3,
} from '@synergy/engine';
import { MATERIALS } from './rules/materials';

const LIMIT = 70;
const materials = new Map<number, Material>();

/** One flying piece of a broken cell. Only a picture: the rules have already decided where things land. */
export class Debris extends MonoBehaviour {
  velocity = Vector3.zero;
  life = 0.9;

  private _age = 0;
  private _size = 0;

  start() {
    this._size = this.transform.localScale.x;
  }

  update() {
    const dt = Time.deltaTime;
    this._age += dt;
    if (this._age > this.life) {
      destroy(this.gameObject);
      return;
    }
    this.velocity = this.velocity.add(new Vector3(0, -14 * dt, 0));
    this.transform.position = this.transform.position.add(this.velocity.mul(dt));
    this.transform.localScale = Vector3.one.mul(this._size * Mathf.clamp01((this.life - this._age) * 4));
  }

  /** Throws pieces outwards from `center`. Of a large blast only a sample is shown. */
  static burst(pieces: readonly { at: Vector3; fill: number }[], center: Vector3, force: number, parent: GameObject) {
    const random = new Random(pieces.length + 1);
    const every = Math.max(1, pieces.length / LIMIT);
    for (let index = 0; index < pieces.length; index += every) {
      const piece = pieces[Math.trunc(index)];
      if (!piece) continue;
      const go = GameObject.createPrimitive(PrimitiveType.Cube);
      go.name = 'Debris';
      go.transform.setParent(parent.transform, true);
      go.transform.position = piece.at;
      go.transform.localScale = Vector3.one.mul(random.range(0.2, 0.45));
      const renderer = go.getComponent(MeshRenderer);
      if (renderer) renderer.sharedMaterial = materialFor(piece.fill);
      const out = piece.at.sub(center);
      const debris = go.addComponent(Debris);
      debris.velocity = out.normalized
        .mul(force)
        .add(new Vector3(random.range(-1, 1), random.range(0.5, 2) * Math.min(1, force), random.range(-1, 1)));
      debris.life = random.range(0.6, 1.1);
    }
  }
}

function materialFor(fill: number): Material {
  let material = materials.get(fill);
  if (!material) {
    material = new Material();
    material.color = Color.fromHex(MATERIALS[fill]?.color ?? '#888888');
    material.smoothness = 0.1;
    materials.set(fill, material);
  }
  return material;
}
