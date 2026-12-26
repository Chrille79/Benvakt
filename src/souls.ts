import * as THREE from 'three/webgpu';
import type { Fx } from './fx';
import { CHURCH, heightAt } from './layout';
import { clamp, rand } from './util';
import type { Weapon } from './weapons';

const MAX = 180;
/** Souls rise out of those who fall and fly to the tower of the church. Those that live in a weapon circle around it. */
export function createSouls(scene: THREE.Scene, fx: Fx, onHome: (worth: number) => void) {
  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 1), material, MAX + 32);
  mesh.frustumCulled = false;
  mesh.count = 0;
  scene.add(mesh);
  const home = new THREE.Vector3(CHURCH.x, heightAt(CHURCH.x, CHURCH.z) + 13, CHURCH.z - 4);
  const flying: { x: number; y: number; z: number; side: number; age: number; long: number; worth: number }[] = [];
  const m = new THREE.Matrix4();
  // The first one also makes room for the colours of all the others
  const blue = new THREE.Color(0.7, 2.2, 5);
  const gold = new THREE.Color(5, 3, 0.6);
  mesh.setColorAt(0, blue);
  let clock = 0;
  return {
    rise(x: number, y: number, z: number, worth: number) {
      // Never lost, even if there are too many to show
      if (flying.length >= MAX) return onHome(worth);
      flying.push({ x, y: y + 1.2, z, side: rand(-9, 9), age: 0, long: rand(1.9, 2.7) + Math.hypot(x - home.x, z - home.z) * 0.008, worth });
    },
    clear: () => void (flying.length = 0),
    update(dt: number, weapons: Weapon[]) {
      clock += dt;
      let n = 0;
      for (let i = flying.length - 1; i >= 0; i--) {
        const s = flying[i];
        s.age += dt;
        const t = clamp(s.age / s.long, 0, 1);
        if (t >= 1) {
          flying.splice(i, 1);
          onHome(s.worth);
          continue;
        }
        // First up, and then faster and faster towards the tower
        const k = t * t * (1.6 - 0.6 * t);
        const x = s.x + (home.x - s.x) * k + Math.sin(k * Math.PI) * s.side;
        const y = s.y + (home.y - s.y) * k + Math.sin(Math.min(1, t * 1.25) * Math.PI) * 5;
        const z = s.z + (home.z - s.z) * k;
        const size = (s.worth > 1 ? 1.5 : 1.05) * Math.min(1, t * 9);
        mesh.setColorAt(n, blue);
        mesh.setMatrixAt(n++, m.makeScale(size, size * (1 + k * 0.5), size).setPosition(x, y, z));
        if (Math.random() < dt * 14) fx.puff({ x, y, z, size: 0.22, grow: -0.2, life: 0.5, r: 0.3, g: 1.1, b: 2.6, alpha: 0.5, heat: 0.5 });
      }
      for (const w of weapons) {
        if (!w.built || w.hp <= 0) continue;
        // Golden and quick for a faster one, blue and calm for a tougher one
        for (let k = 1; k < w.level; k++) {
          const isFast = w.ways[k - 1] === 'fast';
          const a = clock * (isFast ? 3.4 : 1.3) + k * Math.PI + w.x;
          mesh.setColorAt(n, isFast ? gold : blue);
          mesh.setMatrixAt(n++, m.makeScale(0.8, 0.8, 0.8).setPosition(w.x + Math.sin(a) * 1.9, w.y + 2.1 + Math.sin(clock * 2.3 + k) * 0.35, w.z + Math.cos(a) * 1.9));
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    },
  };
}
