import * as THREE from 'three/webgpu';
import { texture } from 'three/tsl';
import { loadGltf, moonRim } from './assets';
import type { Audio } from './audio';
import type { Bow } from './bow';
import type { Fx } from './fx';
import type { Horde } from './horde';
import { FOG_LAYER } from './night';
import { heightAt, START, WORLD_RADIUS } from './layout';
import type { Nav } from './nav';
import { BOW, HERO } from './tuning';
import { angleDiff, clamp, damp, rand } from './util';

const CLIPS = {
  idle: ['General', 'Idle_A'], run: ['MovementBasic', 'Running_A'], dodge: ['MovementAdvanced', 'Dodge_Forward'], swing: ['CombatMelee', 'Melee_1H_Attack_Slice_Diagonal'],
  hit: ['General', 'Hit_A'], death: ['General', 'Death_A'], air: ['MovementBasic', 'Jump_Idle'], work: ['General', 'Interact'], man: ['MovementAdvanced', 'Crouching'],
} as const;
type Clip = keyof typeof CLIPS;

export interface Intent {
  x: number; // Right
  z: number; // Forward
  dodge: boolean;
  swing: boolean;
  jump: boolean;
  hold: boolean; // The jump key is still down
  aim: THREE.Vector3; // Where the bow points
}

export async function createHero(scene: THREE.Scene, nav: Nav, horde: Horde, fx: Fx, audio: Audio, bow: Bow, onStrike: (count: number, killed: number) => void) {
  const model = (await loadGltf('hero/Rogue_Hooded.glb')).scene as THREE.Group;
  const material = new THREE.MeshLambertNodeMaterial();
  model.traverse((o: any) => {
    if (!o.isMesh) return;
    material.colorNode = texture(o.material.map);
    o.material = material;
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false;
  });
  material.emissiveNode = moonRim(0.8);
  const group = new THREE.Group();
  group.add(model);
  scene.add(group);

  const sword = (await loadGltf('hero/sword_1handed.gltf')).scene.clone();
  sword.traverse((o: any) => (o.castShadow = true));
  model.getObjectByName('handslotr')!.add(sword);
  const lantern = (await loadGltf('graveyard/lantern_hanging.gltf')).scene.clone();
  lantern.scale.setScalar(0.5);
  model.getObjectByName('handslotl')!.add(lantern);
  const flame = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(9, 4.6, 1.5) });
  flame.fog = false;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), flame);
  bulb.position.y = -0.85;
  lantern.add(bulb);
  const light = new THREE.PointLight(0xffc890, 17, 19, 1.5);
  light.layers.enable(FOG_LAYER);
  scene.add(light);

  /** KayKit holds the bow in the left hand. Mirrored it is on the side where the camera sees it. Legs and hips are left to run. */
  const ranged = (await loadGltf('rig/Rig_Medium_CombatRanged.glb')).animations as THREE.AnimationClip[];
  const bowPose = (name: string) => {
    const clip = ranged.find((a) => a.name === name)!;
    const parts = clip.tracks.flatMap((track) => {
      const [bone, what] = track.name.split('.');
      if (what !== 'quaternion' || !/^(spine|chest|head|(upperarm|lowerarm|wrist|hand)[lr])$/.test(bone)) return [];
      const other = /(arm|wrist|hand)[lr]$/.test(bone) ? bone.slice(0, -1) + (bone.endsWith('l') ? 'r' : 'l') : bone;
      return [{ bone: model.getObjectByName(other)!, at: (track as any).createInterpolant() }];
    });
    return (part: number, weight: number) => {
      for (const p of parts) {
        const [x, y, z, w] = p.at.evaluate(part * clip.duration);
        p.bone.quaternion.slerp(turned.set(x, -y, -z, w), weight);
      }
    };
  };
  const turned = new THREE.Quaternion();
  const parentTurn = new THREE.Quaternion();
  const drawPose = bowPose('Ranged_Bow_Draw');
  const releasePose = bowPose('Ranged_Bow_Release');
  const bone = (name: string) => model.getObjectByName(name)!;
  const [spine, shoulder, bowHand, pullHand] = [bone('spine'), bone('upperarmr'), bone('handslotr'), bone('handslotl')];
  const [pullShoulder, pullElbow] = [bone('upperarml'), bone('lowerarml')];
  const nock = new THREE.Vector3();
  const aimDir = new THREE.Vector3(0, 0, 1);
  const side = new THREE.Vector3();
  const armDir = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const upright = new THREE.Vector3(0, 1, 0);
  const basis = new THREE.Matrix4();
  let raise = 0; // How far up the bow is
  const holdBow = (dt: number, aim: THREE.Vector3) => {
    bow.group.visible = hero.hasBow && !hero.dead && !hero.seat;
    sword.visible = !hero.hasBow || !!hero.seat;
    lantern.visible = !bow.group.visible;
    const isUpNow = bow.group.visible && (bow.isDrawing || bow.after > 0);
    raise += ((isUpNow ? 1 : 0) - raise) * damp(isUpNow ? 16 : 7, dt);
    if (!bow.group.visible) return;
    if (raise > 0.01) {
      if (bow.isDrawing) drawPose(bow.draw, raise);
      else releasePose(clamp(1 - bow.after / BOW.after, 0, 1) * 0.35, raise);
      model.updateMatrixWorld(true);
      // The whole upper body turns, so that the arm with the bow points where one aims, and a bit out from behind the head
      shoulder.getWorldPosition(spot);
      aimDir.copy(aim).sub(spot).normalize();
      bowHand.getWorldPosition(armDir).sub(spot).normalize();
      spot.copy(aimDir).addScaledVector(side.crossVectors(upright, aimDir).normalize(), -0.5).normalize();
      const want = new THREE.Quaternion().setFromUnitVectors(armDir, spot).multiply(spine.getWorldQuaternion(turned));
      spine.quaternion.slerp(spine.parent!.getWorldQuaternion(parentTurn).invert().multiply(want), bow.isDrawing ? raise * Math.min(1, bow.draw * 2) : raise);
      model.updateMatrixWorld(true);
    }
    bowHand.getWorldPosition(bow.group.position);
    // Upright on the way to the shot, leaning when it is only carried
    armDir.set(Math.sin(hero.yaw), -0.35, Math.cos(hero.yaw)).lerp(aimDir, raise).normalize();
    side.crossVectors(upright, armDir).normalize();
    basis.makeBasis(side, spot.crossVectors(armDir, side), armDir);
    bow.group.quaternion.setFromRotationMatrix(basis).multiply(turned.setFromAxisAngle(spot.set(0, 0, 1), -(1 - raise) * 0.9 - raise * 0.4));
    bow.group.updateMatrixWorld(true);
    // The other hand keeps hold of the string
    if (bow.string(nock)) {
      for (let i = 0; i < 6; i++) {
        const joint = i % 2 ? pullShoulder : pullElbow;
        joint.getWorldPosition(spot);
        pullHand.getWorldPosition(armDir).sub(spot).normalize();
        const want = new THREE.Quaternion().setFromUnitVectors(armDir, side.copy(nock).sub(spot).normalize()).multiply(joint.getWorldQuaternion(turned));
        joint.quaternion.slerp(joint.parent!.getWorldQuaternion(parentTurn).invert().multiply(want), raise);
        joint.updateMatrixWorld(true);
      }
    }
  };

  const mixer = new THREE.AnimationMixer(model);
  const actions = {} as Record<Clip, THREE.AnimationAction>;
  await Promise.all((Object.keys(CLIPS) as Clip[]).map(async (c) => {
    const gltf = await loadGltf(`rig/Rig_Medium_${CLIPS[c][0]}.glb`);
    const action = mixer.clipAction(gltf.animations.find((a: THREE.AnimationClip) => a.name === CLIPS[c][1]));
    if (['dodge', 'swing', 'hit', 'death'].includes(c)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    actions[c] = action;
  }));
  let playing: Clip | null = null;
  const play = (clip: Clip, fade = 0.12, speed = 1, restart = false) => {
    if (playing === clip && !restart) return void (actions[clip].timeScale = speed);
    const next = actions[clip].reset();
    next.timeScale = speed;
    next.setEffectiveWeight(1).play();
    if (playing && playing !== clip) next.crossFadeFrom(actions[playing], fade, false);
    playing = clip;
  };

  const mayWalk = (x: number, z: number) => Math.hypot(x, z) < WORLD_RADIUS - 1;
  const pos = new THREE.Vector3();
  const vel = new THREE.Vector3();
  const lamp = new THREE.Vector3();
  let clock = 0;
  let stride = 0;
  let rise = 0;
  let isUp = false; // In the air
  let late = 0;
  let early = 0;
  const hero = {
    pos, vel, yaw: 0, hp: HERO.hp, dead: false,
    hasBow: false, // Or the sword
    dodge: 0, dodgeWait: 0, swing: 0, swung: false, calm: 0, stagger: 0,
    /** Set while standing at a weapon or winding one up. */
    /** Seconds it has stood where no sword reaches. */
    perched: 0,
    /** Straight up, with a push to the side if there is one. */
    launch(speed: number, x = 0, z = 0) {
      rise = speed;
      isUp = true;
      late = early = 0;
      vel.x += x;
      vel.z += z;
    },
    leap: 0, // From 1 to 0 on the way into a weapon
    seat: null as null | { x: number; z: number; yaw: number; work: boolean },
    maxHp: HERO.hp,
    power: HERO.swingDamage, // Of the sword
    reset(from: { x: number; z: number; yaw: number } = START) {
      pos.set(from.x, heightAt(from.x, from.z), from.z);
      vel.set(0, 0, 0);
      rise = 0;
      isUp = false;
      hero.perched = 0;
      Object.assign(hero, { hp: hero.maxHp, dead: false, dodge: 0, dodgeWait: 0, swing: 0, stagger: 0, leap: 0, seat: null, yaw: from.yaw });
      play('idle', 0);
    },
    hurt(damage: number, fromX: number, fromZ: number): boolean {
      if (hero.dead || hero.dodge > 0.06 || hero.calm < HERO.guard) return false;
      hero.hp = Math.max(0, hero.hp - damage);
      hero.calm = 0;
      const d = Math.hypot(pos.x - fromX, pos.z - fromZ) || 1;
      vel.x += ((pos.x - fromX) / d) * 7;
      vel.z += ((pos.z - fromZ) / d) * 7;
      fx.shake.trauma = Math.min(1, fx.shake.trauma + 0.42);
      audio.play('punch', pos.x, pos.z, 0.8);
      if (hero.hp <= 0) {
        hero.dead = true;
        play('death', 0.08);
      } else if (!hero.swing) hero.stagger = 0.16;
      return true;
    },
    update(dt: number, intent: Intent, camYaw: number) {
      clock += dt;
      hero.calm += dt;
      hero.dodgeWait -= dt;
      if (hero.calm > HERO.regenDelay && !hero.dead) hero.hp = Math.min(hero.maxHp, hero.hp + HERO.regen * dt);

      if (hero.seat) {
        const k = damp(hero.leap > 0 ? 11 : 14, dt);
        hero.leap = Math.max(0, hero.leap - dt * 3.4);
        if (!hero.seat.work && !hero.dead) hero.hp = Math.min(hero.maxHp, hero.hp + HERO.crewRegen * dt);
        pos.x += (hero.seat.x - pos.x) * k;
        pos.z += (hero.seat.z - pos.z) * k;
        hero.yaw += angleDiff(hero.seat.yaw, hero.yaw) * k;
        vel.set(0, 0, 0);
        if (!hero.dead) play(hero.seat.work ? 'work' : 'man', 0.15, hero.seat.work ? 1.6 : 0.25);
      } else {
        const fx_ = Math.sin(camYaw);
        const fz = Math.cos(camYaw);
        let wx = fx_ * intent.z - fz * intent.x;
        let wz = fz * intent.z + fx_ * intent.x;
        const w = Math.hypot(wx, wz);
        if (w > 1) {
          wx /= w;
          wz /= w;
        }
        early = intent.jump ? HERO.early : early - dt;
        late = isUp ? late - dt : HERO.late;
        if (hero.dead) wx = wz = 0;
        else {
          if (early > 0 && late > 0) {
            hero.launch(HERO.jump);
            audio.play('swing', pos.x, pos.z, 0.3, 1.4);
            fx.dirt(pos.x, pos.y, pos.z, 4);
          }
          if (isUp && !intent.hold && rise > HERO.shortJump) rise = HERO.shortJump;
          if (intent.dodge && hero.dodgeWait <= 0) {
            hero.dodge = HERO.dodgeTime;
            hero.dodgeWait = HERO.dodgeCooldown;
            hero.swing = 0;
            const dir = w > 0.1 ? Math.atan2(wx, wz) : hero.yaw;
            hero.yaw = dir;
            vel.set(Math.sin(dir) * HERO.dodgeSpeed, 0, Math.cos(dir) * HERO.dodgeSpeed);
            play('dodge', 0.05, 1.15, true);
            audio.play('swing', pos.x, pos.z, 0.35, 0.7);
            fx.dirt(pos.x, pos.y, pos.z, 5);
          } else if (!hero.hasBow && intent.swing && hero.swing <= 0 && hero.dodge <= 0) {
            hero.swing = HERO.swingTime;
            hero.swung = false;
            hero.yaw = camYaw;
            vel.x += Math.sin(camYaw) * 5;
            vel.z += Math.cos(camYaw) * 5;
            play('swing', 0.05, 2.3, true);
            audio.play('swing', pos.x, pos.z, 0.6, 1);
          }
        }
        if (hero.dodge > 0) {
          hero.dodge -= dt;
          const slow = damp(2.2, dt);
          vel.x -= vel.x * slow;
          vel.z -= vel.z * slow;
        } else {
          const pace = HERO.speed * (hero.swing > 0 ? 0.55 : 1) * (bow.isDrawing ? BOW.pace : 1) * (hero.stagger > 0 ? 0.4 : 1);
          const grip = damp(HERO.accel, dt);
          vel.x += (wx * pace - vel.x) * grip;
          vel.z += (wz * pace - vel.z) * grip;
          if (bow.isDrawing || bow.after > 0) hero.yaw += angleDiff(camYaw + (w > 0.1 ? 0.15 : 0.6), hero.yaw) * damp(18, dt);
          else if (w > 0.1 && hero.swing <= 0 && !hero.dead) hero.yaw += angleDiff(Math.atan2(wx, wz), hero.yaw) * damp(HERO.turn, dt);
        }
        hero.stagger -= dt;
        if (hero.swing > 0) {
          hero.swing -= dt;
          if (!hero.swung && hero.swing < HERO.swingTime - HERO.swingHit) {
            hero.swung = true;
            let count = 0;
            let killed = 0;
            for (const s of [...horde.list]) {
              const dx = s.x - pos.x;
              const dz = s.z - pos.z;
              const d = Math.hypot(dx, dz);
              if (d > HERO.swingReach || Math.abs(s.y - pos.y) > 2.2 || (d > 1 && Math.abs(angleDiff(Math.atan2(dx, dz), hero.yaw)) > HERO.swingArc)) continue;
              const k = 9 / Math.max(d, 0.5);
              count++;
              if (horde.hit(s, hero.power, dx * k, 4, dz * k, 2.4)) killed++;
            }
            if (count) onStrike(count, killed);
          }
        }
        const fromX = pos.x;
        const fromZ = pos.z;
        pos.x += vel.x * dt;
        pos.z += vel.z * dt;
        nav.collide(pos, 0.42, pos.y);
        // The upper part of a roof is a wall for somebody lower down
        if (nav.roofAt(pos.x, pos.z) > pos.y + 0.5 && nav.roofAt(fromX, fromZ) <= pos.y + 0.5) {
          pos.x = fromX;
          pos.z = fromZ;
        }
        nav.climb(pos, fromX, fromZ, pos.y);
        if (!mayWalk(pos.x, pos.z)) {
          if (mayWalk(pos.x, fromZ)) pos.z = fromZ;
          else if (mayWalk(fromX, pos.z)) pos.x = fromX;
          else pos.set(fromX, pos.y, fromZ);
        }
        const speed = Math.hypot(vel.x, vel.z);
        if (!hero.dead && hero.dodge <= 0 && hero.swing <= 0) {
          if (isUp) play('air', 0.1);
          else if (speed > 1) play('run', 0.12, clamp(speed / 6.4, 0.5, 1.35));
          else play('idle', 0.18);
        }
        if (speed > 3 && !hero.dead && !isUp) {
          fx.kick(pos.x, pos.z, vel.x, vel.z);
          stride += speed * dt;
          if (stride > 2.5) {
            stride = 0;
            audio.play('stone', pos.x, pos.z, 0.09, rand(1.4, 1.8));
            if (hero.dodge <= 0) fx.dirt(pos.x, pos.y, pos.z, 1);
          }
        }
      }
      if (hero.seat && !hero.seat.work) {
        // At a weapon one stands on the ground
        pos.y = heightAt(pos.x, pos.z);
        isUp = false;
        rise = 0;
      } else {
        const floor = nav.floor(pos.x, pos.z, pos.y);
        if (!isUp) {
          if (pos.y - floor > 0.35) {
            isUp = true;
            rise = 0;
          } else pos.y = floor;
        }
        if (isUp) {
          rise -= HERO.gravity * dt;
          pos.y += rise * dt;
          if (pos.y <= floor) {
            pos.y = floor;
            if (rise <= 0) {
              if (rise < -9) {
                fx.dirt(pos.x, floor, pos.z, rise < -15 ? 14 : 5);
                fx.shake.trauma = Math.max(fx.shake.trauma, rise < -15 ? 0.32 : 0.12);
                audio.play('wood', pos.x, pos.z, rise < -15 ? 0.35 : 0.15, 0.9);
              }
              isUp = false;
              rise = 0;
            }
          }
        }
      }
      hero.perched = !hero.seat && !hero.dead && pos.y - heightAt(pos.x, pos.z) > HERO.perch ? hero.perched + dt : isUp ? hero.perched : 0;
      group.position.copy(pos);
      group.position.y += Math.sin(hero.leap * Math.PI) * 1.7;
      group.rotation.y = hero.yaw;
      mixer.update(dt);
      group.updateMatrixWorld(true);
      holdBow(dt, intent.aim);
      bulb.getWorldPosition(lamp);
      // With the bow the lantern is put away, and the hand that pulls comes too close to the face
      if (bow.group.visible) lamp.set(pos.x + Math.sin(hero.yaw) * 0.6, pos.y + 0.9, pos.z + Math.cos(hero.yaw) * 0.6);
      // A bit away from the body, so that the light reaches the face and what comes towards it
      light.position.set(lamp.x + Math.sin(hero.yaw) * 0.6, Math.max(lamp.y, pos.y + 1) + 0.45, lamp.z + Math.cos(hero.yaw) * 0.6);
      light.intensity = (17 + Math.sin(clock * 11) * 1.2 + Math.sin(clock * 17.3) * 1.2) * (hero.dead ? 0.35 : 1);
    },
  };
  hero.reset();
  return hero;
}
export type Hero = Awaited<ReturnType<typeof createHero>>;
