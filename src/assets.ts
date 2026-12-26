import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bool, dot, float, Fn, interleavedGradientNoise, mix, normalView, normalWorld, positionViewDirection, positionWorld, screenCoordinate, smoothstep, texture, uniform, vec3 } from 'three/tsl';
import { MOON_DIR } from './layout';

const loader = new GLTFLoader().setPath('assets/');
const cache = new Map<string, Promise<any>>();
export const loadGltf = (path: string) => {
  if (!cache.has(path)) cache.set(path, loader.loadAsync(path));
  return cache.get(path)!;
};

/** Light from the moon that catches the edges. It keeps KayKit's plain surfaces from looking empty at night. */
export const moonRim = (strength = 0.32): any => {
  const edge = float(1).sub(dot(normalView, positionViewDirection).max(0)).pow(3);
  const facing = dot(normalWorld, vec3(MOON_DIR.x, MOON_DIR.y, MOON_DIR.z)).add(0.35).max(0);
  return vec3(0.42, 0.62, 1).mul(edge).mul(facing).mul(strength);
};

/** Where the camera is and what it looks at, so that nothing hides the hero. */
export const sight = { eye: uniform(new THREE.Vector3()), target: uniform(new THREE.Vector3(0, -99, 0)) };
/** Trees and stones between the camera and the hero thin out into dots. */
const notInTheWay: any = (Fn as any)(() => {
  const line = sight.target.sub(sight.eye);
  const t = positionWorld.sub(sight.eye).dot(line).div(line.dot(line)).clamp(0, 0.8);
  const off = positionWorld.sub(sight.eye.add(line.mul(t))).length();
  return smoothstep(0.7, 1.7, off).greaterThan((interleavedGradientNoise(screenCoordinate.xy) as any).mul(0.96).add(0.02));
})();

const materials = new Map<string, THREE.Material>();
/** One material for each of KayKit's textures. */
export function atlasMaterial(name: string, map: THREE.Texture): THREE.Material {
  let material = materials.get(name);
  if (!material) {
    const m = new THREE.MeshLambertNodeMaterial();
    const paint: any = texture(map).rgb;
    // KayKit's forest is a sunny one. Ours is deep green, with dark bark instead of orange.
    const grey: any = vec3(paint.dot(vec3(0.3, 0.6, 0.1)));
    const leaves: any = (mix(paint, grey, 0.12) as any).mul(vec3(0.5, 0.95, 0.72));
    const bark: any = (mix(paint, grey, 0.62) as any).mul(vec3(0.62, 0.56, 0.52));
    const rock: any = (mix(paint, grey, 0.35) as any).mul(vec3(0.6, 0.66, 0.78));
    const wood: any = mix(bark, leaves, smoothstep(-0.02, 0.04, paint.g.sub(paint.r)));
    m.colorNode = name === 'forest' ? mix(wood, rock, smoothstep(0, 0.03, paint.b.sub(paint.g))) : paint;
    m.maskNode = notInTheWay;
    m.maskShadowNode = bool(true);
    m.emissiveNode = moonRim();
    materials.set(name, (material = m));
  }
  return material;
}

export interface Model {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** A model as one piece. `only` picks some of the parts. */
export async function loadModel(path: string, only?: (name: string) => boolean): Promise<Model> {
  const gltf = await loadGltf(path);
  gltf.scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  let map: THREE.Texture | null = null;
  gltf.scene.traverse((o: any) => {
    if (!o.isMesh || (only && !only(o.name))) return;
    const g = new THREE.BufferGeometry();
    const source = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    for (const key of ['position', 'normal', 'uv']) g.setAttribute(key, source.attributes[key].clone());
    g.applyMatrix4(o.matrixWorld);
    parts.push(g);
    map = o.material.map;
  });
  return { geometry: mergeGeometries(parts)!, material: atlasMaterial(path.split('/')[0], map!) };
}
