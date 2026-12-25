import * as THREE from 'three/webgpu';
import { smoothstep } from './util';

// What stands where. x is east and z is south; the graveyard is in the middle.

export const WORLD_RADIUS = 78;
export const MOON_DIR = new THREE.Vector3(-0.5, 0.36, -0.79).normalize();
export const CHURCH = { x: -36, z: -50, rot: 0.62 };
export const CRYPT = { x: 15.5, z: -15 };
export const YARD = 24; // Half the side of the graveyard

/** The trail through the woods, from where the night begins to the southern gate. */
export const TRAIL: [number, number][] = [[4, 69], [-5, 57], [8, 45], [1, 33], [0, 24]];
export const TRAIL_WIDTH = 4.6; // To each side. Beyond that the woods are too thick

/** Roads, from the middle and out. */
export const PATHS: [number, number, number, number][] = [
  [0, 0, 0, -26],
  [0, -26, -12, -40],
  [-12, -40, -30, -44],
  [0, 0, 0, 24],
  ...TRAIL.slice(1).map(([x, z], i): [number, number, number, number] => [...TRAIL[i], x, z]),
  [0, 0, 62, 0],
  [0, 0, -28, 2],
  [-28, 2, -56, 14],
];

const distance = (x: number, z: number, paths: [number, number, number, number][]) => {
  let best = Infinity;
  for (const [ax, az, bx, bz] of paths) {
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
};

export const pathDistance = (x: number, z: number) => distance(x, z, PATHS);
const trail = PATHS.slice(4, 4 + TRAIL.length - 1);
export const trailDistance = (x: number, z: number) => distance(x, z, trail);
const churchRoad = PATHS.slice(1, 3);

/** Where the hero can go: the trail and the graveyard, and the road to the church when it is open. */
export const mayWalk = (x: number, z: number, isChurchOpen: boolean) =>
  Math.max(Math.abs(x), Math.abs(z)) < YARD + 0.5 || trailDistance(x, z) < TRAIL_WIDTH || (isChurchOpen && distance(x, z, churchRoad) < TRAIL_WIDTH);

export const START = { x: TRAIL[0][0], z: TRAIL[0][1] - 2, yaw: Math.atan2(TRAIL[1][0] - TRAIL[0][0], TRAIL[1][1] - TRAIL[0][1]) };
/** What the dead want to put out. */
export const FLAME = { x: 0, z: 0 };
/** Inside the southern gate: where one stands again after having lost. */
export const RETURN = { x: 0, z: 20, yaw: Math.PI };

/** The church has a hill of its own, so that the moon stands behind it. */
export function baseHeight(x: number, z: number): number {
  const hill = Math.hypot(x - CHURCH.x, z - CHURCH.z);
  const rolling = Math.sin(x * 0.07 + 1.3) * Math.cos(z * 0.06) * 1.1 + Math.sin(x * 0.03 - z * 0.045) * 1.3;
  const outside = smoothstep(YARD - 4, YARD + 14, Math.max(Math.abs(x), Math.abs(z)));
  return rolling * outside + 7.5 * (1 - smoothstep(7, 30, hill));
}
export const heightAt = baseHeight;

export const WEAPON_SPOTS: { kind: 'catapult' | 'howitzer' | 'gatling'; x: number; z: number; yaw: number }[] = [{ kind: 'catapult', x: 3, z: 8, yaw: Math.PI }];
