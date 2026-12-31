import {
  Color,
  GameObject,
  Material,
  Mesh,
  MeshFilter,
  MeshRenderer,
  MonoBehaviour,
  type Ray,
  Vector3,
} from '@synergy/engine';
import { CubePicture } from './rules/cubes';
import { EDGE, type Skin } from './rules/lattice';
import { MATERIALS } from './rules/materials';
import { add, distance, scale, type Vec } from './rules/polygon';
import { type Hit, pick } from './rules/ray';
import { OUTSIDE, type Space } from './rules/space';
import { SurfaceBuilder } from './surface';

/**
 * How the player sees the cells: as their true shape, as staggered blocks, or as ordinary
 * cubes (`rules/cubes.ts`). None of them changes what touches what.
 */
export type Look = 'cell' | 'block' | 'cubes';

const PALETTE = MATERIALS.map((material) => Color.fromHex(material.color));

const toVec = (v: Vector3): Vec => [v.x, v.y, v.z];

/** A cell under the pointer. */
export interface ViewHit {
  cell: number;
  /** Where the ray met the picture. */
  point: Vector3;
  /** The way the surface faces there. */
  normal: Vector3;
}

/** Draws a world of cells as one mesh, and turns a ray into the cell under it. */
export class VoxelView extends MonoBehaviour {
  /** Triangles in the mesh now on screen. */
  triangles = 0;
  /** Cells above this layer are hidden, and cannot be clicked. */
  cutLayer = Number.POSITIVE_INFINITY;

  /** What the level's maker put at each cube, for the few that the cells leave open (`rules/cubes.ts`). */
  authored: ((x: number, y: number, z: number) => number) | null = null;

  private _space: Space | null = null;
  private _cells: Uint8Array = new Uint8Array(0);
  private _look: Look = 'cell';
  private _picture: CubePicture | null = null;
  private _cubes: Uint8Array = new Uint8Array(0);
  /** One builder for the cells, one for the cubes, kept while the space stays the same. */
  private _builders = new Map<Space, SurfaceBuilder>();
  private _filter: MeshFilter | null = null;
  private readonly _mesh = new Mesh();

  awake() {
    const body = new GameObject('Surface');
    body.transform.setParent(this.transform, false);
    this._filter = body.addComponent(MeshFilter);
    const material = new Material();
    material.vertexColors = true;
    material.smoothness = 0.1;
    body.addComponent(MeshRenderer).sharedMaterial = material;
  }

  /** The shape markers should use to match the picture. */
  get skin(): Skin {
    return this._look === 'block' ? 'block' : 'cell';
  }

  /** Cubes are a way to see the `rhombic` lattice; elsewhere they are what the blocks already are. */
  private get asCubes(): boolean {
    return this._look === 'cubes' && this._space?.lattice.id === 'rhombic';
  }

  /** Shows a world. Call again whenever the cells, the look or `cutLayer` change. */
  show(space: Space, cells: Uint8Array, look: Look, explode?: { from: Vec; apart: number }) {
    if (space !== this._space) {
      this._builders = new Map();
      this._picture = null;
    }
    this._space = space;
    this._cells = cells;
    this._look = look;
    if (!this._filter) return;
    let [drawn, fills]: [Space, Uint8Array] = [space, cells];
    let shown = this.shown;
    if (this.asCubes) {
      this._picture ??= new CubePicture(space, this.authored);
      const cubes = this._picture.fill(cells, this.shown);
      this._cubes = cubes;
      [drawn, fills] = [this._picture.board, cubes];
      // Pulled apart, only the cells themselves are shown: the cubes between them belong to none.
      const picture = this._picture;
      shown = explode ? (cube) => cubes[cube] !== 0 && picture.isOwn(cube) : (cube) => cubes[cube] !== 0;
    }
    let builder = this._builders.get(drawn);
    if (!builder) {
      builder = new SurfaceBuilder(drawn);
      this._builders.set(drawn, builder);
    }
    // Detached while its arrays change, or each assignment would upload a half-made mesh.
    this._filter.sharedMesh = null;
    this.triangles = builder.build(this._mesh, {
      skin: look === 'cell' ? 'cell' : 'block',
      shown,
      color: (cell) => {
        const base = PALETTE[fills[cell] as number] as Color;
        // A little unevenness, so that single cells can be told apart on a flat face.
        return base.mul(0.94 + 0.12 * (((cell * 2654435761) >>> 16) % 16) * (1 / 16));
      },
      explode: this.asCubes && explode ? { ...explode, from: scale(explode.from, 1 / EDGE) } : explode,
    });
    this._filter.sharedMesh = this._mesh;
    this._filter.transform.localScale = Vector3.one.mul(this.asCubes ? EDGE : 1);
  }

  private readonly shown = (cell: number): boolean =>
    this._cells[cell] !== 0 && (this._space as Space).layer(cell) <= this.cutLayer;

  /** Where the feet of someone in a cell are, in the world. */
  feet(cell: number): Vector3 {
    const { lattice, centers } = this._space as Space;
    const [x, y, z] = centers[cell] as Vec;
    return this.transform.transformPoint(new Vector3(x, y - lattice.layerHeight / 2, z));
  }

  /**
   * The open cell the pointer means: the one in front of the surface it is on, or, when
   * that is thin air, the nearest one around it that `usable` accepts.
   */
  openCellAt(hit: ViewHit, usable: (cell: number) => boolean): number {
    const space = this._space as Space;
    const inFront = this.transform.inverseTransformPoint(hit.point.add(hit.normal.mul(0.3)));
    const at = toVec(inFront);
    let best = OUTSIDE;
    let nearest = 1.3;
    const first = space.indexAt(at);
    const around = first === OUTSIDE ? [hit.cell] : [first];
    for (const cell of [...around]) {
      for (const d of space.lattice.directions) around.push(space.neighbor(cell, d.index));
    }
    for (const cell of around) {
      if (cell === OUTSIDE || !usable(cell)) continue;
      const away = distance(space.center(cell), at);
      if (away < nearest) [nearest, best] = [away, cell];
    }
    return best;
  }

  /** The visible cell under a ray, or `null`. */
  raycast(ray: Ray): ViewHit | null {
    const space = this._space;
    if (!space) return null;
    // The view may be scaled (the cubic arena is, so that its cubes are as large as the others').
    const scaled = this.transform.lossyScale.x;
    const origin = toVec(this.transform.inverseTransformPoint(ray.origin));
    const heading = toVec(ray.direction);
    let hit: Hit | null;
    let size = 1;
    if (this.asCubes && this._picture) {
      size = EDGE;
      const { board } = this._picture;
      hit = pick(board, (cube) => this._cubes[cube] !== 0, 'cell', scale(origin, 1 / EDGE), heading);
      if (hit) {
        const near = add(scale(origin, 1 / EDGE), scale(heading, hit.distance));
        hit = { ...hit, cell: this._picture.cellOf(hit.cell, near, this.shown) };
      }
    } else hit = pick(space, this.shown, this._look === 'cell' ? 'cell' : 'block', origin, heading);
    if (!hit || hit.cell === OUTSIDE) return null;
    return { cell: hit.cell, point: ray.getPoint(hit.distance * size * scaled), normal: new Vector3(...hit.normal) };
  }

  onDestroy() {
    // Nothing draws the mesh any more: emptying it gives its buffers back.
    this._mesh.vertices = [];
  }
}
