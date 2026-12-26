import * as THREE from 'three/webgpu';
import { color, float, mix, mx_noise_float, positionWorld, smoothstep as sstep, attribute, normalWorld } from 'three/tsl';
import { loadModel, moonRim, type Model } from './assets';
import { CHURCH, EMPTY_SPOTS, groundAt, GROVES, heightAt, HILL, inYard, MOON_DIR, offRoads, onField, pointOn, ROADS, streamAt, WEAPON_SPOTS, WORLD_RADIUS, YARD } from './layout';
import { createCrossings } from './crossings';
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
  const ground = new THREE.PlaneGeometry(span, span, 420, 420).rotateX(-Math.PI / 2);
  const pos = ground.attributes.position;
  const trail = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, groundAt(pos.getX(i), pos.getZ(i)));
    trail[i] = offRoads(pos.getX(i), pos.getZ(i));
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
  const road: any = float(1).sub(sstep(0, 1.1, (attribute('trail', 'float') as any).add(grain.mul(1.2))));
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
    { x: HILL.x, z: HILL.z, r: 4 },
    ...[...WEAPON_SPOTS, ...EMPTY_SPOTS].map((w) => ({ x: w.x, z: w.z, r: 4 })),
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
  const lantern = (x: number, z: number, rot: number, hue = 0xff9a3c) => {
    place('lantern', x, z, rot);
    taken.push({ x, z, r: 1 });
    const lamp: Lamp = { x: x + Math.sin(rot), y: heightAt(x, z) + 2.35, z: z + Math.cos(rot), color: hue, power: 1 };
    lamps.push(lamp);
    return lamp;
  };

  createCrossings(scene, random);
  // The graveyard, with a gate for every road. They light up when somebody is on the way out
  const along4 = (x: number, z: number, toX: number, toZ: number) => {
    const long = Math.hypot(toX - x, toZ - z);
    const n = Math.max(1, Math.round(long / 4));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      place(random() < 0.16 ? 'fence_broken' : 'fence', x + (toX - x) * t, z + (toZ - z) * t, -Math.atan2(toZ - z, toX - x), 1, 0.05);
    }
  };
  const [west, east, north, south] = [YARD.x - YARD.w, YARD.x + YARD.w, YARD.z - YARD.d, YARD.z + YARD.d];
  along4(west, north, east, north);
  along4(west, north, west, south);
  along4(east, north, east, south);
  let from = west;
  const gates = ROADS.map((r) => {
    const x = r.line[1][0];
    along4(from, south, x - 3, south);
    from = x + 3;
    place('arch', x, south, 0, 1.35);
    taken.push({ x, z: south, r: 4 });
    const lights = [-4.6, 4.6].map((o) => lantern(x + o, south + 1.5, 0, 0x7dffb0));
    for (const l of lights) l.power = 0.15;
    return lights;
  });
  along4(from, south, east, south);
  for (const [x, z] of [[west, north], [east, north], [west, south], [east, south]]) place('pillar', x, z, 0);

  // The church, and the last fence in front of it, with an arch for every road
  place('church', CHURCH.x, CHURCH.z, CHURCH.rot, 12);
  taken.push({ x: CHURCH.x, z: CHURCH.z, r: 11 });
  lamps.push({ x: CHURCH.x, y: heightAt(CHURCH.x, CHURCH.z - 9) + 3, z: CHURCH.z - 9, color: 0xffa148, power: 2.2 });
  for (const s of [-1, 1]) lamps.push({ x: CHURCH.x + s * 8.5, y: heightAt(CHURCH.x + s * 8.5, CHURCH.z) + 2.5, z: CHURCH.z, color: 0xffa148, power: 1.4 });
  for (const r of ROADS) {
    const p = pointOn(r.line, r.narrow[r.narrow.length - 1][0]);
    place('arch', p.x, p.z, Math.atan2(p.dx, p.dz), 1.3);
    taken.push({ x: p.x, z: p.z, r: 3.5 });
  }
  const [a, b, c] = ROADS.map((r) => r.arch);
  along4(a.x + 2.2, a.z - 1.6, b.x - 3, b.z);
  along4(b.x + 3, b.z, c.x - 2.2, c.z - 1.6);
  lantern(b.x + 4, b.z - 1.2, Math.PI);
  lantern(b.x - 4, b.z - 1.2, Math.PI);
  // Where the sniper lies
  lamps.push({ x: HILL.x - 1.8, y: heightAt(HILL.x, HILL.z) + 0.9, z: HILL.z + 1.4, color: 0xffa148, power: 0.7 });
  place('jack', HILL.x - 1.8, HILL.z + 1.4, 0.4, 0.9);
  for (const [x, z, k] of [[-2.6, -1.6, 0.7], [2.9, 0.4, 0.55]]) place('rock_B', HILL.x + x, HILL.z + z, x, k, 0.1);

  // Lanterns along the roads, and by every crossing
  for (const [r, d, s] of [[0, 52, 1], [0, 100, -1], [1, 48, -1], [1, 78, 1], [2, 52, -1], [2, 100, 1]]) {
    const road = ROADS[r];
    const p = pointOn(road.line, d);
    const o = (road.width + 2.4) * s;
    lantern(p.x + p.dz * o, p.z - p.dx * o, Math.atan2(-p.dz * s, p.dx * s), 0xffc47a);
  }
  for (const { crossing: c } of ROADS) lantern(c.x + c.w / 2 + 1.6, c.z + 6.4, -Math.PI / 2, 0xffc47a);

  // Graves in rows, never quite straight
  const graves: { x: number; z: number }[] = [];
  for (let gx = -35; gx <= 35; gx += 4.6)
    for (let gz = -6.4; gz <= 5; gz += 5) {
      const x = YARD.x + gx + random(-0.5, 0.5);
      const z = YARD.z + gz + random(-0.4, 0.4);
      if (offRoads(x, z) < -0.4 || !isFree(x, z, 1.4) || random() < 0.1) continue;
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
  const near = (list: { x: number; z: number }[], x: number, z: number, r: number) => list.some((p) => Math.hypot(p.x - x, p.z - z) < r);
  const isDry = (x: number, z: number, room = 5) => Math.abs(z - streamAt(x)) > room;
  const spots = [...WEAPON_SPOTS, ...EMPTY_SPOTS];
  const inGrove = (x: number, z: number) => GROVES.some((g) => Math.hypot(g.x - x, g.z - z) < g.r);
  const inWoods = (x: number, z: number) => !inYard(x, z, 3) && !onField(x, z) && !near(spots, x, z, 11) && isDry(x, z);
  /** Open ground where small things may stand. */
  const isOpen = (x: number, z: number, room: number) => onField(x, z) && offRoads(x, z) > room && isDry(x, z) && !near(spots, x, z, 9) && !near([HILL], x, z, 11);
  const R = WORLD_RADIUS;

  scatter(['dead_L', 'dead_M'], 7, 0, R, 1.6, [1, 1.35], (x, z) => inYard(x, z, -1) && offRoads(x, z) > 0);
  scatter(['shrine', 'coffin', 'bench', 'jack', 'pumpkin'], 16, 0, R, 1.2, [0.95, 1.05], (x, z) => inYard(x, z, -1) && offRoads(x, z) > 0);
  scatter(['oak', 'oak_S', 'pine_M', 'pine_L', 'pine_L', 'oak', 'pine_M', 'pine_S'], 360, 0, R, 1.35, [1, 1.6], (x, z) => inWoods(x, z));
  scatter(['pine_M', 'pine_L', 'oak', 'oak_S', 'bare_L'], 34, 0, R, 1.2, [0.95, 1.35], (x, z) => inGrove(x, z) && offRoads(x, z) > 1.5);
  scatter(['bare_M', 'dead_L', 'dead_M', 'bare_L'], 34, 0, R, 1.1, [1, 1.5], (x, z) => inWoods(x, z));
  scatter(['gravestone', 'marker_A', 'grave_broken', 'pumpkin', 'rock_B', 'marker_B', 'rock'], 70, 0, 84, 1.2, [0.8, 1.1], (x, z) => isOpen(x, z, 3.5) && z < 44);
  scatter(['dead_M', 'pine_S', 'bare_M'], 14, 0, 84, 1.2, [0.9, 1.1], (x, z) => isOpen(x, z, 6) && z < 18);
  scatter(['rock', 'rock_B'], 26, 0, R, 1.4, [0.8, 1.7], (x, z) => inWoods(x, z));
  // The woods go on
  scatter(['pine_L', 'pine_M', 'oak', 'bare_L', 'pine_L'], 320, R + 1, R + 24, 1, [1.2, 2], (x, z) => isDry(x, z));
  scatter(['bush'], 220, 0, R, 0, [0.9, 1.9], (x, z) => (inWoods(x, z) || inGrove(x, z)) && offRoads(x, z) > 1 && isFree(x, z, 0.4));
  scatter(['bush'], 50, 0, 84, 0, [0.6, 1], (x, z) => isOpen(x, z, 4) && isFree(x, z, 0.4));
  scatter(['bush', 'rock_B'], 46, 0, R, 0, [0.4, 0.8], (x, z) => !isDry(x, z, 5.4) && isDry(x, z, 4) && offRoads(x, z) > 2.5);
  scatter(['grass', 'grass_B'], 5200, 0, R, 0, [0.6, 1.25], (x, z) => offRoads(x, z) > 0.8 && isDry(x, z, 3.9) && Math.hypot(x - HILL.x, z - HILL.z) > 5 && isFree(x, z, -0.4));

  // Stones on the roads, in the graveyard and by the church
  for (let i = 0; i < 420; i++) {
    const r = ROADS[Math.floor(random(0, 3))];
    const p = pointOn(r.line, random(0, r.long));
    if (!inYard(p.x, p.z) && p.z < 44) continue;
    const o = random(-0.55, 0.55) * r.width;
    place(`path_${'ABCD'[Math.floor(random(0, 4))]}`, p.x - p.dz * o, p.z + p.dx * o, random(0, 6), random(0.6, 1), 0.04);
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

  return {
    lamps, gates, graves,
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
