import * as THREE from 'three/webgpu';
import { Fn, float, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Horde, Skeleton } from './horde';
import { heightAt, WEAPON_SPOTS } from './layout';
import type { Collider, Nav } from './nav';
import type { Night } from './night';
import type { Scenery } from './scenery';
import { ALONE, CREW, GRAVITY, LEVELS, MEND, START, WEAPONS, WAYS, type Way, type WeaponDef, type WeaponKind } from './tuning';
import { angleDiff, clamp, damp, rand } from './util';
import { createCatapult, createGatling, createHowitzer, type WeaponModel } from './weaponModels';

const ANGLE = { catapult: 0.78, howitzer: 1.02 }; // Radians above the horizon

/** What a weapon can do after its upgrades. `pace` is how much of the time between shots is left. */
function defOf(kind: WeaponKind, ways: Way[]) {
  const def: WeaponDef = WEAPONS[kind];
  const l = LEVELS[ways.length];
  const all = (what: 'reload' | 'hp' | 'mend') => ways.reduce((sum, way) => sum * WAYS[way][what], 1);
  const pace = all('reload');
  return { ...def, pace, mend: all('mend'), hp: def.hp * all('hp'), reload: def.reload * pace, maxRange: def.maxRange * l.reach, blast: def.blast * l.blast, damage: def.damage * l.damage };
}

export interface Weapon {
  kind: WeaponKind;
  name: string;
  /** An empty place is a weapon that is not built, without hp. */
  built: boolean;
  level: number;
  ways: Way[]; // What each upgrade was
  spent: number; // Souls that went into it
  big: boolean;
  def: ReturnType<typeof defOf>; // What it can do at its level
  models: Record<WeaponKind, WeaponModel>;
  model: WeaponModel;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number; // The machine gun only
  range: number;
  hp: number;
  mending: number; // Seconds left until it is whole again
  siege: number; // How many stand around it
  cooldown: number;
  heat: number;
  jammed: boolean;
  recoil: number;
  recoilSpeed: number;
  hop: number;
  spin: number;
  echo: number; // Seconds until the echo, after the last shot somebody fired
  arm: number;
  manned: boolean;
  target: Skeleton | null;
  think: number;
  collider: Collider;
  hurtFlash: number;
}

interface Shot { mesh: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; kind: 'catapult' | 'howitzer'; bounces: number; age: number; crewed: boolean; def: WeaponDef }

export interface Hooks {
  onBlast: (x: number, z: number, killed: number, size: number, isCrewed: boolean) => void;
  onBroken: (w: Weapon) => void;
}

export async function createWeapons(scene: THREE.Scene, nav: Nav, horde: Horde, fx: Fx, audio: Audio, night: Night, scenery: Scenery, listener: { x: number; z: number }, hooks: Hooks) {
  const list: Weapon[] = [];
  for (const spot of WEAPON_SPOTS) {
    // All three stand ready, and only the one that is built is shown
    const models = { howitzer: createHowitzer(), gatling: createGatling(), catapult: await createCatapult() };
    for (const model of Object.values(models)) {
      model.group.visible = false;
      scene.add(model.group);
    }
    list.push({
      kind: 'catapult', name: WEAPONS.catapult.the, built: false, level: 1, ways: [], spent: 0, big: spot.big, def: defOf('catapult', []), models, model: models.catapult,
      x: spot.x, z: spot.z, y: heightAt(spot.x, spot.z), yaw: spot.yaw, pitch: 0, range: 20, hp: 0, mending: 0, siege: 0,
      cooldown: 0, heat: 0, jammed: false, recoil: 0, recoilSpeed: 0, hop: 0, spin: 0, arm: 0, echo: 0, manned: false, target: null, think: 0,
      collider: nav.add(spot.x, spot.z, 1.35), hurtFlash: 0,
    });
    list[list.length - 1].collider.off = true;
  }
  // ------------------------------------------------------------ Where it will land
  const ready = uniform(1);
  const ringMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  ringMaterial.fog = false;
  ringMaterial.colorNode = (vec3(1, 0.62, 0.22) as any).mul(ready).add((vec3(0.8, 0.12, 0.06) as any).mul(float(1).sub(ready)));
  ringMaterial.opacityNode = (Fn as any)(() => {
    const p = uv().sub(0.5).mul(2);
    const r = p.length();
    const rim = smoothstep(0.86, 0.92, r).mul(smoothstep(1, 0.95, r));
    const dashes = smoothstep(-0.15, 0.15, p.y.atan(p.x).mul(10).add(time.mul(2)).sin());
    const dot = smoothstep(0.1, 0.05, r);
    return rim.mul(dashes).mul(0.9).add(dot).add(smoothstep(1, 0, r).mul(0.1));
  })();
  const ring = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), ringMaterial);
  ring.visible = false;
  ring.renderOrder = 6;
  scene.add(ring);
  const reachMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, opacity: 0.5, depthWrite: false, depthTest: false, color: 0x8fd8ff });
  reachMaterial.fog = false;
  const [outer, inner] = [0.985, 0.97].map((r) => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(r, 1, 96).rotateX(-Math.PI / 2), reachMaterial);
    mesh.visible = false;
    mesh.renderOrder = 6;
    scene.add(mesh);
    return mesh;
  });
  const DOTS = 26;
  const dotMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, opacity: 0.55, depthWrite: false, color: 0xffc27a });
  dotMaterial.fog = false;
  const dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 6, 5), dotMaterial, DOTS);
  dots.frustumCulled = false;
  dots.visible = false;
  scene.add(dots);

  const shellMaterial = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(7, 3.2, 1) });
  shellMaterial.fog = false;
  const shellGeometry = new THREE.CapsuleGeometry(0.15, 0.4, 4, 8).rotateX(Math.PI / 2);
  const shots: Shot[] = [];
  const v = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const from = new THREE.Vector3();
  const m = new THREE.Matrix4();

  const muzzleOf = (w: Weapon, out: THREE.Vector3) => {
    w.model.group.updateMatrixWorld(true);
    return w.model.muzzle.getWorldPosition(out);
  };
  const throwSpeed = (w: Weapon, range: number, start: THREE.Vector3, yaw: number, out: THREE.Vector3) => {
    // From the muzzle, down to the ground at that distance
    const a = ANGLE[w.kind as 'catapult' | 'howitzer'];
    const gx = w.x + Math.sin(yaw) * range;
    const gz = w.z + Math.cos(yaw) * range;
    const flat = Math.max(2, Math.hypot(gx - start.x, gz - start.z));
    const drop = start.y - heightAt(gx, gz);
    const speed = Math.sqrt((GRAVITY * flat * flat) / (2 * Math.cos(a) ** 2 * Math.max(0.5, flat * Math.tan(a) + drop)));
    return out.set(Math.sin(yaw) * Math.cos(a), Math.sin(a), Math.cos(yaw) * Math.cos(a)).multiplyScalar(speed);
  };

  const explode = (kind: Shot['kind'], x: number, z: number, radius: number, damage: number, isCrewed: boolean, isFirst: boolean) => {
    const y = heightAt(x, z);
    let killed = 0;
    for (const s of [...horde.list]) {
      const dx = s.x - x;
      const dz = s.z - z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const near = 1 - d / radius;
      const push = (6 + near * 15) / Math.max(d, 0.4);
      if (horde.hit(s, damage * (0.25 + near), dx * push, 6 + near * 14, dz * push, 3 + near * 5)) killed++;
    }
    scenery.destroy(x, z, radius * 0.8, damage * 0.75, (p) => {
      fx.rubble(p.rubble, p.x, p.y, p.z, p.size, x, z);
      audio.play(p.rubble === 'stone' ? 'stone' : p.rubble === 'iron' ? 'metal' : 'wood', p.x, p.z, 0.8, 0.8);
    });
    fx.explosion(x, y, z, radius);
    night.flash(x, y + 2.6, z, 60 * radius, 0xff9038, 5.5);
    night.pushFog(x, y, z, radius * 1.7);
    if (kind === 'catapult') audio.stoneLands(x, z, radius / 6, isFirst);
    else audio.shellLands(x, z, radius / 7.5);
    fx.rumble(radius / 9, x, z, listener);
    hooks.onBlast(x, z, killed, radius, isCrewed);
  };

  const launch = (w: Weapon, range: number, yaw: number) => {
    const kind = w.kind as 'catapult' | 'howitzer';
    muzzleOf(w, from);
    const vel = throwSpeed(w, range, from, yaw, new THREE.Vector3());
    let mesh: THREE.Object3D;
    if (kind === 'howitzer') mesh = new THREE.Mesh(shellGeometry, shellMaterial);
    else {
      mesh = w.model.stone!.clone();
      mesh.scale.setScalar(3.6);
    }
    mesh.position.copy(from);
    scene.add(mesh);
    shots.push({ mesh, pos: from.clone(), vel, kind, bounces: kind === 'catapult' ? 1 : 0, age: 0, crewed: w.manned, def: w.def });
  };

  const fire = (w: Weapon, range: number, yaw: number) => {
    const def = w.def;
    if (w.cooldown > 0 || w.hp <= 0) return false;
    w.cooldown = w.manned ? def.reload : ALONE.reload[w.kind] * def.pace;
    if (w.kind === 'howitzer') {
      launch(w, range, yaw);
      muzzleOf(w, from);
      dir.set(Math.sin(yaw) * Math.cos(1.02), Math.sin(1.02), Math.cos(yaw) * Math.cos(1.02));
      fx.muzzle(from.x, from.y, from.z, dir, 1);
      fx.dirt(w.x, w.y, w.z, 16);
      night.flash(from.x, from.y, from.z, 420, 0xffb060, 13);
      night.pushFog(w.x, w.y, w.z, 7);
      w.recoilSpeed = 15;
      w.hop = 1;
      audio.cannon(w.x, w.z);
      fx.rumble(w.manned ? 0.75 : 0.35, w.x, w.z, listener);
    } else {
      launch(w, range, yaw);
      w.arm = 1;
      w.hop = 0.6;
      audio.play('catapult', w.x, w.z, 1.1);
      audio.play('swing', w.x, w.z, 0.4, 0.5);
      fx.rumble(w.manned ? 0.35 : 0.12, w.x, w.z, listener);
      fx.dirt(w.x, w.y, w.z, 8);
    }
    return true;
  };

  /** One bullet. It stops at the first skeleton in the way. */
  const shootBullet = (w: Weapon) => {
    const def = w.def;
    w.cooldown = w.manned ? def.reload : ALONE.reload.gatling * def.pace;
    muzzleOf(w, from);
    const yaw = w.yaw + (w.manned ? rand(-0.016, 0.016) : rand(-ALONE.spread, ALONE.spread));
    const pitch = w.pitch + rand(-0.011, 0.011);
    dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    let best: Skeleton | null = null;
    let reach = def.maxRange;
    for (const s of horde.list) {
      const along = (s.x - from.x) * dir.x + (s.z - from.z) * dir.z;
      // Also those between the wheels and the muzzle
      if (along < -1.9 || along > reach) continue;
      const off = Math.hypot(s.x - from.x - dir.x * along, s.z - from.z - dir.z * along);
      const h = from.y + dir.y * along - s.y;
      if (off < (w.manned ? 0.7 : 0.55) * s.scale && h > -0.3 && h < 2.4 * s.scale) {
        best = s;
        reach = along;
      }
    }
    v.copy(from).addScaledVector(dir, reach);
    if (!best) {
      // Into the ground
      for (let d = 5; d < reach; d += 0.8) {
        if (from.y + dir.y * d > heightAt(from.x + dir.x * d, from.z + dir.z * d)) continue;
        v.copy(from).addScaledVector(dir, d);
        fx.dirt(v.x, v.y, v.z, 2);
        break;
      }
    }
    fx.tracer(from, v);
    let killed = false;
    if (best) {
      killed = horde.hit(best, def.damage * (w.manned ? CREW.damage : 1), dir.x * 7, 3, dir.z * 7, 1.8);
      fx.puff({ x: v.x, y: v.y, z: v.z, size: 0.35, grow: 1.5, life: 0.22, r: 3, g: 1.6, b: 0.7, alpha: 0.8, heat: 0.8 });
      if (killed) hooks.onBlast(best.x, best.z, 1, 1, w.manned);
    }
    if (Math.random() < 0.6) fx.puff({ x: from.x, y: from.y, z: from.z, vx: dir.x * 5, vy: dir.y * 5, vz: dir.z * 5, size: rand(0.3, 0.6), grow: 4, life: 0.06, r: 8, g: 4, b: 1.2, alpha: 1, heat: 0.95 });
    if (Math.random() < 0.25) fx.puff({ x: from.x, y: from.y, z: from.z, vy: 0.7, size: 0.3, grow: 1, life: 0.9, alpha: 0.18 });
    night.flash(from.x, from.y, from.z, 46, 0xffb050, 26);
    audio.shot(w.x, w.z);
    if (w.manned) w.echo = w.cooldown + 0.05;
    w.recoilSpeed = 2.6;
    w.heat += 0.027 * w.def.pace; // A faster one gets no hotter
    if (w.heat >= 1) {
      w.jammed = true;
      audio.play('latch', w.x, w.z, 1, 0.7);
    }
    if (w.manned) fx.shake.trauma = Math.max(fx.shake.trauma, 0.3);
  };

  /** What an unattended weapon shoots at: the thickest crowd, or for the machine gun the nearest. */
  const chooseTarget = (w: Weapon) => {
    const def = w.def;
    let best: Skeleton | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < Math.min(40, horde.list.length); i++) {
      const s = horde.list[Math.floor(Math.random() * horde.list.length)];
      const d = Math.hypot(s.x - w.x, s.z - w.z);
      if (d < def.minRange || d > def.maxRange || s.state === 'spawn') continue;
      let score = -d * (w.kind === 'gatling' ? 1 : 0.12);
      if (def.blast) for (let j = 0; j < horde.list.length; j += 2) if (Math.hypot(horde.list[j].x - s.x, horde.list[j].z - s.z) < def.blast) score++;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  };

  const weapons = {
    list, explode,
    hurt(w: Weapon, damage: number) {
      if (w.hp <= 0) return;
      w.hp -= damage;
      w.hurtFlash = 1;
      audio.play('metal', w.x, w.z, 0.6, 0.8, 0.12);
      if (w.hp > 0) return;
      w.hp = 0;
      w.mending = MEND * w.def.mend;
      audio.play('wood', w.x, w.z, 1, 0.6);
      fx.rubble('wood', w.x, w.y, w.z, 0.5, w.x - 1, w.z);
      hooks.onBroken(w);
    },
    /** Somebody takes over. */
    board(w: Weapon) {
      w.manned = true;
      w.cooldown = Math.min(w.cooldown, 0.25);
      w.pitch = 0;
      w.hop = 0.5;
      audio.play('latch', w.x, w.z, 0.9, 1);
    },
    build(w: Weapon, kind: WeaponKind, ways: Way[] = []) {
      for (const model of Object.values(w.models)) model.group.visible = false;
      const def = defOf(kind, ways);
      const level = ways.length + 1;
      const isNew = !w.built;
      if (isNew) Object.assign(w, { spent: 0, range: def.minRange + 12, cooldown: 1, heat: 0, jammed: false, pitch: 0, target: null, arm: 0, spin: 0 });
      Object.assign(w, { kind, name: def.the, built: true, level, ways, def, model: w.models[kind], hp: def.hp, mending: 0, hop: 1 });
      w.spent += Math.round(WEAPONS[kind].cost * LEVELS[level - 1].price);
      w.model.group.visible = true;
      w.model.group.scale.setScalar(1 + (level - 1) * 0.08);
      w.collider.r = kind === 'gatling' ? 0.95 : 1.35;
      w.collider.off = false;
      nav.changed();
    },
    remove(w: Weapon) {
      w.model.group.visible = false;
      w.collider.off = true;
      Object.assign(w, { built: false, hp: 0, level: 1, ways: [], spent: 0, mending: 0, manned: false });
      nav.changed();
    },
    reset() {
      list.forEach((w, i) => {
        weapons.remove(w);
        Object.assign(w, { siege: 0, yaw: WEAPON_SPOTS[i].yaw });
      });
      for (const s of START.weapons) weapons.build(list[s.spot], s.kind);
      for (const s of shots) scene.remove(s.mesh);
      shots.length = 0;
    },
    /** Rings on the ground that show how far one reaches, and how close. */
    reach(w: Weapon | null, kind: WeaponKind = 'catapult', level = 1) {
      const def = w && { minRange: WEAPONS[kind].minRange, maxRange: WEAPONS[kind].maxRange * LEVELS[level - 1].reach };
      for (const [mesh, far] of [[outer, def?.maxRange], [inner, def?.minRange]] as const) {
        mesh.visible = !!w && !!far;
        if (!w || !far) continue;
        mesh.position.set(w.x, w.y + 0.6, w.z);
        mesh.scale.set(far, 1, far);
      }
    },
    /** Controls for whoever stands at it. */
    control(w: Weapon, dt: number, turn: number, tilt: number, trigger: boolean) {
      w.yaw += turn;
      if (w.kind === 'gatling') {
        w.pitch = clamp(w.pitch + tilt, -0.8, 0.3);
        if (trigger && !w.jammed && w.hp > 0) {
          w.spin = Math.min(38, w.spin + dt * 160);
          for (let i = 0; i < 3 && w.cooldown <= 0 && w.spin > 14 && !w.jammed; i++) {
            const left = w.cooldown;
            shootBullet(w);
            w.cooldown += left;
          }
        }
        return;
      }
      const def = w.def;
      // Up and down with the mouse is further away and closer
      w.range = clamp(w.range * Math.exp(tilt * 2.1), def.minRange, def.maxRange);
      if (trigger) fire(w, w.range, w.yaw);
    },
    update(dt: number) {
      for (const w of list) {
        if (!w.built) continue;
        const def = w.def;
        w.cooldown = Math.max(-0.05, w.cooldown - dt);
        w.hurtFlash = Math.max(0, w.hurtFlash - dt * 4);
        if (w.hp <= 0 && !w.siege && (w.mending -= dt) <= 0) {
          w.hp = def.hp;
          w.hop = 1;
          audio.play('latch', w.x, w.z, 1, 1.2);
        }
        if (w.echo > 0 && (w.echo -= dt) <= 0) audio.shot(w.x, w.z, true);
        w.heat = Math.max(0, w.heat - dt * (w.jammed ? 0.42 : 0.2));
        if (w.jammed) {
          if (Math.random() < dt * 14) fx.puff({ x: w.x + Math.sin(w.yaw), y: w.y + 1.6, z: w.z + Math.cos(w.yaw), vy: 1.6, size: 0.4, grow: 1.1, life: 1.2, alpha: 0.35 });
          if (w.heat < 0.12) w.jammed = false;
        }
        if (!w.manned && w.hp > 0) {
          w.think -= dt;
          if (w.think <= 0 || !w.target || w.target.dead) {
            w.target = chooseTarget(w);
            w.think = ALONE.think;
          }
          const s = w.target;
          if (s) {
            const d = Math.hypot(s.x - w.x, s.z - w.z);
            // It aims ahead of them, but not very well
            const flight = w.kind === 'gatling' ? 0 : w.kind === 'howitzer' ? Math.sqrt(d) * 0.4 : Math.sqrt(d) * 0.3;
            const ax = s.x + s.vx * flight;
            const az = s.z + s.vz * flight;
            const want = Math.atan2(ax - w.x, az - w.z);
            const off = angleDiff(want, w.yaw);
            w.yaw += clamp(off, -2.6 * dt, 2.6 * dt);
            w.range = clamp(Math.hypot(ax - w.x, az - w.z), def.minRange, def.maxRange);
            if (w.kind === 'gatling') {
              w.pitch += (Math.atan2(s.y + 1.1 - (w.y + 1.42), d) - w.pitch) * damp(8, dt);
              w.spin = Math.min(30, w.spin + dt * 80);
              if (Math.abs(off) < 0.07 && w.cooldown <= 0 && !w.jammed) shootBullet(w);
            } else if (Math.abs(off) < 0.06) fire(w, w.range + rand(-ALONE.miss, ALONE.miss), w.yaw + rand(-ALONE.miss, ALONE.miss) / w.range);
          }
        }

        // ---------------------------------------------------- What it looks like
        const { group, barrel, moving, stone } = w.model;
        w.recoilSpeed += (-w.recoil * 90 - w.recoilSpeed * 13) * dt;
        w.recoil += w.recoilSpeed * dt;
        w.hop = Math.max(0, w.hop - dt * 3.2);
        const jump = Math.sin(w.hop * Math.PI) * w.hop;
        const lean = w.hp <= 0 ? 0.2 : 0;
        const kick = w.kind === 'howitzer' ? w.recoil * 0.45 : 0;
        group.position.set(w.x - Math.sin(w.yaw) * kick, w.y + jump * 0.24, w.z - Math.cos(w.yaw) * kick);
        const shiver = w.hurtFlash * 0.03;
        group.rotation.set(-jump * 0.1 + rand(-shiver, shiver), w.yaw, lean + rand(-shiver, shiver), 'YXZ');
        if (w.kind === 'howitzer') {
          barrel.rotation.x = -(w.hp > 0 ? 0.52 + 0.34 * (w.range / def.maxRange) : -0.12);
          moving.position.z = -Math.max(0, w.recoil) * 1.05;
        } else if (w.kind === 'gatling') {
          barrel.rotation.x = -w.pitch + (w.hp > 0 ? 0 : 0.4);
          barrel.position.z = -w.recoil * 0.5;
          moving.rotation.z += w.spin * dt;
          w.spin *= Math.exp(-2.4 * dt);
        } else {
          // Up in a flash, then slowly wound back
          w.arm = Math.max(0, w.arm - dt / Math.min(1.35, def.reload));
          const t = 1 - w.arm;
          const up = w.arm <= 0 ? 0 : t < 0.08 ? (t / 0.08) * 1.75 : t < 0.25 ? 1.62 : 1.62 * (1 - (t - 0.25) / 0.75);
          barrel.rotation.x = up;
          stone!.visible = w.arm < 0.12 && w.hp > 0;
        }
        if (w.hp <= 0 && Math.random() < dt * 5) fx.puff({ x: w.x, y: w.y + 1.2, z: w.z, vy: 1.3, size: 0.6, grow: 1.1, life: 2, r: 0.1, g: 0.1, b: 0.12, alpha: 0.4 });
      }

      for (let i = shots.length - 1; i >= 0; i--) {
        const s = shots[i];
        const steps = 3;
        for (let k = 0; k < steps; k++) {
          s.vel.y -= (GRAVITY * dt) / steps;
          s.pos.addScaledVector(s.vel, dt / steps);
        }
        s.age += dt;
        s.mesh.position.copy(s.pos);
        if (s.kind === 'howitzer') {
          s.mesh.lookAt(v.copy(s.pos).add(s.vel));
          fx.puff({ x: s.pos.x, y: s.pos.y, z: s.pos.z, size: 0.22, grow: 0.5, life: 0.8, alpha: 0.3 });
        } else {
          s.mesh.rotation.x += dt * 7;
          s.mesh.rotation.z += dt * 3;
          fx.puff({ x: s.pos.x, y: s.pos.y, z: s.pos.z, vy: 0.6, size: rand(0.5, 0.95), grow: -0.9, life: rand(0.25, 0.5), r: 5.5, g: 1.9, b: 0.35, alpha: 0.9, heat: 0.9 });
          if (Math.random() < 0.5) fx.puff({ x: s.pos.x, y: s.pos.y, z: s.pos.z, size: 0.5, grow: 1.2, life: 1, r: 0.09, g: 0.08, b: 0.08, alpha: 0.35 });
        }
        if (s.pos.y > heightAt(s.pos.x, s.pos.z) + 0.1 && s.age < 9) continue;
        const def = s.def;
        const first = s.bounces === def_bounces(s.kind);
        explode(s.kind, s.pos.x, s.pos.z, def.blast * (first ? 1 : 0.75) * (s.crewed ? CREW.blast : 1), def.damage * (first ? 1 : 0.7), s.crewed, first);
        if (s.bounces > 0) {
          s.bounces--;
          s.pos.y = heightAt(s.pos.x, s.pos.z) + 0.2;
          s.vel.set(s.vel.x * 0.52, Math.abs(s.vel.y) * 0.42, s.vel.z * 0.52);
        } else {
          scene.remove(s.mesh);
          shots.splice(i, 1);
        }
      }
    },
    /** The ring on the ground and the dotted curve, for the weapon the player stands at. */
    aim(w: Weapon | null) {
      const isThrown = !!w && w.kind !== 'gatling' && w.hp > 0;
      ring.visible = isThrown;
      dots.visible = isThrown;
      if (!isThrown) return;
      const def = w.def;
      const x = w.x + Math.sin(w.yaw) * w.range;
      const z = w.z + Math.cos(w.yaw) * w.range;
      const e = 1.5;
      ring.position.set(x, heightAt(x, z) + 0.3, z);
      v.set(heightAt(x - e, z) - heightAt(x + e, z), 2 * e, heightAt(x, z - e) - heightAt(x, z + e)).normalize();
      ring.quaternion.setFromUnitVectors(dir.set(0, 1, 0), v);
      ring.scale.setScalar(def.blast * CREW.blast * 0.85);
      ready.value = w.cooldown <= 0 ? 1 : 0;
      muzzleOf(w, from);
      const vel = throwSpeed(w, w.range, from, w.yaw, dir);
      const total = Math.hypot(x - from.x, z - from.z) / Math.hypot(vel.x, vel.z);
      for (let i = 0; i < DOTS; i++) {
        const t = ((i + 1) / DOTS) * total;
        const k = 1 + (i / DOTS) * 1.6;
        dots.setMatrixAt(i, m.makeScale(k, k, k).setPosition(from.x + vel.x * t, from.y + vel.y * t - (GRAVITY * t * t) / 2, from.z + vel.z * t));
      }
      dots.instanceMatrix.needsUpdate = true;
    },
  };
  return weapons;
}
const def_bounces = (kind: 'catapult' | 'howitzer') => (kind === 'catapult' ? 1 : 0);
export type Weapons = Awaited<ReturnType<typeof createWeapons>>;
