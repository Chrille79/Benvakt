import * as THREE from 'three/webgpu';
import { loadModel, moonRim } from './assets';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Horde, Skeleton } from './horde';
import { FLAME, heightAt } from './layout';
import type { Nav } from './nav';
import { BOW } from './tuning';
import { lerp, rand } from './util';

interface Arrow {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  damage: number;
  age: number;
  stuck: boolean;
}

/** The bow: one at a time, far away. Few arrows, so that it is for those that matter. */
export async function createBow(scene: THREE.Scene, nav: Nav, horde: Horde, fx: Fx, audio: Audio, onHit: (s: Skeleton, isKilled: boolean) => void) {
  const MAX = 40;
  const { geometry, material } = await loadModel('skeletons/Skeleton_Arrow.gltf');
  // Along z, with the point forward
  const shape = geometry.clone().rotateX(Math.PI / 2).scale(1.5, 1.5, 1.5);
  const mesh = new THREE.InstancedMesh(shape, material, MAX);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  scene.add(mesh);

  // The bow itself, in the plane of y and z, with the arrow along z
  const group = new THREE.Group();
  const wood = new THREE.MeshLambertNodeMaterial({ color: 0x9a5a30 });
  wood.emissiveNode = moonRim(0.8);
  const tip = { y: 0.72, z: -0.24 };
  const curve = new THREE.CatmullRomCurve3([[-0.82, -0.12], [-tip.y, tip.z], [-0.36, 0.0], [0, 0.07], [0.36, 0.0], [tip.y, tip.z], [0.82, -0.12]].map(([y, z]) => new THREE.Vector3(0, y, z)));
  const limbs = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.04, 6), wood);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.26, 8), new THREE.MeshLambertNodeMaterial({ color: 0x3a4a6a }));
  grip.position.z = 0.07;
  limbs.castShadow = true;
  const cord = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, tip.y, tip.z), new THREE.Vector3(0, 0, tip.z), new THREE.Vector3(0, -tip.y, tip.z)]);
  const string = new THREE.Line(cord, new THREE.LineBasicNodeMaterial({ color: 0xe8e2d0 }));
  string.frustumCulled = false;
  const nocked = new THREE.Mesh(shape, material);
  group.add(limbs, grip, string, nocked);
  group.visible = false;
  scene.add(group);

  const list: Arrow[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const forward = new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3();
  let wait = 0;

  const bow = {
    group, list,
    arrows: BOW.arrows,
    draw: 0, // 0 to 1
    isDrawing: false,
    timer: 0,
    reset() {
      list.length = 0;
      bow.arrows = BOW.arrows;
      bow.draw = wait = bow.timer = 0;
      bow.isDrawing = false;
    },
    /** Holds back while the trigger is down. True the moment it lets go. A quick click still gives a weak shot. */
    pull(dt: number, trigger: boolean): boolean {
      wait -= dt;
      if (!bow.isDrawing) {
        if (!trigger || wait > 0 || bow.arrows < 1) return false;
        bow.isDrawing = true;
        bow.draw = 0;
        audio.play('creak', group.position.x, group.position.z, 0.25, 1.9);
      }
      bow.draw = Math.min(1, bow.draw + dt / BOW.time);
      if (trigger || bow.draw < 0.35) return false;
      bow.isDrawing = false;
      wait = BOW.wait;
      return true;
    },
    cancel() {
      bow.isDrawing = false;
      bow.draw = 0;
    },
    shoot(from: THREE.Vector3, to: THREE.Vector3) {
      const speed = lerp(BOW.speed * 0.6, BOW.speed, bow.draw);
      const vel = v.copy(to).sub(from);
      const flight = vel.length() / speed;
      vel.setLength(speed);
      vel.y += (BOW.gravity * flight) / 2; // It drops a bit on the way
      if (list.length >= MAX) list.shift();
      list.push({ pos: from.clone(), vel: vel.clone(), damage: bow.draw > 0.95 ? BOW.damage : BOW.quick, age: 0, stuck: false });
      bow.arrows--;
      bow.draw = 0;
      audio.play('swing', from.x, from.z, 0.7, 1.7);
      audio.play('wood', from.x, from.z, 0.25, 2.2);
    },
    /** What the middle of the picture points at. */
    target(eye: THREE.Vector3, dir: THREE.Vector3, skip: number, out: THREE.Vector3): boolean {
      let best = 48;
      let isFoe = false;
      for (let d = skip + 1; d < best; d += 0.5) {
        if (eye.y + dir.y * d > heightAt(eye.x + dir.x * d, eye.z + dir.z * d)) continue;
        best = d;
      }
      for (const s of horde.list) {
        const y = s.y + 1.1 * s.scale;
        const along = (s.x - eye.x) * dir.x + (y - eye.y) * dir.y + (s.z - eye.z) * dir.z;
        if (along < skip || along > best + 1) continue;
        const flat = Math.hypot(s.x - eye.x - dir.x * along, s.z - eye.z - dir.z * along);
        if (flat > 0.75 * s.scale || Math.abs(eye.y + dir.y * along - y) > 1.25 * s.scale) continue;
        best = along;
        isFoe = true;
      }
      out.copy(eye).addScaledVector(dir, best);
      return isFoe;
    },
    update(dt: number) {
      if (!bow.isDrawing) {
        bow.timer += dt;
        if (bow.timer > BOW.every) {
          bow.timer = 0;
          bow.arrows = Math.min(BOW.arrows, bow.arrows + 1);
        }
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const a = list[i];
        a.age += dt;
        if (a.age > (a.stuck ? 9 : 4)) {
          list.splice(i, 1);
          continue;
        }
        if (a.stuck) continue;
        const steps = Math.max(1, Math.ceil((a.vel.length() * dt) / 0.4));
        fly: for (let k = 0; k < steps; k++) {
          a.vel.y -= (BOW.gravity * dt) / steps;
          a.pos.addScaledVector(a.vel, dt / steps);
          for (const s of horde.list) {
            if (Math.hypot(s.x - a.pos.x, s.z - a.pos.z) > 0.6 * s.scale || a.pos.y < s.y - 0.1 || a.pos.y > s.y + 2.35 * s.scale) continue;
            const isKilled = horde.hit(s, a.damage, a.vel.x * 0.16, 3.5, a.vel.z * 0.16, 2.2);
            fx.puff({ x: a.pos.x, y: a.pos.y, z: a.pos.z, size: 0.35, grow: 1.6, life: 0.2, r: 2.4, g: 2, b: 1.4, alpha: 0.8, heat: 0.7 });
            onHit(s, isKilled);
            list.splice(i, 1);
            break fly;
          }
          const p = { x: a.pos.x, z: a.pos.z };
          if (Math.hypot(p.x - FLAME.x, p.z - FLAME.z) > 1.6 && a.age > 0.03) nav.collide(p, 0.03, a.pos.y + 0.3);
          const isGround = a.pos.y < heightAt(a.pos.x, a.pos.z) + 0.05;
          if (isGround || p.x !== a.pos.x || p.z !== a.pos.z) {
            a.stuck = true;
            a.age = 0;
            if (isGround) fx.dirt(a.pos.x, a.pos.y, a.pos.z, 2);
            audio.play(isGround ? 'wood' : 'stone', a.pos.x, a.pos.z, 0.3, rand(1.5, 1.9));
            break;
          }
        }
      }
      for (let i = 0; i < MAX; i++) {
        const a = list[i];
        if (!a) mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
        else mesh.setMatrixAt(i, m.compose(a.pos, q.setFromUnitVectors(forward, v.copy(a.vel).normalize()), one));
      }
      mesh.instanceMatrix.needsUpdate = true;
      const back = tip.z - bow.draw * 0.42;
      cord.attributes.position.setZ(1, back);
      cord.attributes.position.needsUpdate = true;
      nocked.visible = bow.isDrawing;
      nocked.position.z = back + 0.55;
    },
  };
  return bow;
}
export type Bow = Awaited<ReturnType<typeof createBow>>;
