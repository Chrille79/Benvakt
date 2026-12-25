// Plays a night by itself, for finding faults and judging how hard it is. Paste into the console of the dev server,
// then: await bot('weapons'). Styles: 'still' stands and swings, 'run' only runs, 'weapons' uses what there is.
window.bot = async (style, seconds = 360) => {
  const g = window.game;
  g.loop(false);
  g.begin();
  const log = [];
  let goal = null;
  let stuck = 0;
  let next = 30;
  let manned = null;
  let stay = 0;
  let bend = 0;
  const uses = {};
  const dt = 1 / 30;
  const started = performance.now();
  for (let i = 0; i < seconds / dt && g.phase === 'play'; i++) {
    const { hero, horde, weapons, held, mouse, view, pressed } = g;
    held.clear();
    mouse.down = false;
    const near = horde.list.filter((s) => Math.hypot(s.x - hero.pos.x, s.z - hero.pos.z) < 4 && s.state !== 'spawn');
    if (manned && !manned.manned) manned = null;
    if (manned) {
      stay += dt;
      let best = null;
      let score = -1e9;
      const lo = manned.kind === 'gatling' ? 0 : 9;
      for (const s of horde.list) {
        const d = Math.hypot(s.x - manned.x, s.z - manned.z);
        if (d > lo && d < 45 && -d > score) [score, best] = [-d, s];
      }
      if (best) {
        const d = Math.hypot(best.x - manned.x, best.z - manned.z);
        const want = Math.atan2(best.x - manned.x, best.z - manned.z);
        const off = Math.atan2(Math.sin(want - manned.yaw), Math.cos(want - manned.yaw));
        mouse.x = (-Math.max(-0.12, Math.min(0.12, off)) / 0.0023) * 1.3;
        manned.pitch = -0.3 / d;
        if (manned.kind === 'howitzer') manned.range = d;
        mouse.down = manned.kind === 'catapult' ? !(manned.charge > 0 && manned.range > d) : Math.abs(off) < 0.1;
      }
      if (manned.ammo < 1 || manned.hp < 40 || stay > 30) {
        pressed.add('KeyE');
        goal = null;
      }
    } else if (style !== 'still') {
      stuck += dt;
      if (!goal || stuck > 14) {
        const pick = weapons.list.filter((w) => w !== goal && (style === 'run' || (w.hp > 90 && w.ammo > 3)));
        goal = pick[Math.floor(Math.random() * pick.length)] ?? weapons.list[0];
        stuck = 0;
      }
      const d = Math.hypot(goal.x - hero.pos.x, goal.z - hero.pos.z);
      if (d < 3.4 && style === 'weapons') {
        if (near.length < 2 && goal.crank < 5 && goal.hp > 130) held.add('KeyR');
        else if (goal.hp > 0) {
          pressed.add('KeyE');
          manned = goal;
          stay = 0;
          uses[goal.kind] = (uses[goal.kind] ?? 0) + 1;
        } else goal = null;
      } else if (d < 3.4) goal = null;
      else {
        const dir = { x: (goal.x - hero.pos.x) / d, z: (goal.z - hero.pos.z) / d };
        for (const s of horde.list) {
          const e = Math.hypot(s.x - hero.pos.x, s.z - hero.pos.z);
          if (e < 9) (dir.x += ((hero.pos.x - s.x) / e) * (9 - e) * 0.09), (dir.z += ((hero.pos.z - s.z) / e) * (9 - e) * 0.09);
        }
        if (Math.hypot(hero.vel.x, hero.vel.z) < 3) bend = bend || (Math.random() < 0.5 ? 1.4 : -1.4);
        else bend *= 0.94;
        view.yaw = Math.atan2(dir.x, dir.z) + bend;
        held.add('KeyW');
        if (near.length > 1 && hero.dodgeWait <= 0) pressed.add('ShiftLeft');
      }
    }
    if (!manned && near.length && (style === 'still' || near.length < 3)) {
      if (style === 'still') view.yaw = Math.atan2(near[0].x - hero.pos.x, near[0].z - hero.pos.z);
      mouse.down = true;
    }
    g.step(dt);
    if (g.clock > next) {
      next += 30;
      log.push(`${Math.round(g.clock)}s hp${Math.round(hero.hp)} ${horde.list.length}st ${horde.stats.killed}x`);
    }
    if (i % 200 === 0) await new Promise((r) => setTimeout(r));
  }
  return { style, slut: g.phase, tid: Math.round(g.clock), krossade: g.horde.stats.killed, uses, log: log.join(' | '), ms: Math.round(performance.now() - started) };
};

// Compares ways to fight, with the same crowd around: await duel('sword' | 'manned' | 'auto', weapon number, hour)
window.duel = async (mode, index, hour = 2, seconds = 30) => {
  const g = window.game;
  g.loop(false);
  g.begin();
  g.setClock(hour * 60);
  const w = g.weapons.list[index];
  const { hero, horde, mouse } = g;
  hero.pos.set(w.x - Math.sin(w.yaw) * 3, 0, w.z - Math.cos(w.yaw) * 3);
  for (let i = 0; i < 45; i++) {
    const a = Math.random() * 6.28;
    const d = 9 + Math.random() * 22;
    const x = w.x + Math.sin(a) * d;
    const z = w.z + Math.cos(a) * d;
    if (g.nav.isReachable(x, z)) horde.spawn(horde.randomKind(hour), x, z, false);
  }
  if (mode === 'auto') w.crank = seconds;
  if (mode === 'manned') {
    g.view.yaw = w.yaw;
    g.pressed.add('KeyE');
  }
  let lost = 0;
  let broke = null;
  for (let t = 0; t < seconds; t += 1 / 60) {
    const near = [...horde.list].sort((a, b) => Math.hypot(a.x - hero.pos.x, a.z - hero.pos.z) - Math.hypot(b.x - hero.pos.x, b.z - hero.pos.z));
    mouse.down = false;
    if (mode === 'sword' && near[0] && Math.hypot(near[0].x - hero.pos.x, near[0].z - hero.pos.z) < 3) {
      g.view.yaw = Math.atan2(near[0].x - hero.pos.x, near[0].z - hero.pos.z);
      mouse.down = true;
    }
    if (mode === 'manned' && w.manned) {
      // The closest one, but rather in front than behind
      const cost = (q) => {
        const turn = Math.atan2(q.x - w.x, q.z - w.z) - w.yaw;
        return Math.hypot(q.x - w.x, q.z - w.z) + Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 9;
      };
      const s = near.filter((q) => w.kind === 'gatling' || Math.hypot(q.x - w.x, q.z - w.z) > 9).sort((a, b) => cost(a) - cost(b))[0];
      if (s) {
        const d = Math.hypot(s.x - w.x, s.z - w.z);
        const want = Math.atan2(s.x - w.x, s.z - w.z) - w.yaw;
        const off = Math.atan2(Math.sin(want), Math.cos(want));
        mouse.x = -Math.max(-0.08, Math.min(0.08, off)) / 0.0017; // About as fast as a hand
        if (w.kind === 'gatling') w.pitch = -0.3 / d;
        if (w.kind === 'howitzer') w.range = d;
        mouse.down = w.kind === 'catapult' ? !(w.charge > 0 && w.range > d) : Math.abs(off) < 0.12;
      }
    }
    g.step(1 / 60);
    lost += 100 - hero.hp;
    hero.hp = 100;
    if (w.hp <= 0 && broke === null) {
      broke = +t.toFixed(1);
      if (mode !== 'sword') break;
    }
  }
  return { mode, kind: w.kind, hour, killed: horde.stats.killed, lost: Math.round(lost), broke, hpLeft: Math.round(w.hp) };
};
window.duels = async () => {
  const rows = [];
  for (const hour of [1, 3])
    for (const i of [0, 1, 2])
      for (const mode of ['sword', 'manned', 'auto']) {
        const runs = [];
        for (let k = 0; k < 4; k++) runs.push(await window.duel(mode, i, hour));
        const mean = (f) => Math.round(runs.reduce((s, r) => s + f(r), 0) / runs.length);
        rows.push(`${hour}h ${runs[0].kind} ${mode}: ${mean((r) => r.killed)}x, -${mean((r) => r.lost)}hp, sönder ${runs.filter((r) => r.broke !== null).length}/4 efter ${runs.map((r) => r.broke ?? '-').join(' ')}`);
      }
  return rows;
};

// Fetches crystals, and goes to a weapon when there are too many of them: await gather()
window.gather = async (brave = 7) => {
  const g = window.game;
  g.loop(false);
  g.begin();
  const map = g.createNav();
  map.colliders.push(...g.nav.colliders);
  map.isGround = (c) => c.y - g.nav.floor(c.x, c.z, -99) < 2; // It can't jump
  const { hero, horde, weapons, areas, held, pressed, mouse, view } = g;
  const dt = 1 / 30;
  let goal = null;
  let manned = null;
  let stay = 0;
  let since = 0;
  let next = 60;
  let crewed = 0;
  let pushed = 0;
  let most = 0;
  const log = [];
  for (let i = 0; i < 20000 && g.phase === 'play'; i++) {
    held.clear();
    mouse.down = false;
    const dist = (o) => Math.hypot(o.x - hero.pos.x, o.z - hero.pos.z);
    const close = horde.list.filter((s) => dist(s) < 13 && s.state !== 'spawn').length;
    most = Math.max(most, horde.list.length);
    pushed += horde.list.filter((s) => s.fall > 2.4 && s.fall < 2.9).length ? 1 : 0;
    if (manned && !manned.manned) (manned = null), (goal = null);
    if (manned) {
      crewed += dt;
      stay += dt;
      const cost = (q) => {
        const turn = Math.atan2(q.x - manned.x, q.z - manned.z) - manned.yaw;
        return Math.hypot(q.x - manned.x, q.z - manned.z) + Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 9;
      };
      const s = horde.list.filter((q) => q.state !== 'spawn' && Math.hypot(q.x - manned.x, q.z - manned.z) < 44).sort((a, b) => cost(a) - cost(b))[0];
      if (s) {
        const d = Math.hypot(s.x - manned.x, s.z - manned.z);
        const want = Math.atan2(s.x - manned.x, s.z - manned.z) - manned.yaw;
        const off = Math.atan2(Math.sin(want), Math.cos(want));
        mouse.x = -Math.max(-0.16, Math.min(0.16, off)) / 0.0017;
        manned.pitch = Math.atan2(s.y + 1 - manned.y - 1.42, d);
        if (manned.kind === 'howitzer') manned.range = Math.max(9, d);
        mouse.down = manned.kind === 'catapult' ? !(manned.charge > 0 && manned.range > d) : Math.abs(off) < 0.12;
      }
      if (!s || manned.hp < 50 || manned.ammo < 1 || (stay > 12 && close < 3)) {
        pressed.add('KeyE');
        manned = null;
        goal = null;
      }
    } else {
      since += dt;
      if (!goal || goal.o.taken || since > 16 || (goal.type === 'crystal' && close > brave && i % 30 === 0)) {
        since = 0;
        const guns = weapons.list.filter((w) => w.hp > 90 && w.ammo > 3 && dist(w) < 45).sort((a, b) => dist(a) - dist(b));
        const stones = areas.crystals.filter((c) => !c.taken && c !== goal?.o && map.isGround(c)).sort((a, b) => dist(a) - dist(b));
        goal = close > brave && guns.length ? { type: 'weapon', o: guns[0] } : stones.length ? { type: 'crystal', o: stones[0] } : { type: 'weapon', o: guns[0] ?? weapons.list[0] };
        map.search(goal.o.x + (goal.type === 'weapon' ? Math.sin(goal.o.yaw + Math.PI) * 3 : 0), goal.o.z + (goal.type === 'weapon' ? Math.cos(goal.o.yaw + Math.PI) * 3 : 0));
      }
      if (goal.type === 'weapon' && dist(goal.o) < 5.5 && Math.abs(goal.o.y - hero.pos.y) < 2) {
        pressed.add('KeyE');
        manned = goal.o;
        stay = 0;
      } else {
        const way = { x: goal.o.x - hero.pos.x, z: goal.o.z - hero.pos.z };
        const n = Math.hypot(way.x, way.z) || 1;
        way.x /= n;
        way.z /= n;
        map.direction(hero.pos.x, hero.pos.z, way);
        let ahead = 0;
        for (const s of horde.list) {
          const e = dist(s);
          if (e > 6 || e < 0.1 || Math.abs(s.y - hero.pos.y) > 2) continue;
          way.x += ((hero.pos.x - s.x) / e) * (6 - e) * 0.13;
          way.z += ((hero.pos.z - s.z) / e) * (6 - e) * 0.13;
          if (e < 3) ahead++;
        }
        view.yaw = Math.atan2(way.x, way.z);
        held.add('KeyW');
        if (ahead > 2 && hero.dodgeWait <= 0) pressed.add('ShiftLeft');
        else if (ahead) mouse.down = true;
      }
    }
    g.step(dt);
    if (g.clock > next) {
      next += 60;
      log.push(`${areas.stats.points}p hp${Math.round(hero.hp)} ${horde.list.length}st`);
    }
    if (i % 300 === 0) await new Promise((r) => setTimeout(r));
  }
  return `${g.phase} ${Math.round(g.clock)}s ${areas.stats.points}p ${horde.stats.killed}x vapen ${Math.round(crewed)}s flest ${most} utför ${pushed} | ${log.join(' | ')}`;
};

// Jumps through every course, to see that it can be done: await climb()
window.climb = async (courses) => {
  const g = window.game;
  const { hero, held, pressed, view } = g;
  const out = [];
  const spawn = g.horde.spawn;
  g.horde.spawn = () => null; // The jumps by themselves, without anybody pushing
  g.loop(false);
  for (const [n, steps] of courses.entries()) {
    g.begin();
    const [a, b] = steps;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    hero.pos.set(a[0] - ((b[0] - a[0]) / d) * 3.6, 0, a[1] - ((b[1] - a[1]) / d) * 3.6);
    for (let i = 0; i < 40; i++) g.step(1 / 60);
    let k = 0;
    let t = 0;
    let falls = 0;
    for (; t < 25 && k < steps.length; t += 1 / 60) {
      hero.hp = 100;
      const [x, z, y] = steps[k];
      const e = Math.hypot(x - hero.pos.x, z - hero.pos.z);
      view.yaw = Math.atan2(x - hero.pos.x, z - hero.pos.z);
      held.clear();
      if (e > 0.25) held.add('KeyW');
      if (y - hero.pos.y > 0.3 && e < 4.4) held.add('Space'), pressed.add('Space');
      if (e < 0.7 && Math.abs(y - hero.pos.y) < 0.2) k++;
      const before = hero.pos.y;
      g.step(1 / 60);
      if (k > 0 && k < steps.length && before > hero.pos.y && hero.pos.y < steps[k - 1][2] - 1) (falls++), (k = 0);
    }
    held.clear();
    out.push(`bana ${n}: ${k}/${steps.length} på ${t.toFixed(1)}s, ${falls} fall, ${g.areas.stats.points}p`);
  }
  g.horde.spawn = spawn;
  return out;
};
