// Plays the graveyard by itself, for finding faults and judging how hard it is. In the console of the dev server:
// await import('/tools/bot.js'); await vigil('weapon')
// Styles: 'all' uses the catapult, the bow and the sword, 'weapon' the catapult and the sword, 'both' the sword and the bow,
// 'sword' and 'bow' only that, and 'camp' never leaves the catapult.
window.vigil = async (style = 'weapon', limit = 600) => {
  const g = window.game;
  g.loop(false);
  g.begin();
  const { hero, horde, weapons, bow, held, pressed, mouse, view, vigil } = g;
  const w = weapons.list[0];
  const trail = [[-5, 57], [8, 45], [1, 33], [0, 24], [0, 14]];
  const dt = 1 / 30;
  let time = 0, step = 0, crewed = 0, shots = 0, most = 0, around = 0, aimWait = 0;
  const log = [];
  for (let i = 0; i < limit / dt && g.phase === 'play'; i++) {
    time += dt;
    held.clear();
    mouse.down = false;
    const up = horde.list.filter((s) => s.state !== 'spawn');
    const to = (s, p = hero.pos) => Math.hypot(s.x - p.x, s.z - p.z);
    most = Math.max(most, horde.list.length);
    around = Math.max(around, up.filter((s) => to(s) < 5).length);
    if (log.length < vigil.stroke) log.push(`${vigil.stroke}: ${Math.round(time)}s lykta ${Math.round(vigil.flame)} hp ${Math.round(hero.hp)}`);
    const atFlame = up.filter((s) => to(s, { x: 0, z: 0 }) < 6).sort((a, b) => to(a) - to(b));
    const useBow = (wants) => {
      if (hero.hasBow !== wants) pressed.add('KeyQ');
      return hero.hasBow === wants;
    };
    // Mages first, then the closest to the flame
    const far = up.filter((s) => to(s) > 5 && to(s) < 34).sort((a, b) => (b.kind === 'mage') - (a.kind === 'mage') || Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
    const mages = far.filter((s) => s.kind === 'mage' && Math.hypot(s.x, s.z) < 24);
    const shoot = (s) => {
      if (!useBow(true) || (!bow.arrows && !bow.isDrawing)) return;
      const flight = to(s) / 48;
      const x = s.x + s.vx * flight, z = s.z + s.vz * flight, y = s.y + 1.1 * s.scale;
      view.yaw = Math.atan2(x - view.pos.x, z - view.pos.z);
      view.pitch = Math.atan2(y - view.pos.y, Math.hypot(x - view.pos.x, z - view.pos.z));
      const line = view.look.clone().sub(view.pos).normalize();
      const isOn = bow.target(view.pos, line, view.pos.distanceTo(hero.pos), line.clone());
      const before = bow.arrows;
      mouse.down = !(bow.draw >= 1 && isOn);
      if (!mouse.down && before) shots++;
    };
    const go = (x, z) => {
      view.yaw = Math.atan2(x - hero.pos.x, z - hero.pos.z);
      held.add('KeyW');
    };
    if (vigil.phase === 'walk') {
      const [x, z] = trail[step];
      if (Math.hypot(x - hero.pos.x, z - hero.pos.z) < 1.5 && step < trail.length - 1) step++;
      go(x, z);
    } else if (vigil.phase === 'open' && w.manned) pressed.add('KeyE');
    else if (vigil.phase === 'open') go(hero.pos.z > 4 && Math.abs(hero.pos.x) < 4 ? 5 : hero.pos.z > -6 ? 4 : 0, hero.pos.z > -6 ? hero.pos.z - 4 : hero.pos.z > -19 && Math.abs(hero.pos.x) > 1 ? -19 : -34);
    else if (w.manned) {
      crewed += dt;
      const targets = up.filter((s) => to(s, w) > 11 && to(s, w) < 45);
      // The thickest crowd, a bit ahead of where it is, aimed about as fast as a hand
      let best = null, score = -1;
      for (const s of targets) {
        const n = targets.filter((o) => to(o, s) < 5).length - to(s, w) * 0.03;
        if (n > score) (score = n), (best = s);
      }
      if (best) {
        const flight = Math.sqrt(to(best, w)) * 0.3;
        const x = best.x + best.vx * flight, z = best.z + best.vz * flight;
        const d = Math.hypot(x - w.x, z - w.z);
        const want = Math.atan2(x - w.x, z - w.z) - w.yaw;
        const off = Math.atan2(Math.sin(want), Math.cos(want));
        mouse.x = -Math.max(-0.07, Math.min(0.07, off)) / 0.0016;
        aimWait += dt;
        mouse.down = aimWait > 0.35 && !(w.charge > 0 && w.range > d - 1 && Math.abs(off) < 0.12);
        if (!mouse.down && w.charge > 0) aimWait = 0;
      }
      if ((style === 'weapon' && atFlame.length > 1) || (style === 'all' && (atFlame.length > 1 || (mages.length && bow.arrows > 3))) || (style !== 'camp' && !best && up.some((s) => to(s) < 12)) || w.hp < 30) pressed.add('KeyE');
    } else {
      const near = up.filter((o) => to(o) < 6).sort((a, b) => to(a) - to(b));
      const foes = style === 'sword' || style === 'both' ? [...up].sort((a, b) => to(a, { x: 0, z: 0 }) + to(a) * 0.5 - to(b, { x: 0, z: 0 }) - to(b) * 0.5) : atFlame.length ? atFlame : near;
      const s = foes[0];
      const isClose = up.some((o) => to(o) < 4.5);
      const aimed = style === 'bow' ? far[0] : style === 'both' ? (atFlame.length < 2 && far[0]) : style === 'all' && atFlame.length < 2 && mages[0];
      if (aimed && !(isClose && style !== 'bow') && (bow.arrows > 0 || bow.isDrawing || style === 'bow')) {
        shoot(aimed);
        if (isClose) held.add('KeyS');
      } else if (style === 'bow') {
        if (isClose) held.add('KeyS'), held.add('KeyA');
      } else if (hero.hasBow) useBow(false);
      else if (s && (style !== 'camp' || w.hp < 30)) {
        go(s.x, s.z);
        if (to(s) < 3) {
          mouse.down = true;
          held.clear();
        }
        if (up.filter((o) => to(o) < 2.6).length > 3 && hero.dodgeWait <= 0) (view.yaw += Math.PI), held.add('KeyW'), pressed.add('ShiftLeft');
      } else if (style !== 'sword' && style !== 'both') {
        if (to(w) < 5) {
          if (w.hp < 170 && !up.length) held.add('KeyR');
          else if (vigil.phase === 'fight' && w.hp > 40) pressed.add('KeyE');
        } else go(w.x + 1, w.z + 2.5);
      }
    }
    g.step(dt);
    if (i % 300 === 0) await new Promise((r) => setTimeout(r));
  }
  held.clear();
  mouse.down = false;
  return `${style}: ${g.phase} ${Math.round(time)}s, slag ${vigil.stroke}, lykta ${Math.round(vigil.flame)}, hp ${Math.round(hero.hp)}, ${horde.stats.killed}x, flest ${most}, runt hjälten ${around}, vid vapnet ${Math.round(crewed)}s, pilar ${shots} | ${log.join(' | ')}`;
};
