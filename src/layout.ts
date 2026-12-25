import * as THREE from 'three/webgpu';
import { smoothstep } from './util';

// What stands where. x is east and z is south; the hero starts in the middle.

export const WORLD_RADIUS = 78;
export const MOON_DIR = new THREE.Vector3(-0.5, 0.36, -0.79).normalize();
export const CHURCH = { x: -36, z: -50, rot: 0.62 };
export const CRYPT = { x: 15.5, z: -15 };
export const YARD = 24; // Half the side of the graveyard

/** Roads, from the middle and out. */
export const PATHS: [number, number, number, number][] = [
  [0, 0, 0, -26],
  [0, -26, -12, -40],
  [-12, -40, -30, -44],
  [0, 0, 0, 60],
  [0, 0, 62, 0],
  [0, 0, -28, 2],
  [-28, 2, -56, 14],
];

export const pathDistance = (x: number, z: number) => {
  let best = Infinity;
  for (const [ax, az, bx, bz] of PATHS) {
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};

/** Cliffs with a flat top. There is a narrow way up; everywhere else one can only jump down. `face` is where the weapon looks. */
export const CLIFFS: { x: number; z: number; r: number; h: number; ramps: [number, number][]; face: [number, number]; weapon: 'catapult' | 'howitzer' | 'gatling' }[] = [
  { x: -40, z: 27, r: 7, h: 5, ramps: [[-1, 0]], face: [0, -1], weapon: 'catapult' },
  { x: 38, z: -31, r: 7, h: 5, ramps: [[-1, 0]], face: [0, 1], weapon: 'gatling' },
  { x: 17, z: 46, r: 7, h: 5.5, ramps: [[0, -1]], face: [-1, 0], weapon: 'howitzer' },
  { x: 14, z: -55, r: 6.5, h: 5, ramps: [[0, 1]], face: [-1, 0], weapon: 'catapult' },
  { x: 47, z: 42, r: 7.5, h: 6, ramps: [[-1, 0], [0, -1]], face: [-0.707, -0.707], weapon: 'gatling' },
];
/** Stone pillars to jump between: x, z and roughly how high. `prize` is the big crystal on the last one. */
const around = (i: number, from: number): [number, number, number][] => [0, 1, 2].map((k) => {
  const c = CLIFFS[i];
  const a = from + k * 0.4;
  return [c.x + Math.cos(a) * (c.r + 3.7), c.z + Math.sin(a) * (c.r + 3.7), 1.6 + k * 1.6];
});
const PLANS: { steps: [number, number, number][]; prize: boolean }[] = [
  // Short cuts up the back of the cliffs, where no skeleton can follow
  { steps: around(0, 0), prize: false },
  { steps: around(1, -1.1), prize: false },
  { steps: around(2, 0.5), prize: false },
  { steps: around(3, -1.1), prize: false },
  { steps: around(4, 0.5), prize: false },
  // To the roof of the crypt
  { steps: [[9.6, -9.6, 1.6], [9.4, -13.6, 3.2], [9.9, -17.4, 4.8]], prize: false },
  // Towers of their own
  { steps: [[-17, -52, 1.6], [-13.4, -54, 3.3], [-15.4, -57.8, 5], [-19.6, -58.2, 6.6]], prize: true },
  { steps: [[37.5, 5.8, 1.6], [41.5, 7.4, 3.3], [45.6, 6.4, 5], [48.6, 3.6, 6.6]], prize: true },
  { steps: [[-48, 3, 1.6], [-52, 1.8, 3.3], [-56, 3, 5], [-58.6, 6.2, 6.6]], prize: true },
];
export const PILLAR = 1.3; // Radius
export const RAMP = { length: 13, width: 3.6 };

/** The parts of the map. Each wakes up by itself. */
export const ZONES = [
  { name: 'Kyrkogården', x: 0, z: 0, r: 23, crystals: 10 },
  { name: 'Kyrkkullen', x: -27, z: -43, r: 19, crystals: 9 },
  { name: 'Norra skogen', x: 8, z: -45, r: 17, crystals: 6 },
  { name: 'Byn', x: 45, z: -8, r: 21, crystals: 8 },
  { name: 'Stenbrottet', x: 45, z: 36, r: 17, crystals: 7 },
  { name: 'Södra skogen', x: 6, z: 45, r: 18, crystals: 7 },
  { name: 'Västra skogen', x: -44, z: 13, r: 20, crystals: 8 },
];

/** Height without the cliffs. The church has a hill of its own, so that the moon stands behind it. */
export function baseHeight(x: number, z: number): number {
  const hill = Math.hypot(x - CHURCH.x, z - CHURCH.z);
  const rolling = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.06) * 1.1 + Math.sin(x * 0.03 - z * 0.045) * 1.3;
  const outside = smoothstep(YARD - 4, YARD + 14, Math.max(Math.abs(x), Math.abs(z)));
  return rolling * outside + 7.5 * (1 - smoothstep(7, 30, hill));
}
const tops = CLIFFS.map((c) => baseHeight(c.x, c.z) + c.h);

const raised = (i: number, x: number, z: number) => {
  const c = CLIFFS[i];
  const dx = x - c.x;
  const dz = z - c.z;
  const d2 = dx * dx + dz * dz;
  if (d2 > (c.r + RAMP.length + 5) ** 2) return 0;
  const d = Math.sqrt(d2);
  const a = Math.atan2(dz, dx);
  const edge = c.r + Math.sin(a * 3 + c.x) * 0.5 + Math.sin(a * 7 + c.z) * 0.3;
  let k = 1 - smoothstep(edge, edge + 1.6, d);
  for (const [rx, rz] of c.ramps) {
    const along = dx * rx + dz * rz;
    if (along <= 0) continue;
    const side = 1 - smoothstep(RAMP.width / 2, RAMP.width / 2 + 1, Math.abs(dx * rz - dz * rx));
    k = Math.max(k, Math.min(1, Math.max(0, 1 - (along - c.r - 2.2) / RAMP.length)) * side);
  }
  return k;
};
/** From 0 on the ground to 1 on top of a cliff. */
export function cliffAt(x: number, z: number): number {
  let best = 0;
  for (let i = 0; i < CLIFFS.length; i++) best = Math.max(best, raised(i, x, z));
  return best;
}
export function heightAt(x: number, z: number): number {
  let y = baseHeight(x, z);
  for (let i = 0; i < CLIFFS.length; i++) {
    const k = raised(i, x, z);
    if (k > 0) y += (tops[i] - y) * k;
  }
  return y;
}

/** The pillars, with the real height of the top. Every step up is as high as the last one, however the ground lies. */
export const COURSES = PLANS.map(({ steps, prize }, i) => {
  const [x, z, h] = steps[0];
  const lowest = i < CLIFFS.length ? tops[i] - 4.4 : heightAt(x, z) + h;
  // The first step has to be within reach from the ground
  const start = Math.min(lowest, heightAt(x, z) + 1.9);
  const end = i < CLIFFS.length ? tops[i] - 1.2 : start + (steps.length - 1) * 1.65;
  return { prize, steps: steps.map(([px, pz], k): [number, number, number] => [px, pz, start + ((end - start) * k) / (steps.length - 1)]) };
});

export const WEAPON_SPOTS: { kind: 'catapult' | 'howitzer' | 'gatling'; x: number; z: number; yaw: number }[] = [
  { kind: 'catapult', x: 8, z: 8, yaw: 0.6 },
  { kind: 'gatling', x: -7, z: -8, yaw: Math.PI },
  { kind: 'howitzer', x: -20, z: -36, yaw: 0.6 },
  ...CLIFFS.map((c) => ({ kind: c.weapon, x: c.x + c.face[0] * (c.r - 3.4), z: c.z + c.face[1] * (c.r - 3.4), yaw: Math.atan2(c.face[0], c.face[1]) })),
];
