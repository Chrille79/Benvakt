import * as THREE from 'three/webgpu';
import { color, float, mix, mx_noise_float, positionWorld, smoothstep as sstep, attribute, normalWorld } from 'three/tsl';
import { loadModel, moonRim, type Model } from './assets';
import { along, CHURCH, CRYPT, EDGE, edgeDistance, heightAt, inYard, isInner, MOON_DIR, pathDistance, pointOn, START, TRAIL, VILLAGE, WEAPON_SPOTS, WORLD_RADIUS, YARD } from './layout';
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
  whole: { toughness: number; matrix: THREE.Matrix4 };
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
  // The same kind of stones, but big: the edge of the height is stacked of them
  cliff_M: { file: f('Rock_3_M') },
  cliff_N: { file: f('Rock_3_N') },
  cliff_O: { file: f('Rock_3_O') },
  cliff_P: { file: f('Rock_3_P') },
  cliff_Q: { file: f('Rock_3_Q') },
  cliff_R: { file: f('Rock_3_R') },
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
  }
  ground.setAttribute('trail', new THREE.BufferAttribute(trail, 1));
  ground.computeVertexNormals();
  const soil = new THREE.MeshLambertNodeMaterial();
  const at = positionWorld.xz;
  const patches: any = mx_noise_float(at.mul(0.09)).mul(0.5).add(0.5);
  const grain: any = mx_noise_float(at.mul(1.7)).mul(0.5).add(0.5);
  const grass = mix(color('#1f4a2c'), color('#3f6f34'), patches);
  const earth = mix(color('#4a3222'), color('#7d5839'), grain);
  const bare: any = sstep(0.72, 0.88, patches.add(grain.mul(0.12))).mul(0.6);
  const road: any = float(1).sub(sstep(2.3, 3, (attribute('trail', 'float') as any).add(grain.mul(1.2))));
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
    { x: START.x, z: START.z, r: 5 },
    ...WEAPON_SPOTS.map((w) => ({ x: w.x, z: w.z, r: 4 })),
  ];
  const isFree = (x: number, z: number, r: number) => !taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r);

  const topOf = (model: string, y: number, scale: number) => {
    if (!STANDABLE.has(model)) return undefined;
    const g = models[model].geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    return y + g.boundingBox!.max.y * scale;
  };
  const place = (model: string, x: number, z: number, rot = 0, scale = 1, sink = 0, tilt = 0, floor = heightAt(x, z)): Prop => {
    const spec = SPECS[model];
    const y = floor - sink;
    spin.setFromEuler(new THREE.Euler(tilt, rot, tilt * 0.6, 'YXZ'));
    const list = (placed[model] ??= []);
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), spin, new THREE.Vector3().setScalar(scale)));
    const prop: Prop = {
      model, index: list.length - 1, x, y, z, gone: false,
      whole: { toughness: spec.toughness ?? Infinity, matrix: list[list.length - 1] },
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
  const lantern = (x: number, z: number, rot: number, hue = 0xff9a3c) => {
    place('lantern', x, z, rot);
    taken.push({ x, z, r: 1 });
    const lamp: Lamp = { x: x + Math.sin(rot), y: heightAt(x, z) + 2.35, z: z + Math.cos(rot), color: hue, power: 1 };
    lamps.push(lamp);
    return lamp;
  };

  // The edge of the height, stacked of stones
  const cliff = ['cliff_M', 'cliff_N', 'cliff_O', 'cliff_P', 'cliff_Q', 'cliff_R'];
  const edgeLong = along(0, 0, EDGE).long;
  for (let d = 0; d < edgeLong; d += 2.5) {
    const p = pointOn(EDGE, d);
    // Inwards is to the right of the way it goes
    const inX = -p.dz;
    const inZ = p.dx;
    const foot = heightAt(p.x - inX * 1.5, p.z - inZ * 1.5);
    const top = Math.max(heightAt(p.x + inX * 4, p.z + inZ * 4), foot + 3.4);
    // It gets lower where it ends, so that one sees that there is a way in
    const end = Math.min(1, (edgeLong - d) / 12);
    const rows = Math.max(1, Math.round((top - foot) / 2.7));
    for (let k = 0; k < rows; k++) {
      const part = rows > 1 ? k / (rows - 1) : 0;
      const o = -0.9 + part * 2 + random(-0.5, 0.5);
      const slide = random(-0.7, 0.7) + (k % 2 ? 1.25 : 0);
      const x = p.x + inX * o + p.dx * slide;
      const z = p.z + inZ * o + p.dz * slide;
      place(cliff[Math.floor(random(0, 6))], x, z, random(0, 6.28), random(1.15, 1.55) * (0.55 + 0.45 * end), 0, random(-0.2, 0.2), foot + 1.1 + (top - foot - 1.6) * part * end);
    }
    // Loose ones that have fallen down
    if (random() < 0.45) {
      const o = random(3.4, 5.5);
      const x = p.x - inX * o;
      const z = p.z - inZ * o;
      if (pathDistance(x, z) > 4 && Math.hypot(x, z) < WORLD_RADIUS) {
        place(random() < 0.5 ? 'rock' : 'rock_B', x, z, random(0, 6), random(0.4, 0.95), 0.1);
        taken.push({ x, z, r: 1 });
      }
    }
  }
  for (let d = 0; d < edgeLong; d += 1.3) {
    const p = pointOn(EDGE, d);
    nav.add(p.x, p.z, Math.min(2.5, 1 + (edgeLong - d) * 0.3));
  }

  // The fence, with a gate on every side
  for (let side = 0; side < 4; side++) {
    const rot = (side * Math.PI) / 2;
    const to = (at: number, out: number) => ({ x: YARD.x + Math.cos(rot) * at + Math.sin(rot) * out, z: YARD.z - Math.sin(rot) * at + Math.cos(rot) * out });
    for (let i = -4; i < 4; i++) {
      const p = to(i * 4 + 2, YARD.half);
      if (i === -1 || i === 0) continue;
      const isBroken = random() < 0.22;
      const piece = place(isBroken ? 'fence_broken' : 'fence', p.x, p.z, rot, 1, 0.05);
      wall(piece, p.x, p.z, rot, 4, 0.4);
    }
    const corner = to(YARD.half, YARD.half);
    place('pillar', corner.x, corner.z, rot);
    const gate = to(0, YARD.half);
    place('arch', gate.x, gate.z, rot, 1.35);
    for (const s of [-1, 1]) {
      const foot = to(s * 2.45, YARD.half);
      nav.add(foot.x, foot.z, 0.6);
      wall(null, to(s * 3.4, YARD.half).x, to(s * 3.4, YARD.half).z, rot, 1.2, 0.4);
      const light = to(s * 3.4, YARD.half - 2);
      if (s > 0 && side % 2) lantern(light.x, light.z, rot + Math.PI / 2);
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
  lamps.push({ x: crypt.x, y: heightAt(crypt.x, crypt.z) + 2.4, z: crypt.z + 5.4, color: 0x59ff9c, power: 1.1 });
  place('church', CHURCH.x, CHURCH.z, CHURCH.rot, 12);
  box(CHURCH.x, CHURCH.z, CHURCH.rot, 11, 13);
  lamps.push({ x: CHURCH.x + Math.sin(CHURCH.rot) * 9, y: heightAt(CHURCH.x, CHURCH.z) + 3, z: CHURCH.z + Math.cos(CHURCH.rot) * 9, color: 0xffa148, power: 1.7 });
  for (const [model, x, z, rot] of [
    ['home_A', 42, -17, 1.3], ['home_B', 63, -8, -1.7], ['ruin', 41, -4, 0.7], ['home_A', 62, -24, -2.3], ['ruin', 63, 8, 2], ['home_B', 38, -30, 0.6],
  ] as const) {
    place(model, x, z, rot, 8, 0.25);
    box(x, z, rot, 6, 6);
  }
  // Lanterns along the trail. They burn low until somebody comes by
  const TRAIL_LIGHT = 0xffc47a; // Pale, so that what is green stays green
  const posts = [24, 84, 146, 196, 254, 303, 338].map((d) => {
    const p = pointOn(TRAIL, d);
    const x = p.x + p.dz * 3.1;
    const z = p.z - p.dx * 3.1;
    return { x, z, isLit: false, lamp: lantern(x, z, Math.atan2(-p.dz, p.dx), TRAIL_LIGHT) };
  });

  // Graves in rows, never quite straight
  const graves: { x: number; z: number }[] = [];
  for (let gx = -12.5; gx <= 13; gx += 5)
    for (let gz = -12; gz <= 12; gz += 5.6) {
      const x = YARD.x + gx + random(-0.5, 0.5);
      const z = YARD.z + gz + random(-0.4, 0.4);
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
  // The last ones, on both sides of the slope up to the church
  for (let gz = 24; gz > -6; gz -= 5)
    for (const gx of [-12, -7, 6, 11, 16]) {
      const x = CHURCH.x + gx + random(-0.8, 0.8);
      const z = gz + random(-0.8, 0.8);
      if (edgeDistance(x, z) < 5 || !isFree(x, z, 1.2) || random() < 0.25) continue;
      place(random() < 0.4 ? 'grave_A' : random() < 0.6 ? 'gravestone' : 'marker_A', x, z, random(-0.2, 0.2), 1, 0.1, random(-0.08, 0.08));
      taken.push({ x, z, r: 1.2 });
    }

  const offRoad = (x: number, z: number, d = 3.6) => pathDistance(x, z) > d;
  const inVillage = (x: number, z: number, room = 0) => Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.r + room;
  /** Woods: not in the way of the church as one first sees it, and not in the graveyard, the village or on top of the cliff. */
  const view = Math.hypot(CHURCH.x - START.x, CHURCH.z - START.z);
  const inSight = (x: number, z: number) => {
    const t = ((x - START.x) * (CHURCH.x - START.x) + (z - START.z) * (CHURCH.z - START.z)) / view;
    const off = Math.abs((x - START.x) * (CHURCH.z - START.z) - (z - START.z) * (CHURCH.x - START.x)) / view;
    return t > -8 && t < 60 && off < 3 + t * 0.05;
  };
  const inWoods = (x: number, z: number) => !inYard(x, z, 2.5) && !inVillage(x, z) && !(z < 40 && isInner(x, z)) && edgeDistance(x, z) > 4.6;
  // Glades here and there, where one sees further
  const isGlade = (x: number, z: number) => Math.sin(x * 0.13 + 2) * Math.cos(z * 0.12 - 1) > 0.45;

  scatter(['dead_L', 'dead_M'], 5, 0, WORLD_RADIUS, 1.6, [1, 1.35], (x, z) => inYard(x, z, -2) && offRoad(x, z, 2.5));
  scatter(['shrine', 'coffin', 'bench', 'jack', 'pumpkin'], 12, 0, WORLD_RADIUS, 1.2, [0.95, 1.05], (x, z) => inYard(x, z, -2) && offRoad(x, z, 2.2));
  scatter(['jack', 'pumpkin', 'pumpkin', 'pumpkin'], 34, 0, WORLD_RADIUS, 0.9, [0.9, 1.5], (x, z) => Math.hypot(x - 27, z - 47) < 15 && offRoad(x, z, 2.4) && edgeDistance(x, z) > 5);
  scatter(['bench', 'pumpkin', 'jack', 'dead_M'], 14, 0, WORLD_RADIUS, 1.2, [0.9, 1.1], (x, z) => inVillage(x, z, -2) && offRoad(x, z, 2.4));
  scatter(['oak', 'oak_S', 'pine_M', 'pine_L', 'pine_L', 'oak', 'pine_M', 'pine_S'], 430, 0, WORLD_RADIUS, 1.35, [1, 1.6], (x, z) =>
    inWoods(x, z) && offRoad(x, z, 4) && !isGlade(x, z) && !inSight(x, z) && Math.hypot(x - 27, z - 47) > 14);
  scatter(['bare_M', 'dead_L', 'dead_M', 'bare_L', 'pine_S'], 45, 0, WORLD_RADIUS, 1.1, [1, 1.5], (x, z) => inWoods(x, z) && offRoad(x, z, 4) && !inSight(x, z));
  // A few on the height, but not in front of the church
  scatter(['pine_M', 'pine_S', 'dead_L', 'oak_S'], 26, 0, 60, 1.2, [0.9, 1.3], (x, z) => isInner(x, z) && edgeDistance(x, z) > 3.6 && Math.abs(x - CHURCH.x) > 11 && offRoad(x, z, 5));
  scatter(['bush'], 60, 0, 60, 0, [0.7, 1.4], (x, z) => isInner(x, z) && edgeDistance(x, z) > 2.4 && edgeDistance(x, z) < 5.5 && isFree(x, z, 0.3) && offRoad(x, z));
  scatter(['gravestone', 'marker_A', 'grave_broken'], 26, 0, 76, 1.2, [0.9, 1.1], (x, z) => inWoods(x, z) && offRoad(x, z, 4.2));
  scatter(['rock', 'rock_B'], 34, 0, WORLD_RADIUS, 1.4, [0.8, 1.7], (x, z) => inWoods(x, z) && offRoad(x, z));
  // A wall of forest that nobody gets through
  scatter(['pine_L', 'pine_M', 'oak', 'bare_L', 'pine_L'], 440, WORLD_RADIUS + 1, WORLD_RADIUS + 24, 1, [1.2, 2], () => true);
  scatter(['bush'], 260, 0, WORLD_RADIUS, 0, [0.9, 1.9], (x, z) => inWoods(x, z) && offRoad(x, z, 3) && isFree(x, z, 0.4));
  scatter(['grass', 'grass_B'], 3400, 0, WORLD_RADIUS, 0, [0.6, 1.25], (x, z) => offRoad(x, z, 2.6) && edgeDistance(x, z) > 2.6 && isFree(x, z, -0.4));

  // Stones on the trail where it goes through the graveyard, the village and up to the church
  const long = along(0, 0, TRAIL).long;
  for (let i = 0; i < 900; i++) {
    const p = pointOn(TRAIL, random(0, long));
    if (!inYard(p.x, p.z) && !inVillage(p.x, p.z, -6) && !(isInner(p.x, p.z) && p.z < 14)) continue;
    const s = random(-1.6, 1.6);
    const x = p.x - p.dz * s;
    const z = p.z + p.dx * s;
    place(`path_${'ABCD'[Math.floor(random(0, 4))]}`, x, z, random(0, 6), random(0.7, 1.05), 0.04);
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

  nav.search(START.x, START.z);
  return {
    lamps, posts,
    graves: graves.filter((p) => nav.isReachable(p.x, p.z)),
    /** Puts back what was blown away. */
    restore() {
      for (const p of props) {
        p.toughness = p.whole.toughness;
        if (!p.gone) continue;
        p.gone = false;
        for (const c of p.colliders) c.off = false;
        meshes[p.model].setMatrixAt(p.index, p.whole.matrix);
        meshes[p.model].instanceMatrix.needsUpdate = true;
      }
      nav.changed();
    },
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
