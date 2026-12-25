import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Hero } from './hero';
import type { Skeleton } from './horde';
import { FLAME, heightAt } from './layout';
import { BOLT } from './tuning';
import { damp, rand } from './util';

/** What the mages throw at somebody who climbs out of reach. Slow enough to jump over or roll away from. */
export function createBolts(scene: THREE.Scene, hero: Hero, fx: Fx, audio: Audio, onFlame: () => void) {
  const MAX = 24;
  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  material.colorNode = vec3(0.9, 6, 2.2);
  const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.24, 1), material, MAX);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const aim = new THREE.Vector3();
  const list: { pos: THREE.Vector3; vel: THREE.Vector3; age: number; isForFlame: boolean }[] = [];
  const flame = new THREE.Vector3(FLAME.x, heightAt(FLAME.x, FLAME.z) + 1.2, FLAME.z);

  const burst = (p: THREE.Vector3) => {
    for (let i = 0; i < 10; i++) fx.puff({ x: p.x, y: p.y, z: p.z, vx: rand(-4, 4), vy: rand(-1, 5), vz: rand(-4, 4), size: rand(0.12, 0.3), grow: 0.6, life: rand(0.2, 0.5), r: 0.7, g: 4.5, b: 1.6, alpha: 1, heat: 0.9 });
    audio.play('crack', p.x, p.z, 0.5, 1.7);
  };
  return {
    list,
    clear: () => void (list.length = 0),
    cast(s: Skeleton) {
      if (list.length >= MAX) return;
      const pos = new THREE.Vector3(s.x + Math.sin(s.yaw) * 0.8, s.y + 1.8, s.z + Math.cos(s.yaw) * 0.8);
      const isForFlame = !s.hunter && !hero.perched;
      const vel = (isForFlame ? aim.copy(flame) : aim.set(hero.pos.x, hero.pos.y + 1, hero.pos.z)).sub(pos).setLength(BOLT.speed).clone();
      list.push({ pos, vel, age: 0, isForFlame });
      audio.zap(s.x, s.z);
    },
    update(dt: number) {
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        b.age += dt;
        // Bends after its target at first, then flies straight on
        if (b.age < BOLT.follow && !b.isForFlame) b.vel.lerp(aim.set(hero.pos.x, hero.pos.y + 1, hero.pos.z).sub(b.pos).setLength(BOLT.speed), damp(2.2, dt));
        b.pos.addScaledVector(b.vel, dt);
        if (Math.random() < dt * 40) fx.puff({ x: b.pos.x, y: b.pos.y, z: b.pos.z, size: 0.3, grow: -0.3, life: 0.4, r: 0.4, g: 2.6, b: 1, alpha: 0.7, heat: 0.8 });
        const isHit = Math.hypot(b.pos.x - hero.pos.x, b.pos.z - hero.pos.z) < 0.75 && Math.abs(b.pos.y - hero.pos.y - 1) < 1.2;
        if (isHit) hero.hurt(BOLT.damage, b.pos.x - b.vel.x, b.pos.z - b.vel.z);
        const isLit = b.isForFlame && b.pos.distanceTo(flame) < 0.7;
        if (isLit) onFlame();
        if (isHit || isLit || b.age > 4 || b.pos.y < heightAt(b.pos.x, b.pos.z)) {
          burst(b.pos);
          list.splice(i, 1);
        }
      }
      for (let i = 0; i < MAX; i++) mesh.setMatrixAt(i, list[i] ? m.makeTranslation(list[i].pos) : m.makeScale(0, 0, 0));
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
