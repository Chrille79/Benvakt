import * as THREE from 'three/webgpu';
import type { Model } from './assets';
import { along, EDGE, heightAt, pointOn } from './layout';

/**
 * The edge of the height, as one rock face. It is made the way KayKit makes stones: big flat facets with soft edges,
 * painted with the colours of one of the stones.
 */
export function createCliff(stone: Model, random: (lo?: number, hi?: number) => number): THREE.Mesh {
  const long = along(0, 0, EDGE).long;
  // The corners of the facets: rows from the foot, up the face, over the top and into the ground behind it
  const columns: THREE.Vector3[][] = [];
  const heights: number[][] = [];
  // Every block has two columns that are alike, so that its sides are big and flat. The next one stands further out or in
  let block = { bulge: 0, low: 0, high: 0, extra: 0, lean: 0, ledge: 0 };
  for (let d = 0, n = 0; ; n++) {
    if (n % 2 === 0)
      block = {
        bulge: (n % 4 ? -1.05 : 0.9) + random(-0.3, 0.4),
        low: random(0.24, 0.56), high: random(0.76, 0.9), extra: random(-0.5, -0.15), lean: random(-0.2, 0.4),
        ledge: random() < 0.55 ? random(0.5, 1) : 0.08,
      };
    const p = pointOn(EDGE, Math.min(d, long));
    // Turns softly where the edge does
    const a = pointOn(EDGE, Math.max(0, d - 2.5));
    const b = pointOn(EDGE, Math.min(long, d + 2.5));
    const k = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const inX = -(b.z - a.z) / k;
    const inZ = (b.x - a.x) / k;
    const ground = (o: number) => heightAt(p.x + inX * o, p.z + inZ * o);
    // Narrower where it ends
    const end = Math.max(0, Math.min(1, (long - d) / 8));
    const foot = ground(-2.5);
    // Level with the ground behind it: an edge to fall from, not a wall
    const top = Math.max(ground(4) + 0.1 + block.extra, foot + 0.5);
    const { bulge, low, high, lean, ledge } = block;
    const rows: [number, number][] = [
      [-2.3 + bulge * 0.5, foot - 0.8],
      [-1.9 + bulge * 0.8, foot + (top - foot) * low],
      [-1.9 + bulge * 0.8 + ledge, foot + (top - foot) * (low + 0.06)],
      [Math.max(-0.9 + bulge + lean, -1.75 + bulge * 0.8 + ledge), foot + (top - foot) * high],
      [0.7 + bulge * 0.6, top],
      [3.7, ground(3.7) - 0.5],
    ];
    const narrow = 0.35 + 0.65 * end;
    columns.push(rows.map(([o, y]) => new THREE.Vector3(p.x + inX * o * narrow, y, p.z + inZ * o * narrow)));
    heights.push(rows.map(([, y]) => Math.max(0, Math.min(1, (y - foot) / (top - foot)))));
    if (d >= long) break;
    d += n % 2 ? random(0.6, 1.2) : random(2.3, 4.3);
  }
  // Closed where it ends
  const last = columns[columns.length - 1];
  const tip = last.reduce((sum, v) => sum.add(v), new THREE.Vector3()).divideScalar(last.length);
  columns.push(last.map(() => tip.clone().setY(heightAt(tip.x, tip.z) - 0.6)));
  heights.push(last.map(() => 0));

  type Corner = { at: THREE.Vector3; id: number; height: number };
  const deep = columns[0].length;
  const corners: Corner[][] = columns.map((c, i) => c.map((at, k) => ({ at, id: i * deep + k, height: heights[i][k] })));
  const facets: { corners: Corner[]; flat: THREE.Vector3; shade: number }[] = [];
  // Between two facets the light turns softly from the one to the other
  const seams = new Map<string, THREE.Vector3>();
  const seam = (a: Corner, b: Corner) => {
    const key = `${Math.min(a.id, b.id)},${Math.max(a.id, b.id)}`;
    if (!seams.has(key)) seams.set(key, new THREE.Vector3());
    return seams.get(key)!;
  };
  const e = new THREE.Vector3();
  const flatOf = (a: Corner, b: Corner, c: Corner) => new THREE.Vector3().subVectors(b.at, a.at).cross(e.subVectors(c.at, a.at));
  const facet = (list: Corner[], shade: number) => {
    const flat = flatOf(list[0], list[1], list[2]);
    if (flat.length() < 0.01) return;
    flat.normalize();
    list.forEach((c, i) => seam(c, list[(i + 1) % 3]).add(flat));
    facets.push({ corners: list, flat, shade });
  };
  for (let i = 1; i < corners.length; i++)
    for (let k = 1; k < deep; k++) {
      const [a, b, c, d] = [corners[i - 1][k - 1], corners[i][k - 1], corners[i][k], corners[i - 1][k]];
      const shade = random(-0.28, 0.28);
      // Along the diagonal where it folds the least
      const one = flatOf(a, d, c).normalize().dot(flatOf(a, c, b).normalize());
      const other = flatOf(a, d, b).normalize().dot(flatOf(d, c, b).normalize());
      if (one > other) facet([a, d, c], shade), facet([a, c, b], shade);
      else facet([a, d, b], shade), facet([d, c, b], shade);
    }
  for (const n of seams.values()) n.normalize();

  // Every facet is painted like a spot at the same height of the stone
  const g = stone.geometry;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const paint = Array.from({ length: g.attributes.position.count }, (_, i) => ({
    height: (g.attributes.position.getY(i) - min.y) / (max.y - min.y), u: g.attributes.uv.getX(i), v: g.attributes.uv.getY(i),
  })).sort((a, b) => a.height - b.height);

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const BEVEL = 0.22;
  for (const { corners: c, flat, shade } of facets) {
    const height = (Math.min(...c.map((k) => k.height)) + Math.max(...c.map((k) => k.height))) / 2;
    const spot = paint[Math.max(0, Math.min(paint.length - 1, Math.round((height + shade) * (paint.length - 1))))];
    const middle = new THREE.Vector3().add(c[0].at).add(c[1].at).add(c[2].at).divideScalar(3);
    // As wide a soft edge on big facets as on small ones
    const reach = Math.max(...c.map((k) => k.at.distanceTo(middle)));
    const inner = c.map((k) => k.at.clone().lerp(middle, Math.min(0.4, (BEVEL * 2) / reach)));
    const put = (at: THREE.Vector3, n: THREE.Vector3) => {
      position.push(at.x, at.y, at.z);
      normal.push(n.x, n.y, n.z);
      uv.push(spot.u, spot.v);
    };
    for (const v of inner) put(v, flat);
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      const soft = seam(c[i], c[j]);
      put(c[i].at, soft), put(c[j].at, soft), put(inner[j], flat);
      put(c[i].at, soft), put(inner[j], flat), put(inner[i], flat);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(geometry, stone.material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
