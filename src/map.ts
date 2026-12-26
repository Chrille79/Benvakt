import type { Skeleton } from './horde';
import { CHURCH, HILL, ROADS, streamAt, YARD } from './layout';
import type { Weapon } from './weapons';

/** A small map in the corner, so that one sees what happens on the other roads while standing at a weapon. */
export function createMap(canvas: HTMLCanvasElement, posts: { x: number; z: number; weapon: Weapon | null }[]) {
  const W = 176;
  const H = 194;
  const sharp = Math.min(2, devicePixelRatio);
  canvas.width = W * sharp;
  canvas.height = H * sharp;
  const c = canvas.getContext('2d')!;
  const x = (v: number) => W / 2 + v * 1.12;
  const y = (v: number) => 98 + v * 1.12;
  let clock = 0;
  return {
    draw(list: Skeleton[], seat: number | null, open: boolean[]) {
      clock++;
      c.setTransform(sharp, 0, 0, sharp, 0, 0);
      c.clearRect(0, 0, W, H);
      c.lineJoin = 'round';
      c.strokeStyle = '#3f7ea8';
      c.lineWidth = 4;
      c.beginPath();
      for (let v = -74; v <= 74; v += 4) c.lineTo(x(v), y(streamAt(v)));
      c.stroke();
      ROADS.forEach((r) => {
        c.strokeStyle = '#9a7650';
        c.lineWidth = r.width * 2;
        c.beginPath();
        for (const [px, pz] of r.line) c.lineTo(x(px), y(pz));
        c.stroke();
      });
      c.fillStyle = '#4b566e';
      c.fillRect(x(YARD.x - YARD.w), y(YARD.z - YARD.d), YARD.w * 2.24, YARD.d * 2.24);
      ROADS.forEach((r, i) => {
        c.fillStyle = open[i] && clock % 40 < 26 ? '#8dffb8' : '#2c3445';
        c.fillRect(x(r.line[1][0]) - 5, y(YARD.z + YARD.d) - 3, 10, 5);
      });
      c.fillStyle = '#ffcf7a';
      c.fillRect(x(CHURCH.x) - 7, y(CHURCH.z) - 7, 14, 14);
      for (const s of list) {
        c.fillStyle = s.kind === 'mage' ? '#5dff95' : s.raid >= 0 ? '#ff3b30' : '#ffb27a';
        const size = s.kind === 'mage' ? 5 : 2.4;
        c.fillRect(x(s.x) - size / 2, y(s.z) - size / 2, size, size);
      }
      posts.forEach((p, i) => {
        const isEmpty = !!p.weapon && !p.weapon.built;
        const isBroken = !!p.weapon && !isEmpty && p.weapon.hp <= 0;
        c.fillStyle = isEmpty ? '#33445c' : isBroken ? '#d8483e' : p.weapon?.siege && !isEmpty && clock % 24 < 12 ? '#ff5a4a' : seat === i ? '#ffb45e' : '#e8edf8';
        c.beginPath();
        c.arc(x(p.weapon ? p.x : HILL.x), y(p.weapon ? p.z : HILL.z), 6.5, 0, 7);
        c.fill();
        c.fillStyle = isEmpty ? '#a9c4dd' : '#10151f';
        c.font = 'bold 10px sans-serif';
        c.textAlign = 'center';
        c.fillText(String(p.weapon ? i + 1 : 0), x(p.x), y(p.z) + 3.5);
      });
    },
  };
}
