import * as THREE from 'three/webgpu';
import { float, normalView, normalWorld, positionViewDirection, vec3 } from 'three/tsl';
import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Hero } from './hero';
import type { Horde } from './horde';
import { cliffAt, CLIFFS, CHURCH, COURSES, CRYPT, heightAt, ZONES } from './layout';
import type { Nav } from './nav';
import type { Lamp } from './scenery';
import { BOLT, CRYSTALS, HERO, WAKE } from './tuning';
import type { SkeletonKind } from './tuning';
import { damp, rand, seeded } from './util';

export interface Crystal {
  x: number;
  y: number;
  z: number;
  worth: number;
  zone: number;
  taken: boolean;
  /** Where it is right now: it flies to whoever comes close. */
  at: THREE.Vector3;
  pull: number;
  grow: number;
  lamp: Lamp | null;
}

export interface Zone {
  name: string;
  x: number;
  z: number;
  r: number;
  left: number; // Crystals to fetch
  state: 'asleep' | 'awake';
  queue: number; // Skeletons on their way up
  timer: number;
  away: number; // Seconds since the hero was here
}

/** The parts of the map: crystals to fetch, and skeletons that sleep until somebody comes for them. */
export function createAreas(scene: THREE.Scene, nav: Nav, horde: Horde, hero: Hero, fx: Fx, audio: Audio, scenery: { lamps: Lamp[]; graves: { x: number; z: number }[] }, onWake: (z: Zone) => void) {
  const random = seeded(77);
  const zones: Zone[] = ZONES.map((z) => ({ ...z, left: 0, state: 'asleep', queue: 0, timer: 0, away: 99 }));
  const crystals: Crystal[] = [];
  const stats = { points: 0, count: 0 };
  let magic = 0;
  let streak = 0;
  let streakTimer = 0;

  nav.search(0, 0);
  const put = (x: number, z: number, worth: number, zone: number, floor = heightAt(x, z)) => {
    const y = floor + (worth > 1 ? 1.5 : 1.0);
    crystals.push({ x, y, z, worth, zone, taken: false, at: new THREE.Vector3(x, y, z), pull: 0, grow: 1, lamp: null });
  };
  const zoneOf = (x: number, z: number) => {
    let best = 0;
    ZONES.forEach((q, i) => {
      if (Math.hypot(q.x - x, q.z - z) / q.r < Math.hypot(ZONES[best].x - x, ZONES[best].z - z) / ZONES[best].r) best = i;
    });
    return best;
  };
  // Up along every ramp, like a trail to follow, and the big one on top
  for (const c of CLIFFS) {
    const zone = zoneOf(c.x, c.z);
    for (const [i, [rx, rz]] of c.ramps.entries()) if (i === 0) for (let k = 0; k < 4; k++) put(c.x + rx * (c.r + 1 + k * 3), c.z + rz * (c.r + 1 + k * 3), 1, zone);
    put(c.x - c.face[0] * 2.5, c.z - c.face[1] * 2.5, 5, zone);
  }
  put(CHURCH.x + Math.sin(CHURCH.rot) * 11, CHURCH.z + Math.cos(CHURCH.rot) * 11, 5, zoneOf(CHURCH.x, CHURCH.z));
  // On the pillars, and on the ridge of the crypt
  for (const { steps, prize } of COURSES) steps.forEach(([x, z, top], i) => put(x, z, prize && i === steps.length - 1 ? 5 : 1, zoneOf(x, z), top));
  for (const [dz, worth] of [[-2, 1], [0, 5], [2, 1]]) put(CRYPT.x, CRYPT.z + dz, worth, 0, nav.roofAt(CRYPT.x, CRYPT.z + dz));
  ZONES.forEach((q, zone) => {
    for (let i = 0, tries = 0; i < q.crystals && tries < 900; tries++) {
      const a = random(0, Math.PI * 2);
      const d = Math.sqrt(random(16, q.r * q.r));
      const x = q.x + Math.sin(a) * d;
      const z = q.z + Math.cos(a) * d;
      if (!nav.isOpen(x, z) || !nav.isReachable(x, z) || cliffAt(x, z) > 0.02 || crystals.some((c) => Math.hypot(c.x - x, c.z - z) < 5)) continue;
      put(x, z, 1, zone);
      i++;
    }
  });

  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  const facet: any = (normalWorld as any).dot(vec3(-0.4, 0.75, -0.5)).mul(0.5).add(0.5);
  const rim: any = (float(1) as any).sub((normalView as any).dot(positionViewDirection).max(0)).pow(2);
  material.colorNode = (vec3(1) as any).mul(facet.pow(2).mul(1.7).add(0.35).add(rim.mul(1.6)));
  const shape = new THREE.OctahedronGeometry(0.36, 0).scale(0.8, 1.55, 0.8);
  const mesh = new THREE.InstancedMesh(shape, material, crystals.length);
  mesh.frustumCulled = false;
  crystals.forEach((c, i) => mesh.setColorAt(i, new THREE.Color(...(c.worth > 1 ? [1.9, 0.5, 2.6] : [0.25, 1.6, 2.2]))));
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let clock = 0;

  const show = (c: Crystal) => {
    if (c.taken) zones[c.zone].left++;
    c.taken = false;
    c.at.set(c.x, c.y, c.z);
    c.pull = c.grow = 0;
    if (c.worth > 1 && !c.lamp) scenery.lamps.push((c.lamp = { x: c.x, y: c.y + 0.3, z: c.z, color: 0xb060ff, power: 0.8 }));
  };
  const take = (c: Crystal) => {
    c.taken = true;
    zones[c.zone].left--;
    if (c.lamp) scenery.lamps.splice(scenery.lamps.indexOf(c.lamp), 1);
    c.lamp = null;
    stats.points += c.worth;
    stats.count++;
    hero.hp = Math.min(HERO.hp, hero.hp + c.worth * CRYSTALS.heal);
    streak = streakTimer > 0 ? streak + 1 : 0;
    streakTimer = 2.2;
    audio.chime(streak, c.worth > 1);
    const [r, g, b] = c.worth > 1 ? [3.6, 1, 5] : [0.6, 3.2, 4.4];
    for (let i = 0; i < (c.worth > 1 ? 34 : 12); i++) {
      const a = rand(0, 6.3);
      const v = rand(1, c.worth > 1 ? 7 : 3.5);
      fx.puff({ x: c.at.x, y: c.at.y, z: c.at.z, vx: Math.sin(a) * v, vy: rand(1, 6), vz: Math.cos(a) * v, size: rand(0.08, 0.2), grow: -0.1, life: rand(0.4, 0.9), r, g, b, alpha: 1, heat: 1, drag: 1.5 });
    }
  };

  /** Somewhere in the area to come up from: not on a cliff, and not under the feet of the hero. */
  const rise = (zone: Zone, hour: number, kind: SkeletonKind = horde.randomKind(hour)) => {
    const graves = scenery.graves.filter((g) => Math.hypot(g.x - zone.x, g.z - zone.z) < zone.r);
    for (let i = 0; i < 20; i++) {
      const grave = graves.length && Math.random() < 0.75 ? graves[Math.floor(Math.random() * graves.length)] : null;
      const a = rand(0, Math.PI * 2);
      const far = Math.sqrt(rand(0, (zone.r + 5) ** 2));
      const x = grave ? grave.x + rand(-0.6, 0.6) : zone.x + Math.sin(a) * far;
      const z = grave ? grave.z + rand(-0.6, 0.6) : zone.z + Math.cos(a) * far;
      const d = Math.hypot(x - hero.pos.x, z - hero.pos.z);
      if (d < WAKE.closest || d > 36 || cliffAt(x, z) > 0.02 || !nav.isOpen(x, z) || !nav.isReachable(x, z)) continue;
      horde.spawn(kind, x, z, true);
      return;
    }
  };

  return {
    zones, crystals, stats,
    total: crystals.reduce((sum, c) => sum + c.worth, 0),
    reset() {
      for (const z of zones) Object.assign(z, { state: 'asleep', queue: 0, timer: 0, away: 99 });
      for (const c of crystals) show(c);
      for (const z of zones) z.left = 0;
      for (const c of crystals) zones[c.zone].left++;
      stats.points = stats.count = streak = 0;
    },
    /** New crystals where most of them are gone, but not where the hero stands. */
    regrow(): string[] {
      const empty = zones
        .map((z, i) => ({ z, i, gone: crystals.filter((c) => c.zone === i && c.taken).length }))
        .filter((e) => e.gone >= 4 && Math.hypot(e.z.x - hero.pos.x, e.z.z - hero.pos.z) > e.z.r)
        .sort((a, b) => b.gone - a.gone)
        .slice(0, 2);
      for (const e of empty) for (const c of crystals) if (c.zone === e.i && c.taken) show(c);
      return empty.map((e) => e.z.name);
    },
    update(dt: number, hour: number, isPlaying: boolean) {
      clock += dt;
      streakTimer -= dt;
      for (const z of zones) {
        const d = Math.hypot(z.x - hero.pos.x, z.z - hero.pos.z);
        const isHere = d < z.r;
        z.away = isHere ? 0 : z.away + dt;
        if (!isPlaying) continue;
        if (z.state === 'asleep') {
          if (!isHere || z.left === 0) continue;
          z.state = 'awake';
          z.queue = Math.round(WAKE.first + hour * WAKE.firstPerHour);
          z.timer = 0.7;
          onWake(z);
          continue;
        }
        z.timer -= dt;
        if (z.away > WAKE.sleepAfter) {
          z.state = 'asleep';
          continue;
        }
        if (!isHere || z.timer > 0) continue;
        if (z.queue > 0) {
          z.queue--;
          z.timer = rand(0.08, 0.3);
          rise(z, hour);
        } else if (z.left > 0 && horde.list.length < WAKE.alive + hour * WAKE.alivePerHour) {
          z.timer = WAKE.every - hour * 0.25;
          rise(z, hour);
        }
      }
      // Nobody stays up on a pillar in peace
      magic -= dt;
      if (isPlaying && hero.perched > BOLT.patience && magic <= 0) {
        magic = 3.5;
        const near = horde.list.filter((k) => k.kind === 'mage' && Math.hypot(k.x - hero.pos.x, k.z - hero.pos.z) < BOLT.reach).length;
        if (near < 2 + hour * 0.5) rise(zones[zoneOf(hero.pos.x, hero.pos.z)], hour, 'mage');
      }
      // Whoever is left behind lies down again
      for (let i = horde.list.length - 1; i >= 0; i--) {
        const k = horde.list[i];
        if (k.state === 'spawn' || k.hunter || Math.hypot(k.x - hero.pos.x, k.z - hero.pos.z) < WAKE.leash) continue;
        fx.dirt(k.x, k.y, k.z, 4);
        horde.list.splice(i, 1);
      }
      crystals.forEach((c, i) => {
        if (c.taken) return void mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
        c.grow = Math.min(1, c.grow + dt * 1.5);
        const d = Math.hypot(c.at.x - hero.pos.x, c.at.y - hero.pos.y - 1, c.at.z - hero.pos.z);
        if (isPlaying && !hero.dead && d < CRYSTALS.reach) c.pull = Math.min(1, c.pull + dt * 3);
        if (c.pull > 0) {
          c.at.lerp(s.set(hero.pos.x, hero.pos.y + 1, hero.pos.z), damp(4 + c.pull * 16, dt));
          if (d < 0.8) take(c);
        }
        const size = (c.worth > 1 ? 1.9 : 1) * c.grow * (1 - c.pull * 0.4);
        q.setFromAxisAngle(up, clock * 1.6 + i);
        s.setScalar(size);
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(c.at.x, c.at.y + Math.sin(clock * 2.2 + i) * 0.14, c.at.z), q, s));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}
export type Areas = ReturnType<typeof createAreas>;
