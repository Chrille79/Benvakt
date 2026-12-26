import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Skeleton } from './horde';
import { BOLT } from './tuning';
import { rand } from './util';
import type { Weapon, Weapons } from './weapons';

/** What the mages throw at the weapons. One sees them come from far away. */
export function createBolts(scene: THREE.Scene, weapons: Weapons, fx: Fx, audio: Audio, onHit: (w: Weapon) => void) {
  const MAX = 24;
  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  material.colorNode = vec3(0.9, 6, 2.2);
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.34, 1), material, MAX);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const list: { from: THREE.Vector3; to: THREE.Vector3; pos: THREE.Vector3; at: number; long: number; w: Weapon }[] = [];
  return {
    list,
    clear: () => void (list.length = 0),
    cast(s: Skeleton, w: Weapon) {
      if (list.length >= MAX) return;
      const from = new THREE.Vector3(s.x, s.y + 2.2, s.z);
      const to = new THREE.Vector3(w.x, w.y + 1.4, w.z);
      list.push({ from, to, pos: from.clone(), at: 0, long: from.distanceTo(to) / BOLT.speed, w });
      audio.zap(s.x, s.z);
    },
    update(dt: number) {
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        b.at += dt / b.long;
        b.pos.lerpVectors(b.from, b.to, Math.min(1, b.at));
        b.pos.y += Math.sin(Math.min(1, b.at) * Math.PI) * 7;
        const p = b.pos;
        if (Math.random() < dt * 40) fx.puff({ x: p.x, y: p.y, z: p.z, size: 0.45, grow: -0.3, life: 0.6, r: 0.4, g: 2.6, b: 1, alpha: 0.7, heat: 0.8 });
        if (b.at < 1) continue;
        for (let k = 0; k < 14; k++) fx.puff({ x: p.x, y: p.y, z: p.z, vx: rand(-5, 5), vy: rand(-1, 6), vz: rand(-5, 5), size: rand(0.15, 0.4), grow: 0.6, life: rand(0.2, 0.6), r: 0.7, g: 4.5, b: 1.6, alpha: 1, heat: 0.9 });
        audio.play('crack', p.x, p.z, 0.7, 0.9);
        weapons.hurt(b.w, BOLT.damage);
        onHit(b.w);
        list.splice(i, 1);
      }
      for (let i = 0; i < MAX; i++) mesh.setMatrixAt(i, list[i] ? m.makeTranslation(list[i].pos) : m.makeScale(0, 0, 0));
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
