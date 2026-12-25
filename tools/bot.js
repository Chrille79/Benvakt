// Plays the graveyard by itself, for finding faults and judging how hard it is. In the console of the dev server:
// await import('/tools/bot.js'); await vigil('weapon')
// Styles: 'weapon' shoots from the catapult and jumps out when they are at the flame, 'sword' never uses it, 'camp' never leaves it.
window.vigil = async (style = 'weapon', limit = 600) => {
  const g = window.game;
  g.loop(false);
  g.begin();
  const { hero, horde, weapons, held, pressed, mouse, view, vigil } = g;
  const w = weapons.list[0];
  const trail = [[-5, 57], [8, 45], [1, 33], [0, 24], [0, 14]];
  const dt = 1 / 30;
  let time = 0, step = 0, crewed = 0, most = 0, around = 0, aimWait = 0;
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
    const go = (x, z) => {
      view.yaw = Math.atan2(x - hero.pos.x, z - hero.pos.z);
      held.add('KeyW');
    };
    if (vigil.phase === 'walk') {
      const [x, z] = trail[step];
      if (Math.hypot(x - hero.pos.x, z - hero.pos.z) < 1.5 && step < trail.length - 1) step++;
      go(x, z);
    } else if (vigil.phase === 'open') go(hero.pos.z > 4 && Math.abs(hero.pos.x) < 4 ? 5 : hero.pos.z > -6 ? 4 : 0, hero.pos.z > -6 ? hero.pos.z - 4 : -34);
    else if (w.manned) {
      crewed += dt;
      const targets = up.filter((s) => to(s, w) > 8 && to(s, w) < 45);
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
      if ((style === 'weapon' && atFlame.length > 1) || w.hp < 30) pressed.add('KeyE');
    } else {
      const foes = style === 'sword' ? [...up].sort((a, b) => to(a, { x: 0, z: 0 }) + to(a) * 0.5 - to(b, { x: 0, z: 0 }) - to(b) * 0.5) : atFlame;
      const s = foes[0];
      if (s && (style !== 'camp' || w.hp < 30)) {
        go(s.x, s.z);
        if (to(s) < 3) {
          mouse.down = true;
          held.clear();
        }
        if (up.filter((o) => to(o) < 2.6).length > 3 && hero.dodgeWait <= 0) (view.yaw += Math.PI), held.add('KeyW'), pressed.add('ShiftLeft');
      } else if (style !== 'sword') {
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
  return `${style}: ${g.phase} ${Math.round(time)}s, slag ${vigil.stroke}, lykta ${Math.round(vigil.flame)}, hp ${Math.round(hero.hp)}, ${horde.stats.killed}x, flest ${most}, runt hjälten ${around}, vid vapnet ${Math.round(crewed)}s | ${log.join(' | ')}`;
};
