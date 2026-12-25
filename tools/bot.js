// Plays the walk around the height by itself, for finding faults and judging how hard it is. In the console of the dev server:
// await import('/tools/bot.js'); await walk('zigzag')
// 'zigzag' fetches every crystal and uses the weapons, 'sword' fetches them with the sword only, and 'straight' just follows the trail.
window.walk = async (style = 'zigzag', limit = 1500) => {
  const g = window.game;
  const { TRAIL, along, pointOn } = await import('/src/layout.ts');
  g.loop(false);
  g.begin();
  const { hero, horde, weapons, bow, held, pressed, mouse, view, journey, nav } = g;
  const dt = 1 / 30;
  const long = along(0, 0, TRAIL).long;
  const toHere = g.createNav();
  toHere.colliders.push(...nav.colliders);
  const stops = [];
  if (style !== 'straight') journey.crystals.forEach((c) => stops.push({ x: c.x, z: c.z, c, at: along(c.x, c.z, TRAIL).at }));
  for (let at = 20; at < long; at += 20) stops.push({ ...pointOn(TRAIL, at), at });
  stops.push({ x: -1, z: -8.5, at: long + 1 });
  stops.sort((a, b) => a.at - b.at);
  let time = 0, goal = null, since = 0, most = 0, around = 0, crewed = 0, aimWait = 0, hurt = 0, last = 100, shots = 0;
  const skipped = [];
  const falls = [];
  const way = { x: 0, z: 0 };
  for (let i = 0; i < limit / dt; i++) {
    if (g.phase === 'won') break;
    time += dt;
    held.clear();
    mouse.down = false;
    if (hero.hp < last) hurt += last - hero.hp;
    if (hero.dead && last > 0) falls.push(`${Math.round(hero.pos.x)},${Math.round(hero.pos.z)}`);
    last = hero.hp;
    const to = (s, p = hero.pos) => Math.hypot(s.x - p.x, s.z - p.z);
    const up = horde.list.filter((s) => s.state !== 'spawn').sort((a, b) => to(a) - to(b));
    most = Math.max(most, horde.list.length);
    around = Math.max(around, up.filter((s) => to(s) < 5).length);
    while (stops.length && ((stops[0].c && stops[0].c.taken) || (!stops[0].c && to(stops[0]) < 3))) stops.shift(), (goal = null);
    if (stops.length && goal !== stops[0]) {
      goal = stops[0];
      since = 0;
      toHere.search(goal.x, goal.z);
    }
    since += dt;
    if (goal && since > 60) {
      skipped.push(`${goal.c ? '◆' : ''}${Math.round(goal.x)},${Math.round(goal.z)} från ${Math.round(hero.pos.x)},${Math.round(hero.pos.z)}`);
      if (stops.length > 1) stops.shift();
      goal = null;
      continue;
    }
    const w = weapons.list.find((k) => k.manned);
    const near = weapons.nearest(hero.pos.x, hero.pos.y, hero.pos.z, 7);
    const crowd = up.filter((s) => to(s) < 32);
    // Many at once: to the weapon, if there is one that works not too far away
    const help = style === 'zigzag' && !w && horde.list.length > 9 && weapons.list.find((k) => to(k) < 28 && k.hp > 90 && k.ammo > 3);
    if (style === 'straight' && up.length < 100) {
      // Runs past them, and swings when they are in the way
      if (up[0] && to(up[0]) < 2.6) mouse.down = true;
      if (journey.guards > 0 && up[0]) goal = { x: up[0].x, z: up[0].z }, toHere.search(goal.x, goal.z);
    }
    if (w) {
      crewed += dt;
      const targets = crowd.filter((s) => to(s, w) > (w.kind === 'gatling' ? 1 : 10));
      let best = null, score = -1;
      for (const s of targets) {
        const n = targets.filter((o) => to(o, s) < 5).length - to(s, w) * (w.kind === 'gatling' ? 0.4 : 0.03);
        if (n > score || !best) (score = n), (best = s);
      }
      if (best) {
        const flight = w.kind === 'gatling' ? 0 : Math.sqrt(to(best, w)) * 0.3;
        const x = best.x + best.vx * flight, z = best.z + best.vz * flight;
        const d = Math.hypot(x - w.x, z - w.z);
        const off = Math.atan2(Math.sin(Math.atan2(x - w.x, z - w.z) - w.yaw), Math.cos(Math.atan2(x - w.x, z - w.z) - w.yaw));
        mouse.x = -Math.max(-0.07, Math.min(0.07, off)) / 0.0016;
        aimWait += dt;
        mouse.down = w.kind === 'gatling' ? Math.abs(off) < 0.15 : aimWait > 0.35 && !(w.charge > 0 && w.range > d - 1 && Math.abs(off) < 0.12);
        if (!mouse.down && w.charge > 0) aimWait = 0;
      }
      const isBeset = up.filter((s) => to(s, w) < 3.5).length > 5 && w.kind !== 'gatling';
      if (!best || isBeset || w.hp < 30 || w.ammo < 1 || w.jammed) pressed.add('KeyE');
    } else if (help && help === near) pressed.add('KeyE');
    else if (help) {
      if (goal !== help) toHere.search(help.x + 3, help.z), (goal = help);
      if (toHere.direction(hero.pos.x, hero.pos.z, way)) (view.yaw = Math.atan2(way.x, way.z)), held.add('KeyW');
      else (view.yaw = Math.atan2(help.x - hero.pos.x, help.z - hero.pos.z)), held.add('KeyW');
    }
    else {
      const foe = up[0];
      const isClose = foe && to(foe) < 5;
      const mark = up.find((s) => s.kind === 'mage' && to(s) < 24);
      const go = (x, z) => {
        view.yaw = Math.atan2(x - hero.pos.x, z - hero.pos.z);
        held.add('KeyW');
      };
      if (style === 'zigzag' && mark && !isClose && (bow.arrows || bow.isDrawing)) {
        if (!hero.hasBow) pressed.add('KeyQ');
        else {
          view.yaw = Math.atan2(mark.x - view.pos.x, mark.z - view.pos.z);
          view.pitch = Math.atan2(mark.y + 1.1 - view.pos.y, Math.hypot(mark.x - view.pos.x, mark.z - view.pos.z));
          mouse.down = bow.draw < 1;
          if (!mouse.down) shots++;
        }
      } else if (style !== 'straight' && foe && to(foe) < 13) {
        if (hero.hasBow) pressed.add('KeyQ');
        go(foe.x, foe.z);
        view.pitch = 0;
        if (to(foe) < 3) mouse.down = true;
        if (to(foe) < 1.8) held.clear();
        if ((up.filter((o) => to(o) < 2.6).length > 3 || (hero.hp < 35 && isClose)) && hero.dodgeWait <= 0) (view.yaw += Math.PI), held.add('KeyW'), pressed.add('ShiftLeft');
      } else if (style !== 'straight' && hero.hp < 50 && !up.length) {
        // Catches its breath
        since -= dt;
      } else if (goal) {
        if (to(goal) > 2.5 && toHere.direction(hero.pos.x, hero.pos.z, way)) go(hero.pos.x + way.x, hero.pos.z + way.z);
        else go(goal.x, goal.z);
        if (goal.c && goal.c.y > hero.pos.y + 2.5 && to(goal) < 7) (i % 30 ? held.add('Space') : pressed.add('Space')), held.add('Space');
      }
    }
    g.step(dt);
    if (i % 200 === 0) await new Promise((r) => setTimeout(r));
  }
  held.clear();
  mouse.down = false;
  return `${style}: ${g.phase} ${Math.floor(time / 60)} min ${Math.round(time % 60)} s, ◆ ${journey.points}/${journey.total}, nivå ${journey.level}, föll ${journey.deaths} (${falls.join(' ')}), skada ${Math.round(hurt)}, ${horde.stats.killed}x, flest ${most}, runt hjälten ${around}, vapen ${Math.round(crewed)}s, pilar ${shots}, hoppade över [${skipped.join('; ')}]`;
};
