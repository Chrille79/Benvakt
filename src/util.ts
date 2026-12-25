export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Frame rate independent smoothing: how much of the way to go this frame. */
export const damp = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const angleDiff = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo);
export const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

/** Same numbers every time, so that the map never changes between matches. */
export function seeded(seed: number) {
  return (lo = 0, hi = 1) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return lo + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (hi - lo);
  };
}
