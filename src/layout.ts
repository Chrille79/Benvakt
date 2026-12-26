import * as THREE from 'three/webgpu';
import { clamp, lerp, smoothstep } from './util';

// What stands where. x is east and z is south. The dead rise in the graveyard in the north and walk down three roads that never
// meet. Each has its own gate, its own way over the stream and its own door into the church in the south.

export const WORLD_RADIUS = 100;
/** Behind the graveyard, seen from the church. */
export const MOON_DIR = new THREE.Vector3(0.44, 0.33, -0.83).normalize();
export const CHURCH = { x: 0, z: 67, rot: Math.PI };
export const YARD = { x: 0, z: -75, w: 38, d: 9 };
/** Where the sniper lies. */
export const HILL = { x: -26, z: 6, height: 8.5, r: 15 };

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

/** Where the stream runs, from west to east. */
export const streamAt = (x: number) => 28 + Math.sin(x * 0.055 + 0.6) * 1.8;

export interface Road {
  name: string;
  line: Line;
  long: number;
  width: number; // Half of what is trodden
  lane: number; // How far to the sides they walk
  /** Where they walk closer together: so far along, and how far to the sides. */
  narrow: [at: number, lane: number][];
  crossing: { x: number; z: number; kind: 'ford' | 'stone' | 'plank'; w: number };
  /** The arch in the fence of the churchyard. */
  arch: { x: number; z: number };
}
const road = (name: string, line: Line, width: number, lane: number, kind: 'ford' | 'stone' | 'plank', w: number, arch: { x: number; z: number }): Road => {
  const x = line.find(([, z]) => z === 28)![0];
  const crossing = { x, z: streamAt(x), kind, w };
  return {
    name, line, width, lane, crossing, arch, long: along(0, 0, line).long,
    narrow: [[along(line[1][0], YARD.z + YARD.d, line).at, 1], ...(kind === 'ford' ? [] : [[along(x, crossing.z, line).at, w / 2 - 0.9] as [number, number]]), [along(arch.x, arch.z, line).at, 1]],
  };
};
export const ROADS: Road[] = [
  road('Vänster', [[-27.5, -82], [-27.5, -55], [-52.5, -40], [-40, -15], [-55, 5], [-47.5, 28], [-42.5, 47], [-7, 67]], 2.6, 2.3, 'ford', 7, { x: -29, z: 54.6 }),
  road('Mitten', [[0, -82], [0, -50], [-12.5, -32.5], [10, -12.5], [0, 7.5], [0, 28], [0, 59]], 3.7, 3.2, 'stone', 7.4, { x: 0, z: 52 }),
  road('Höger', [[27.5, -82], [27.5, -55], [52.5, -40], [40, -17.5], [57.5, 5], [47.5, 28], [42.5, 47], [7, 67]], 1.8, 1.5, 'plank', 3.6, { x: 29, z: 54.6 }),
];
/** How far outside the trodden part of the nearest road. */
export const offRoads = (x: number, z: number) => Math.min(...ROADS.map((r) => along(x, z, r.line).distance - r.width));
export const inYard = (x: number, z: number, room = 0) => Math.abs(x - YARD.x) < YARD.w + room && Math.abs(z - YARD.z) < YARD.d + room;

/** The ground itself, with the stream dug into it. */
export function groundAt(x: number, z: number): number {
  const rolling = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.06) * 0.9 + Math.sin(x * 0.03 - z * 0.045) * 0.9;
  const yard = smoothstep(0, 10, Math.max(Math.abs(x - YARD.x) - YARD.w, Math.abs(z - YARD.z) - YARD.d));
  const church = 1 - smoothstep(12, 24, Math.hypot(x - CHURCH.x, z - CHURCH.z));
  const toStream = Math.abs(z - streamAt(x));
  const bank = smoothstep(4, 16, toStream);
  const dug = 1 - smoothstep(1.6, 4.2, toStream);
  // Shallow at the ford
  const deep = lerp(0.75, 1.5, smoothstep(4, 9, Math.abs(x - ROADS[0].crossing.x)));
  const hill = HILL.height * (1 - smoothstep(3.5, HILL.r, Math.hypot(x - HILL.x, z - HILL.z)));
  return rolling * yard * bank * (1 - church) + church * 1.2 + hill - dug * deep;
}
export const WATER = -0.42;
export const isWet = (x: number, z: number) => Math.abs(z - streamAt(x)) < 3.2;
/** Half the length of a bridge. */
export const SPAN = 5.2;
/** What one walks on: the ground, or a bridge. */
export function heightAt(x: number, z: number): number {
  const ground = groundAt(x, z);
  for (const { crossing: c } of ROADS) {
    if (c.kind === 'ford' || Math.abs(x - c.x) > c.w / 2 || Math.abs(z - c.z) > SPAN) continue;
    return Math.max(ground, deckAt(z - c.z, c.kind));
  }
  return ground;
}
/** A bridge is a little higher in the middle. */
export const deckAt = (from: number, kind: 'stone' | 'plank' | 'ford') => (kind === 'stone' ? 0.85 : 0.4) * Math.cos((clamp(from / SPAN, -1, 1) * Math.PI) / 2) ** 0.8 + 0.06;

/** Open ground, with woods all around it. */
const FIELD: Line = [[-42, -62], [42, -62], [65, -48], [71, -20], [69, 20], [63, 52], [40, 77], [-40, 77], [-68, 58], [-75, 22], [-74, -22], [-63, -50]];
export const onField = (x: number, z: number) => {
  let isIn = false;
  for (let i = 0, k = FIELD.length - 1; i < FIELD.length; k = i++) {
    const [ax, az] = FIELD[i];
    const [bx, bz] = FIELD[k];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) isIn = !isIn;
  }
  return isIn;
};
/** Small woods in the middle of it, so that nobody sees everything. */
export const GROVES = [{ x: 28, z: 2, r: 7.5 }, { x: 20, z: -41, r: 7 }, { x: -62, z: 14, r: 5 }];

export const WEAPON_SPOTS: { kind: 'catapult' | 'howitzer' | 'gatling'; name: string; x: number; z: number; yaw: number }[] = [
  { kind: 'howitzer', name: 'Haubitsen', x: -29, z: -36, yaw: 2.4 },
  { kind: 'catapult', name: 'Vänster katapult', x: -22.5, z: 45, yaw: Math.PI },
  { kind: 'catapult', name: 'Höger katapult', x: 23.5, z: 45, yaw: Math.PI },
  { kind: 'gatling', name: 'Vänster kulspruta', x: -60, z: 47, yaw: 2.6 },
  { kind: 'gatling', name: 'Främre kulspruta', x: -19, z: -13, yaw: Math.PI },
  { kind: 'gatling', name: 'Höger kulspruta', x: 26, z: 18, yaw: Math.PI },
];
/** Nothing stands here yet. */
export const EMPTY_SPOTS = [{ x: -63, z: -14 }, { x: 24, z: -17.5 }, { x: 62, z: -22 }];
