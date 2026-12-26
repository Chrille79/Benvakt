// Plays the night by itself, for judging how hard it is and whether it pays to change places. In the console of the dev server:
// await import('/tools/bot.js'); await night('switch')
// 'idle' only watches, a number from 1 to 10 stays at that place, and 'switch' goes where it is needed.
// `slow` is how many seconds it stays at least.
// `skill` is how well it aims: 1 is about as good as somebody who has played a few times.
// `buys` is what it does with its souls: 'plan' builds first and then upgrades, 'wide' only builds, and 'none' saves them.
// `way` is how it upgrades: 'fast', 'tough' or one of each with 'mix'.
window.night = async (style = 'switch', skill = 1, slow = 4, buys = 'plan', way = 'mix') => {
  const g = window.game;
  g.loop(false);
  g.begin();
  const { horde, weapons, sniper, mouse, held, posts } = g;
  const { MAGE, NIGHT } = await import('/src/tuning.ts');
  const { along, ROADS } = await import('/src/layout.ts');
  const dt = 1 / 30;
  const SNIPER = posts.length - 1;
  const only = typeof style === 'number' ? style - 1 : null;
  const turn = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
  const far = (w, s) => Math.hypot(s.x - w.x, s.z - w.z);
  const reaches = (w, s) => {
    const def = w.def;
    const d = far(w, s);
    return w.kind === 'gatling' ? d < def.maxRange - 1 : d > def.minRange + 2 && d < def.maxRange - 2;
  };
  const lost = [];
  const inside = [0, 0, 0];
  const broken = weapons.list.map(() => 0);
  const builds = [[5, 'gatling'], [2, 'catapult'], [3, 'gatling'], [0, 'howitzer'], [7, 'gatling'], [8, 'gatling'], [6, 'gatling']];
  const raises = [[4, 2], [1, 2], [2, 2], [5, 2], [3, 2], [0, 2], [4, 3], [1, 3], [2, 3], [5, 3], [7, 2], [8, 2], [3, 3], [0, 3], [6, 2]];
  const plan = buys === 'none' ? [] : buys === 'wide' ? builds : [...builds.slice(0, 3), ...raises.slice(0, 2), ...builds.slice(3, 5), ...raises.slice(2, 6), ...builds.slice(5), ...raises.slice(6)];
  const bought = [];
  let since = 9, wait = 0, off = { x: 0, y: 0 }, before = NIGHT.candles, target = null, most = 0;
  for (let i = 0; i < (NIGHT.seconds + 30) / dt && g.phase === 'play'; i++) {
    const up = horde.list.filter((s) => s.state !== 'spawn');
    for (const s of up) s.done = along(s.x, s.z, ROADS[s.road].line).at / ROADS[s.road].long;
    most = Math.max(most, horde.list.length);
    if (g.candles < before) {
      lost.push(`${Math.round(g.clock)}s`);
      const last = up.reduce((a, b) => (b.done > (a?.done ?? 0) ? b : a), null);
      if (last) inside[last.road] += before - g.candles;
    }
    before = g.candles;
    weapons.list.forEach((w, k) => w.built && w.hp <= 0 && (broken[k] += dt));
    since += dt;
    if (plan.length && i % 45 === 0) {
      const [k, what] = plan[0];
      const w = weapons.list[k];
      if (typeof what === 'string' ? g.wealth >= g.priceOf(what, 1) && g.build(k, what) : w.level >= what || (w.hp > 0 && g.wealth >= g.priceOf(w.kind, what) && g.upgrade(k, way === 'mix' ? (w.level === 1 ? 'fast' : 'tough') : way))) {
        plan.shift();
        bought.push(Math.round(g.clock));
      }
    }
    // Where is one needed? Not more often than somebody could manage
    let want = only;
    if (style === 'switch' && since > slow) {
      let score = 0;
      weapons.list.forEach((w, k) => {
        if (w.hp <= 0) return;
        let n = k === g.seat ? 3 : 0;
        for (const s of up) if (reaches(w, s)) n += (0.3 + s.done * s.done * 2) * (w.kind === 'gatling' ? 1.3 : w.kind === 'howitzer' ? 0.6 : 1);
        if (n > score) (score = n), (want = k);
      });
      if (score < 14 && up.some((s) => s.kind === 'mage' && s.done * ROADS[s.road].long > MAGE.stand - 8)) want = SNIPER;
    }
    if (want !== null && want !== g.seat && !(want < SNIPER && weapons.list[want].hp <= 0)) {
      g.take(want);
      since = 0;
      wait = 0.9;
    }
    mouse.down = mouse.clicked = false;
    held.clear();
    wait -= dt;
    const seat = g.seat;
    if (seat !== null && wait <= 0) {
      const w = weapons.list[seat];
      mouse.right = seat === SNIPER;
      if (seat === SNIPER) {
        if (!target || target.dead || !horde.list.includes(target)) {
          const mages = up.filter((s) => s.kind === 'mage');
          target = (mages.length ? mages : up).sort((a, b) => far(sniper, a) - far(sniper, b))[0] ?? null;
          off = { x: (Math.random() - 0.5) * 0.9 / skill, y: (Math.random() - 0.5) * 0.9 / skill };
          wait = 0.35;
        } else {
          const yaw = turn(Math.atan2(target.x + off.x - sniper.x, target.z - sniper.z), sniper.yaw);
          const pitch = Math.atan2(target.y + 1.1 + off.y - sniper.eye.y, far(sniper, target)) - sniper.pitch;
          const k = 0.0021 * (g.camera.fov / 60);
          mouse.x = -yaw * 0.25 / k;
          mouse.y = -pitch * 0.25 / k;
          if (sniper.wait <= 0 && Math.abs(yaw) < 0.012 && Math.abs(pitch) < 0.015) (mouse.clicked = true), (off = { x: (Math.random() - 0.5) / skill, y: (Math.random() - 0.5) / skill }), (wait = 0.15);
        }
      } else if (w) {
        const isGun = w.kind === 'gatling';
        const def = w.def;
        const reach = up.filter((s) => reaches(w, s));
        let best = null, score = -Infinity;
        for (const s of reach) {
          const n = isGun ? s.done : reach.filter((o) => far(o, s) < 5).length;
          if (n > score) (score = n), (best = s);
        }
        if (best) {
          const lead = isGun ? 0 : w.kind === 'howitzer' ? 2.4 : 1.9;
          const x = best.x + best.vx * lead + off.x * (isGun ? 0.4 : 2.5), z = best.z + best.vz * lead + off.y * (isGun ? 0 : 2.5);
          const d = Math.hypot(x - w.x, z - w.z);
          const yaw = turn(Math.atan2(x - w.x, z - w.z), w.yaw);
          mouse.x = (-yaw * 0.2) / (isGun ? 0.0018 : 0.0016);
          if (isGun) {
            mouse.y = -(Math.atan2(best.y + 1.1 - w.y - 1.42, d) - w.pitch) * 0.2 / 0.0018;
            mouse.down = Math.abs(yaw) < 0.12 && w.heat < 0.88;
            if (i % 20 === 0) off = { x: (Math.random() - 0.5) * 2 / skill, y: 0 };
          } else {
            const more = Math.log(Math.min(def.maxRange, Math.max(def.minRange, d)) / w.range);
            mouse.y = (-more * 0.2) / (0.0016 * 2.1);
            mouse.down = w.cooldown <= 0 && Math.abs(more) < 0.05 && Math.abs(yaw) < 0.06;
            if (mouse.down) (wait = 0.25), (off = { x: (Math.random() - 0.5) * 2 / skill, y: (Math.random() - 0.5) * 2 / skill });
          }
        }
      }
    }
    g.step(dt);
    if (i % 150 === 0) await new Promise((r) => setTimeout(r));
  }
  mouse.down = false;
  const { mine, theirs, best, switches } = g.score;
  return `${style} ${buys} ${way}: ${g.phase} vid ${Math.round(g.clock)} s, ljus ${g.candles}, själv ${mine}, försvaret ${theirs}, bästa ${best}, byten ${switches}, trasiga ${broken.map(Math.round)} s, flest ${most}, vägar ${inside}, släckta [${lost.slice(0, 6).join(' ')}], själar ${g.score.souls} kvar ${g.wealth}, köp [${bought.join(' ')}]`;
};
window.compare = async (styles = ['idle', 1, 2, 5, 7, 'switch'], times = 1, skill = 1) => {
  const out = [];
  for (const style of styles) for (let i = 0; i < times; i++) out.push(await window.night(style, skill));
  return out.join('\n');
};
