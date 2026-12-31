import { GameObject, type SceneBuilder, Vector3 } from '@synergy/engine';
import { buildLighting } from '../lighting';
import { OrbitRig } from '../OrbitRig';
import { ARENA } from '../rules/arena';
import { EDGE } from '../rules/lattice';
import { WorkshopLab } from './WorkshopLab';

export const buildWorkshopScene: SceneBuilder = () => {
  const rig = OrbitRig.create(new Vector3((ARENA.width / 2) * EDGE, 1.5, (ARENA.depth / 2 - 5) * EDGE));
  rig.distance = 22;
  rig.pitch = 42;
  rig.yaw = -28;
  buildLighting();
  new GameObject('Workshop').addComponent(WorkshopLab);
};
