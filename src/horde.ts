import * as THREE from 'three/webgpu';
import { attribute, float, Fn, int, ivec2, mat4, mix, texture, textureLoad, transformNormalToView, uv, varyingProperty, vec3, vec4, positionLocal, normalLocal, cameraPosition } from 'three/tsl';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadGltf, moonRim } from './assets';
import type { Audio } from './audio';
import type { Fx } from './fx';
import { heightAt, WORLD_RADIUS } from './layout';
import type { Nav } from './nav';
import { BOLT, FALL, HORDE, SKELETONS, type SkeletonKind } from './tuning';
import { angleDiff, damp, pick, rand } from './util';

const FPS = 30;
const CLIPS = {
  spawn: ['Special', 'Skeletons_Spawn_Ground'],
  walk: ['Special', 'Skeletons_Walking'],
  run: ['MovementBasic', 'Running_B'],
  attack: ['CombatMelee', 'Melee_1H_Attack_Chop'],
  taunt: ['Special', 'Skeletons_Taunt'],
  hit: ['General', 'Hit_A'],
  idle: ['Special', 'Skeletons_Idle'],
} as const;
type Clip = keyof typeof CLIPS;
const GEAR: Record<SkeletonKind, { right: string | null; left: string | null }> = {
  minion: { right: null, left: null },
  rogue: { right: 'Skeleton_Blade', left: null },
  warrior: { right: 'Skeleton_Axe', left: 'Skeleton_Shield_Large_A' },
  mage: { right: 'Skeleton_Staff', left: null },
};
const EYES: Record<SkeletonKind, [number, number, number]> = { minion: [1, 0.5, 0.1], rogue: [1, 0.2, 0.07], warrior: [1, 0.36, 0.06], mage: [0.2, 1, 0.42] };

export interface Skeleton {
  kind: SkeletonKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  hp: number;
  scale: number;
  speed: number;
  state: 'spawn' | 'move' | 'attack' | 'hit' | 'taunt' | 'idle';
  time: number;
  gait: number;
  struck: boolean;
  flash: number;
  tint: number;
  dead: boolean;
  stun: number;
  hunter: boolean; // After the hero, and not the flame
  rest: number; // Until a mage can throw again
  casts: boolean;
  fall: number; // How far it has fallen, after a shove
}

/** Whatever the horde is after right now. */
export interface Prey {
  range?: number; // From how far away a mage can throw at it
  nav?: Nav; // Knows the way there, when it isn't the hero
  x: number;
  y: number;
  z: number;
  reach: number;
  isPerched?: boolean; // Out of reach for anything but magic
  hurt: (damage: number, from: Skeleton) => void;
}

/**
 * Hundreds of skeletons in two draw calls per kind. All their animations are worked out in advance and stored in a
 * texture, one row for each frame, and the graphics card does the rest.
 */
export async function createHorde(scene: THREE.Scene, nav: Nav, fx: Fx, audio: Audio) {
  const kinds = Object.keys(SKELETONS) as SkeletonKind[];
  const clips = {} as Record<Clip, THREE.AnimationClip>;
  await Promise.all((Object.keys(CLIPS) as Clip[]).map(async (c) => {
    const gltf = await loadGltf(`rig/Rig_Medium_${CLIPS[c][0]}.glb`);
    clips[c] = gltf.animations.find((x: THREE.AnimationClip) => x.name === CLIPS[c][1]);
  }));
  const frames = {} as Record<Clip, number>;
  const offsets = {} as Record<Clip, number>;
  let perKind = 0;
  for (const c of Object.keys(CLIPS) as Clip[]) {
    frames[c] = Math.max(1, Math.round(clips[c].duration * FPS));
    offsets[c] = perKind;
    perKind += frames[c];
  }

  let boneNames: string[] = [];
  const width = 23 * 3;
  const data = new Float32Array(width * perKind * kinds.length * 4);
  const skeletonMap: { value: THREE.Texture | null } = { value: null };
  const drawn = {} as Record<SkeletonKind, { place: THREE.InstancedBufferAttribute; look: THREE.InstancedBufferAttribute; meshes: THREE.Mesh[]; count: number }>;
  const parts: { kind: SkeletonKind; body: THREE.BufferGeometry; eyes: THREE.BufferGeometry }[] = [];

  for (const [k, kind] of kinds.entries()) {
    const gltf = await loadGltf(`skeletons/Skeleton_${kind[0].toUpperCase()}${kind.slice(1)}.glb`);
    const root = gltf.scene as THREE.Object3D;
    for (const [side, file] of Object.entries(GEAR[kind])) {
      if (!file) continue;
      const item = (await loadGltf(`skeletons/${file}.gltf`)).scene.clone();
      root.getObjectByName(side === 'right' ? 'handslotr' : 'handslotl')!.add(item);
    }
    root.updateMatrixWorld(true);
    let skeleton: THREE.Skeleton | null = null;
    root.traverse((o: any) => o.isSkinnedMesh && (skeleton ??= o.skeleton));
    const { bones, boneInverses } = skeleton! as THREE.Skeleton;
    if (!boneNames.length) boneNames = bones.map((b) => b.name);
    const order = boneNames.map((name) => bones.findIndex((b) => b.name === name));

    const bodies: THREE.BufferGeometry[] = [];
    const eyes: THREE.BufferGeometry[] = [];
    root.traverse((o: any) => {
      if (!o.isMesh) return;
      const source: THREE.BufferGeometry = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
      const n = source.attributes.position.count;
      const g = new THREE.BufferGeometry();
      for (const key of ['position', 'normal', 'uv']) g.setAttribute(key, source.attributes[key].clone());
      const index = new Float32Array(n * 4);
      const weight = new Float32Array(n * 4);
      if (o.isSkinnedMesh) {
        const own = o.skeleton.bones as THREE.Bone[];
        const si = source.attributes.skinIndex;
        const sw = source.attributes.skinWeight;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < 4; j++) {
            index[i * 4 + j] = boneNames.indexOf(own[si.getComponent(i, j)].name);
            weight[i * 4 + j] = sw.getComponent(i, j);
          }
      } else {
        // Hats, capes and weapons hang in one bone each
        let bone = o.parent;
        while (bone && !bone.isBone) bone = bone.parent;
        const b = boneNames.indexOf(bone.name);
        const local = new THREE.Matrix4().copy(bone.matrixWorld).invert().multiply(o.matrixWorld);
        g.applyMatrix4(local.premultiply(new THREE.Matrix4().copy(boneInverses[order[b]]).invert()));
        for (let i = 0; i < n; i++) {
          index[i * 4] = b;
          weight[i * 4] = 1;
        }
      }
      g.setAttribute('joint', new THREE.BufferAttribute(index, 4));
      g.setAttribute('weight', new THREE.BufferAttribute(weight, 4));
      if (o.material.name === 'Glow') eyes.push(g);
      else {
        bodies.push(g);
        if (o.material.map) skeletonMap.value = o.material.map;
      }
    });
    parts.push({ kind, body: mergeGeometries(bodies)!, eyes: mergeGeometries(eyes)! });

    const mixer = new THREE.AnimationMixer(root);
    const matrix = new THREE.Matrix4();
    for (const c of Object.keys(CLIPS) as Clip[]) {
      mixer.stopAllAction();
      mixer.clipAction(clips[c]).reset().play();
      for (let i = 0; i < frames[c]; i++) {
        mixer.setTime((i / frames[c]) * clips[c].duration);
        root.updateMatrixWorld(true);
        const row = k * perKind + offsets[c] + i;
        order.forEach((from, b) => {
          const e = matrix.multiplyMatrices(bones[from].matrixWorld, boneInverses[from]).elements;
          for (let r = 0; r < 3; r++) data.set([e[r], e[r + 4], e[r + 8], e[r + 12]], (row * width + b * 3 + r) * 4);
        });
      }
    }
    mixer.stopAllAction();
  }
  const poses = new THREE.DataTexture(data, width, perKind * kinds.length, THREE.RGBAFormat, THREE.FloatType);
  poses.needsUpdate = true;

  // ------------------------------------------------------------ The shader that puts it together
  const place: any = attribute('place', 'vec4'); // x, y, z, yaw
  const look: any = attribute('look', 'vec4'); // row, scale, flash, tint
  const posed = (isEye: boolean) => {
    const vNormal: any = varyingProperty('vec3', isEye ? 'vEyeN' : 'vBoneN');
    const position = (Fn as any)(() => {
      const row = int(look.x);
      const joint: any = attribute('joint', 'vec4');
      const weight: any = attribute('weight', 'vec4');
      const r0: any = vec4(0).toVar();
      const r1: any = vec4(0).toVar();
      const r2: any = vec4(0).toVar();
      for (const c of ['x', 'y', 'z', 'w']) {
        const at = int(joint[c]).mul(3);
        r0.addAssign((textureLoad(poses, ivec2(at, row)) as any).mul(weight[c]));
        r1.addAssign((textureLoad(poses, ivec2(at.add(1), row)) as any).mul(weight[c]));
        r2.addAssign((textureLoad(poses, ivec2(at.add(2), row)) as any).mul(weight[c]));
      }
      const p = vec4(positionLocal, 1);
      const local: any = vec3(r0.dot(p), r1.dot(p), r2.dot(p)).toVar();
      const n = vec3(r0.xyz.dot(normalLocal), r1.xyz.dot(normalLocal), r2.xyz.dot(normalLocal));
      const c = place.w.cos();
      const s = place.w.sin();
      const turn = (v: any) => vec3(v.x.mul(c).add(v.z.mul(s)), v.y, v.z.mul(c).sub(v.x.mul(s)));
      vNormal.assign(turn(n));
      const world: any = place.xyz.add(turn(local).mul(look.y)).toVar();
      // Eyes far away grow a little, so that the dark is full of them
      if (isEye) world.addAssign(turn(n).normalize().mul(world.sub(cameraPosition).length().mul(0.0024)));
      return world;
    })();
    return { position, normal: vNormal };
  };
  void mat4;
  const bone = new THREE.MeshLambertNodeMaterial();
  const body = posed(false);
  bone.positionNode = body.position;
  bone.normalNode = (transformNormalToView(body.normal) as any).normalize();
  const vLook: any = look.toVarying('vLook');
  bone.colorNode = mix((texture(skeletonMap.value!, uv()) as any).rgb.mul(vLook.w), vec3(1), vLook.z.mul(0.45));
  bone.emissiveNode = (moonRim(0.75) as any).add(vec3(1, 0.85, 0.7).mul(vLook.z).mul(0.35));

  const attributes = (geometry: THREE.BufferGeometry, streams: Record<string, THREE.InstancedBufferAttribute>) => {
    const g = new THREE.InstancedBufferGeometry();
    for (const [key, a] of Object.entries(geometry.attributes)) g.setAttribute(key, a);
    for (const [key, a] of Object.entries(streams)) g.setAttribute(key, a);
    g.instanceCount = 0;
    return g;
  };
  for (const { kind, body: geometry, eyes } of parts) {
    const streams = {
      place: new THREE.InstancedBufferAttribute(new Float32Array(HORDE.max * 4), 4).setUsage(THREE.DynamicDrawUsage),
      look: new THREE.InstancedBufferAttribute(new Float32Array(HORDE.max * 4), 4).setUsage(THREE.DynamicDrawUsage),
    };
    const shine = new THREE.MeshBasicNodeMaterial();
    shine.positionNode = posed(true).position;
    shine.colorNode = vec3(...EYES[kind]).mul(float(6));
    shine.fog = false;
    const meshes = [new THREE.Mesh(attributes(geometry, streams), bone), new THREE.Mesh(attributes(eyes, streams), shine)];
    meshes[0].castShadow = meshes[0].receiveShadow = true;
    for (const mesh of meshes) {
      mesh.frustumCulled = false;
      scene.add(mesh);
    }
    drawn[kind] = { ...streams, meshes, count: 0 };
  }

  // ------------------------------------------------------------ How they behave
  const list: Skeleton[] = [];
  const grid = new Map<number, Skeleton[]>();
  const spot = (x: number, z: number) => (Math.floor(x / 1.6) + 100) * 400 + Math.floor(z / 1.6) + 100;
  const way = { x: 0, z: 0 };
  const stats = { killed: 0 };
  const onKill: ((s: Skeleton) => void)[] = [];
  const onCast: ((s: Skeleton) => void)[] = [];
  let rattle = 0;

  const kill = (s: Skeleton, vx: number, vy: number, vz: number, wild: number) => {
    if (s.dead) return;
    s.dead = true;
    stats.killed++;
    fx.scatterBones(s.x, s.y, s.z, vx, vy, vz, wild, s.scale);
    audio.play('crack', s.x, s.z, 0.5, 1.25);
    onKill.forEach((f) => f(s));
  };

  return {
    list, stats, onKill, onCast, kill,
    spawn(kind: SkeletonKind, x: number, z: number, fromGround: boolean) {
      if (list.length >= HORDE.max) return null;
      const def = SKELETONS[kind];
      const s: Skeleton = {
        kind, x, z, y: heightAt(x, z), vx: 0, vz: 0, yaw: rand(0, 6), hp: def.hp, scale: def.scale * rand(0.93, 1.09), speed: def.speed * rand(0.85, 1.18),
        state: fromGround ? 'spawn' : 'move', time: 0, gait: rand(0, 3), struck: false, flash: 0, tint: rand(0.78, 1.08), dead: false, stun: 0, hunter: false, rest: rand(0, 1), casts: false, fall: 0,
      };
      list.push(s);
      if (fromGround) {
        fx.dirt(x, s.y, z, 9);
        audio.play('stone', x, z, 0.35, 0.6, 0.1);
      }
      return s;
    },
    /** Hurt one of them. Returns true if it fell apart. */
    hit(s: Skeleton, damage: number, vx: number, vy: number, vz: number, wild: number): boolean {
      if (s.dead) return false;
      s.hp -= damage;
      s.flash = 1;
      if (s.hp <= 0) {
        kill(s, vx, vy, vz, wild);
        return true;
      }
      s.vx += vx * 0.8;
      s.vz += vz * 0.8;
      if (s.state !== 'spawn' && (s.kind !== 'warrior' || damage >= 3)) {
        s.state = 'hit';
        s.time = 0;
        s.stun = 0.38;
      }
      audio.play('bone', s.x, s.z, 0.4, 0.8);
      return false;
    },
    /** Throws everybody close by back, without hurting them. */
    shove(x: number, z: number, radius: number, power: number, stun: number) {
      for (const s of list) {
        const dx = s.x - x;
        const dz = s.z - z;
        const d = Math.hypot(dx, dz);
        if (d > radius) continue;
        const k = (power * (1.2 - (d / radius) * 0.7)) / Math.max(d, 0.3);
        s.vx = dx * k;
        s.vz = dz * k;
        if (s.state === 'spawn') continue;
        s.state = 'hit';
        s.time = 0;
        s.stun = stun * rand(0.8, 1.2);
      }
    },
    clear() {
      list.length = 0;
      stats.killed = 0;
    },
    /** `preyOf` says what each one is after: the hero, or a weapon in the way. */
    update(dt: number, hero: { x: number; z: number }, preyOf: (s: Skeleton) => Prey | null) {
      grid.clear();
      for (const s of list) {
        const k = spot(s.x, s.z);
        const bucket = grid.get(k);
        if (bucket) bucket.push(s);
        else grid.set(k, [s]);
      }
      rattle -= dt;
      let nearest: Skeleton | null = null;
      let nearestDist = 30;
      for (const s of list) {
        s.time += dt;
        s.rest -= dt;
        s.flash = Math.max(0, s.flash - dt * 6);
        const prey = preyOf(s);
        const tx = prey?.x ?? hero.x;
        const tz = prey?.z ?? hero.z;
        const d = Math.hypot(tx - s.x, tz - s.z);
        const isLevel = !prey || Math.abs(prey.y - s.y) < 2.4;
        if (d < nearestDist) {
          nearestDist = d;
          nearest = s;
        }
        let wantX = 0;
        let wantZ = 0;
        const toPrey = Math.atan2(tx - s.x, tz - s.z);
        if (s.state === 'spawn') {
          if (s.time * 1.55 >= clips.spawn.duration) s.state = 'move';
        } else if (s.state === 'attack') {
          s.yaw += angleDiff(toPrey, s.yaw) * damp(5, dt);
          const swing = clips.attack.duration / 1.15;
          if (!s.struck && s.time > swing * 0.42) {
            s.struck = true;
            audio.play('swing', s.x, s.z, 0.3, 0.8);
            if (s.casts) onCast.forEach((f) => f(s));
            else if (prey && isLevel && d < prey.reach + 1.0) prey.hurt(SKELETONS[s.kind].damage, s);
          }
          if (s.time >= swing) {
            s.state = 'move';
            s.time = 0;
          }
        } else if (s.state === 'hit') {
          if (s.time > s.stun) s.state = 'move';
        } else if (s.state === 'taunt') {
          if (s.time > clips.taunt.duration) s.state = 'move';
        } else if (!prey) {
          s.state = 'idle';
        } else {
          if (s.state === 'idle') s.state = 'move';
          const stands = s.kind === 'mage' && !!prey.range && d < prey.range;
          const casts = s.kind === 'mage' && s.rest <= 0 && (stands || (!!prey.isPerched && d < BOLT.reach));
          if (casts || (d < prey.reach && isLevel)) {
            s.casts = casts;
            if (casts) s.rest = BOLT.wait * rand(0.8, 1.3);
            s.state = 'attack';
            s.time = 0;
            s.struck = false;
          } else if (stands) s.yaw += angleDiff(toPrey, s.yaw) * damp(5, dt);
          else {
            way.x = (tx - s.x) / d;
            way.z = (tz - s.z) / d;
            if (d > 5 || !isLevel) (prey.nav ?? nav).direction(s.x, s.z, way);
            wantX = way.x * s.speed;
            wantZ = way.z * s.speed;
            s.yaw += angleDiff(Math.atan2(way.x, way.z), s.yaw) * damp(7, dt);
          }
        }
        const grip = damp(s.state === 'hit' ? 3.5 : 8, dt);
        s.vx += (wantX - s.vx) * grip;
        s.vz += (wantZ - s.vz) * grip;
        const fromX = s.x;
        const fromZ = s.z;
        // Room for each other
        for (let ox = -1; ox <= 1; ox++)
          for (let oz = -1; oz <= 1; oz++) {
            const bucket = grid.get(spot(s.x + ox * 1.6, s.z + oz * 1.6));
            if (!bucket) continue;
            for (const o of bucket) {
              if (o === s) continue;
              const dx = s.x - o.x;
              const dz = s.z - o.z;
              const d2 = dx * dx + dz * dz;
              if (d2 > 1.0 || d2 < 1e-5) continue;
              const dd = Math.sqrt(d2);
              const push = (1.0 - dd) * 5 * dt;
              s.x += (dx / dd) * push;
              s.z += (dz / dd) * push;
            }
          }
        s.x += s.vx * dt;
        s.z += s.vz * dt;
        if (s.state !== 'spawn' && Math.hypot(s.x, s.z) < WORLD_RADIUS) nav.collide(s, 0.38);
        if (s.state !== 'spawn') nav.climb(s, fromX, fromZ, s.y);
        const floor = heightAt(s.x, s.z);
        const drop = Math.min(s.y - floor, dt * 13);
        if (drop > 0.09) {
          s.y -= drop;
          if (s.state === 'hit') s.fall += drop;
        } else {
          s.y = floor;
          if (s.fall > FALL.height) {
            s.hp -= FALL.damage;
            if (s.hp <= 0) kill(s, 0, 3, 0, 3);
          }
          s.fall = 0;
        }
        s.gait += Math.hypot(s.vx, s.vz) * dt;
      }
      if (nearest && rattle <= 0) {
        rattle = rand(0.12, 0.7);
        audio.play('bone', nearest.x, nearest.z, 0.22, rand(1.2, 1.9));
      }
      for (let i = list.length - 1; i >= 0; i--) if (list[i].dead) list.splice(i, 1);
    },
    draw() {
      for (const kind of kinds) drawn[kind].count = 0;
      for (const s of list) {
        const clip: Clip = s.state === 'move' ? (SKELETONS[s.kind].run ? 'run' : 'walk') : s.state;
        const t = clip === 'walk' ? s.gait * 0.62 : clip === 'run' ? s.gait * 0.155 : clip === 'attack' ? s.time * 1.15 : clip === 'spawn' ? s.time * 1.55 : clip === 'hit' ? s.time * 1.5 : s.time;
        const f = Math.floor(t * FPS);
        const frame = clip === 'walk' || clip === 'run' || clip === 'idle' ? f % frames[clip] : Math.min(f, frames[clip] - 1);
        const row = kinds.indexOf(s.kind) * perKind + offsets[clip] + frame;
        const d = drawn[s.kind];
        d.place.setXYZW(d.count, s.x, s.y, s.z, s.yaw);
        d.look.setXYZW(d.count, row + 0.5, s.scale, s.flash, s.tint);
        d.count++;
      }
      for (const kind of kinds) {
        const d = drawn[kind];
        for (const mesh of d.meshes) {
          (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = d.count;
          mesh.visible = d.count > 0;
        }
        d.place.needsUpdate = d.look.needsUpdate = true;
      }
    },
    randomKind(hour: number): SkeletonKind {
      const r = Math.random();
      if (hour > 1 && r < 0.05 + hour * 0.022) return 'warrior';
      if (r > 0.86 - hour * 0.035) return 'rogue';
      if (hour > 0.7 && r > 0.78 - hour * 0.035) return 'mage';
      return pick(['minion'] as const);
    },
  };
}
export type Horde = Awaited<ReturnType<typeof createHorde>>;
