import { Color, GameObject, RenderSettings, type SceneBuilder, Vector3 } from '@synergy/engine';
import { buildLighting } from '../lighting';
import { OrbitRig } from '../OrbitRig';
import { DriftLab } from './DriftLab';

export const buildDriftScene: SceneBuilder = () => {
  const rig = OrbitRig.create(new Vector3(8, 8, 8));
  rig.distance = 15;
  rig.pitch = 20;
  rig.max = new Vector3(17, 17, 17);
  buildLighting('#0b0f1a');
  // Half of every rock is in shadow, and people stand there too.
  RenderSettings.ambientLight = new Color(0.72, 0.76, 0.86);
  new GameObject('Drift').addComponent(DriftLab).rig = rig;
};
