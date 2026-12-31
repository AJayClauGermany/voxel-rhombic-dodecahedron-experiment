import { GameObject, type SceneBuilder, Vector3 } from '@synergy/engine';
import { buildLighting } from '../lighting';
import { OrbitRig } from '../OrbitRig';
import { ARENA } from '../rules/arena';
import { EDGE } from '../rules/lattice';
import { BattleController } from './BattleController';

export const buildBattleScene: SceneBuilder = () => {
  const rig = OrbitRig.create(new Vector3((ARENA.width / 2) * EDGE, 1.5, 5));
  rig.distance = 19;
  rig.pitch = 46;
  rig.yaw = -20;
  buildLighting();
  new GameObject('Battle').addComponent(BattleController).rig = rig;
};
