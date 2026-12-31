import { GameObject, type SceneBuilder, Vector3 } from '@synergy/engine';
import { buildLighting } from '../lighting';
import { OrbitRig } from '../OrbitRig';
import { HoneycombLab } from './HoneycombLab';

/** Camera Rig, Sun, and the lab, which makes its own mesh and markers. */
export const buildHoneycombScene: SceneBuilder = () => {
  const rig = OrbitRig.create(new Vector3(7.5, 4.3, 7.5));
  rig.distance = 8;
  buildLighting();
  new GameObject('Honeycomb').addComponent(HoneycombLab).rig = rig;
};
