import * as THREE from 'three/webgpu';
import type { Audio } from './audio';
import { edgeDistance, heightAt, inYard, pathDistance, TRAIL } from './layout';
import { damp, rand, seeded } from './util';

/** Something looks at whoever walks through the woods, and is gone when one comes closer. */
export function createEyes(scene: THREE.Scene, audio: Audio) {
  const random = seeded(31);
  const list: { x: number; y: number; z: number; open: number; blink: number; shy: number; isGone: boolean }[] = [];
  for (let i = 0; i < 1500 && list.length < 60; i++) {
    const [ax, az] = TRAIL[Math.floor(random(0, TRAIL.length - 1))];
    const x = ax + random(-24, 24);
    const z = az + random(-24, 24);
    const d = pathDistance(x, z);
    if (d < 9 || d > 24 || inYard(x, z, 2) || edgeDistance(x, z) < 5 || Math.hypot(x, z) > 78 || list.some((e) => Math.hypot(e.x - x, e.z - z) < 3)) continue;
    list.push({ x, y: heightAt(x, z) + random(0.9, 2.1), z, open: 0, blink: random(0, 5), shy: random(7.5, 11), isGone: false });
  }
  const material = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(5, 2.4, 0.5) });
  material.fog = false;
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), material, list.length * 2);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  return {
    list,
    reset: () => list.forEach((e) => (e.isGone = false)),
    update(dt: number, at: { x: number; z: number }) {
      list.forEach((e, i) => {
        const dx = at.x - e.x;
        const dz = at.z - e.z;
        const d = Math.hypot(dx, dz) || 1;
        e.blink -= dt;
        if (e.blink < -0.14) e.blink = rand(1.5, 6);
        if (!e.isGone && d < e.shy) {
          e.isGone = true;
          audio.play(Math.random() < 0.5 ? 'bone' : 'wood', e.x, e.z, 0.3, rand(0.7, 1.1));
        }
        const want = e.isGone || d > 34 || e.blink < 0 ? 0 : 1;
        e.open += (want - e.open) * damp(want ? 3 : 22, dt);
        for (const s of [0, 1]) {
          const side = s ? 0.17 : -0.17;
          mesh.setMatrixAt(i * 2 + s, m.makeScale(1, Math.max(e.open, 0.001), 1).setPosition(e.x + (dz / d) * side, e.y, e.z - (dx / d) * side));
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
