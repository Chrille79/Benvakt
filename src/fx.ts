import * as THREE from 'three/webgpu';
import { attribute, float, Fn, mx_noise_float, positionLocal, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import { loadModel, type Model } from './assets';
import { heightAt } from './layout';
import type { Rubble } from './scenery';
import { clamp, pick, rand } from './util';

const PUFFS = 900;
const POOLS = { bone_A: 220, bone_B: 220, bone_C: 220, ribcage: 160, skull: 200, stone: 160, wood: 200, iron: 120 };
export type Chunk = keyof typeof POOLS;
const BONES: Chunk[] = ['bone_A', 'bone_B', 'bone_C'];

interface Puff { x: number; y: number; z: number; vx: number; vy: number; vz: number; size: number; grow: number; age: number; life: number; r: number; g: number; b: number; alpha: number; heat: number; rot: number; spin: number; drag: number; seed: number }
interface Piece { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Quaternion; axis: THREE.Vector3; spin: number; scale: number; age: number; on: boolean; still: boolean; rest: number }

/** Smoke, fire, flying bones, craters and shaking: whatever makes a hit feel like one. */
export async function createFx(scene: THREE.Scene, camera: THREE.Camera, onClatter: (kind: Chunk, x: number, z: number, speed: number) => void) {
  // ------------------------------------------------------------ Smoke and fire
  const quad = new THREE.PlaneGeometry(1, 1);
  const cloud = new THREE.InstancedBufferGeometry();
  cloud.index = quad.index;
  cloud.setAttribute('position', quad.attributes.position);
  cloud.setAttribute('uv', quad.attributes.uv);
  const stream = (name: string) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    cloud.setAttribute(name, a);
    return a;
  };
  const aPos = stream('pPos');
  const aCol = stream('pCol');
  const aMisc = stream('pMisc');
  cloud.instanceCount = 0;
  const right = uniform(new THREE.Vector3(1, 0, 0));
  const up = uniform(new THREE.Vector3(0, 1, 0));
  const smoke = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  smoke.fog = false;
  smoke.blending = THREE.CustomBlending;
  smoke.blendSrc = THREE.OneFactor;
  smoke.blendDst = THREE.OneMinusSrcAlphaFactor;
  const pPos: any = attribute('pPos', 'vec4');
  const pCol: any = attribute('pCol', 'vec4');
  const pMisc: any = attribute('pMisc', 'vec4'); // turn, seed, heat
  smoke.positionNode = (Fn as any)(() => {
    const c = pMisc.x.cos();
    const s = pMisc.x.sin();
    const l: any = positionLocal;
    const q = vec2(l.x.mul(c).sub(l.y.mul(s)), l.x.mul(s).add(l.y.mul(c))).mul(pPos.w);
    return pPos.xyz.add(right.mul(q.x)).add(up.mul(q.y));
  })();
  const shape: any = (Fn as any)(() => {
    const p = uv().sub(0.5).mul(2);
    const n = mx_noise_float(vec3(p.mul(1.5), pMisc.y)).mul(0.5).add(mx_noise_float(vec3(p.mul(3.6), pMisc.y.add(7))).mul(0.25));
    return smoothstep(0.0, 0.75, float(1).sub(p.length()).add(n.mul(0.6)).min(float(1).sub(p.length()).mul(4)));
  })();
  const a = shape.mul(pCol.w);
  smoke.colorNode = pCol.xyz.mul(a);
  smoke.opacityNode = a.mul(float(1).sub(pMisc.z));
  const puffMesh = new THREE.Mesh(cloud, smoke);
  puffMesh.frustumCulled = false;
  puffMesh.renderOrder = 5;
  scene.add(puffMesh);
  const puffs: Puff[] = [];
  const puff = (p: Partial<Puff> & { x: number; y: number; z: number }) => {
    if (puffs.length >= PUFFS) puffs.shift();
    puffs.push({ vx: 0, vy: 0, vz: 0, size: 1, grow: 1, age: 0, life: 1, r: 0.2, g: 0.21, b: 0.25, alpha: 0.5, heat: 0, rot: rand(0, 6), spin: rand(-0.6, 0.6), drag: 1.5, seed: rand(0, 50), ...p });
  };

  // ------------------------------------------------------------ Pieces
  const models = {} as Record<Chunk, Model>;
  await Promise.all((['bone_A', 'bone_B', 'bone_C', 'ribcage', 'skull'] as const).map(async (n) => (models[n] = await loadModel(`graveyard/${n}.gltf`))));
  models.stone = await loadModel('forest/Rock_1_F_Color1.gltf');
  models.wood = { geometry: new THREE.BoxGeometry(0.12, 0.12, 0.8), material: new THREE.MeshLambertNodeMaterial({ color: 0x6b4a33 }) };
  models.iron = { geometry: new THREE.BoxGeometry(0.07, 0.07, 1.1), material: new THREE.MeshLambertNodeMaterial({ color: 0x4d5566 }) };
  const pools = {} as Record<Chunk, { mesh: THREE.InstancedMesh; pieces: Piece[]; next: number }>;
  const gone = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const kind of Object.keys(POOLS) as Chunk[]) {
    const mesh = new THREE.InstancedMesh(models[kind].geometry, models[kind].material, POOLS[kind]);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    for (let i = 0; i < POOLS[kind]; i++) mesh.setMatrixAt(i, gone);
    scene.add(mesh);
    pools[kind] = {
      mesh, next: 0,
      pieces: Array.from({ length: POOLS[kind] }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Quaternion(), axis: new THREE.Vector3(1, 0, 0), spin: 0, scale: 1, age: 0, on: false, still: false, rest: 0.1 })),
    };
  }
  const chunk = (kind: Chunk, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale = 1) => {
    const pool = pools[kind];
    const p = pool.pieces[pool.next++ % pool.pieces.length];
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.rot.setFromEuler(new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)));
    p.axis.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize();
    p.spin = rand(4, 16);
    p.scale = scale;
    p.age = 0;
    p.on = true;
    p.still = false;
    p.rest = kind === 'skull' || kind === 'ribcage' ? 0.3 * scale : 0.1;
  };

  // ------------------------------------------------------------ Craters and shock waves
  const craterMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  craterMaterial.colorNode = vec3(0.012, 0.011, 0.014);
  craterMaterial.opacityNode = (Fn as any)(() => {
    const p = uv().sub(0.5).mul(2);
    return smoothstep(0, 0.6, float(1).sub(p.length()).add(mx_noise_float(p.mul(4)).mul(0.25))).mul(0.78);
  })();
  const craters = Array.from({ length: 24 }, () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 8, 8).rotateX(-Math.PI / 2), craterMaterial);
    mesh.visible = false;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  let nextCrater = 0;
  const crater = (x: number, z: number, size: number) => {
    const mesh = craters[nextCrater++ % craters.length];
    const pos = mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const px = (((i % 9) / 8) - 0.5) * size;
      const pz = ((Math.floor(i / 9) / 8) - 0.5) * size;
      pos.setXYZ(i, x + px, heightAt(x + px, z + pz) + 0.05, z + pz);
    }
    pos.needsUpdate = true;
    mesh.visible = true;
  };
  const waves = Array.from({ length: 4 }, () => {
    const strength = uniform(0);
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    material.fog = false;
    material.colorNode = vec3(1, 0.72, 0.42);
    material.opacityNode = (Fn as any)(() => {
      const r = uv().sub(0.5).length().mul(2);
      return smoothstep(0.72, 0.95, r).mul(smoothstep(1, 0.95, r)).mul(strength);
    })();
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, strength, age: 1, size: 1 };
  });
  let nextWave = 0;

  // ------------------------------------------------------------ Tracers
  const TRACERS = 40;
  const tracerMaterial = new THREE.MeshBasicNodeMaterial();
  tracerMaterial.colorNode = vec3(9, 5.2, 1.8);
  tracerMaterial.fog = false;
  const tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.035, 1), tracerMaterial, TRACERS);
  tracerMesh.frustumCulled = false;
  for (let i = 0; i < TRACERS; i++) tracerMesh.setMatrixAt(i, gone);
  scene.add(tracerMesh);
  const tracers = Array.from({ length: TRACERS }, () => ({ from: new THREE.Vector3(), dir: new THREE.Vector3(), length: 0, at: 1e9 }));
  let nextTracer = 0;

  const shake = { trauma: 0, time: 0, x: 0, y: 0, roll: 0 };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const v = new THREE.Vector3();

  const fx = {
    puff, chunk, shake,
    /** How much of a shake somebody feels at this distance. */
    rumble(amount: number, x: number, z: number, at: { x: number; z: number }) {
      const d = Math.hypot(x - at.x, z - at.z);
      shake.trauma = Math.min(1, shake.trauma + amount / (1 + (d / 20) ** 2));
    },
    /** A skeleton comes apart. */
    scatterBones(x: number, y: number, z: number, vx: number, vy: number, vz: number, wild: number, scale = 1) {
      const throwIt = (kind: Chunk, h: number, size: number) =>
        chunk(kind, x + rand(-0.25, 0.25), y + h * scale, z + rand(-0.25, 0.25), vx * rand(0.6, 1.2) + rand(-wild, wild), vy * rand(0.6, 1.25) + rand(0, wild), vz * rand(0.6, 1.2) + rand(-wild, wild), size * scale);
      throwIt('skull', 1.7, 0.82);
      throwIt('ribcage', 1.05, 0.85);
      for (let i = 0; i < 4; i++) throwIt(pick(BONES), rand(0.3, 1.3), rand(0.65, 0.95));
      for (let i = 0; i < 2; i++) puff({ x, y: y + rand(0.4, 1.4), z, vx: vx * 0.15, vy: rand(0.4, 1.2), vz: vz * 0.15, size: 0.7, grow: 1.7, life: rand(0.5, 0.9), r: 0.42, g: 0.42, b: 0.42, alpha: 0.35 });
    },
    rubble(kind: Rubble, x: number, y: number, z: number, size: number, fromX: number, fromZ: number) {
      const away = Math.atan2(x - fromX, z - fromZ);
      const tall = kind === 'wood' ? 3.4 * size : 1.6;
      for (let i = 0; i < (kind === 'iron' ? 7 : 8); i++) {
        const dir = away + rand(-0.9, 0.9);
        const speed = rand(3, 11);
        chunk(kind, x + rand(-0.8, 0.8), y + rand(0.2, tall), z + rand(-0.8, 0.8), Math.sin(dir) * speed, rand(3, 10), Math.cos(dir) * speed, kind === 'stone' ? rand(0.3, 0.75) : rand(0.7, 1.7));
      }
      for (let i = 0; i < 4; i++) puff({ x: x + rand(-0.6, 0.6), y: y + rand(0.3, tall), z: z + rand(-0.6, 0.6), vy: rand(0.2, 1), size: 1.3, grow: 1.7, life: rand(0.8, 1.6), alpha: 0.35 });
    },
    dirt(x: number, y: number, z: number, amount: number) {
      for (let i = 0; i < amount; i++) {
        const dir = rand(0, Math.PI * 2);
        puff({ x: x + Math.cos(dir) * 0.4, y: y + 0.1, z: z + Math.sin(dir) * 0.4, vx: Math.cos(dir) * rand(0.4, 1.6), vy: rand(0.5, 2.2), vz: Math.sin(dir) * rand(0.4, 1.6), size: rand(0.25, 0.6), grow: 1, life: rand(0.4, 0.9), r: 0.17, g: 0.14, b: 0.12, alpha: 0.6 });
      }
    },
    wave(x: number, y: number, z: number, size: number) {
      const wave = waves[nextWave++ % waves.length];
      wave.mesh.position.set(x, y + 0.35, z);
      wave.age = 0;
      wave.size = size;
      wave.mesh.visible = true;
    },
    explosion(x: number, y: number, z: number, radius: number) {
      const k = radius / 8;
      crater(x, z, radius * 1.05);
      fx.wave(x, y, z, radius * 1.9);
      for (let i = 0; i < 16; i++) {
        const dir = rand(0, Math.PI * 2);
        const speed = rand(2, 13) * k;
        puff({ x, y: y + 0.6, z, vx: Math.cos(dir) * speed, vy: rand(2, 15) * k, vz: Math.sin(dir) * speed, size: rand(1.4, 3) * k, grow: 7 * k, life: rand(0.22, 0.6), r: rand(3.4, 7), g: rand(1.2, 2.4), b: 0.32, alpha: 1, heat: 0.92, drag: 4 });
      }
      for (let i = 0; i < 24; i++) {
        const dir = rand(0, Math.PI * 2);
        const speed = rand(1, 9) * k;
        const shade = rand(0.045, 0.13);
        puff({ x: x + Math.cos(dir) * k, y: y + rand(0.3, 2) * k, z: z + Math.sin(dir) * k, vx: Math.cos(dir) * speed, vy: rand(1.5, 9) * k, vz: Math.sin(dir) * speed, size: rand(1.6, 3.4) * k, grow: rand(1.6, 3.4) * k, life: rand(1.6, 4), r: shade * 1.12, g: shade, b: shade * 1.05, alpha: 0.72, drag: 2.3 });
      }
      for (let i = 0; i < 26; i++) {
        const dir = rand(0, Math.PI * 2);
        const speed = rand(5, 22) * k;
        puff({ x, y: y + 0.4, z, vx: Math.cos(dir) * speed, vy: rand(5, 21) * k, vz: Math.sin(dir) * speed, size: rand(0.1, 0.24), grow: -0.09, life: rand(0.5, 1.4), r: 8, g: 3.4, b: 0.7, alpha: 1, heat: 1, drag: 0.7 });
      }
      for (let i = 0; i < 9 * k; i++) {
        const dir = rand(0, Math.PI * 2);
        const speed = rand(2, 11);
        chunk('stone', x, y + 0.3, z, Math.cos(dir) * speed, rand(6, 15), Math.sin(dir) * speed, rand(0.12, 0.36));
      }
    },
    muzzle(x: number, y: number, z: number, dir: THREE.Vector3, k: number) {
      for (let i = 0; i < 12 * k; i++) {
        const speed = rand(3, 24) * k;
        puff({ x: x + dir.x * rand(0, 1.2), y: y + dir.y * rand(0, 1.2), z: z + dir.z * rand(0, 1.2), vx: dir.x * speed + rand(-1.6, 1.6), vy: dir.y * speed + rand(-1.6, 1.6), vz: dir.z * speed + rand(-1.6, 1.6), size: rand(0.6, 1.3) * k, grow: 4 * k, life: rand(0.08, 0.24), r: 8, g: 3.6, b: 0.9, alpha: 1, heat: 0.95, drag: 5 });
      }
      for (let i = 0; i < 15 * k; i++) {
        const speed = rand(1, 15) * k;
        const shade = rand(0.16, 0.3);
        puff({ x, y, z, vx: dir.x * speed + rand(-1.3, 1.3), vy: dir.y * speed + rand(-0.6, 1.4), vz: dir.z * speed + rand(-1.3, 1.3), size: rand(0.6, 1.2) * k, grow: 1.9 * k, life: rand(0.8, 2.4), r: shade, g: shade, b: shade * 1.12, alpha: 0.42, drag: 3.2 });
      }
    },
    tracer(from: THREE.Vector3, to: THREE.Vector3) {
      const t = tracers[nextTracer++ % TRACERS];
      t.from.copy(from);
      t.dir.copy(to).sub(from);
      t.length = t.dir.length();
      t.dir.normalize();
      t.at = 0;
    },
    /** Loose bones and skulls roll away from feet. */
    kick(x: number, z: number, vx: number, vz: number) {
      for (const kind of ['skull', 'ribcage'] as const)
        for (const p of pools[kind].pieces) {
          if (!p.on || !p.still || Math.hypot(p.pos.x - x, p.pos.z - z) > 0.75) continue;
          p.still = false;
          p.vel.set(vx * rand(0.9, 1.5), rand(2, 4), vz * rand(0.9, 1.5));
          p.spin = rand(8, 16);
          onClatter(kind, x, z, 6);
        }
    },
    update(dt: number) {
      right.value.setFromMatrixColumn(camera.matrixWorld, 0);
      up.value.setFromMatrixColumn(camera.matrixWorld, 1);
      let n = 0;
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.age += dt;
        if (p.age >= p.life) {
          puffs.splice(i, 1);
          continue;
        }
        const slow = Math.exp(-p.drag * dt);
        p.vx *= slow;
        p.vz *= slow;
        p.vy = p.heat >= 1 ? p.vy - 16 * dt : p.vy * slow;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.size += p.grow * dt;
        p.rot += p.spin * dt;
      }
      for (const p of puffs) {
        const t = p.age / p.life;
        const fade = (p.heat > 0.5 ? 1 - t * t : Math.min(1, t * 9) * (1 - t)) * p.alpha;
        const cool = p.heat > 0.5 ? 1 - t * 0.7 : 1;
        aPos.setXYZW(n, p.x, p.y, p.z, Math.max(0.01, p.size));
        aCol.setXYZW(n, p.r * cool, p.g * cool * cool, p.b * cool * cool, fade);
        aMisc.setXYZW(n, p.rot, p.seed + p.age * 0.3, Math.min(1, p.heat), 0);
        n++;
      }
      cloud.instanceCount = n;
      puffMesh.visible = n > 0;
      aPos.needsUpdate = aCol.needsUpdate = aMisc.needsUpdate = true;

      for (const kind of Object.keys(pools) as Chunk[]) {
        const pool = pools[kind];
        let moved = false;
        pool.pieces.forEach((p, i) => {
          if (!p.on) return;
          p.age += dt;
          if (p.still && p.age < 16) return;
          moved = true;
          let sink = 0;
          if (p.age > 16) {
            sink = (p.age - 16) * 0.35;
            if (sink > 0.8) {
              p.on = false;
              pool.mesh.setMatrixAt(i, gone);
              return;
            }
          }
          if (!p.still) {
            p.vel.y -= 24 * dt;
            p.pos.addScaledVector(p.vel, dt);
            p.rot.premultiply(q.setFromAxisAngle(p.axis, p.spin * dt));
            const floor = heightAt(p.pos.x, p.pos.z) + p.rest;
            if (p.pos.y < floor) {
              const speed = -p.vel.y;
              p.pos.y = floor;
              if (speed > 3) onClatter(kind, p.pos.x, p.pos.z, speed);
              p.vel.y = speed * 0.36;
              p.vel.x *= 0.62;
              p.vel.z *= 0.62;
              p.spin *= 0.55;
              if (p.vel.length() < 1.1) p.still = true;
            }
          }
          pool.mesh.setMatrixAt(i, m.compose(v.copy(p.pos).setY(p.pos.y - sink), p.rot, s.setScalar(p.scale)));
        });
        if (moved) pool.mesh.instanceMatrix.needsUpdate = true;
      }

      for (const w of waves) {
        if (!w.mesh.visible) continue;
        w.age += dt * 2.6;
        const t = clamp(w.age, 0, 1);
        w.mesh.scale.setScalar(0.4 + w.size * (1 - (1 - t) ** 3));
        w.strength.value = (1 - t) ** 2 * 1.5;
        w.mesh.visible = t < 1;
      }
      tracers.forEach((t, i) => {
        if (t.at > t.length) return;
        const length = Math.min(3.2, t.length - t.at);
        v.copy(t.from).addScaledVector(t.dir, t.at + length / 2);
        q.setFromUnitVectors(s.set(0, 0, 1), t.dir);
        tracerMesh.setMatrixAt(i, m.compose(v, q, s.set(1, 1, length)));
        t.at += dt * 190;
        if (t.at > t.length) {
          t.at = 1e9;
          tracerMesh.setMatrixAt(i, gone);
        }
        tracerMesh.instanceMatrix.needsUpdate = true;
      });

      shake.time += dt;
      shake.trauma = Math.max(0, shake.trauma - dt * 1.5);
      const k = shake.trauma ** 2;
      const wobble = (f: number, o: number) => Math.sin(shake.time * f + o) * 0.6 + Math.sin(shake.time * f * 1.73 + o * 2) * 0.4;
      shake.x = wobble(41, 0) * k * 0.05;
      shake.y = wobble(47, 2) * k * 0.05;
      shake.roll = wobble(36, 4) * k * 0.045;
    },
  };
  return fx;
}
export type Fx = Awaited<ReturnType<typeof createFx>>;
