import { Color, GameObject, Material, MeshRenderer, type PrimitiveType, Quaternion, Vector3 } from '@synergy/engine';

/** A simple shape that shines by itself: tracers, flashes, flight lines. */
export function glowing(name: string, type: PrimitiveType, color: string, parent: GameObject): GameObject {
  const go = GameObject.createPrimitive(type);
  go.name = name;
  go.transform.setParent(parent.transform, true);
  const renderer = go.getComponent(MeshRenderer);
  if (renderer) {
    const material = new Material();
    material.color = Color.black;
    material.emissionColor = Color.fromHex(color);
    renderer.sharedMaterial = material;
    renderer.castShadows = false;
  }
  return go;
}

/** Shows a shape through whatever is in front of it. */
export function showThrough(go: GameObject) {
  const material = go.getComponent(MeshRenderer)?.sharedMaterial;
  if (!material) return;
  // A little see-through, which puts it in the pass drawn after everything solid.
  material.color = new Color(0, 0, 0, 0.95);
  material.pcMaterial.depthTest = false;
  material.pcMaterial.update();
}

/** Makes a cube into a beam between two points. */
export function stretch(beam: GameObject, from: Vector3, to: Vector3, thickness: number) {
  const line = to.sub(from);
  beam.transform.position = Vector3.lerp(from, to, 0.5);
  const side = Math.abs(line.normalized.y) > 0.99 ? Vector3.forward : Vector3.up;
  beam.transform.rotation = Quaternion.lookRotation(line, side);
  beam.transform.localScale = new Vector3(thickness, thickness, line.magnitude);
}
