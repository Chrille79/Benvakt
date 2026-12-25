import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { atlasMaterial, loadGltf, moonRim } from './assets';

// Our own guns, as round and clumsy as KayKit's things.

const STEEL = 0x5b6b80;
const DARK = 0x323a48;
const GREEN = 0x456a62;
const BRASS = 0xd9a441;
const WOOD = 0x9a6a42;

let paint: THREE.MeshStandardNodeMaterial | null = null;
const material = () => {
  if (!paint) {
    paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1, flatShading: true });
    paint.emissiveNode = moonRim(0.9);
  }
  return paint;
};
const tinted = (geometry: THREE.BufferGeometry, hex: number) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(hex);
  const colors = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
};
/** A box with cut corners. */
const block = (w: number, h: number, d: number, hex: number, bevel = 0.06) => {
  const shape = new THREE.Shape();
  const x = w / 2 - bevel;
  const y = h / 2 - bevel;
  shape.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, d - bevel * 2), bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  return tinted(g.translate(0, 0, -(d - bevel * 2) / 2), hex);
};
/** Something turned around the z axis, from a list of [radius, z]. */
const turned = (profile: [number, number][], hex: number, sides = 14) =>
  tinted(new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), sides).rotateX(Math.PI / 2), hex);
const wheel = (radius: number, width: number, x: number) => {
  const parts = [
    tinted(new THREE.LatheGeometry([[radius * 0.76, -width / 2], [radius, -width / 2], [radius, width / 2], [radius * 0.76, width / 2], [radius * 0.76, -width / 2]].map(([r, y]) => new THREE.Vector2(r, y)), 16), DARK),
    tinted(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, width * 1.5, 10), BRASS),
  ];
  for (let i = 0; i < 4; i++) parts.push(block(radius * 0.2, width * 0.5, radius * 1.6, WOOD, 0.03).rotateY((i * Math.PI) / 4));
  return parts.map((p) => p.rotateZ(Math.PI / 2).translate(x, 0, 0));
};
const mesh = (parts: THREE.BufferGeometry[]) => {
  const m = new THREE.Mesh(mergeGeometries(parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const key of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(key)) g.deleteAttribute(key);
    return g;
  }))!, material());
  m.castShadow = m.receiveShadow = true;
  return m;
};

export interface WeaponModel {
  group: THREE.Group;
  /** Tips up and down, or is the arm of the catapult. */
  barrel: THREE.Object3D;
  /** Slides back when it fires, or spins. */
  moving: THREE.Object3D;
  muzzle: THREE.Object3D;
  stone?: THREE.Object3D;
  seat: number; // How far behind the middle one stands
}

export function createHowitzer(): WeaponModel {
  const group = new THREE.Group();
  const carriage = [
    ...wheel(0.92, 0.3, 1.05).map((g) => g.translate(0, 0.92, 0)),
    ...wheel(0.92, 0.3, -1.05).map((g) => g.translate(0, 0.92, 0)),
    block(2.0, 0.34, 0.5, DARK).translate(0, 0.92, 0),
    block(0.3, 0.32, 3.1, GREEN).rotateY(0.2).rotateX(0.2).translate(-0.62, 0.52, -1.75),
    block(0.3, 0.32, 3.1, GREEN).rotateY(-0.2).rotateX(0.2).translate(0.62, 0.52, -1.75),
    block(0.55, 0.5, 0.2, DARK).translate(-0.95, 0.18, -3.15),
    block(0.55, 0.5, 0.2, DARK).translate(0.95, 0.18, -3.15),
    block(0.2, 0.95, 0.72, GREEN).translate(-0.52, 1.45, 0),
    block(0.2, 0.95, 0.72, GREEN).translate(0.52, 1.45, 0),
    // The shield, with an opening for the barrel
    block(0.86, 1.5, 0.12, GREEN).rotateX(-0.16).translate(-1.0, 1.72, 0.52),
    block(0.86, 1.5, 0.12, GREEN).rotateX(-0.16).translate(1.0, 1.72, 0.52),
    block(1.2, 0.42, 0.12, GREEN).rotateX(-0.16).translate(0, 1.12, 0.62),
  ];
  for (const x of [-1.3, -0.72, 0.72, 1.3]) for (const y of [1.2, 2.24]) carriage.push(tinted(new THREE.SphereGeometry(0.06, 6, 5), BRASS).translate(x, y, 0.66 - (y - 1.72) * 0.16));
  group.add(mesh(carriage));
  const barrel = new THREE.Group();
  barrel.position.set(0, 1.62, 0);
  barrel.add(mesh([block(0.62, 0.3, 1.7, DARK).translate(0, -0.34, 0.3), tinted(new THREE.CylinderGeometry(0.17, 0.17, 1.2, 10).rotateZ(Math.PI / 2), BRASS)]));
  const moving = new THREE.Group();
  moving.add(mesh([
    turned([[0, -0.9], [0.4, -0.9], [0.44, -0.8], [0.44, -0.25], [0.36, -0.1], [0.33, 1.2], [0.29, 1.3], [0.27, 2.2], [0.4, 2.26], [0.43, 2.36], [0.43, 2.68], [0.38, 2.76], [0.24, 2.76], [0.22, 2.2]], STEEL),
    turned([[0.37, 0.35], [0.41, 0.4], [0.41, 0.54], [0.36, 0.6]], BRASS),
    turned([[0.33, 1.15], [0.37, 1.2], [0.37, 1.32], [0.3, 1.36]], BRASS),
    tinted(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 12).rotateX(Math.PI / 2), 0x0a0a0c).translate(0, 0, 2.7),
    block(0.5, 0.5, 0.24, DARK).translate(0, 0, -0.95),
    tinted(new THREE.SphereGeometry(0.13, 8, 6), BRASS).translate(0.34, 0, -1.02),
  ]));
  const muzzle = new THREE.Object3D();
  muzzle.position.z = 2.9;
  moving.add(muzzle);
  barrel.add(moving);
  group.add(barrel);
  return { group, barrel, moving, muzzle, seat: 2.0 };
}

export function createGatling(): WeaponModel {
  const group = new THREE.Group();
  group.add(mesh([
    ...wheel(0.62, 0.22, 0.72).map((g) => g.translate(0, 0.62, 0)),
    ...wheel(0.62, 0.22, -0.72).map((g) => g.translate(0, 0.62, 0)),
    block(1.4, 0.24, 0.34, DARK).translate(0, 0.62, 0),
    block(0.26, 0.26, 2.0, GREEN).rotateX(0.2).translate(0, 0.42, -1.0),
    block(0.4, 0.6, 0.4, GREEN).translate(0, 0.95, 0),
  ]));
  const barrel = new THREE.Group();
  barrel.position.set(0, 1.42, 0);
  barrel.add(mesh([
    block(0.62, 0.6, 0.95, GREEN).translate(0, 0, -0.32),
    tinted(new THREE.CylinderGeometry(0.42, 0.42, 0.34, 12).rotateZ(Math.PI / 2), BRASS).translate(0, 0.56, -0.25),
    tinted(new THREE.CylinderGeometry(0.12, 0.12, 0.46, 8).rotateZ(Math.PI / 2), DARK).translate(0, 0.56, -0.25),
    block(0.08, 0.42, 0.1, BRASS, 0.02).translate(0.42, -0.1, -0.5),
    block(0.62, 0.8, 0.1, GREEN).translate(-0.62, 0.05, 0.28),
    block(0.62, 0.8, 0.1, GREEN).translate(0.62, 0.05, 0.28),
    turned([[0.35, 0.42], [0.4, 0.46], [0.4, 0.6], [0.34, 0.64]], BRASS),
  ]));
  const moving = new THREE.Group();
  const tubes = [turned([[0, 1.36], [0.31, 1.36], [0.31, 1.48], [0, 1.48]], DARK), turned([[0, 0.2], [0.1, 0.2], [0.1, 1.6], [0, 1.6]], DARK, 8)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tubes.push(turned([[0, 0.2], [0.085, 0.2], [0.085, 1.68], [0.045, 1.68], [0.045, 1.4]], STEEL, 8).translate(Math.cos(a) * 0.21, Math.sin(a) * 0.21, 0));
  }
  moving.add(mesh(tubes));
  barrel.add(moving);
  const muzzle = new THREE.Object3D();
  muzzle.position.z = 1.85;
  barrel.add(muzzle);
  group.add(barrel);
  return { group, barrel, moving, muzzle, seat: 1.35 };
}

/** KayKit's catapult stands on a tower. Here it gets wheels, the same way as in Crownfall. */
export async function createCatapult(): Promise<WeaponModel> {
  const source = (await loadGltf('medieval/building_tower_catapult_blue.gltf')).scene as THREE.Group;
  const turret = source.getObjectByName('catapult_turret_blue') as THREE.Mesh;
  const arm = source.getObjectByName('catapult_arm_blue') as THREE.Mesh;
  // Its own copy, that never thins out in front of the camera
  const atlas = atlasMaterial('medieval', (turret.material as THREE.MeshStandardMaterial).map!).clone() as THREE.NodeMaterial;
  atlas.maskNode = atlas.maskShadowNode = null;
  const frame = turret.geometry.toNonIndexed();
  const pos = frame.attributes.position;
  const kept: number[] = [];
  for (let i = 0; i < pos.count; i += 3) {
    const corners = [i, i + 1, i + 2];
    if (corners.every((k) => pos.getY(k) < 0.0701) || corners.every((k) => pos.getX(k) < -0.2065) || corners.every((k) => pos.getX(k) > 0.2095)) continue;
    kept.push(...corners);
  }
  frame.setIndex(kept);
  const group = new THREE.Group();
  const inner = new THREE.Group();
  inner.scale.setScalar(4.3);
  inner.position.y = 0.16;
  const part = (geometry: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geometry, atlas);
    m.castShadow = m.receiveShadow = true;
    return m;
  };
  inner.add(part(frame.toNonIndexed()));
  group.add(inner);
  for (const z of [0.92, -0.92]) group.add(mesh([...wheel(0.64, 0.28, 1.14), ...wheel(0.64, 0.28, -1.14)].map((g) => g.translate(0, 0.64, z))));
  const barrel = new THREE.Group();
  barrel.position.set(0, 0.4, -0.07);
  barrel.add(part(arm.geometry));
  const stone = (await loadGltf('medieval/projectile_catapult.gltf')).scene.clone();
  stone.traverse((o: any) => o.isMesh && ((o.material = atlas), (o.castShadow = true)));
  stone.position.set(0, 0.03, -0.53);
  barrel.add(stone);
  inner.add(barrel);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 3.4, 0.4);
  group.add(muzzle);
  return { group, barrel, moving: barrel, muzzle, stone, seat: 3.6 };
}
