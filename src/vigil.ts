import type { Audio } from './audio';
import type { Fx } from './fx';
import type { Hero } from './hero';
import type { Horde, Prey } from './horde';
import { FLAME, heightAt, RETURN, START, YARD } from './layout';
import type { Nav } from './nav';
import type { Night } from './night';
import type { Scenery } from './scenery';
import { STROKES, VIGIL, type Side } from './tuning';
import { pick, rand } from './util';
import type { Weapons } from './weapons';

/** The night at the graveyard: a quiet walk there, a flame to keep alight, and the road to the church when it is over. */
export function createVigil(nav: Nav, horde: Horde, hero: Hero, fx: Fx, audio: Audio, night: Night, scenery: Scenery, weapons: Weapons, say: (text: string, seconds?: number) => void) {
  const toFlame = nav.share();
  let timer = 0;
  let guard = 0;
  let cry = 0;
  let queue: { from: Side; kind: Parameters<Horde['spawn']>[0]; at: number }[] = [];
  const flameY = heightAt(FLAME.x, FLAME.z);

  const vigil = {
    phase: 'walk' as 'walk' | 'ready' | 'fight' | 'rest' | 'open' | 'done' | 'lost',
    stroke: 0, // How many times the bell has struck
    flame: VIGIL.flame,
    losses: 0,
    prey: {
      x: FLAME.x, y: flameY, z: FLAME.z, reach: 2.1, nav: toFlame, range: VIGIL.aim,
      hurt(damage: number) {
        if (guard > 0 || vigil.phase !== 'fight') return;
        guard = VIGIL.guard;
        vigil.flame = Math.max(0, vigil.flame - damage);
        audio.play('metal', FLAME.x, FLAME.z, 0.8, 0.6, 0.12);
        fx.dirt(FLAME.x, flameY + 1, FLAME.z, 4);
        if (cry <= 0) {
          cry = 9;
          say('De är framme vid lyktan!', 2.5);
        }
        if (vigil.flame <= 0) vigil.phase = 'lost';
      },
    } as Prey,
    get left() {
      return horde.list.length + queue.length;
    },
    get goal(): string {
      if (vigil.phase === 'walk') return hero.pos.z > YARD ? '' : 'En lykta brinner bland gravarna';
      if (vigil.phase === 'ready' || vigil.phase === 'rest') return 'Gör dig redo. Låt inte lyktan slockna';
      if (vigil.phase === 'open') return 'Gå genom norra grinden, mot kyrkan';
      return '';
    },
    begin() {
      vigil.losses = 0;
      vigil.restart(0);
      hero.reset(START);
      scenery.setGate(0, true);
      vigil.phase = 'walk';
    },
    /** Once more from inside the gate, at the stroke of the bell where it went wrong. */
    restart(from = Math.max(0, vigil.stroke - 1)) {
      horde.list.length = 0;
      queue = [];
      weapons.reset();
      scenery.restore();
      hero.isChurchOpen = false;
      hero.reset(RETURN);
      scenery.setGate(0, false);
      scenery.setGate(1, false);
      Object.assign(vigil, { phase: 'ready', stroke: from, flame: VIGIL.flame });
      timer = VIGIL.before;
      toFlame.search(FLAME.x, FLAME.z);
    },
    update(dt: number, isPlaying: boolean) {
      guard -= dt;
      cry -= dt;
      const life = vigil.flame / VIGIL.flame;
      // It burns lower the worse it gets
      scenery.flameLamp.power = vigil.phase === 'lost' ? 0 : 0.5 + life * 1.9 + (guard > 0 ? -0.4 : 0);
      const size = vigil.phase === 'lost' ? 0 : (0.35 + life * 0.75) * rand(0.93, 1.07);
      scenery.fire.scale.set(size, size * rand(0.95, 1.1), size);
      if (!isPlaying) return;
      timer -= dt;
      if (vigil.phase === 'walk' && hero.pos.z < 17) {
        vigil.phase = 'ready';
        timer = VIGIL.before;
        scenery.setGate(0, false);
        audio.play('metal', 0, YARD, 1, 0.5);
        audio.boom(0, YARD, 0.5);
        fx.rumble(0.5, 0, YARD, hero.pos);
        night.lightning();
        audio.thunder();
        say('Grinden slår igen bakom dig. De döda vill släcka lyktan', 5);
      } else if ((vigil.phase === 'ready' || vigil.phase === 'rest') && timer <= 0) {
        const { say: text, groups } = STROKES[vigil.stroke];
        vigil.stroke++;
        vigil.phase = 'fight';
        audio.bell(vigil.stroke);
        night.lightning();
        say(text, 5);
        timer = 0;
        if (groups.some((g) => g.from === 'north')) {
          // They break the gate to the church road open
          scenery.setGate(1, true);
          for (const x of [-1.5, 0, 1.5]) fx.rubble('iron', x, heightAt(0, -YARD) + 1, -YARD, 1, x, -YARD - 2);
          audio.play('metal', 0, -YARD, 1, 0.5);
          audio.boom(0, -YARD, 0.7);
          fx.rumble(0.5, 0, -YARD, hero.pos);
        }
        queue = groups.flatMap((g) => Array.from({ length: g.count }, (_, i) => ({ from: g.from, kind: g.kind, at: -(2 + g.after + i * (g.from === 'graves' ? 0.45 : 0.3)) })));
      } else if (vigil.phase === 'fight') {
        for (const q of [...queue]) {
          if (timer > q.at) continue;
          const spot = q.from === 'graves' ? pick(scenery.graves) : { x: q.from === 'west' ? rand(-42, -36) : q.from === 'east' ? rand(36, 42) : rand(-6, -2), z: q.from === 'north' ? rand(-36, -31) : rand(-3, 3) };
          const x = spot.x + rand(-0.6, 0.6);
          const z = spot.z + rand(-0.6, 0.6);
          if (Math.hypot(x - hero.pos.x, z - hero.pos.z) < 5 || Math.hypot(x, z) < 8 || !toFlame.isOpen(x, z)) continue;
          queue.splice(queue.indexOf(q), 1);
          const s = horde.spawn(q.kind, x, z, q.from === 'graves');
          if (s) s.hunter = q.kind !== 'mage' && Math.random() < VIGIL.hunters;
        }
        if (!queue.length && !horde.list.length) {
          vigil.flame = Math.min(VIGIL.flame, vigil.flame + VIGIL.mend);
          if (vigil.stroke < STROKES.length) {
            vigil.phase = 'rest';
            timer = VIGIL.rest;
            say('Tyst igen. Laga katapulten medan du kan', 4);
          } else {
            vigil.phase = 'open';
            hero.isChurchOpen = true;
            audio.bell(3);
            say('Lyktan brinner än. Vägen till kyrkan är fri', 6);
          }
        }
      } else if (vigil.phase === 'open' && hero.pos.z < -YARD - 4) vigil.phase = 'done';
    },
    /** The way to the flame, when something has been blown away. */
    search: () => toFlame.search(FLAME.x, FLAME.z),
  };
  return vigil;
}
export type Vigil = ReturnType<typeof createVigil>;
