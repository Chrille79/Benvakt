import * as THREE from 'three/webgpu';
import { smoothstep } from './util';

// What stands where. x is east and z is south. One starts in the south-west and sees the church on the height in the middle,
// but its edge is too steep: the way there goes north, east, south again, and in where the edge ends.

export const WORLD_RADIUS = 80;
/** Behind the church, seen from where the night begins. */
export const MOON_DIR = new THREE.Vector3(0.44, 0.33, -0.83).normalize();
export const CHURCH = { x: -1, z: -17, rot: 0 };
export const CRYPT = { x: 1, z: -66 };
/** The graveyard, half way along the western side. */
export const YARD = { x: -51, z: 0, half: 16 };
export const VILLAGE = { x: 53, z: -10, r: 20 };

/** The edge of the height, from the south-west, round the north, and to where it ends in the south-east. */
export const EDGE: [number, number][] = [
  [-25, 135], [-25, 78], [-22, 53], [-19, 31], [-19, 14], [-24, -3], [-27, -20], [-21, -37], [-7, -34], [10, -35], [27, -34], [28, -23], [23, -9], [22, 10], [21, 28], [26, 36], [38, 41],
];
export const TOP = 7.5;
/** And so much higher where the church stands. */
const CROWN = 2.5;

/** Shows the way. Nobody has to follow it. */
export const TRAIL: [number, number][] = [
  [-45, 61], [-53, 46], [-46, 31], [-51, 16], [-51, -16], [-44, -33], [-36, -50], [-14, -55], [8, -51], [30, -55], [48, -42], [48, -22], [55, -4], [50, 14], [54, 30], [42, 47], [20, 52], [3, 43], [-1, 26], [-1, -7],
];

type Line = [number, number][];
/** How far it is to a line, and how far along it that is. */
export const along = (x: number, z: number, line: Line) => {
  let best = Infinity;
  let at = 0;
  let sum = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const long = Math.hypot(dx, dz);
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (long * long)));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) {
      best = d;
      at = sum + t * long;
    }
    sum += long;
  }
  return { distance: best, at, long: sum };
};
/** The point so far along a line, and which way it goes there. */
export const pointOn = (line: Line, at: number) => {
  for (let i = 1; ; i++) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const long = Math.hypot(dx, dz);
    if (at <= long || i === line.length - 1) return { x: ax + (dx / long) * at, z: az + (dz / long) * at, dx: dx / long, dz: dz / long };
    at -= long;
  }
};
export const pathDistance = (x: number, z: number) => along(x, z, TRAIL).distance;

const inner: Line = [...EDGE, [46, 44], [62, 62], [62, 135]];
/** Inside the edge: on the height, or on the slope up to it. */
export const isInner = (x: number, z: number) => {
  let isIn = false;
  for (let i = 0, k = inner.length - 1; i < inner.length; k = i++) {
    const [ax, az] = inner[i];
    const [bx, bz] = inner[k];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) isIn = !isIn;
  }
  return isIn;
};
export const edgeDistance = (x: number, z: number) => along(x, z, EDGE).distance;
export const inYard = (x: number, z: number, room = 0) => Math.max(Math.abs(x - YARD.x), Math.abs(z - YARD.z)) < YARD.half + room;

export const START = { x: TRAIL[0][0], z: TRAIL[0][1], yaw: Math.atan2(CHURCH.x - TRAIL[0][0], CHURCH.z - TRAIL[0][1]) };

/** The ground inside is as high as the edge. It slopes down only to the opening in the south-east. */
export function heightAt(x: number, z: number): number {
  const rolling = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.06) * 1.1 + Math.sin(x * 0.03 - z * 0.045) * 1.3;
  const flat = smoothstep(YARD.half - 3, YARD.half + 8, Math.max(Math.abs(x - YARD.x), Math.abs(z - YARD.z)));
  const outside = rolling * flat;
  if (z < -40 || x < -30 || x > 46 || !isInner(x, z)) return outside;
  const up = 1 - smoothstep(2, 40, x - Math.max(0, 34 - z) * 1.2);
  const high = (TOP + CROWN * (1 - smoothstep(0, 40, z))) * up;
  const rim = smoothstep(0, 3, edgeDistance(x, z));
  return outside + (high - outside * up) * rim;
}

export const WEAPON_SPOTS: { kind: 'catapult' | 'howitzer' | 'gatling'; x: number; z: number; yaw: number }[] = [
  { kind: 'catapult', x: -45, z: 8, yaw: Math.PI },
  { kind: 'howitzer', x: -12, z: -62, yaw: Math.PI / 2 },
  { kind: 'gatling', x: 45, z: 1, yaw: 0 },
  { kind: 'catapult', x: 9, z: 41, yaw: Math.PI },
];
