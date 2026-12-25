import { heightAt, WORLD_RADIUS } from './layout';

/** Round things that nobody walks through. */
export interface Collider {
  x: number;
  z: number;
  r: number;
  off: boolean;
  top?: number; // One can jump over it, and stand on it
}
/** A roof to walk on, as heights in a grid. */
export interface Roof {
  x: number;
  z: number;
  step: number;
  columns: number;
  heights: number[];
}

const SIZE = 172; // Cells of one metre
const HALF = SIZE / 2;
const BUCKET = 4;
/** Steeper than this is a wall on the way up. Down goes well. */
const STEEP = 1;

/** Which way to go to reach the hero, for all skeletons at once: one search from the hero and outwards. */
export function createNav(): Nav {
  const colliders: Collider[] = [];
  const buckets = new Map<number, Collider[]>();
  const blocked = new Uint8Array(SIZE * SIZE);
  const steps = new Int32Array(SIZE * SIZE);
  const queue = new Int32Array(SIZE * SIZE);
  // For every cell, which of the four neighbours one can walk up to: 1 for +x, 2 for -x, 4 for +z, 8 for -z
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const walkable = Uint8Array.from({ length: SIZE * SIZE }, (_, i) => {
    const x = (i % SIZE) - HALF + 0.5;
    const z = Math.floor(i / SIZE) - HALF + 0.5;
    let mask = 0;
    SIDES.forEach(([dx, dz], k) => {
      let y = heightAt(x, z);
      let isWall = false;
      for (let t = 0.25; t <= 1; t += 0.25) {
        const h = heightAt(x + dx * t, z + dz * t);
        if (h - y > 0.25 * STEEP) isWall = true;
        y = h;
      }
      if (!isWall) mask |= 1 << k;
    });
    return mask;
  });
  const key = (x: number, z: number) => (Math.floor(x / BUCKET) + 64) * 256 + Math.floor(z / BUCKET) + 64;
  const cell = (x: number, z: number) => {
    const cx = Math.floor(x + HALF);
    const cz = Math.floor(z + HALF);
    return cx < 1 || cz < 1 || cx >= SIZE - 1 || cz >= SIZE - 1 ? -1 : cz * SIZE + cx;
  };

  const rasterize = () => {
    blocked.fill(0);
    for (let cz = 0; cz < SIZE; cz++)
      for (let cx = 0; cx < SIZE; cx++) if (Math.hypot(cx - HALF, cz - HALF) > WORLD_RADIUS + 5) blocked[cz * SIZE + cx] = 1;
    for (const c of colliders) {
      if (c.off) continue;
      const r = c.r + 0.25;
      for (let z = Math.floor(c.z - r); z <= c.z + r; z++)
        for (let x = Math.floor(c.x - r); x <= c.x + r; x++) {
          const i = cell(x + 0.5, z + 0.5);
          if (i >= 0 && Math.hypot(x + 0.5 - c.x, z + 0.5 - c.z) < r + 0.2) blocked[i] = 1;
        }
    }
  };

  let dirty = true;
  let twin: { changed: () => void } | null = null;
  return {
    /** Another search on the same map, for the way to something else than the hero. */
    share() {
      const other = createNav();
      other.follow(colliders);
      twin = other;
      return other;
    },
    follow: (list: Collider[]) => void (colliders.push(...list), (dirty = true)),
    colliders,
    roofs: [] as Roof[],
    add(x: number, z: number, r: number, top?: number): Collider {
      const c: Collider = { x, z, r, off: false, top };
      colliders.push(c);
      for (let bx = Math.floor((x - r) / BUCKET); bx <= Math.floor((x + r) / BUCKET); bx++)
        for (let bz = Math.floor((z - r) / BUCKET); bz <= Math.floor((z + r) / BUCKET); bz++) {
          const k = key(bx * BUCKET, bz * BUCKET);
          if (!buckets.has(k)) buckets.set(k, []);
          buckets.get(k)!.push(c);
        }
      dirty = true;
      return c;
    },
    changed: () => {
      dirty = true;
      twin?.changed();
    },
    /** Push something round out of whatever it stands in. */
    collide(p: { x: number; z: number }, radius: number, y = -Infinity) {
      for (let bx = -1; bx <= 1; bx += 2)
        for (let bz = -1; bz <= 1; bz += 2) {
          const list = buckets.get(key(p.x + bx * radius, p.z + bz * radius));
          if (!list) continue;
          for (const c of list) {
            if (c.off || (c.top !== undefined && y > c.top - 0.3)) continue;
            const dx = p.x - c.x;
            const dz = p.z - c.z;
            const min = c.r + radius;
            const d2 = dx * dx + dz * dz;
            if (d2 >= min * min || d2 < 1e-6) continue;
            const d = Math.sqrt(d2);
            p.x = c.x + (dx / d) * min;
            p.z = c.z + (dz / d) * min;
          }
        }
    },
    roofAt(x: number, z: number): number {
      for (const r of this.roofs) {
        const cx = Math.round((x - r.x) / r.step);
        const cz = Math.round((z - r.z) / r.step);
        if (cx >= 0 && cz >= 0 && cx < r.columns && cz < r.heights.length / r.columns) return r.heights[cz * r.columns + cx];
      }
      return -Infinity;
    },
    /** What somebody at height y stands on, or would land on. */
    floor(x: number, z: number, y: number): number {
      let best = heightAt(x, z);
      const roof = this.roofAt(x, z);
      if (roof <= y + 0.5) best = Math.max(best, roof);
      for (let bx = -1; bx <= 1; bx += 2)
        for (let bz = -1; bz <= 1; bz += 2)
          for (const c of buckets.get(key(x + bx * 0.2, z + bz * 0.2)) ?? [])
            if (c.top !== undefined && !c.off && c.top <= y + 0.3 && c.top > best && Math.hypot(c.x - x, c.z - z) < c.r + 0.15) best = c.top;
      return best;
    },
    /** Keeps somebody who came from (x, z) from walking straight up a cliff. */
    climb(p: { x: number; z: number }, x: number, z: number, y: number) {
      const isWall = (nx: number, nz: number) => {
        const d = Math.hypot(nx - x, nz - z);
        if (d < 1e-5) return false;
        // Look a bit ahead, so that small steps can't sneak up
        const k = Math.max(1, 0.35 / d);
        return heightAt(x + (nx - x) * k, z + (nz - z) * k) - Math.max(y, heightAt(x, z)) > d * k * STEEP * 1.35;
      };
      if (!isWall(p.x, p.z)) return;
      if (!isWall(p.x, z)) p.z = z;
      else if (!isWall(x, p.z)) p.x = x;
      else {
        p.x = x;
        p.z = z;
      }
    },
    isOpen: (x: number, z: number) => {
      const i = cell(x, z);
      return i >= 0 && !blocked[i];
    },
    isReachable: (x: number, z: number) => {
      const i = cell(x, z);
      return i >= 0 && steps[i] > 0;
    },
    search(x: number, z: number) {
      if (dirty) rasterize();
      dirty = false;
      steps.fill(0);
      const start = cell(x, z);
      if (start < 0) return;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      steps[start] = 1;
      while (head < tail) {
        const i = queue[head++];
        for (let k = 0; k < 4; k++) {
          const n = i + (k === 0 ? 1 : k === 1 ? -1 : k === 2 ? SIZE : -SIZE);
          if (n < 0 || n >= steps.length || steps[n] || (blocked[n] && !(blocked[start] && steps[i] < 4))) continue;
          // They walk the other way, from n to here
          if (!(walkable[n] & [2, 1, 8, 4][k])) continue;
          steps[n] = steps[i] + 1;
          queue[tail++] = n;
        }
      }
    },
    /** Unit vector along the shortest way, or false when there is none. */
    direction(x: number, z: number, out: { x: number; z: number }): boolean {
      const i = cell(x, z);
      if (i < 0) return false;
      let dx = 0;
      let dz = 0;
      const here = steps[i] || 1e6;
      for (let oz = -1; oz <= 1; oz++)
        for (let ox = -1; ox <= 1; ox++) {
          const n = steps[i + oz * SIZE + ox];
          if (!n || n >= here) continue;
          if (ox && !(walkable[i] & (ox > 0 ? 1 : 2))) continue;
          if (oz && !(walkable[i] & (oz > 0 ? 4 : 8))) continue;
          if (ox && oz && (blocked[i + ox] || blocked[i + oz * SIZE])) continue;
          const w = (here - n) / Math.hypot(ox, oz);
          dx += ox * w;
          dz += oz * w;
        }
      const d = Math.hypot(dx, dz);
      if (d < 1e-4) return false;
      out.x = dx / d;
      out.z = dz / d;
      return true;
    },
  };
}
export interface Nav {
  colliders: Collider[];
  roofs: Roof[];
  share(): Nav;
  follow(list: Collider[]): void;
  add(x: number, z: number, r: number, top?: number): Collider;
  changed(): void;
  collide(p: { x: number; z: number }, radius: number, y?: number): void;
  roofAt(x: number, z: number): number;
  floor(x: number, z: number, y: number): number;
  climb(p: { x: number; z: number }, x: number, z: number, y: number): void;
  isOpen(x: number, z: number): boolean;
  isReachable(x: number, z: number): boolean;
  search(x: number, z: number): void;
  direction(x: number, z: number, out: { x: number; z: number }): boolean;
}
