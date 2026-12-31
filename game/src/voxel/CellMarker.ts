import { Color, GameObject, Material, Mesh, MeshFilter, MeshRenderer, MonoBehaviour, Vector3 } from '@synergy/engine';
import type { Lattice, Skin } from './rules/lattice';
import type { Space } from './rules/space';

/** Draws translucent shells around a set of cells: hovers, ranges, targets. */
export class CellMarker extends MonoBehaviour {
  /** Slightly larger than the cell, so it does not flicker against its faces. */
  size = 1.03;

  private _filter: MeshFilter | null = null;
  private _material: Material | null = null;
  private readonly _mesh = new Mesh();

  static create(name: string, color: Color, parent: GameObject): CellMarker {
    const go = new GameObject(name);
    go.transform.setParent(parent.transform, false);
    const marker = go.addComponent(CellMarker);
    marker.color = color;
    return marker;
  }

  set color(value: Color) {
    if (!this._material) {
      this._material = new Material();
      this._material.smoothness = 0;
    }
    this._material.color = value;
    this._material.emissionColor = value.mul(0.55);
  }

  awake() {
    this._filter = this.gameObject.addComponent(MeshFilter);
    const renderer = this.gameObject.addComponent(MeshRenderer);
    renderer.castShadows = false;
    renderer.receiveShadows = false;
    if (this._material) renderer.sharedMaterial = this._material;
  }

  start() {
    const renderer = this.getComponent(MeshRenderer);
    if (renderer && this._material) renderer.sharedMaterial = this._material;
  }

  show(space: Space, cells: readonly number[], skin: Skin) {
    if (!this._filter) return;
    this._filter.sharedMesh = null;
    if (cells.length === 0) return;
    fillShells(this._mesh, space, cells, skin, this.size);
    this._filter.sharedMesh = this._mesh;
  }

  onDestroy() {
    this._mesh.vertices = [];
  }
}

/** The shells of many cells as one mesh, leaving out the faces between two of them. */
function fillShells(mesh: Mesh, space: Space, cells: readonly number[], skin: Skin, size: number) {
  const lattice: Lattice = space.lattice;
  const inside = new Set(cells);
  const vertices: Vector3[] = [];
  const normals: Vector3[] = [];
  const triangles: number[] = [];
  for (const cell of cells) {
    const [x, y, z] = space.center(cell);
    for (const face of lattice.faces(skin)) {
      if (inside.has(space.neighbor(cell, face.direction))) continue;
      const first = vertices.length;
      const normal = new Vector3(...face.normal);
      for (const p of face.polygon) {
        vertices.push(new Vector3(x + p[0] * size, y + p[1] * size, z + p[2] * size));
        normals.push(normal);
      }
      triangles.push(first, first + 1, first + 2, first, first + 2, first + 3);
    }
  }
  mesh.vertices = vertices;
  mesh.normals = normals;
  mesh.triangles = triangles;
}
