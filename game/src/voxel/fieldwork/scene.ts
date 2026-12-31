import { GameObject, type SceneBuilder, Vector3 } from '@synergy/engine';
import { buildLighting } from '../lighting';
import { OrbitRig } from '../OrbitRig';
import { ARENA } from '../rules/arena';
import { EDGE } from '../rules/lattice';
import { FieldworkLab } from './FieldworkLab';

export const buildFieldworkScene: SceneBuilder = () => {
  const rig = OrbitRig.create(new Vector3((ARENA.width / 2) * EDGE, 1.5, (ARENA.depth / 2 - 2) * EDGE));
  rig.distance = 25;
  rig.pitch = 48;
  rig.yaw = -28;
  buildLighting();
  new GameObject('Fieldwork').addComponent(FieldworkLab).rig = rig;
};
