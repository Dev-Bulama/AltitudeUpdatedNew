import {
  CanvasTexture, DirectionalLight, HemisphereLight, Mesh, MeshBasicMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Scene, WebGLRenderer,
} from 'three';
import { roomEnvironment } from './book.js';

// Shared by the live hero and the script that renders its posters, so the
// swap from image to canvas is invisible.
export const REST = { x: 0.07, y: 0.52, z: -0.035 };

export function createStage(canvas, options = {}) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power', ...options });
  renderer.toneMapping = NeutralToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene(); scene.environment = roomEnvironment(renderer); scene.environmentIntensity = 0.8;
  const camera = new PerspectiveCamera(26, 1, 0.1, 60); camera.position.set(0, 0.35, 8.7); camera.lookAt(0, -0.12, 0);

  const key = new DirectionalLight('#fff9f0', 3); key.position.set(-1.6, 4.2, 7); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.02;
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 16 });
  const rim = new DirectionalLight('#ddb332', 3.4); rim.position.set(5, 1.6, -3.4);
  scene.add(key, rim, new HemisphereLight('#fff7ea', '#5a4526', 0.9));

  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  const r = g.createRadialGradient(128, 128, 0, 128, 128, 128); r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(0.45, 'rgba(0,0,0,.42)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  const shadow = new Mesh(new PlaneGeometry(3.7, 1.7), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, opacity: 0.8, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(0.05, -1.78, 0.1); scene.add(shadow);
  return { renderer, scene, camera, shadow, key, rim };
}
