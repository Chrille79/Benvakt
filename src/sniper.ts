import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { loadGltf, moonRim } from './assets';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Horde, Skeleton } from './horde';
import { heightAt, HILL } from './layout';
import type { Night } from './night';
import { SNIPER } from './tuning';
import { angleDiff, clamp, damp, rand } from './util';

/** Lies on the hill with a big crossbow. One bolt at a time, but it reaches all the way to the graves. */
export async function createSniper(scene: THREE.Scene, horde: Horde, fx: Fx, audio: Audio, night: Night, onShot: (killed: number, far: number, isCrewed: boolean) => void) {
  const model = (await loadGltf('hero/Rogue_Hooded.glb')).scene as THREE.Group;
  const cloth = new THREE.MeshLambertNodeMaterial();
  model.traverse((o: any) => {
    if (!o.isMesh) return;
    cloth.colorNode = texture(o.material.map);
    o.material = cloth;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  cloth.emissiveNode = moonRim(0.9);
  const group = new THREE.Group();
  group.add(model);
  scene.add(group);
  const x = HILL.x;
  const z = HILL.z;
  const y = heightAt(x, z);
  group.position.set(x, y, z);

  // A bow lying down on a stock, with a scope on top
  const crossbow = new THREE.Group();
  const bow = (await loadGltf('hero/bow_withString.gltf')).scene.children[0].clone() as THREE.Mesh;
  const wood = new THREE.MeshLambertNodeMaterial();
  wood.colorNode = texture((bow.material as THREE.MeshStandardMaterial).map!);
  wood.emissiveNode = moonRim(0.8);
  bow.material = wood;
  bow.position.z = 0.55;
  bow.scale.setScalar(0.75);
  // Its long side is z and it shoots along x. Turned so that it lies across and shoots along z
  bow.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(-1, 0, 0)));
  const part = (w: number, h: number, d: number, hex: number, py: number, pz: number) => {
    const m = new THREE.MeshLambertNodeMaterial({ color: hex });
    m.emissiveNode = moonRim(0.8);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(0, py, pz);
    mesh.castShadow = true;
    crossbow.add(mesh);
  };
  part(0.12, 0.13, 1.25, 0x7a5233, 0, 0.05);
  part(0.13, 0.26, 0.3, 0x5b3b24, -0.07, -0.55);
  part(0.1, 0.1, 0.42, 0x323a48, 0.17, -0.1);
  crossbow.add(bow);
  crossbow.position.set(-0.22, 1.12, 0.45);
  group.add(crossbow);
  const mixer = new THREE.AnimationMixer(model);
  const clips = (await loadGltf('rig/Rig_Medium_CombatRanged.glb')).animations as THREE.AnimationClip[];
  mixer.clipAction(clips.find((c) => c.name === 'Ranged_2H_Aiming')!).play();

  const eye = new THREE.Vector3(x, y + 1.75, z);
  const dir = new THREE.Vector3();
  const end = new THREE.Vector3();
  const from = new THREE.Vector3();
  let clock = 0;
  let think = 0;
  let target: Skeleton | null = null;

  /** One bolt along the line. It goes through those who stand in a row. */
  const shoot = () => {
    let reach = SNIPER.reach;
    for (let d = 3; d < reach; d += 0.7) if (eye.y + dir.y * d < heightAt(eye.x + dir.x * d, eye.z + dir.z * d)) reach = d;
    const hits: { s: Skeleton; at: number }[] = [];
    for (const s of horde.list) {
      const at = (s.x - eye.x) * dir.x + (s.y + 1.1 * s.scale - eye.y) * dir.y + (s.z - eye.z) * dir.z;
      if (at < 1 || at > reach + 1.5) continue;
      const flat = Math.hypot(s.x - eye.x - dir.x * at, s.z - eye.z - dir.z * at);
      if (flat < SNIPER.width * s.scale && Math.abs(eye.y + dir.y * at - s.y - 1.1 * s.scale) < 1.25 * s.scale) hits.push({ s, at });
    }
    hits.sort((a, b) => a.at - b.at);
    let killed = 0;
    let far = 0;
    for (const { s, at } of hits.slice(0, SNIPER.through)) {
      fx.puff({ x: s.x, y: s.y + 1.2, z: s.z, size: 0.6, grow: 2.4, life: 0.25, r: 3, g: 2.2, b: 1.4, alpha: 0.9, heat: 0.8 });
      if (horde.hit(s, SNIPER.damage, dir.x * 11, 4, dir.z * 11, 2.6)) killed++;
      far = Math.max(far, at);
    }
    const last = hits.length >= SNIPER.through ? hits[SNIPER.through - 1].at : reach;
    end.copy(eye).addScaledVector(dir, last);
    if (last === reach && reach < SNIPER.reach) fx.dirt(end.x, end.y, end.z, 6);
    from.copy(eye).addScaledVector(dir, 1.4);
    from.y -= 0.25;
    fx.tracer(from, end);
    night.flash(from.x, from.y, from.z, 20, 0xffc890, 20);
    audio.play('crossbow', x, z, 1.5, 1, 0);
    // The hit comes a moment later. Whoever aims hears it however far away it is
    if (far > 0) {
      const at = sniper.manned ? { x, z } : hits[0].s;
      audio.play('bolt', at.x, at.z, 0.7, 1, 0, 0.07 + far / 450);
    }
    sniper.wait = sniper.manned ? SNIPER.reload : SNIPER.alone.reload;
    sniper.kick = 1;
    onShot(killed, far, sniper.manned);
  };

  const sniper = {
    x, y, z, eye, dir, group,
    yaw: 2.6, pitch: -0.15, wait: 0, kick: 0,
    breath: 1, // 1 is all of it
    isSteady: false,
    manned: false,
    reset() {
      Object.assign(sniper, { yaw: 2.6, pitch: -0.15, wait: 0, kick: 0, breath: 1, manned: false });
      target = null;
    },
    board() {
      sniper.manned = true;
      sniper.wait = Math.min(sniper.wait, 0.3);
      audio.play('latch', x, z, 0.7, 1.3);
    },
    /** Where the scope points right now, sway and all. */
    look(out: THREE.Vector3) {
      const calm = sniper.isSteady ? 0.1 : 1;
      const yaw = sniper.yaw + (Math.sin(clock * 0.9) + Math.sin(clock * 2.3) * 0.4) * SNIPER.sway * calm;
      const pitch = sniper.pitch + (Math.sin(clock * 1.3 + 1) + Math.sin(clock * 2.9) * 0.3) * SNIPER.sway * calm + sniper.kick * 0.03;
      return out.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    },
    control(dt: number, turn: number, tilt: number, trigger: boolean, holds: boolean) {
      sniper.yaw += turn;
      sniper.pitch = clamp(sniper.pitch + tilt, -1.1, 0.35);
      sniper.isSteady = holds && sniper.breath > 0;
      sniper.breath = clamp(sniper.breath + (sniper.isSteady ? -dt / SNIPER.breath : holds ? 0 : dt / 4), 0, 1);
      sniper.look(dir);
      if (trigger && sniper.wait <= 0) shoot();
    },
    update(dt: number) {
      clock += dt;
      mixer.update(dt);
      const before = sniper.wait;
      sniper.wait -= dt;
      if (sniper.manned && before > 0.35 && sniper.wait <= 0.35) audio.play('click', x, z, 0.6, 1);
      sniper.kick *= Math.exp(-7 * dt);
      if (!sniper.manned) {
        // By itself it takes the nearest one, whoever that is
        think -= dt;
        if (think <= 0 || !target || target.dead) {
          think = 0.6;
          target = null;
          let best = SNIPER.alone.reach;
          for (const s of horde.list) {
            const d = Math.hypot(s.x - x, s.z - z);
            if (d < best && s.state !== 'spawn') (best = d), (target = s);
          }
        }
        if (target) {
          const s = target;
          const d = Math.hypot(s.x - x, s.z - z);
          sniper.yaw += angleDiff(Math.atan2(s.x - x, s.z - z), sniper.yaw) * damp(4, dt);
          sniper.pitch += (Math.atan2(s.y + 1.1 * s.scale - eye.y, d) - sniper.pitch) * damp(4, dt);
          if (sniper.wait <= 0) {
            const miss = Math.random() < SNIPER.alone.hits ? 0 : rand(1.2, 2.5) * (Math.random() < 0.5 ? -1 : 1);
            dir.set(s.x + miss - eye.x, s.y + 1.1 * s.scale - eye.y, s.z - eye.z).normalize();
            shoot();
          }
        }
      }
      group.visible = !sniper.manned;
      group.rotation.y = sniper.yaw;
      crossbow.rotation.x = -sniper.pitch - sniper.kick * 0.25;
    },
  };
  return sniper;
}
export type Sniper = Awaited<ReturnType<typeof createSniper>>;
