import * as THREE from 'three/webgpu';
import { color, float, mix, mx_noise_float, positionWorld, smoothstep as sstep, attribute, normalWorld } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadModel, moonRim, type Model } from './assets';
import { CHURCH, cliffAt, CLIFFS, COURSES, CRYPT, heightAt, PILLAR, MOON_DIR, pathDistance, WEAPON_SPOTS, WORLD_RADIUS, YARD } from './layout';
import type { Collider, Nav } from './nav';
import { seeded } from './util';

export type Rubble = 'stone' | 'wood' | 'iron';

/** Something standing on the map that an explosion can take away. */
interface Prop {
  model: string;
  index: number;
  x: number;
  y: number;
  z: number;
  size: number;
  rubble: Rubble;
  toughness: number;
  colliders: Collider[];
  gone: boolean;
}

interface Spec {
  file: string;
  r?: number; // Collider
  rubble?: Rubble; // Can be destroyed
  toughness?: number;
  shadow?: boolean;
}

const g = (name: string) => `graveyard/${name}.gltf`;
const f = (name: string) => `forest/${name}_Color1.gltf`;
const SPECS: Record<string, Spec> = {
  grave_A: { file: g('grave_A'), r: 0.75, rubble: 'stone', toughness: 5 },
  grave_B: { file: g('grave_B'), r: 0.75, rubble: 'stone', toughness: 5 },
  grave_broken: { file: g('grave_A_destroyed'), r: 0.75, rubble: 'stone', toughness: 4 },
  gravestone: { file: g('gravestone'), r: 0.55, rubble: 'stone', toughness: 3 },
  marker_A: { file: g('gravemarker_A'), r: 0.3, rubble: 'wood', toughness: 1 },
  marker_B: { file: g('gravemarker_B'), r: 0.3, rubble: 'wood', toughness: 1 },
  mound: { file: g('floor_dirt_small') },
  fence: { file: g('fence'), rubble: 'iron', toughness: 4 },
  fence_broken: { file: g('fence_broken'), rubble: 'iron', toughness: 2 },
  pillar: { file: g('fence_pillar'), r: 0.4, rubble: 'stone', toughness: 7 },
  arch: { file: g('arch') },
  crypt: { file: g('crypt') },
  shrine: { file: g('shrine_candles'), r: 0.7 },
  coffin: { file: g('coffin'), r: 1.1, rubble: 'wood', toughness: 3 },
  bench: { file: g('bench'), r: 0.6, rubble: 'wood', toughness: 2 },
  lantern: { file: g('post_lantern'), r: 0.3 },
  jack: { file: g('pumpkin_orange_jackolantern'), r: 0.6 },
  pumpkin: { file: g('pumpkin_orange'), r: 0.4, rubble: 'wood', toughness: 1 },
  path_A: { file: g('path_A'), shadow: false },
  path_B: { file: g('path_B'), shadow: false },
  path_C: { file: g('path_C'), shadow: false },
  path_D: { file: g('path_D'), shadow: false },
  dead_L: { file: g('tree_dead_large'), r: 0.45, rubble: 'wood', toughness: 6 },
  dead_M: { file: g('tree_dead_medium'), r: 0.35, rubble: 'wood', toughness: 5 },
  autumn_L: { file: g('tree_pine_orange_large'), r: 0.5, rubble: 'wood', toughness: 7 },
  autumn_M: { file: g('tree_pine_yellow_medium'), r: 0.45, rubble: 'wood', toughness: 6 },
  oak: { file: f('Tree_2_D'), r: 0.6, rubble: 'wood', toughness: 8 },
  oak_S: { file: f('Tree_2_C'), r: 0.5, rubble: 'wood', toughness: 7 },
  pine_S: { file: f('Tree_4_A'), r: 0.4, rubble: 'wood', toughness: 5 },
  pine_M: { file: f('Tree_4_B'), r: 0.45, rubble: 'wood', toughness: 6 },
  pine_L: { file: f('Tree_4_C'), r: 0.55, rubble: 'wood', toughness: 8 },
  bare_L: { file: f('Tree_Bare_2_C'), r: 0.4, rubble: 'wood', toughness: 6 },
  bare_M: { file: f('Tree_Bare_2_B'), r: 0.35, rubble: 'wood', toughness: 5 },
  bush: { file: f('Bush_4_D'), shadow: false },
  grass: { file: f('Grass_1_A_Singlesided'), shadow: false },
  grass_B: { file: f('Grass_1_C_Singlesided'), shadow: false },
  rock: { file: f('Rock_3_N'), r: 0.9 },
  rock_B: { file: f('Rock_3_G'), r: 0.7 },
  church: { file: 'medieval/building_church_blue.gltf' },
  home_A: { file: 'medieval/building_home_A_blue.gltf' },
  home_B: { file: 'medieval/building_home_B_blue.gltf' },
  ruin: { file: 'medieval/building_destroyed.gltf' },
};

const STANDABLE = new Set(['grave_A', 'grave_B', 'grave_broken', 'gravestone', 'marker_A', 'marker_B', 'fence', 'fence_broken', 'pillar', 'shrine', 'coffin', 'bench', 'jack', 'pumpkin']);

export interface Lamp {
  x: number;
  y: number;
  z: number;
  color: number;
  power: number;
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

export async function createScenery(scene: THREE.Scene, nav: Nav) {
  const random = seeded(1879);
  const models: Record<string, Model> = {};
  await Promise.all(Object.entries(SPECS).map(async ([name, spec]) => (models[name] = await loadModel(spec.file))));

  // ------------------------------------------------------------ Ground
  const span = 260;
  const ground = new THREE.PlaneGeometry(span, span, 380, 380).rotateX(-Math.PI / 2);
  const pos = ground.attributes.position;
  const trail = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
    trail[i] = pathDistance(pos.getX(i), pos.getZ(i));
    for (const c of CLIFFS)
      for (const [rx, rz] of c.ramps) {
        const along = (pos.getX(i) - c.x) * rx + (pos.getZ(i) - c.z) * rz;
        if (along > c.r - 3 && along < c.r + 16) trail[i] = Math.min(trail[i], 0.7 + Math.abs((pos.getX(i) - c.x) * rz - (pos.getZ(i) - c.z) * rx));
      }
  }
  ground.setAttribute('trail', new THREE.BufferAttribute(trail, 1));
  ground.computeVertexNormals();
  const soil = new THREE.MeshLambertNodeMaterial();
  const at = positionWorld.xz;
  const patches: any = mx_noise_float(at.mul(0.09)).mul(0.5).add(0.5);
  const grain: any = mx_noise_float(at.mul(1.7)).mul(0.5).add(0.5);
  const grass = mix(color('#2c4034'), color('#4c5e38'), patches);
  const earth = mix(color('#393839'), color('#57504c'), grain);
  const bare: any = sstep(0.62, 0.78, patches.add(grain.mul(0.12)));
  const road: any = float(1).sub(sstep(1.2, 3.1, (attribute('trail', 'float') as any).add(grain.mul(1.6))));
  // Bare rock where it is steep, in layers
  const steep: any = float(1).sub(sstep(0.62, 0.86, normalWorld.y));
  const layer: any = positionWorld.y.mul(2.1).add(patches.mul(3)).sin().mul(0.5).add(0.5);
  const stone = mix(color('#3f4558'), color('#737b91'), layer.mul(0.7).add(grain.mul(0.4)));
  soil.colorNode = mix(mix(grass, earth, bare.max(road)), stone, steep).mul(grain.mul(0.35).add(0.8));
  soil.emissiveNode = moonRim(0.08);
  const floor = new THREE.Mesh(ground, soil);
  floor.receiveShadow = true;
  scene.add(floor);

  // ------------------------------------------------------------ What stands on it
  const placed: Record<string, THREE.Matrix4[]> = {};
  const props: Prop[] = [];
  const lamps: Lamp[] = [];
  const spin = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const taken: { x: number; z: number; r: number }[] = [
    { x: 0, z: 0, r: 4 },
    ...WEAPON_SPOTS.map((w) => ({ x: w.x, z: w.z, r: 4 })),
    ...COURSES.flatMap((c) => c.steps.map(([x, z]) => ({ x, z, r: 2 }))),
    ...CLIFFS.flatMap((c) => [{ x: c.x, z: c.z, r: c.r + 2.6 }, ...c.ramps.flatMap(([rx, rz]) => [3, 6, 9, 12, 15, 17].map((d) => ({ x: c.x + rx * (c.r + d), z: c.z + rz * (c.r + d), r: 3 })))]),
  ];
  const isFree = (x: number, z: number, r: number) => !taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r);

  const topOf = (model: string, y: number, scale: number) => {
    if (!STANDABLE.has(model)) return undefined;
    const g = models[model].geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    return y + g.boundingBox!.max.y * scale;
  };
  const place = (model: string, x: number, z: number, rot = 0, scale = 1, sink = 0, tilt = 0): Prop => {
    const spec = SPECS[model];
    const y = heightAt(x, z) - sink;
    spin.setFromEuler(new THREE.Euler(tilt, rot, tilt * 0.6, 'YXZ'));
    const list = (placed[model] ??= []);
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), spin, new THREE.Vector3().setScalar(scale)));
    const prop: Prop = {
      model, index: list.length - 1, x, y, z, gone: false,
      size: scale, rubble: spec.rubble ?? 'stone', toughness: spec.toughness ?? Infinity,
      colliders: spec.r ? [nav.add(x, z, spec.r * scale, topOf(model, y, scale))] : [],
    };
    if (spec.rubble) props.push(prop);
    return prop;
  };
  /** A row of colliders along something long. */
  const wall = (prop: Prop | null, x: number, z: number, rot: number, length: number, r: number, top?: number) => {
    const n = Math.max(1, Math.ceil(length / r));
    for (let i = 0; i < n; i++) {
      const t = ((i + 0.5) / n - 0.5) * length;
      const c = nav.add(x + Math.cos(rot) * t, z - Math.sin(rot) * t, r, prop ? topOf(prop.model, prop.y, prop.size) : top);
      prop?.colliders.push(c);
    }
  };
  const box = (x: number, z: number, rot: number, w: number, d: number, top?: number) => {
    const r = Math.min(w, d) / 2;
    const long = Math.max(w, d) - r * 2;
    wall(null, x, z, w >= d ? rot : rot + Math.PI / 2, Math.max(long, 0.1), r, top);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const lx = sx * (w / 2 - 0.5);
        const lz = sz * (d / 2 - 0.5);
        nav.add(x + Math.cos(rot) * lx + Math.sin(rot) * lz, z - Math.sin(rot) * lx + Math.cos(rot) * lz, 0.6, top);
      }
    taken.push({ x, z, r: Math.max(w, d) / 2 + 1 });
  };
  const lantern = (x: number, z: number, rot: number) => {
    place('lantern', x, z, rot);
    taken.push({ x, z, r: 1 });
    lamps.push({ x: x + Math.sin(rot), y: heightAt(x, z) + 2.35, z: z + Math.cos(rot), color: 0xff9a3c, power: 1 });
  };

  // The fence, with a gate on every side
  for (let side = 0; side < 4; side++) {
    const rot = (side * Math.PI) / 2;
    const to = (along: number, out: number) => ({ x: Math.cos(rot) * along + Math.sin(rot) * out, z: -Math.sin(rot) * along + Math.cos(rot) * out });
    for (let i = -6; i < 6; i++) {
      const along = i * 4 + 2;
      const p = to(along, YARD);
      if (Math.abs(along) < 3) continue;
      const isBroken = random() < 0.22;
      const piece = place(isBroken ? 'fence_broken' : 'fence', p.x, p.z, rot, 1, 0.05);
      wall(piece, p.x, p.z, rot, 4, 0.4);
    }
    const corner = to(YARD, YARD);
    place('pillar', corner.x, corner.z, rot);
    const gate = to(0, YARD);
    place('arch', gate.x, gate.z, rot, 1.35);
    for (const s of [-1, 1]) {
      const foot = to(s * 2.45, YARD);
      nav.add(foot.x, foot.z, 0.6);
      wall(null, to(s * 3.4, YARD).x, to(s * 3.4, YARD).z, rot, 1.2, 0.4);
      const light = to(s * 3.4, YARD - 2);
      if (s > 0) lantern(light.x, light.z, rot + Math.PI / 2);
    }
    taken.push({ ...gate, r: 3 });
  }

  // Buildings
  const crypt = CRYPT;
  place('crypt', crypt.x, crypt.z, 0);
  // Its roof, felt from above
  const ray = new THREE.Raycaster();
  const roofMesh = new THREE.Mesh(models.crypt.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const roof = { x: crypt.x - 3, z: crypt.z - 4, step: 0.25, columns: 25, heights: [] as number[] };
  for (let k = 0; k < 33; k++)
    for (let i = 0; i < 25; i++) {
      ray.set(new THREE.Vector3(-3 + i * 0.25, 20, -4 + k * 0.25), new THREE.Vector3(0, -1, 0));
      const hit = ray.intersectObject(roofMesh)[0];
      roof.heights.push(heightAt(crypt.x, crypt.z) + (hit ? hit.point.y : 0));
    }
  nav.roofs.push(roof);
  const eave = Math.min(...roof.heights.filter((h) => h > 3));
  box(crypt.x, crypt.z, 0, 6, 8, eave);
  lamps.push({ x: crypt.x, y: 2.4, z: crypt.z + 5.4, color: 0x59ff9c, power: 1.1 });
  place('church', CHURCH.x, CHURCH.z, CHURCH.rot, 12);
  box(CHURCH.x, CHURCH.z, CHURCH.rot, 11, 13);
  lamps.push({ x: CHURCH.x + Math.sin(CHURCH.rot) * 9, y: heightAt(CHURCH.x, CHURCH.z) + 3, z: CHURCH.z + Math.cos(CHURCH.rot) * 9, color: 0xffa148, power: 1.7 });
  for (const [model, x, z, rot] of [
    ['home_A', 46, -10, -1.2], ['home_B', 54, 11, -2], ['ruin', 40, 17, 0.7], ['home_A', 60, -5, -1.7], ['ruin', 61, -21, 2],
  ] as const) {
    place(model, x, z, rot, 8, 0.15);
    box(x, z, rot, 6, 6);
  }
  lantern(33, -2.8, 0);
  lantern(47, 2.8, Math.PI);
  lantern(-30, -1, 0);
  lantern(-15, -39, 0.8);
  lantern(3, 35, -Math.PI / 2);

  // Boulders along the foot of the cliffs, and small ones on the edge
  for (const c of CLIFFS) {
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + random(-0.1, 0.1);
      const isFoot = i % 2 === 0;
      const d = c.r + (isFoot ? random(1.9, 2.6) : random(-0.5, 0.1));
      const x = c.x + Math.cos(a) * d;
      const z = c.z + Math.sin(a) * d;
      const isInWay = COURSES.some((q) => q.steps.some((p) => Math.hypot(p[0] - x, p[1] - z) < 3)) || c.ramps.some(([rx, rz]) => Math.cos(a) * rx + Math.sin(a) * rz > 0.75) || (!isFoot && Math.cos(a) * c.face[0] + Math.sin(a) * c.face[1] > 0.3);
      if (!isInWay) place(random() < 0.6 ? 'rock' : 'rock_B', x, z, random(0, 6), isFoot ? random(0.8, 1.4) : random(0.25, 0.45), 0.3);
    }
    lantern(c.x + c.ramps[0][0] * (c.r + 15) + c.ramps[0][1] * 2.8, c.z + c.ramps[0][1] * (c.r + 15) + c.ramps[0][0] * 2.8, 0);
    for (let i = 0; i < 24; i++) {
      const a = random(0, 6.28);
      const d = random(2, c.r - 0.8);
      place(random() < 0.5 ? 'grass' : 'grass_B', c.x + Math.cos(a) * d, c.z + Math.sin(a) * d, a, random(0.5, 1), 0.02);
    }
  }

  // Pillars to jump between
  const pillars: THREE.BufferGeometry[] = [];
  for (const { steps } of COURSES)
    for (const [x, z, top] of steps) {
      const y = heightAt(x, z);
      const h = top - y;
      const part = (geometry: THREE.BufferGeometry, hex: string, at: number) => {
        const g = geometry.toNonIndexed();
        g.rotateY(random(0, 1)).translate(x, y + at, z);
        const c = new THREE.Color(hex);
        const tint = new Float32Array(g.attributes.position.count * 3);
        for (let i = 0; i < tint.length; i += 3) c.toArray(tint, i);
        g.setAttribute('color', new THREE.BufferAttribute(tint, 3));
        g.computeVertexNormals();
        pillars.push(g);
      };
      const layers = Math.max(1, Math.round(h / 1.6));
      for (let i = 0; i < layers; i++) {
        const tall = h / layers;
        part(new THREE.CylinderGeometry(PILLAR - 0.16 + random(-0.05, 0.05), PILLAR + 0.02, tall + 0.6, 8), i % 2 ? '#5d6479' : '#6d758b', tall * (i + 0.5) - 0.45);
      }
      part(new THREE.CylinderGeometry(PILLAR + 0.06, PILLAR + 0.12, 0.32, 8), '#8f98ae', h - 0.16);
      nav.add(x, z, PILLAR, y + h);
    }
  const pillarMaterial = new THREE.MeshLambertNodeMaterial({ vertexColors: true });
  pillarMaterial.emissiveNode = moonRim(0.7);
  const pillarMesh = new THREE.Mesh(mergeGeometries(pillars)!, pillarMaterial);
  pillarMesh.castShadow = pillarMesh.receiveShadow = true;
  scene.add(pillarMesh);

  // Graves in rows, never quite straight
  const graves: { x: number; z: number }[] = [];
  for (let gx = -20; gx <= 20; gx += 5)
    for (let gz = -19; gz <= 20; gz += 5.6) {
      const x = gx + random(-0.5, 0.5);
      const z = gz + random(-0.4, 0.4);
      if (pathDistance(x, z) < 3 || !isFree(x, z, 1.4) || random() < 0.1) continue;
      const kind = random();
      const model = kind < 0.26 ? 'grave_A' : kind < 0.5 ? 'grave_B' : kind < 0.62 ? 'grave_broken' : kind < 0.82 ? 'gravestone' : kind < 0.91 ? 'marker_A' : 'marker_B';
      place(model, x, z, random(-0.13, 0.13), 1, 0.05, random(-0.07, 0.07));
      place('mound', x, z + 1.7, random(-0.1, 0.1), 1, -0.06);
      graves.push({ x, z: z + 1.8 });
      taken.push({ x, z, r: 1.2 }, { x, z: z + 1.7, r: 1.2 });
    }

  const scatter = (names: string[], count: number, lo: number, hi: number, room: number, scale: [number, number], accept: (x: number, z: number, d: number) => boolean) => {
    for (let i = 0, tries = 0; i < count && tries < count * 25; tries++) {
      const a = random(0, Math.PI * 2);
      const d = Math.sqrt(random(lo * lo, hi * hi));
      const x = Math.cos(a) * d;
      const z = Math.sin(a) * d;
      if (!accept(x, z, d) || (room && !isFree(x, z, room))) continue;
      place(names[Math.floor(random(0, names.length))], x, z, random(0, Math.PI * 2), random(...scale), 0.02);
      if (room) taken.push({ x, z, r: room });
      i++;
    }
  };
  const isOutside = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) > YARD + 2.5;
  const isInside = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(z)) < YARD - 1.5;
  const clearings = (x: number, z: number) => Math.sin(x * 0.11 + 2) * Math.cos(z * 0.13 - 1);
  const offRoad = (x: number, z: number, d = 3.6) => pathDistance(x, z) > d;
  /** In front of a weapon on a cliff, where it needs to see. */
  const inSight = (x: number, z: number) =>
    CLIFFS.some((c) => {
      const d = Math.hypot(x - c.x, z - c.z);
      return d < 34 && ((x - c.x) * c.face[0] + (z - c.z) * c.face[1]) / d > 0.8;
    });
  const nearChurch = (x: number, z: number) => Math.hypot(x - CHURCH.x, z - CHURCH.z) < 21;

  scatter(['dead_L', 'dead_M'], 9, 5, 32, 1.6, [1, 1.35], (x, z) => isInside(x, z) && offRoad(x, z, 2.5));
  scatter(['shrine', 'coffin', 'bench', 'jack', 'pumpkin'], 20, 5, 32, 1.2, [0.95, 1.05], (x, z) => isInside(x, z) && offRoad(x, z, 2.2));
  scatter(['oak', 'oak_S', 'pine_M', 'pine_L', 'pine_L', 'bare_L', 'autumn_L', 'autumn_M'], 330, 26, WORLD_RADIUS, 1.3, [1, 1.6], (x, z, d) =>
    isOutside(x, z) && offRoad(x, z) && !nearChurch(x, z) && !inSight(x, z) && clearings(x, z) < (d - 30) / 60);
  scatter(['bare_M', 'dead_L', 'dead_M', 'bare_L', 'pine_S'], 60, 26, WORLD_RADIUS, 1.1, [1, 1.5], (x, z) => isOutside(x, z) && offRoad(x, z) && !nearChurch(x, z) && !inSight(x, z));
  scatter(['gravestone', 'marker_A', 'grave_broken'], 16, 30, 72, 1.2, [0.9, 1.1], (x, z) => isOutside(x, z) && offRoad(x, z, 2.5));
  scatter(['rock', 'rock_B'], 26, 26, WORLD_RADIUS, 1.4, [0.8, 1.7], (x, z) => isOutside(x, z) && offRoad(x, z));
  // A wall of forest that nobody gets through
  scatter(['pine_L', 'pine_M', 'oak', 'bare_L', 'pine_L'], 420, WORLD_RADIUS + 1, WORLD_RADIUS + 24, 1, [1.2, 2], () => true);
  scatter(['bush'], 190, YARD, WORLD_RADIUS, 0, [0.9, 1.9], (x, z) => isOutside(x, z) && offRoad(x, z, 3) && isFree(x, z, 0.4));
  scatter(['bush'], 16, 6, 32, 0, [0.6, 0.95], (x, z) => isInside(x, z) && offRoad(x, z, 2.6) && isFree(x, z, 0.5));
  scatter(['grass', 'grass_B'], 2600, 3, WORLD_RADIUS, 0, [0.6, 1.15], (x, z) => offRoad(x, z, 1.8) && isFree(x, z, -0.4) && cliffAt(x, z) < 0.02);

  // Stones on the roads
  for (let i = 0; i < 260; i++) {
    const along = random(2, 26);
    const s = random(-1.5, 1.5);
    const side = Math.floor(random(0, 4)) * (Math.PI / 2);
    place(`path_${'ABCD'[Math.floor(random(0, 4))]}`, Math.cos(side) * along - Math.sin(side) * s, Math.sin(side) * along + Math.cos(side) * s, random(0, 6), random(0.7, 1.05), 0.04);
  }
  for (const p of placed.jack ?? []) {
    const v = new THREE.Vector3().setFromMatrixPosition(p);
    lamps.push({ x: v.x, y: v.y + 0.9, z: v.z, color: 0xff7a1c, power: 0.6 });
  }
  for (const p of placed.shrine ?? []) {
    const v = new THREE.Vector3().setFromMatrixPosition(p);
    lamps.push({ x: v.x, y: v.y + 1.5, z: v.z, color: 0xffb060, power: 0.6 });
  }

  const meshes: Record<string, THREE.InstancedMesh> = {};
  for (const [name, matrices] of Object.entries(placed)) {
    const { geometry, material } = models[name];
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = SPECS[name].shadow !== false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    meshes[name] = mesh;
  }

  // The flames themselves
  const flame = new THREE.MeshBasicNodeMaterial();
  flame.colorNode = attribute('glow', 'vec3') as any;
  flame.fog = false;
  const bulb = new THREE.SphereGeometry(0.13, 10, 8);
  const glow = new Float32Array(lamps.length * 3);
  lamps.forEach((l, i) => new THREE.Color(l.color).multiplyScalar(7).toArray(glow, i * 3));
  bulb.setAttribute('glow', new THREE.InstancedBufferAttribute(glow, 3));
  const bulbs = new THREE.InstancedMesh(bulb, flame, lamps.length);
  lamps.forEach((l, i) => bulbs.setMatrixAt(i, new THREE.Matrix4().makeTranslation(l.x, l.y, l.z)));
  bulbs.frustumCulled = false;
  scene.add(bulbs);

  nav.search(0, 0);
  return {
    lamps,
    graves: graves.filter((p) => nav.isReachable(p.x, p.z)),
    /** Everything breakable within reach of a blast. */
    destroy(x: number, z: number, radius: number, power: number, onGone: (p: Prop) => void) {
      let changed = false;
      for (const p of props) {
        if (p.gone) continue;
        const d = Math.hypot(p.x - x, p.z - z);
        if (d > radius) continue;
        p.toughness -= power * (1.15 - d / radius);
        if (p.toughness > 0) continue;
        p.gone = true;
        for (const c of p.colliders) c.off = true;
        meshes[p.model].setMatrixAt(p.index, HIDDEN);
        meshes[p.model].instanceMatrix.needsUpdate = true;
        changed = true;
        onGone(p);
      }
      if (changed) nav.changed();
    },
    up, moon: MOON_DIR,
  };
}
export type Scenery = Awaited<ReturnType<typeof createScenery>>;
