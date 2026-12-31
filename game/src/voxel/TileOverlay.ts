import { Color, GameObject, Material, Mesh, MeshFilter, MeshRenderer, MonoBehaviour, Vector3 } from '@synergy/engine';
import type { Lattice } from './rules/lattice';
import { length, sub, type Vec } from './rules/polygon';
import type { Space } from './rules/space';

export interface Tile {
  cell: number;
  color: Color;
  /** Drawn smaller, for a place one passes through rather than stands on. */
  small?: boolean;
}

/** Draws flat tiles on the floor of cells: movement ranges, exposure, a route. One draw call for all of them. */
export class TileOverlay extends MonoBehaviour {
  /** Height above the floor, so that two overlays can lie on each other. */
  lift = 0.03;
  /** 1 fills the cell's whole footprint. */
  size = 0.86;

  private _filter: MeshFilter | null = null;
  private readonly _mesh = new Mesh();

  static create(name: string, parent: GameObject, lift = 0.03, size = 0.86): TileOverlay {
    const go = new GameObject(name);
    go.transform.setParent(parent.transform, false);
    const overlay = go.addComponent(TileOverlay);
    overlay.lift = lift;
    overlay.size = size;
    return overlay;
  }

  awake() {
    this._filter = this.gameObject.addComponent(MeshFilter);
    const renderer = this.gameObject.addComponent(MeshRenderer);
    const material = new Material();
    // Slightly see-through, lit from within so that it reads the same in shadow.
    material.color = new Color(1, 1, 1, 0.72);
    material.vertexColors = true;
    material.smoothness = 0;
    material.pcMaterial.emissive.set(0.5, 0.5, 0.5);
    material.pcMaterial.emissiveVertexColor = true;
    material.pcMaterial.update();
    renderer.sharedMaterial = material;
    renderer.castShadows = false;
    renderer.receiveShadows = false;
  }

  show(space: Space, tiles: readonly Tile[]) {
    if (!this._filter) return;
    this._filter.sharedMesh = null;
    if (tiles.length === 0) return;
    const outline = footprint(space.lattice);
    const vertices: Vector3[] = [];
    const colors: Color[] = [];
    const triangles: number[] = [];
    for (const { cell, color, small } of tiles) {
      const [x, y, z] = space.center(cell);
      const first = vertices.length;
      const size = this.size * (small ? 0.35 : 1);
      for (const p of outline) {
        vertices.push(new Vector3(x + p[0] * size, y + p[1] + this.lift, z + p[2] * size));
        colors.push(color);
      }
      for (let corner = 1; corner + 1 < outline.length; corner++)
        triangles.push(first, first + corner, first + corner + 1);
    }
    this._mesh.vertices = vertices;
    this._mesh.normals = vertices.map(() => Vector3.up);
    this._mesh.colors = colors;
    this._mesh.triangles = triangles;
    this._filter.sharedMesh = this._mesh;
  }

  onDestroy() {
    this._mesh.vertices = [];
  }
}

/** The outline of a cell's block on the floor, clockwise from above: a square, a square on its corner, or a hexagon. */
function footprint(lattice: Lattice): Vec[] {
  const bottom = -lattice.layerHeight / 2;
  const corners: Vec[] = [];
  for (const d of lattice.level) {
    for (const p of lattice.faces('block')[d.index]?.polygon ?? []) {
      if (p[1] < 0 && !corners.some((q) => length(sub(p, q)) < 1e-6)) corners.push([p[0], bottom, p[2]]);
    }
  }
  return corners.sort((a, b) => Math.atan2(b[2], b[0]) - Math.atan2(a[2], a[0]));
}
