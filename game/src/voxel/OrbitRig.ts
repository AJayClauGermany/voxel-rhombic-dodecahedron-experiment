import { Camera, GameObject, Input, KeyCode, Mathf, MonoBehaviour, Quaternion, Time, Vector3 } from '@synergy/engine';

/**
 * A camera that circles a point: the same rig as the Skirmish sample's `CameraRig`, with a
 * pitch the player controls and a focus that can rise, because these maps have height.
 *
 *   right or middle drag  orbit     WASD / arrows  pan     Q / E  turn     wheel  zoom
 */
export class OrbitRig extends MonoBehaviour {
  yaw = 30;
  pitch = 35;
  distance = 20;
  minDistance = 4;
  maxDistance = 60;
  panSpeed = 10;
  /** The box the focus point stays in. */
  min = Vector3.zero;
  max = new Vector3(20, 10, 20);

  private _camera: Camera | null = null;
  private _targetDistance = 0;
  private _focus = Vector3.zero;

  /** Makes the rig with its camera, looking at `focus`. */
  static create(focus: Vector3): OrbitRig {
    const rig = new GameObject('Camera Rig').addComponent(OrbitRig);
    rig.transform.position = focus;
    const camera = new GameObject('Main Camera');
    camera.tag = 'MainCamera';
    camera.transform.setParent(rig.transform, false);
    camera.addComponent(Camera).fieldOfView = 40;
    return rig;
  }

  awake() {
    this._camera = this.getComponentInChildren(Camera);
    this._targetDistance = this.distance;
    this._focus = this.transform.position;
  }

  start() {
    this.place();
  }

  /** Glides to look at a point. */
  focusOn(point: Vector3) {
    this._focus = Vector3.max(this.min, Vector3.min(this.max, point));
  }

  zoomTo(distance: number) {
    this._targetDistance = Mathf.clamp(distance, this.minDistance, this.maxDistance);
  }

  update() {
    // Unscaled, so the camera works while the game is paused.
    const dt = Time.unscaledDeltaTime;
    if (Input.getMouseButton(1) || Input.getMouseButton(2)) {
      this.yaw += Input.mousePositionDelta.x * 0.3;
      this.pitch = Mathf.clamp(this.pitch - Input.mousePositionDelta.y * 0.3, -20, 88);
    }
    this.yaw += ((Input.getKey(KeyCode.Q) ? 1 : 0) - (Input.getKey(KeyCode.E) ? 1 : 0)) * 90 * dt;

    const pan = new Vector3(Input.getAxis('Horizontal'), 0, Input.getAxis('Vertical'));
    if (pan.sqrMagnitude > 0) {
      const step = Quaternion.euler(0, this.yaw, 0)
        .rotate(pan)
        .mul(this.panSpeed * (this.distance / 20) * dt);
      this.focusOn(this._focus.add(step));
    }
    this._targetDistance = Mathf.clamp(
      this._targetDistance * 0.9 ** Input.mouseScrollDelta.y,
      this.minDistance,
      this.maxDistance,
    );
    const ease = 1 - Math.exp(-12 * dt);
    this.distance = Mathf.lerp(this.distance, this._targetDistance, ease);
    this.transform.position = Vector3.lerp(this.transform.position, this._focus, ease);
  }

  lateUpdate() {
    this.place();
  }

  private place() {
    if (!this._camera) return;
    this.transform.rotation = Quaternion.euler(0, this.yaw, 0);
    const radians = this.pitch * Mathf.deg2Rad;
    this._camera.transform.localPosition = new Vector3(
      0,
      Math.sin(radians) * this.distance,
      -Math.cos(radians) * this.distance,
    );
    this._camera.transform.lookAt(this.transform.position);
  }
}
