import { Camera, Color, GameObject, Light, LightShadows, LightType, RenderSettings, Vector3 } from '@synergy/engine';

/** The sun, the sky colour and the ambient light every voxel screen shares. Unity: the Lighting window. */
export function buildLighting(background = '#1b2430') {
  RenderSettings.ambientLight = new Color(0.46, 0.5, 0.58);
  const sun = new GameObject('Sun').addComponent(Light);
  sun.type = LightType.Directional;
  sun.intensity = 1.25;
  sun.color = Color.fromHex('#fff2dc');
  sun.shadows = LightShadows.Soft;
  sun.shadowDistance = 70;
  sun.direction = new Vector3(-0.55, -1, 0.35);
  const camera = GameObject.find('Camera Rig/Main Camera')?.getComponent(Camera);
  if (camera) camera.backgroundColor = Color.fromHex(background);
}
