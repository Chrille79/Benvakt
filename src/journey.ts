import * as THREE from 'three/webgpu';
import { float, normalView, normalWorld, positionViewDirection, vec3 } from 'three/tsl';
import type { Audio } from './audio';
import type { Bow } from './bow';
import type { Fx } from './fx';
import type { Hero } from './hero';
import type { Horde, Skeleton } from './horde';
import { along, CHURCH, edgeDistance, heightAt, isInner, pointOn, START, TRAIL } from './layout';
import type { Nav } from './nav';
import type { Night } from './night';
import type { Scenery } from './scenery';
import { BOW, DENS, HERO, STRONGER, type SkeletonKind } from './tuning';
import { damp, rand, seeded } from './util';
import type { Weapons } from './weapons';

interface Crystal {
  x: number;
  y: number;
  z: number;
  worth: number;
  taken: boolean;
  at: THREE.Vector3; // It flies to whoever comes close
  pull: number;
}
/** Some of the dead, asleep around a crystal until somebody comes for it. */
interface Den {
  x: number;
  z: number;
  r: number;
  kinds: SkeletonKind[];
  isAwake: boolean;
  queue: SkeletonKind[];
  timer: number;
}

/** The night's walk around the height: crystals off the trail, those who guard them, lanterns to light, and the church. */
export function createJourney(scene: THREE.Scene, nav: Nav, horde: Horde, hero: Hero, bow: Bow, fx: Fx, audio: Audio, night: Night, scenery: Scenery, weapons: Weapons, say: (text: string, seconds?: number) => void) {
  const random = seeded(4242);
  const crystals: Crystal[] = [];
  const dens: Den[] = [];
  const long = along(0, 0, TRAIL).long;
  nav.search(START.x, START.z);

  const canStand = (x: number, z: number) => nav.isOpen(x, z) && nav.isReachable(x, z);
  const put = (x: number, z: number, worth: number, floor = heightAt(x, z)) => {
    const y = floor + (worth > 1 ? 1.5 : 1);
    crystals.push({ x, y, z, worth, taken: false, at: new THREE.Vector3(x, y, z), pull: 0 });
  };
  const kindsFor = (count: number, part: number): SkeletonKind[] =>
    Array.from({ length: count }, (_, i) => {
      const r = random();
      if (part > 0.25 && i === 0 && r < 0.75) return 'mage';
      if (part > 0.45 && i === 1 && r < 0.5) return 'warrior';
      return r < 0.12 + part * 0.2 ? 'rogue' : 'minion';
    });
  const den = (x: number, z: number, r: number, kinds: SkeletonKind[]) => dens.push({ x, z, r, kinds, isAwake: false, queue: [], timer: 0 });

  // The big ones, where there is a weapon to help
  DENS.big.forEach(({ count, warriors, mages, at }) => {
    put(at[0], at[1], 5);
    den(at[0], at[1], 13, [...Array<SkeletonKind>(mages).fill('mage'), ...Array<SkeletonKind>(warriors).fill('warrior'), ...kindsFor(count, 0)]);
  });
  // The small ones, now on one side of the trail and now on the other
  let side = 1;
  for (let at = 14; at < long - 34; at += DENS.apart) {
    const p = pointOn(TRAIL, at);
    side = -side;
    // As far out as there is room for, but not as far every time
    for (let out = random(11, 19), tries = 0; tries < 24; tries++, out -= 0.7) {
      const s = tries < 12 ? side : -side;
      const o = tries < 12 ? out : out + 8.4;
      const x = p.x - p.dz * o * s;
      const z = p.z + p.dx * o * s;
      if (o < 5 || !canStand(x, z) || Math.hypot(x, z) > 74 || (isInner(x, z) !== isInner(p.x, p.z) && z < 40) || edgeDistance(x, z) < 4.5 || crystals.some((c) => Math.hypot(c.x - x, c.z - z) < 8)) continue;
      put(x, z, 1);
      const part = at / long;
      den(x, z, 11, kindsFor(Math.round(DENS.first + part * DENS.more), part));
      if (s !== side) side = s;
      break;
    }
  }
  // Those who guard the church
  den(-1, 20, 13, [...Array<SkeletonKind>(3).fill('mage'), ...Array<SkeletonKind>(4).fill('warrior'), ...kindsFor(17, 0.1)]);

  const material = new THREE.MeshBasicNodeMaterial();
  material.fog = false;
  const facet: any = (normalWorld as any).dot(vec3(-0.4, 0.75, -0.5)).mul(0.5).add(0.5);
  const rim: any = (float(1) as any).sub((normalView as any).dot(positionViewDirection).max(0)).pow(2);
  material.colorNode = (vec3(1) as any).mul(facet.pow(2).mul(1.7).add(0.35).add(rim.mul(1.6)));
  const mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.36, 0).scale(0.8, 1.55, 0.8), material, crystals.length);
  mesh.frustumCulled = false;
  crystals.forEach((c, i) => mesh.setColorAt(i, new THREE.Color(...(c.worth > 1 ? [1.9, 0.5, 2.6] : [0.25, 1.6, 2.2]))));
  scene.add(mesh);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let clock = 0;
  let streak = 0;
  let streakTimer = 0;
  let home = START;
  const guards = new Set<Skeleton>();

  const strengthen = () => {
    const gift = STRONGER.gifts[journey.level % STRONGER.gifts.length];
    journey.level++;
    if (gift === 'arrows') bow.max += STRONGER.arrows;
    else if (gift === 'life') hero.maxHp += STRONGER.life;
    else hero.power += STRONGER.sword;
    bow.arrows = bow.max;
    hero.hp = hero.maxHp;
    say(gift === 'arrows' ? `Starkare! ${STRONGER.arrows} pilar till` : gift === 'life' ? 'Starkare! Du tål mer' : 'Starkare! Svärdet biter hårdare', 3.5);
    audio.bell(1);
    for (let i = 0; i < 40; i++) {
      const a = rand(0, 6.3);
      fx.puff({ x: hero.pos.x + Math.sin(a), y: hero.pos.y + 0.2, z: hero.pos.z + Math.cos(a), vx: Math.sin(a), vy: rand(2, 7), vz: Math.cos(a), size: rand(0.1, 0.22), grow: -0.1, life: rand(0.5, 1), r: 4.5, g: 3, b: 1, alpha: 1, heat: 1, drag: 1.2 });
    }
  };
  const take = (c: Crystal) => {
    c.taken = true;
    const before = Math.floor(journey.points / STRONGER.every);
    journey.points += c.worth;
    streak = streakTimer > 0 ? streak + 1 : 0;
    streakTimer = 2.2;
    audio.chime(streak, c.worth > 1);
    const [r, g, b] = c.worth > 1 ? [3.6, 1, 5] : [0.6, 3.2, 4.4];
    for (let i = 0; i < (c.worth > 1 ? 34 : 12); i++) {
      const a = rand(0, 6.3);
      const s = rand(1, c.worth > 1 ? 7 : 3.5);
      fx.puff({ x: c.at.x, y: c.at.y, z: c.at.z, vx: Math.sin(a) * s, vy: rand(1, 6), vz: Math.cos(a) * s, size: rand(0.08, 0.2), grow: -0.1, life: rand(0.4, 0.9), r, g, b, alpha: 1, heat: 1, drag: 1.5 });
    }
    if (Math.floor(journey.points / STRONGER.every) > before) strengthen();
  };

  const journey = {
    crystals, dens,
    points: 0,
    total: crystals.reduce((sum, c) => sum + c.worth, 0),
    level: 0,
    deaths: 0,
    isDone: false,
    guards: -1, // Left at the church, or -1 before they have woken
    get goal(): string {
      const way = along(hero.pos.x, hero.pos.z, TRAIL).at;
      if (journey.guards > 0) return `${journey.guards} vakter kvar`;
      if (journey.guards === 0) return 'Vägen är fri. Gå in i kyrkan';
      return way < 12 ? 'Kyrkan ligger där uppe. Hitta vägen runt berget' : '';
    },
    begin() {
      for (const c of crystals) Object.assign(c, { taken: false, pull: 0 }), c.at.set(c.x, c.y, c.z);
      for (const d of dens) Object.assign(d, { isAwake: false, queue: [] });
      for (const l of scenery.posts) l.isLit = false;
      Object.assign(journey, { points: 0, level: 0, deaths: 0, isDone: false, guards: -1 });
      hero.maxHp = HERO.hp;
      hero.power = HERO.swingDamage;
      bow.max = BOW.arrows;
      home = START;
      weapons.reset();
      scenery.restore();
      hero.reset(START);
      bow.reset();
    },
    /** Back to the last lantern. What one has taken stays taken, and those who woke lie down again. */
    restart() {
      journey.deaths++;
      horde.list.length = 0;
      for (const d of dens) {
        if (d.isAwake && crystals.some((c) => !c.taken && Math.hypot(c.x - d.x, c.z - d.z) < 1)) d.isAwake = false;
        d.queue = [];
      }
      // Nobody gets past those at the church
      dens[dens.length - 1].isAwake = false;
      journey.guards = -1;
      weapons.reset();
      hero.reset(home);
      bow.reset();
    },
    update(dt: number, isPlaying: boolean) {
      clock += dt;
      streakTimer -= dt;
      for (const l of scenery.posts) {
        l.lamp.power += ((l.isLit ? 1.7 : 0.28) - l.lamp.power) * damp(3, dt);
        if (!isPlaying || l.isLit || hero.dead || Math.hypot(l.x - hero.pos.x, l.z - hero.pos.z) > 6.5) continue;
        l.isLit = true;
        const way = pointOn(TRAIL, along(l.x, l.z, TRAIL).at);
        home = { x: way.x, z: way.z, yaw: Math.atan2(way.dx, way.dz) };
        hero.hp = hero.maxHp;
        bow.arrows = bow.max;
        audio.play('latch', l.x, l.z, 0.8, 0.8);
        audio.bell(1);
        say('Lyktan tänds. Hit kommer du tillbaka om du faller', 3.5);
      }
      if (isPlaying && !hero.dead) {
        dens.forEach((d, i) => {
          const away = Math.hypot(d.x - hero.pos.x, d.z - hero.pos.z);
          // Those on the other side of the edge neither hear nor see
          // Nobody sneaks past those at the church
          const isPassing = i === dens.length - 1 && hero.pos.z < 24;
          if (!d.isAwake && (away < d.r || isPassing) && isInner(d.x, d.z) === isInner(hero.pos.x, hero.pos.z)) {
            d.isAwake = true;
            d.queue = [...d.kinds];
            if (i === dens.length - 1) guards.clear();
            d.timer = 0.2;
            const text = i < DENS.big.length ? DENS.big[i].say : i === dens.length - 1 ? 'De vaktar kyrkan. Porten öppnas när de är borta!' : '';
            if (!text) return;
            say(text, 4);
            audio.bell(1);
            night.lightning();
            audio.thunder();
          }
          d.timer -= dt;
          if (!d.queue.length || d.timer > 0) return;
          d.timer = rand(0.1, 0.32);
          const wide = i < DENS.big.length || i === dens.length - 1;
          for (let tries = 0; tries < 12; tries++) {
            const a = rand(0, Math.PI * 2);
            const far = rand(2, wide ? 20 : 7);
            const x = d.x + Math.sin(a) * far;
            const z = d.z + Math.cos(a) * far;
            if (Math.hypot(x - hero.pos.x, z - hero.pos.z) < 5 || !canStand(x, z) || isInner(x, z) !== isInner(d.x, d.z)) continue;
            const s = horde.spawn(d.queue.shift()!, x, z, true);
            if (s && i === dens.length - 1) guards.add(s);
            break;
          }
        });
        const last = dens[dens.length - 1];
        journey.guards = last.isAwake ? last.queue.length + horde.list.filter((s) => guards.has(s)).length : -1;
        // The door is not opened with the dead at one's heels
        if (journey.guards === 0 && Math.hypot(hero.pos.x - CHURCH.x, hero.pos.z - CHURCH.z - 8) < 3.2) journey.isDone = true;
      }
      // Whoever is left behind lies down again
      let hasFled = false;
      for (let i = horde.list.length - 1; i >= 0; i--) {
        const k = horde.list[i];
        if (k.state === 'spawn' || Math.hypot(k.x - hero.pos.x, k.z - hero.pos.z) < DENS.leash) continue;
        fx.dirt(k.x, k.y, k.z, 4);
        horde.list.splice(i, 1);
        // Running from the guards is not to beat them: they are all back the next time
        if (guards.has(k)) hasFled = true;
      }
      if (hasFled) {
        for (let i = horde.list.length - 1; i >= 0; i--) if (guards.has(horde.list[i])) horde.list.splice(i, 1);
        Object.assign(dens[dens.length - 1], { isAwake: false, queue: [] });
        journey.guards = -1;
      }
      crystals.forEach((c, i) => {
        if (c.taken) return void mesh.setMatrixAt(i, m.makeScale(0, 0, 0));
        const d = Math.hypot(c.at.x - hero.pos.x, c.at.y - hero.pos.y - 1, c.at.z - hero.pos.z);
        if (isPlaying && !hero.dead && d < 3) c.pull = Math.min(1, c.pull + dt * 3);
        if (c.pull > 0) {
          c.at.lerp(v.set(hero.pos.x, hero.pos.y + 1, hero.pos.z), damp(4 + c.pull * 16, dt));
          if (d < 0.8) take(c);
        }
        q.setFromAxisAngle(up, clock * 1.6 + i);
        v.setScalar((c.worth > 1 ? 2.3 : 1.25) * (1 - c.pull * 0.4));
        mesh.setMatrixAt(i, m.compose(spot.set(c.at.x, c.at.y + Math.sin(clock * 2.2 + i) * 0.14, c.at.z), q, v));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
  return journey;
}
export type Journey = ReturnType<typeof createJourney>;
