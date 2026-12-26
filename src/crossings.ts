import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, color, float, mix, mx_noise_float, positionWorld, smoothstep, time, transformNormalToView, vec2, vec3 } from 'three/tsl';
import { moonRim } from './assets';
import { deckAt, EMPTY_SPOTS, groundAt, ROADS, SPAN, streamAt, WATER, WEAPON_SPOTS } from './layout';

/** The stream, the two bridges, the stones in the ford, and the slabs that weapons stand on. All of blocks, as clumsy as KayKit's things. */
export function createCrossings(scene: THREE.Scene, random: (lo?: number, hi?: number) => number) {
  // ------------------------------------------------------------ Water
  const pieces = 420;
  const across = 22;
  const water = new THREE.PlaneGeometry(1, 1, pieces, across);
  const at = water.attributes.position;
  const bed = new Float32Array(at.count * 3); // How deep, how far from the middle, and how rough
  const [ford, ...bridges] = ROADS.map((r) => r.crossing);
  for (let i = 0; i < at.count; i++) {
    const x = ((i % (pieces + 1)) / pieces - 0.5) * 260;
    const o = (Math.floor(i / (pieces + 1)) / across - 0.5) * 9;
    const z = streamAt(x) + o;
    at.setXYZ(i, x, WATER, z);
    let rough = Math.max(0, 1 - Math.abs(x - ford.x) / 8);
    // The water breaks against the feet of the bridges, and swirls a little way behind them
    for (const b of bridges) for (const s of [-1, 1]) {
      const from = x - (b.x + (s * b.w) / 2);
      rough = Math.max(rough, Math.max(0, 1 - Math.abs(from < 0 ? from * 1.4 : from * 0.45)) * 0.9);
    }
    bed.set([WATER - groundAt(x, z), o, rough], i * 3);
  }
  water.setAttribute('bed', new THREE.BufferAttribute(bed, 3));
  const info: any = attribute('bed', 'vec3');
  const depth = info.x;
  const wobble: any = mx_noise_float(vec2(positionWorld.x.mul(0.9).sub(time.mul(0.5)), info.y.mul(1.1)) as any);
  // Waves: long ones that follow the stream, and small ones across. Only the slope of them is needed
  const wave = (p: any): any =>
    (mx_noise_float(vec2(p.x.mul(0.32).sub(time.mul(0.42)), p.y.mul(0.85)) as any) as any).mul(0.6)
      .add((mx_noise_float(vec2(p.x.mul(0.95).sub(time.mul(0.95)), p.y.mul(1.9).add(time.mul(0.12))) as any) as any).mul(0.22).mul(info.z.mul(1.6).add(1)));
  const here: any = vec2(positionWorld.x, info.y as any);
  const h = wave(here);
  const slope: any = vec3(h.sub(wave(here.add(vec2(0.12, 0)))).div(0.12), 1, h.sub(wave(here.add(vec2(0, 0.12)))).div(0.12));
  const normal: any = vec3(slope.x.mul(0.34), 1, slope.z.mul(0.34)).normalize();
  const wet = new THREE.MeshStandardNodeMaterial({ transparent: true, roughness: 0.24, metalness: 0 });
  wet.normalNode = (transformNormalToView(normal) as any).normalize();
  const deep: any = smoothstep(0.1, 0.95, depth.add(wobble.mul(0.12)));
  // Foam where it meets the banks and breaks over stones
  const edge = smoothstep(0.2, 0.07, depth.add(wobble.mul(0.09)));
  const streaks = smoothstep(0.3, 0.52, (mx_noise_float(vec2(positionWorld.x.mul(0.8).sub(time.mul(1.5)), info.y.mul(3.2)) as any) as any).add(info.z.mul(0.34))).mul(info.z);
  const foam: any = edge.mul(0.55).add(streaks.mul(0.8)).clamp(0, 1);
  wet.colorNode = mix(mix(color('#1c5a5c'), color('#06182b'), deep), color('#a9c6d6'), foam);
  wet.opacityNode = mix(float(0.5), float(0.94), deep).max(foam.mul(0.9)).mul(smoothstep(0, 0.04, depth));
  // The night sky in it, more the flatter one looks
  const eye: any = cameraPosition.sub(positionWorld).normalize();
  const grazing = float(1).sub(eye.dot(normal).max(0)).pow(4);
  wet.emissiveNode = (vec3(0.05, 0.1, 0.18) as any).mul(grazing.mul(0.9).add(0.05)).mul(foam.oneMinus());
  const stream = new THREE.Mesh(water, wet);
  stream.receiveShadow = true;
  scene.add(stream);

  // ------------------------------------------------------------ Blocks
  const blocks: { m: THREE.Matrix4; c: THREE.Color }[] = [];
  const q = new THREE.Quaternion();
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, hex: number, turn = 0, tip = 0) => {
    q.setFromEuler(new THREE.Euler(tip, turn, 0, 'YXZ'));
    blocks.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d)), c: new THREE.Color(hex).multiplyScalar(random(0.82, 1.14)) });
  };
  const STONE = 0x77819a;
  const WOOD = 0x8a6242;
  for (const { crossing: c } of ROADS) {
    if (c.kind === 'stone') {
      const rows = 9;
      for (let i = 0; i < rows; i++) {
        const o = ((i + 0.5) / rows - 0.5) * 2 * SPAN;
        const y = deckAt(o, c.kind);
        const tip = -(deckAt(o + 0.3, c.kind) - deckAt(o - 0.3, c.kind)) / 0.6;
        for (let k = 0; k < 4; k++) block(c.x + (k - 1.5) * (c.w / 4), y - 0.24, c.z + o, c.w / 4 - 0.06, 0.5, (SPAN * 2) / rows - 0.05, STONE, 0, tip);
        for (const s of [-1, 1]) {
          block(c.x + s * (c.w / 2 + 0.1), y + 0.28, c.z + o, 0.5, random(0.75, 0.95), (SPAN * 2) / rows + 0.04, 0x667089, 0, tip);
          // Down into the water, but open in the middle
          if (Math.abs(o) > 1.6) block(c.x + s * (c.w / 2 - 0.3), y - 1.3, c.z + o, 0.7, 2.1, (SPAN * 2) / rows, 0x59627a);
        }
      }
      for (const s of [-1, 1]) for (const e of [-1, 1]) {
        block(c.x + s * (c.w / 2 + 0.15), 0.5, c.z + e * (SPAN + 0.1), 0.85, 1.9, 0.85, 0x6d7790);
        block(c.x + s * (c.w / 2 + 0.15), 1.5, c.z + e * (SPAN + 0.1), 1.05, 0.25, 1.05, 0x8a94ac);
      }
    } else if (c.kind === 'plank') {
      const rows = 19;
      for (let i = 0; i < rows; i++) {
        const o = ((i + 0.5) / rows - 0.5) * 2 * SPAN;
        block(c.x + random(-0.12, 0.12), deckAt(o, c.kind) - 0.08, c.z + o, c.w + random(-0.15, 0.25), 0.16, (SPAN * 2) / rows - 0.07, WOOD, random(-0.04, 0.04));
      }
      for (const s of [-1, 1]) {
        for (const o of [-4.6, -1.6, 1.6, 4.6]) block(c.x + s * (c.w / 2 + 0.05), deckAt(o, c.kind) - 0.3, c.z + o, 0.22, 2.4, 0.22, 0x6b4a33);
        for (const o of [-3.1, 0, 3.1]) block(c.x + s * (c.w / 2 + 0.05), deckAt(o, c.kind) + 0.72, c.z + o, 0.13, 0.14, 3.15, WOOD, 0, -(deckAt(o + 1, c.kind) - deckAt(o - 1, c.kind)) / 2);
      }
    } else
      for (let i = 0; i < 16; i++) {
        const x = c.x + random(-5.5, 5.5);
        const z = streamAt(x) + random(-2.8, 2.8);
        const size = random(0.45, 1.05);
        block(x, WATER - 0.02, z, size, 0.3, size * random(0.7, 1), 0x8791a8, random(0, 3));
      }
  }
  for (const w of [...WEAPON_SPOTS.map((s) => ({ ...s, r: s.kind === 'gatling' ? 2.1 : 3.1 })), ...EMPTY_SPOTS.map((s) => ({ ...s, r: 2.1 }))]) {
    // A ring of slabs around a big one
    const y = groundAt(w.x, w.z);
    block(w.x, y - 0.1, w.z, w.r * 1.25, 0.28, w.r * 1.25, 0x6d7790, 0.4);
    const n = Math.round(w.r * 3.4);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = w.x + Math.sin(a) * w.r;
      const z = w.z + Math.cos(a) * w.r;
      block(x, groundAt(x, z) - 0.02, z, 1.35, 0.3, w.r * 0.42, 0x7d879e, a + random(-0.08, 0.08));
    }
  }
  const material = new THREE.MeshLambertNodeMaterial();
  material.emissiveNode = moonRim();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, blocks.length);
  blocks.forEach((b, i) => {
    mesh.setMatrixAt(i, b.m);
    mesh.setColorAt(i, b.c);
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  scene.add(mesh);
}
