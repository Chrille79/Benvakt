import * as THREE from 'three/webgpu';
import { sight } from './assets';
import { createAreas } from './areas';
import { createAudio } from './audio';
import { createBolts } from './bolts';
import { createFx } from './fx';
import { createHero } from './hero';
import { createHorde, type Prey, type Skeleton } from './horde';
import { cliffAt, heightAt } from './layout';
import { createNav } from './nav';
import { createNight } from './night';
import { createScenery } from './scenery';
import { CRANK_TIME, HERO, HORDE, NIGHT, WEAPONS } from './tuning';
import { clamp, damp, lerp, pick, rand, smoothstep } from './util';
import { createWeapons, type Weapon } from './weapons';

const $ = <T extends HTMLElement>(q: string) => document.querySelector<T>(q)!;
const options = new URLSearchParams(location.search);
const canvas = $<HTMLCanvasElement>('#view');
const startButton = $<HTMLButtonElement>('#start');

async function main() {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  await renderer.init();
  let sharpness = Math.min(devicePixelRatio, Number(options.get('skarpa') ?? 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
  const resize = () => {
    renderer.setPixelRatio(sharpness);
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  };
  resize();
  addEventListener('resize', resize);

  const nav = createNav();
  const audio = createAudio();
  const scenery = await createScenery(scene, nav);
  const night = createNight(renderer, scene, camera, scenery.lamps);
  const fx = await createFx(scene, camera, (kind, x, z, speed) => {
    const sound = kind === 'stone' ? 'stone' : kind === 'iron' ? 'metal' : kind === 'wood' ? 'wood' : 'bone';
    audio.play(sound, x, z, clamp(speed / 26, 0.08, 0.4), rand(0.9, 1.4));
  });
  const horde = await createHorde(scene, nav, fx, audio);

  // ------------------------------------------------------------ Time that bends
  let freeze = 0;
  let slow = 0;
  let combo = 0;
  let comboTimer = 0;
  const celebrate = (killed: number) => {
    combo += killed;
    comboTimer = 1.1;
  };
  const hero = await createHero(scene, nav, horde, fx, audio, (count, killed) => {
    freeze = Math.max(freeze, killed ? 0.075 : 0.045);
    fx.shake.trauma = Math.min(1, fx.shake.trauma + 0.2 + count * 0.04);
    celebrate(killed);
  });
  let manned: Weapon | null = null;
  const leave = () => {
    if (!manned) return;
    manned.manned = false;
    manned.charge = 0;
    hero.seat = null;
    view.yaw = manned.yaw;
    view.pitch = -0.12;
    manned = null;
  };
  const weapons = await createWeapons(scene, nav, horde, fx, audio, night, scenery, hero.pos, {
    onBlast(x, z, killed, size) {
      celebrate(killed);
      if (size < 2) return;
      if (killed >= 3) freeze = Math.max(freeze, 0.05);
      if (killed >= 9) slow = 0.55;
      const d = Math.hypot(hero.pos.x - x, hero.pos.z - z);
      if (!manned && d < size * 0.55) hero.hurt(26 * (1 - d / size), x, z);
    },
    onBroken(w) {
      if (w !== manned) return;
      leave();
      hero.hurt(12, w.x + Math.sin(w.yaw), w.z + Math.cos(w.yaw));
      hero.vel.set(-Math.sin(w.yaw) * 15, 0, -Math.cos(w.yaw) * 15);
      say('Vapnet gick sönder!', 2);
    },
  });

  // ------------------------------------------------------------ Controls
  const held = new Set<string>();
  const pressed = new Set<string>();
  const mouse = { x: 0, y: 0, down: false, clicked: false, rolled: false };
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    held.add(e.code);
    pressed.add(e.code);
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'Escape' && !document.pointerLockElement) pause();
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => (held.clear(), (mouse.down = false)));
  canvas.addEventListener('mousedown', (e) => {
    if (e.button === 2) mouse.rolled = true;
    if (e.button !== 0) return;
    if (phase === 'play' && document.pointerLockElement !== canvas) lock();
    mouse.down = mouse.clicked = true;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mouseup', () => (mouse.down = false));
  addEventListener('mousemove', (e) => {
    // Some browsers refuse to lock the pointer. Then it works until the edge of the window
    if (phase !== 'play' || paused) return;
    mouse.x += clamp(e.movementX, -250, 250);
    mouse.y += clamp(e.movementY, -250, 250);
  });
  const lock = () => void Promise.resolve(canvas.requestPointerLock() as unknown).catch(() => {});

  // ------------------------------------------------------------ The night
  type Phase = 'menu' | 'play' | 'dead' | 'won';
  let phase: Phase = 'menu';
  let paused = false;
  let clock = 0; // Seconds since midnight
  let hour = -1;
  let spawnTimer = 0;
  let rush = 0;
  let endTimer = 0;
  let work = 0;
  let storm = 25;
  let message = '';
  let messageTimer = 0;
  const say = (text: string, seconds = 3) => {
    message = text;
    messageTimer = seconds;
  };
  const view = { yaw: Math.atan2(-0.5, -0.79), pitch: -0.05, fov: 62, pos: new THREE.Vector3(0, 4, 8), look: new THREE.Vector3() };

  /** One that hunts the hero wherever he goes, out of the dark. */
  const spawn = () => {
    for (let i = 0; i < 12; i++) {
      const a = rand(0, Math.PI * 2);
      const d = rand(30, 42);
      const x = hero.pos.x + Math.sin(a) * d;
      const z = hero.pos.z + Math.cos(a) * d;
      if (Math.hypot(x, z) > 84 || cliffAt(x, z) > 0.02 || !nav.isReachable(x, z)) continue;
      const s = horde.spawn(horde.randomKind(clock / (NIGHT.seconds / NIGHT.hours)), x, z, false);
      if (s) s.hunter = true;
      return;
    }
  };
  const begin = () => {
    leave();
    horde.clear();
    weapons.reset();
    hero.reset();
    areas.reset();
    bolts.clear();
    Object.assign(view, { yaw: Math.atan2(-0.5, -0.79), pitch: -0.05 });
    clock = 0;
    hour = -1;
    rush = 0;
    combo = 0;
    storm = 25;
    phase = 'play';
    paused = false;
    $('#menu').hidden = true;
    $('#hud').hidden = false;
  };
  const showEnd = (title: string, text: string) => {
    document.exitPointerLock?.();
    $('#menu').hidden = false;
    $('#menu h1').textContent = title;
    $('#menu .lead').textContent = text;
    startButton.textContent = 'Spela igen';
  };
  startButton.addEventListener('click', () => {
    void audio.start();
    if (paused) {
      paused = false;
      $('#menu').hidden = true;
    } else begin();
    lock();
  });
  const pause = () => {
    if (phase !== 'play' || paused) return;
    paused = true;
    showEnd('PAUS', 'Natten väntar på dig.');
    startButton.textContent = 'Fortsätt';
  };
  document.addEventListener('pointerlockchange', () => void (document.pointerLockElement || pause()));
  const time = () => {
    const minutes = Math.floor((clock / NIGHT.seconds) * NIGHT.hours * 60);
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  };

  const areas = createAreas(scene, nav, horde, hero, fx, audio, scenery, (z) => {
    say(`${z.name} vaknar!`, 3);
    fx.rumble(0.45, hero.pos.x, hero.pos.z, hero.pos);
    audio.boom(z.x, z.z, 0.5);
  });
  const bolts = createBolts(scene, hero, fx, audio);
  horde.onCast.push(bolts.cast);
  const result = () => {
    const best = Number(localStorage.getItem('benvakt-bast') ?? 0);
    const points = areas.stats.points;
    if (points > best) localStorage.setItem('benvakt-bast', String(points));
    return `Du samlade ${points} kristaller och slog sönder ${horde.stats.killed} skelett.\n${points > best ? 'Nytt rekord!' : `Ditt rekord är ${best}.`}`;
  };
  const heroPrey: Prey = { x: 0, y: 0, z: 0, reach: 1.75, hurt: (damage, s) => void hero.hurt(damage, s.x, s.z) };
  const weaponPrey = new Map<Weapon, Prey>(weapons.list.map((w) => [w, { x: w.x, y: w.y, z: w.z, reach: w.collider.r + 1.25, hurt: (damage) => weapons.hurt(w, damage) }]));
  const preyOf = (s: Skeleton): Prey | null => {
    if (hero.dead) return null;
    if (manned) return weaponPrey.get(manned)!;
    const d = Math.hypot(hero.pos.x - s.x, hero.pos.z - s.z);
    for (const w of weapons.list) if (w.crank > 0 && w.hp > 0 && Math.hypot(w.x - s.x, w.z - s.z) < Math.min(9, d * 0.8)) return weaponPrey.get(w)!;
    return heroPrey;
  };

  const stepPlay = (dt: number, real: number) => {
    const turn = -mouse.x * 0.0023;
    const tilt = -mouse.y * 0.0021;
    const wantsDodge = pressed.has('ShiftLeft') || pressed.has('ShiftRight') || mouse.rolled;
    const reachable = manned ? null : weapons.nearest(hero.pos.x, hero.pos.y, hero.pos.z, HERO.leapReach);
    const near = manned ? null : weapons.nearest(hero.pos.x, hero.pos.y, hero.pos.z, HERO.workReach);
    if (phase === 'play') {
      if (manned && (pressed.has('Space') || wantsDodge)) {
        // Out with a leap or a roll, backwards unless told otherwise
        const yaw = manned.yaw;
        leave();
        hero.yaw = yaw + Math.PI;
        if (pressed.has('Space')) hero.launch(HERO.jump * 0.85, -Math.sin(yaw) * 9, -Math.cos(yaw) * 9);
        pressed.delete('Space');
      } else if (pressed.has('KeyE')) {
        if (manned) leave();
        else if (reachable && reachable.hp > 0) {
          manned = reachable;
          manned.yaw = view.yaw;
          manned.pitch = 0;
          hero.leap = 1;
          hero.dodge = hero.swing = 0;
          weapons.board(manned);
        }
      }
      // Wind it up, or mend it
      if (!manned && near && held.has('KeyR') && (near.hp < WEAPONS[near.kind].hp * 0.67 || near.crank < 28)) {
        if (work === 0) audio.play('creak', near.x, near.z, 0.7, 1.2);
        work += dt;
        hero.seat = { x: hero.pos.x, z: hero.pos.z, yaw: Math.atan2(near.x - hero.pos.x, near.z - hero.pos.z), work: true };
        if (work > CRANK_TIME) {
          work = 0;
          audio.play('latch', near.x, near.z, 1, 1.1);
          if (near.hp < WEAPONS[near.kind].hp * 0.67) weapons.repair(near);
          else weapons.crankUp(near);
        }
      } else {
        work = 0;
        if (!manned) hero.seat = null;
      }
    }
    if (manned) {
      const w: Weapon = manned;
      weapons.control(w, dt, turn * (w.kind === 'gatling' ? 0.8 : 0.7), tilt * 0.8, mouse.down && phase === 'play');
      hero.seat = { x: w.x - Math.sin(w.yaw) * w.model.seat, z: w.z - Math.cos(w.yaw) * w.model.seat, yaw: w.yaw, work: false };
    } else {
      view.yaw += turn;
      view.pitch = clamp(view.pitch + tilt, -0.75, 0.42);
    }
    hero.update(dt, {
      x: (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0),
      z: (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0),
      dodge: wantsDodge,
      jump: pressed.has('Space'),
      hold: held.has('Space'),
      swing: mouse.clicked || (mouse.down && hero.swing <= 0),
    }, view.yaw);
    heroPrey.x = hero.pos.x;
    heroPrey.y = hero.pos.y;
    heroPrey.isPerched = hero.perched > 0;
    heroPrey.z = hero.pos.z;

    if (phase === 'play') {
      clock += dt;
      const h = Math.floor(clock / (NIGHT.seconds / NIGHT.hours));
      if (h !== hour) {
        hour = h;
        audio.bell(h === 0 ? 3 : Math.min(h, 5));
        night.lightning();
        if (h > 0) rush = HORDE.hunters + h * HORDE.huntersPerHour;
        const grown = h > 0 && h < NIGHT.hours ? areas.regrow() : [];
        const strikes = ['', 'ett', 'två', 'tre', 'fyra', 'fem'][h];
        if (h === 0) say('Samla så många kristaller du hinner före klockan sex', 6);
        else if (h < NIGHT.hours) say(`Klockan slår ${strikes}. ${grown.length ? `Nya kristaller: ${grown.join(' och ')}` : 'Några är ute efter dig …'}`, 5);
      }
      storm -= dt;
      if (storm < 0) {
        storm = rand(22, 48);
        night.lightning();
        audio.thunder();
      }
      spawnTimer -= dt;
      if (rush > 0 && spawnTimer <= 0 && clock < NIGHT.seconds * 0.97) {
        spawnTimer = 0.25;
        rush--;
        spawn();
      }
      if (hero.dead) {
        phase = 'dead';
        endTimer = 2.6;
        leave();
        slow = 1.2;
      } else if (clock >= NIGHT.seconds) {
        phase = 'won';
        endTimer = 7;
        leave();
        audio.bell(6);
      }
    } else if (phase === 'won' && horde.list.length && Math.random() < dt * 40) {
      const s = pick(horde.list);
      horde.kill(s, 0, 2, 0, 1.4);
    }
    if (phase === 'dead' || phase === 'won') {
      const before = endTimer;
      endTimer -= real;
      if (before > 0 && endTimer <= 0) {
        if (phase === 'dead') showEnd('NATTEN TOG DIG', `Klockan var ${time()}.\n${result()}`);
        else showEnd('GRYNING', `Du överlevde natten!\n${result()}`);
      }
    }
    areas.update(dt, clock / (NIGHT.seconds / NIGHT.hours), phase === 'play');
    horde.update(dt, hero.pos, preyOf);
    weapons.update(dt);
    bolts.update(dt);
    navTimer -= dt;
    if (navTimer <= 0) {
      navTimer = 0.25;
      nav.search(manned ? hero.pos.x : hero.pos.x, hero.pos.z);
    }
  };
  let navTimer = 0;

  // ------------------------------------------------------------ Camera
  const goal = new THREE.Vector3();
  const look = new THREE.Vector3();
  const moveCamera = (dt: number, t: number) => {
    let fov = 62;
    let stiff = 18;
    if (phase === 'menu') {
      const a = -0.35 + Math.sin(t * 0.07) * 0.2;
      goal.set(3 - Math.sin(a) * 12, 3.1, 14 + Math.cos(a) * 2);
      look.set(-12, 7.5, -20);
      stiff = 2;
    } else if (manned) {
      const w: Weapon = manned;
      const s = Math.sin(w.yaw);
      const c = Math.cos(w.yaw);
      if (w.kind === 'gatling') {
        const up = Math.sin(w.pitch);
        goal.set(w.x - s * 3.7 - c * 1.75, w.y + 2.95 - up * 2.2, w.z - c * 3.7 + s * 1.75);
        look.set(w.x + s * 30, w.y + 1.6 + Math.tan(w.pitch) * 30, w.z + c * 30);
        fov = mouse.down && !w.jammed ? 55 : 60;
        stiff = 26;
      } else {
        const far = w.range / 60;
        goal.set(w.x - s * (7.4 + far * 1.8) - c * 0.6, w.y + 4.3 + far * 2.6, w.z - c * (7.4 + far * 1.8) + s * 0.6);
        look.set(w.x + s * w.range * 0.72, lerp(w.y, heightAt(w.x + s * w.range, w.z + c * w.range), 0.7) + 1.4, w.z + c * w.range * 0.72);
        fov = 60 - w.charge * 7 - (w.cooldown > 0 ? 3 : 0);
        stiff = 14;
      }
    } else {
      const s = Math.sin(view.yaw);
      const c = Math.cos(view.yaw);
      const cp = Math.cos(view.pitch);
      const back = 6.7;
      goal.set(hero.pos.x - s * cp * back - c * 0.85, hero.pos.y + 2.35 - Math.sin(view.pitch) * back, hero.pos.z - c * cp * back + s * 0.85);
      look.set(goal.x + s * cp * 20, goal.y + Math.sin(view.pitch) * 20, goal.z + c * cp * 20);
      fov = 62 + (hero.dodge > 0 ? 6 : 0) + clamp(Math.hypot(hero.vel.x, hero.vel.z) - 6, 0, 3);
      if (phase === 'won') {
        goal.y += 2;
        stiff = 2;
      }
    }
    goal.y = Math.max(goal.y, heightAt(goal.x, goal.z) + 0.6);
    const k = damp(stiff, dt);
    view.pos.lerp(goal, k);
    view.look.lerp(look, damp(stiff * 1.4, dt));
    view.fov += (fov - view.fov) * damp(9, dt);
    camera.position.copy(view.pos);
    camera.lookAt(view.look);
    camera.rotateX(fx.shake.y);
    camera.rotateY(fx.shake.x);
    camera.rotateZ(fx.shake.roll);
    if (Math.abs(camera.fov - view.fov) > 0.01) {
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    sight.eye.value.copy(camera.position);
    if (manned) sight.target.value.set(manned.x, manned.y + 1.8, manned.z);
    else sight.target.value.set(hero.pos.x, hero.pos.y + (phase === 'menu' ? -99 : 1.4), hero.pos.z);
  };

  // ------------------------------------------------------------ What is written on the screen
  const hud = { clock: $('#clock b'), bar: $('#clock span'), count: $('#clock small'), points: $('#points b'), life: $('#life span'), weapon: $('#weapon'), hint: $('#hint'), cross: $('#cross'), combo: $('#combo'), fps: $('#fps') };
  const signs = weapons.list.map(() => {
    const el = document.createElement('div');
    el.className = 'sign';
    $('#hud').append(el);
    return el;
  });
  const point = new THREE.Vector3();
  /** Shows the way to the weapons: how far it is, and which ones are broken or shooting by themselves. */
  const drawSigns = () =>
    weapons.list.forEach((w, i) => {
      const el = signs[i];
      const d = Math.hypot(w.x - hero.pos.x, w.z - hero.pos.z);
      point.set(w.x, w.y + 3.9, w.z).project(camera);
      el.hidden = phase !== 'play' || manned !== null || d < 5 || d > 32 || point.z > 1 || Math.abs(point.x) > 1.05;
      if (el.hidden) return;
      el.style.transform = `translate(${((point.x + 1) / 2) * innerWidth}px, ${Math.max(90, ((1 - point.y) / 2) * innerHeight)}px) translate(-50%, -100%)`;
      el.dataset.state = w.hp <= 0 ? 'broken' : w.crank > 0 ? 'auto' : 'ready';
      el.innerHTML = `<b>${WEAPONS[w.kind].name}</b> ${Math.round(d)} m${w.hp <= 0 ? ' · trasig' : ''}`;
    });
  const zoneSigns = areas.zones.map(() => {
    const el = document.createElement('div');
    el.className = 'sign';
    el.dataset.state = 'zone';
    $('#hud').append(el);
    return el;
  });
  const drawZones = () =>
    areas.zones.forEach((z, i) => {
      const el = zoneSigns[i];
      const d = Math.hypot(z.x - hero.pos.x, z.z - hero.pos.z);
      point.set(z.x, heightAt(z.x, z.z) + 9, z.z).project(camera);
      el.hidden = phase !== 'play' || manned !== null || d < z.r || z.left === 0 || point.z > 1 || Math.abs(point.x) > 0.95;
      if (el.hidden) return;
      el.style.transform = `translate(${((point.x + 1) / 2) * innerWidth}px, ${clamp(((1 - point.y) / 2) * innerHeight, 120, innerHeight * 0.7)}px) translate(-50%, -100%)`;
      el.innerHTML = `<b>${z.name}</b> ◆ ${z.left} · ${Math.round(d)} m`;
    });
  let hintText = '';
  const drawHud = (real: number) => {
    hud.clock.textContent = time();
    hud.bar.style.width = `${(clock / NIGHT.seconds) * 100}%`;
    hud.count.textContent = `${horde.stats.killed} skelett krossade`;
    hud.points.textContent = String(areas.stats.points);
    hud.life.style.width = `${(hero.hp / HERO.hp) * 100}%`;
    messageTimer -= real;
    drawSigns();
    drawZones();
    const near = manned ?? weapons.nearest(hero.pos.x, hero.pos.y, hero.pos.z, HERO.leapReach);
    hud.weapon.hidden = !near;
    if (near) {
      const def = WEAPONS[near.kind];
      $('#weapon b').textContent = def.name + (near.crank > 0 ? ` · går själv ${Math.ceil(near.crank)} s` : '');
      $('#weapon .hp span').style.width = `${(near.hp / def.hp) * 100}%`;
      $('#weapon em').textContent = near.kind === 'gatling' ? String(Math.floor(near.ammo)) : '●'.repeat(near.ammo) + '○'.repeat(def.ammo - near.ammo);
      $('#weapon .heat').hidden = near.kind !== 'gatling';
      $('#weapon .heat span').style.width = `${near.heat * 100}%`;
    }
    let text = messageTimer > 0 ? message : '';
    if (phase === 'play' && near) {
      const def = WEAPONS[near.kind];
      if (manned) text = near.jammed ? 'Överhettad!' : near.hp < def.hp * 0.25 ? 'Vapnet håller på att gå sönder! <kbd>E</kbd> Ur' : near.ammo < 1 ? 'Slut på skott. Spring till nästa! <kbd>E</kbd>' : near.kind === 'catapult' && clock < 90 ? 'Håll in musknappen och släpp' : text;
      else if (Math.hypot(near.x - hero.pos.x, near.z - hero.pos.z) > HERO.workReach) text = near.hp > 0 ? '<kbd>E</kbd> Hoppa in' : text;
      else if (near.hp <= 0) text = `<kbd>R</kbd> Håll in för att laga ${def.name.toLowerCase()}n`;
      else text = `<kbd>E</kbd> Hoppa in   <kbd>R</kbd> ${near.hp < def.hp * 0.67 ? 'Laga' : 'Veva igång'}`;
    }
    if (text !== hintText) hud.hint.innerHTML = hintText = text;
    hud.cross.hidden = !(manned?.kind === 'gatling');
    comboTimer -= real;
    if (comboTimer <= 0) combo = 0;
    if (combo >= 4) hud.combo.textContent = `${combo} krossade!`;
    hud.combo.style.opacity = combo >= 4 ? String(clamp(comboTimer * 3, 0, 1)) : '0';
    hud.combo.style.transform = `translateX(-50%) scale(${1 + Math.max(0, comboTimer - 0.9) * 2.4})`;
  };

  // ------------------------------------------------------------ Every frame
  let elapsed = 0;
  const step = (real: number) => {
    elapsed += real;
    let dt = paused ? 0 : Math.min(real, 0.05);
    if (freeze > 0) {
      freeze -= real;
      dt *= 0.06;
    } else if (slow > 0) {
      slow -= real;
      dt *= 0.32;
    }
    if (phase !== 'menu') {
      if (!paused) stepPlay(dt, real);
      drawHud(real);
    } else {
      hero.update(dt, { x: 0, z: 0, dodge: false, swing: false, jump: false, hold: false }, view.yaw);
      horde.update(dt, hero.pos, () => null);
      weapons.update(dt);
    }
    mouse.x = mouse.y = 0;
    mouse.clicked = mouse.rolled = false;
    pressed.clear();
    fx.update(dt);
    moveCamera(real, elapsed);
    weapons.aim(phase === 'play' ? manned : null);
    const dawn = phase === 'won' ? lerp(0.5, 1, clamp(1 - endTimer / 7, 0, 1)) : 0.5 * smoothstep(0.88, 1, clock / NIGHT.seconds);
    night.dawn.value = dawn;
    night.hurt.value += ((phase === 'dead' ? 0.9 : phase === 'play' ? smoothstep(45, 0, hero.hp) * 0.75 + Math.max(0, 0.35 - hero.calm) * 0.9 : 0) - night.hurt.value) * damp(9, real);
    night.update(dt, manned ? look.clone().lerp(hero.pos, 0.55) : hero.pos, dawn);
    horde.draw();
    Object.assign(audio.ear, { x: hero.pos.x, z: hero.pos.z, yaw: manned?.yaw ?? view.yaw });
  };
  const render = () => night.pipeline.render();

  // Counts frames, and gives up some sharpness if the computer can't keep up
  const pace = { frames: 0, since: performance.now(), fps: 0, low: 0 };
  let last = performance.now();
  const loop = () => {
    const now = performance.now();
    step(Math.min((now - last) / 1000, 0.1));
    last = now;
    render();
    pace.frames++;
    if (now - pace.since > 1000) {
      pace.fps = Math.round((pace.frames * 1000) / (now - pace.since));
      pace.frames = 0;
      pace.since = now;
      hud.fps.textContent = `${pace.fps} bilder/s · ${horde.list.length} skelett`;
      pace.low = pace.fps < 48 && phase === 'play' && !document.hidden ? pace.low + 1 : 0;
      if (pace.low >= 4 && sharpness > 0.65 && !options.has('skarpa')) {
        sharpness = Math.max(0.65, sharpness * 0.85);
        pace.low = 0;
        resize();
      }
    }
  };
  // For trying things out from the console
  if (import.meta.env.DEV) {
    Object.assign(window, {
      game: {
        hero, horde, weapons, areas, bolts, createNav, night, fx, nav, scenery, view, camera, renderer, scene, held, pressed, mouse, pace, begin, step, render, spawn,
        man: (i: number) => {
          leave();
          manned = weapons.list[i];
          manned.manned = true;
          hero.pos.set(manned.x, 0, manned.z);
        },
        leave,
        setClock: (s: number) => void ((clock = s), (hour = Math.floor(s / (NIGHT.seconds / NIGHT.hours)))),
        get phase() { return phase; },
        get clock() { return clock; },
        loop: (on: boolean) => { last = performance.now(); return renderer.setAnimationLoop(on ? loop : null); },
      },
    });
  }
  for (let i = 0; i < 9; i++) {
    const s = horde.spawn(pick(['minion', 'minion', 'warrior', 'rogue'] as const), rand(-15, -3), rand(-17, -7), false);
    if (s) s.yaw = rand(-0.5, 0.7);
  }
  await renderer.setAnimationLoop(loop);
  startButton.disabled = false;
  startButton.textContent = 'Överlev natten';
}

main().catch((error) => {
  console.error(error);
  startButton.textContent = 'Spelet kunde inte starta';
  $('#menu .lead').textContent = `Något gick fel: ${error.message ?? error}`;
});
