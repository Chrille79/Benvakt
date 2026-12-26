import * as THREE from 'three/webgpu';
import { sight } from './assets';
import { createAudio } from './audio';
import { createBolts } from './bolts';
import { createFx } from './fx';
import { createHorde, type Order, type Skeleton } from './horde';
import { along, heightAt, pointOn, ROADS, streamAt } from './layout';
import { createMap } from './map';
import { createSouls } from './souls';
import { createNav } from './nav';
import { createNight } from './night';
import { createScenery } from './scenery';
import { createSniper } from './sniper';
import { GROUPS, LEVELS, MAGE, NIGHT, RAID, SNIPER, SOULS, START, WARNING, WAYS, WEAPONS, type Way, type WeaponKind } from './tuning';
import { clamp, damp, lerp, rand, smoothstep } from './util';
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
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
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

  // ------------------------------------------------------------ What one does oneself, and what they do alone
  let freeze = 0;
  let slow = 0;
  let combo = 0;
  let comboTimer = 0;
  const score = { mine: 0, theirs: 0, best: 0, switches: 0, souls: 0, seconds: [0] };
  const count = (killed: number, isMine: boolean) => {
    if (!isMine) return void (score.theirs += killed);
    score.mine += killed;
    combo += killed;
    if (killed) comboTimer = 1.1;
    score.best = Math.max(score.best, killed);
  };
  const weapons = await createWeapons(scene, nav, horde, fx, audio, night, scenery, audio.ear, {
    onBlast(x, z, killed, size, isCrewed) {
      count(killed, isCrewed);
      // The bang covers it at first, so the bones come right after
      if (killed >= 4) audio.play('crash', x, z, Math.min(1.6, 0.7 + killed * 0.06), 0.95, 0.1, 0.12);
      if (!isCrewed || size < 2) return;
      if (killed >= 3) freeze = Math.max(freeze, 0.05);
      if (killed >= 9) slow = 0.45;
    },
    onBroken(w) {
      say(`<kbd>${weapons.list.indexOf(w) + 1}</kbd> ${w.name} gick sönder!`, 3);
      if (seat !== null && posts[seat].weapon === w) goUp();
    },
  });
  const sniper = await createSniper(scene, horde, fx, audio, night, (killed, far, isCrewed) => {
    count(killed, isCrewed);
    if (!isCrewed) return;
    fx.shake.trauma = Math.min(1, fx.shake.trauma + 0.22);
    if (killed) freeze = Math.max(freeze, far > 45 ? 0.07 : 0.04);
  });
  const bolts = createBolts(scene, weapons, fx, audio, (w) => {
    if (w.hp > 0) say(`${w.name} beskjuts av en magiker. Krypskytten <kbd>0</kbd> når den`, 2.5);
  });

  // ------------------------------------------------------------ The places one can be, apart from above
  const posts: { name: string; x: number; y: number; z: number; weapon: Weapon | null }[] = [
    ...weapons.list.map((w) => ({ get name() { return w.built ? w.def.name : 'Tom plats'; }, x: w.x, y: w.y + 3.6, z: w.z, weapon: w })),
    { name: SNIPER.name, x: sniper.x, y: sniper.y + 3, z: sniper.z, weapon: null },
  ];
  const keyOf = (i: number) => (posts[i].weapon ? i + 1 : 0);
  let seat: number | null = null;
  let fly = 0; // Seconds left of the camera's way there
  const release = () => {
    if (seat === null) return;
    const w = posts[seat].weapon;
    if (w) {
      w.manned = false;
    } else sniper.manned = false;
    seat = null;
  };
  const goUp = () => {
    if (seat === null) return;
    closeShop();
    release();
    fly = 0.6;
    mouse.down = false;
    if (document.pointerLockElement) document.exitPointerLock();
  };
  const take = (i: number) => {
    if (phase !== 'play' || paused || seat === i) return;
    const w = posts[i].weapon;
    if (w && !w.built) {
      goUp();
      return void openShop(i);
    }
    closeShop();
    if (w && w.hp <= 0) return void say(`${w.name} är trasig. ${w.siege ? 'Skeletten måste bort innan den kan lagas' : `Hel om ${Math.ceil(w.mending)} s`}`, 1.5);
    release();
    seat = i;
    fly = 0.45;
    score.switches++;
    mouse.down = mouse.clicked = false;
    if (w) weapons.board(w);
    else sniper.board();
    lock();
  };

  // ------------------------------------------------------------ Souls, and what they buy
  let wealth = 0;
  let wealthBeat = 0;
  const souls = createSouls(scene, fx, (worth) => {
    if (phase !== 'play') return;
    wealth += worth;
    score.souls += worth;
    wealthBeat = 1;
    // Many can come at once, and then one is enough
    audio.play('soul', undefined, undefined, worth > 1 ? 0.34 : 0.22, 1, 0.25);
  });
  horde.onKill.push((s) => {
    if (phase === 'play') souls.rise(s.x, s.y, s.z, s.kind === 'mage' ? SOULS.mage : s.raid >= 0 ? SOULS.raider : SOULS.minion);
  });
  const priceOf = (kind: WeaponKind, level: number) => Math.round(WEAPONS[kind].cost * LEVELS[level - 1].price);
  const pay = (price: number) => {
    if (phase !== 'play' || paused) return false;
    if (wealth < price) {
      say(`Det fattas ${price - wealth} själar`, 1.5);
      return false;
    }
    wealth -= price;
    return true;
  };
  const raise = (w: Weapon) => {
    audio.play('wood', w.x, w.z, 1, 1.1);
    audio.play('latch', w.x, w.z, 1, 0.9);
    fx.dirt(w.x, w.y, w.z, 18);
    for (let i = 0; i < 26; i++) fx.puff({ x: w.x, y: w.y + 0.4, z: w.z, vx: rand(-3, 3), vy: rand(1, 6), vz: rand(-3, 3), size: rand(0.15, 0.4), grow: 0.2, life: rand(0.5, 1.1), r: 0.4, g: 1.5, b: 3.4, alpha: 0.9, heat: 0.7 });
    night.flash(w.x, w.y + 2, w.z, 160, 0x70c8ff, 4);
  };
  const build = (i: number, kind: WeaponKind) => {
    const w = weapons.list[i];
    if (!w || w.built || (kind === 'howitzer' && !w.big) || !pay(priceOf(kind, 1))) return false;
    weapons.build(w, kind);
    raise(w);
    closeShop();
    return true;
  };
  const upgrade = (i: number, way: Way) => {
    const w = weapons.list[i];
    if (!w?.built || w.level >= LEVELS.length) return false;
    if (w.hp <= 0) {
      say(`${w.name} måste vara hel för att uppgraderas`, 2);
      return false;
    }
    if (!pay(priceOf(w.kind, w.level + 1))) return false;
    weapons.build(w, w.kind, [...w.ways, way]);
    raise(w);
    say(`${w.name} är nu ${WAYS[way].name.toLowerCase()}`, 2);
    closeShop();
    return true;
  };
  const marksOf = (w: Weapon) => w.ways.map((way) => WAYS[way].mark).join('');
  /** Half broken gives half as much. */
  const backOf = (w: Weapon) => Math.round(w.spent * SOULS.back * (w.hp / w.def.hp));
  const sell = (i: number) => {
    const w = weapons.list[i];
    if (!w?.built) return;
    wealth += backOf(w);
    if (seat === i) goUp();
    fx.rubble('wood', w.x, w.y, w.z, 0.5, w.x - 1, w.z);
    audio.play('wood', w.x, w.z, 1, 0.6);
    weapons.remove(w);
    closeShop();
  };

  // The little menu beside a place
  const shopBox = $('#shop');
  let shop: number | null = null;
  let shopText = '';
  const closeShop = () => {
    shop = null;
    shopBox.hidden = true;
    weapons.reach(null);
  };
  interface Offer { label: string; about: string; price: string; can: boolean; hover?: [WeaponKind, number]; go: () => void }
  const offersOf = (i: number): Offer[] => {
    const w = weapons.list[i];
    if (!w.built)
      return (['gatling', 'catapult', ...(w.big ? ['howitzer' as const] : [])] as WeaponKind[]).map((kind) => ({
        label: WEAPONS[kind].name, about: WEAPONS[kind].about, price: String(priceOf(kind, 1)), can: wealth >= priceOf(kind, 1), hover: [kind, 1], go: () => build(i, kind),
      }));
    const next = w.level + 1;
    const price = next <= LEVELS.length ? priceOf(w.kind, next) : 0;
    const upgrades = (price ? ['fast', 'tough'] as const : []).map((way): Offer => ({
      label: `${WAYS[way].mark} ${WAYS[way].name}`, about: WAYS[way].about, price: String(price), can: w.hp > 0 && wealth >= price, hover: [w.kind, next], go: () => upgrade(i, way),
    }));
    // Whoever stands at it only wants to choose
    if (seat === i) return upgrades;
    return [
      { label: 'Ta över', about: 'Du skjuter själv', price: '', can: w.hp > 0, hover: [w.kind, w.level], go: () => take(i) },
      ...upgrades,
      { label: 'Riv', about: 'Platsen blir ledig', price: `+${backOf(w)}`, can: true, go: () => sell(i) },
    ];
  };
  const openShop = (i: number) => {
    const w = posts[i].weapon;
    if (phase !== 'play' || paused || !w) return;
    if (seat === i && w.level >= LEVELS.length) return say(`${w.name} går inte att uppgradera mer`, 2);
    shop = i;
    shopText = '';
    shopBox.hidden = false;
    weapons.reach(null);
  };
  const drawShop = () => {
    if (shop === null) return;
    const offers = offersOf(shop);
    const w = weapons.list[shop];
    const text = `<b>${w.built ? `${w.def.name} ${marksOf(w)}, nivå ${w.level}`.replace(' ,', ',') : w.big ? 'Stor plats' : 'Liten plats'}</b>${w.built && w.level < LEVELS.length ? '<small>En uppgradering ger också mer kraft och lagar vapnet</small>' : ''}${offers.map((o, k) => `<button ${o.can ? '' : 'data-poor'} data-k="${k}"><kbd>${k + 1}</kbd><span>${o.label}<small>${o.about}</small></span><em>${o.price}</em></button>`).join('')}`;
    if (text !== shopText) shopBox.innerHTML = shopText = text;
    const p = seat === null ? places[shop] : { x: innerWidth * 0.6, y: innerHeight * 0.45 };
    shopBox.style.left = `${clamp(p.x + 84, 8, innerWidth - shopBox.offsetWidth - 8)}px`;
    shopBox.style.top = `${clamp(p.y - 30, 8, innerHeight - shopBox.offsetHeight - 100)}px`;
  };
  const offerAt = (e: Event) => {
    const button = (e.target as HTMLElement).closest('button');
    return button && shop !== null ? offersOf(shop)[Number(button.dataset.k)] : undefined;
  };
  // On the way down: the text can be drawn anew before the button is up again
  shopBox.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (e.button === 0) offerAt(e)?.go();
  });
  shopBox.addEventListener('mouseover', (e) => {
    const hover = offerAt(e)?.hover;
    if (shop !== null) weapons.reach(hover ? weapons.list[shop] : null, hover?.[0], hover?.[1]);
  });

  // ------------------------------------------------------------ Controls
  const held = new Set<string>();
  const pressed = new Set<string>();
  const mouse = { x: 0, y: 0, down: false, clicked: false, right: false, px: 0, py: 0, drags: false, moved: 0 };
  const steer = () => {
    if (shop !== null) {
      const offer = offersOf(shop).find((_, k) => pressed.has(`Digit${k + 1}`));
      if (offer) offer.go();
    } else posts.forEach((_, i) => pressed.has(`Digit${keyOf(i)}`) && take(i));
    if (pressed.has('KeyU')) {
      const i = seat ?? under();
      if (shop !== null) closeShop();
      else if (i >= 0) openShop(i);
    }
    if (pressed.has('Space') || pressed.has('KeyE')) seat === null ? Object.assign(above, FROM) : goUp();
  };
  addEventListener('keydown', (e) => {
    if (e.repeat) return;
    held.add(e.code);
    pressed.add(e.code);
    if (e.code === 'Space') e.preventDefault();
    if (e.code === 'Escape' && !document.pointerLockElement) shop !== null ? closeShop() : seat === null ? pause() : goUp();
  });
  addEventListener('keyup', (e) => held.delete(e.code));
  addEventListener('blur', () => (held.clear(), (mouse.down = mouse.right = false)));
  document.addEventListener('visibilitychange', () => document.hidden && !isTesting && pause());
  canvas.addEventListener('mousedown', (e) => {
    // The pointer may have been locked since it moved
    if (seat === null) Object.assign(mouse, { px: e.clientX, py: e.clientY });
    if (e.button === 2) mouse.right = true;
    if (e.button === 2 && seat === null && phase === 'play') {
      const i = under();
      if (i >= 0 && posts[i].weapon) openShop(i);
      return;
    }
    if (e.button !== 0 || phase !== 'play' || paused) return;
    if (seat === null) {
      closeShop();
      // A click takes over, a drag moves the picture
      mouse.drags = true;
      mouse.moved = 0;
      return;
    }
    if (document.pointerLockElement !== canvas) lock();
    mouse.down = mouse.clicked = true;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  addEventListener('mouseup', (e) => {
    if (e.button === 2) return void (mouse.right = false);
    mouse.down = false;
    if (!mouse.drags) return;
    mouse.drags = false;
    const i = mouse.moved < 6 && seat === null ? under() : -1;
    if (i >= 0) take(i);
  });
  canvas.addEventListener('wheel', (e) => {
    if (seat !== null || phase !== 'play' || paused) return;
    // Closer to what one points at
    const before = above.far;
    above.far = clamp(above.far * Math.exp(e.deltaY * 0.0011), 34, FROM.far);
    const k = 1 - above.far / before;
    above.x += ((e.clientX - innerWidth / 2) / innerHeight) * before * 0.83 * k;
    above.z += (e.clientY / innerHeight - 0.5) * before * k;
    keepIn();
  }, { passive: true });
  /** The picture from above: what is in the middle of it, and from how far away. */
  const FROM = { x: 0, z: 11, far: 0 };
  const fit = () => {
    // The whole field, however narrow the window is
    const all = Math.max(156, 212 / Math.max(0.6, innerWidth / innerHeight));
    if (above.far >= FROM.far) above.far = all;
    FROM.far = all;
  };
  const above = { ...FROM };
  fit();
  addEventListener('resize', fit);
  const keepIn = () => {
    // Zoomed all the way out there is nothing more to see at the sides
    const room = 1 - above.far / (FROM.far * 1.25);
    above.x = clamp(above.x, -80 * room, 80 * room);
    above.z = clamp(above.z, FROM.z - 90 * room, FROM.z + 80 * room);
  };
  const pan = (dt: number) => {
    const x = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
    const z = (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0) - (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0);
    if (!x && !z) return;
    above.x += x * above.far * 0.75 * dt;
    above.z += z * above.far * 0.75 * dt;
    keepIn();
  };
  addEventListener('mousemove', (e) => {
    mouse.px = e.clientX;
    mouse.py = e.clientY;
    if (mouse.drags) {
      mouse.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      const k = (above.far * 0.83) / innerHeight;
      above.x -= e.movementX * k;
      above.z -= e.movementY * k * 1.2;
      keepIn();
    }
    // Some browsers refuse to lock the pointer. Then it works until the edge of the window
    if (phase !== 'play' || paused || seat === null) return;
    mouse.x += clamp(e.movementX, -250, 250);
    mouse.y += clamp(e.movementY, -250, 250);
  });
  const lock = () => void Promise.resolve(canvas.requestPointerLock() as unknown).catch(() => {});
  // Escape lets go of the pointer: that is the way up
  document.addEventListener('pointerlockchange', () => void (document.pointerLockElement || goUp()));

  // ------------------------------------------------------------ The night
  type Phase = 'menu' | 'play' | 'lost' | 'won';
  let phase: Phase = 'menu';
  let paused = false;
  let isTesting = false;
  let clock = 0;
  let candles = NIGHT.candles;
  let next = 0;
  let endTimer = 0;
  let bellTimer = 0;
  let snuffed = 0; // Fades after somebody has got in
  let storm = 25;
  let message = '';
  let messageTimer = 0;
  const queue: { kind: 'minion' | 'mage'; road: number; at: number; raid: number }[] = [];
  const open = ROADS.map(() => false);
  const alarms = weapons.list.map(() => -99);
  const say = (text: string, seconds = 3) => {
    message = text;
    messageTimer = seconds;
  };

  const begin = () => {
    goUp();
    closeShop();
    souls.clear();
    wealth = START.souls;
    Object.assign(above, FROM);
    alarms.fill(-99);
    open.fill(false);
    horde.clear();
    weapons.reset();
    sniper.reset();
    scenery.restore();
    bolts.clear();
    queue.length = 0;
    Object.assign(score, { mine: 0, theirs: 0, best: 0, switches: 0, souls: 0, seconds: [0, ...posts.map(() => 0)] });
    clock = next = combo = snuffed = bellTimer = 0;
    candles = NIGHT.candles;
    storm = 25;
    phase = 'play';
    paused = false;
    messageTimer = 0;
    $('#menu').hidden = true;
    $('#hud').hidden = false;
    audio.hush();
    audio.bell(1);
  };
  const showEnd = (title: string, text: string, button: string) => {
    $('#menu').hidden = false;
    $('#menu h1').textContent = title;
    $('#menu .lead').textContent = text;
    startButton.textContent = button;
  };
  const pause = () => {
    if (phase !== 'play' || paused) return;
    goUp();
    closeShop();
    paused = true;
    showEnd('PAUS', 'Natten väntar på dig.', 'Fortsätt');
  };
  const result = () => {
    const total = Math.max(1, score.seconds.reduce((a, b) => a + b, 0));
    const most = [...score.seconds.keys()].filter((i) => score.seconds[i] / total > 0.02).sort((a, b) => score.seconds[b] - score.seconds[a]);
    const where = most.map((i) => `${i ? `${posts[i - 1].name.toLowerCase()} ${posts[i - 1].weapon ? i : ''}`.trim() : 'uppifrån'} ${Math.round((score.seconds[i] / total) * 100)}\u00a0%`).join(', ');
    return `${phase === 'won' ? `${candles} av ${NIGHT.candles} ljus brinner än.` : `Du höll ut till ${time()}.`}\nDu krossade ${score.mine} skelett själv och försvaret ${score.theirs}. Bästa skott: ${score.best}. Du samlade ${score.souls} själar.\n\nDu bytte plats ${score.switches} gånger: ${where}.`;
  };
  startButton.addEventListener('click', () => {
    void audio.start();
    if (paused) {
      paused = false;
      $('#menu').hidden = true;
    } else begin();
  });
  const time = () => {
    const minutes = Math.min(360, Math.floor((clock / NIGHT.seconds) * 360));
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  };

  // ------------------------------------------------------------ The dead walk down the road
  const targetOf = (s: Skeleton) => {
    // One of those that stand closest
    const whole = weapons.list.filter((w) => w.hp > 0).sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z)).slice(0, 3);
    return whole.length ? whole[Math.floor(Math.abs(s.lane) * 97) % whole.length] : null;
  };
  horde.onCast.push((s) => {
    const w = targetOf(s);
    if (s.kind === 'mage') {
      if (w) bolts.cast(s, w);
      return;
    }
    const mine = weapons.list[s.raid];
    if (!mine || mine.hp <= 0) return;
    weapons.hurt(mine, RAID.damage);
    fx.puff({ x: s.x + Math.sin(s.yaw) * 0.9, y: s.y + 1.2, z: s.z + Math.cos(s.yaw) * 0.9, size: 0.25, grow: 2, life: 0.18, r: 3, g: 1.8, b: 0.8, alpha: 0.8, heat: 0.6 });
    if (posts[seat ?? -1]?.weapon === mine) {
      snuffed = Math.max(snuffed, 0.35);
      fx.shake.trauma = Math.max(fx.shake.trauma, 0.22);
    }
  });
  /** The weapons that stand by a road, and where along it one turns off towards them. Always on their side of the stream. */
  const raids = ROADS.map((road) => weapons.list.flatMap((w, i) => {
    const near = along(w.x, w.z, road.line);
    if (near.distance > RAID.near) return [];
    const wet = along(road.crossing.x, road.crossing.z, road.line).at;
    return [{ i, at: w.z < streamAt(w.x) ? Math.min(near.at, wet - 10) : Math.max(near.at, wet + 10) }];
  }).sort((a, b) => a.at - b.at));
  const order: Order = { x: 0, z: 0, stand: false };
  const orderOf = (s: Skeleton): Order => {
    const road = ROADS[s.road];
    const at = along(s.x, s.z, road.line).at;
    order.stand = false;
    if (s.kind === 'mage' && at > MAGE.stand - 4) {
      const p = pointOn(road.line, MAGE.stand);
      const side = (s.lane < 0 ? -1 : 1) * (MAGE.aside - Math.abs(s.lane) * 3);
      order.x = p.x - p.dz * side;
      order.z = p.z + p.dx * side;
      if (Math.hypot(order.x - s.x, order.z - s.z) < 1.6) {
        const w = targetOf(s) ?? weapons.list[0];
        order.x = w.x;
        order.z = w.z;
        order.stand = true;
      }
      return order;
    }
    if (s.raid >= 0) {
      let goal = raids[s.road].find((r) => r.i === s.raid);
      let w: Weapon | undefined = weapons.list[s.raid];
      if (!goal || !w || w.hp <= 0) {
        // That one is done for. On to the next, if there is one further on
        const from = goal ? goal.at : at;
        goal = raids[s.road].find((r) => r.at > from && weapons.list[r.i].hp > 0);
        s.raid = goal ? goal.i : -1;
        w = goal && weapons.list[goal.i];
      }
      if (goal && w) {
        const dx = w.x - s.x;
        const dz = w.z - s.z;
        const d = Math.hypot(dx, dz);
        const reach = w.kind === 'gatling' ? 2.1 : 2.6;
        if (d < reach + 0.5) {
          order.x = w.x;
          order.z = w.z;
          order.stand = true;
          return order;
        }
        if (at > goal.at - 3 || d < 12) {
          // All around it, so that they do not stand in a line
          const a = Math.atan2(-dx, -dz) + s.lane * 1.1 * smoothstep(3, 9, d);
          order.x = w.x + Math.sin(a) * reach * 0.8;
          order.z = w.z + Math.cos(a) * reach * 0.8;
          return order;
        }
      }
    }
    // Those who have been at a weapon go straight back to the road first, and not into the stream
    const isAway = along(s.x, s.z, road.line).distance > road.width + 4;
    // Closer together through the gates and over the bridges
    let lane = road.lane;
    for (const [where, most] of road.narrow) lane = Math.min(lane, lerp(most, road.lane, smoothstep(6, 12, Math.abs(at + 2 - where))));
    const side = s.lane * lane;
    // On the inside of a bend the way ahead can be the very spot where it stands. Then it looks further
    for (let ahead = isAway ? -1 : 4; ahead < 14; ahead += 3) {
      const p = pointOn(road.line, Math.max(0, at + ahead));
      order.x = p.x - p.dz * side;
      order.z = p.z + p.dx * side;
      if (Math.hypot(order.x - s.x, order.z - s.z) > 2) break;
    }
    return order;
  };
  const rise = (dt: number) => {
    while (next < GROUPS.length && clock >= GROUPS[next].at) {
      const g = GROUPS[next++];
      // Part of them go for a weapon, all for the same one
      const whole = raids[g.road].filter((r) => weapons.list[r.i].hp > 0);
      const raid = g.at >= RAID.from && whole.length ? whole[Math.floor(rand(0, whole.length))].i : -1;
      for (let i = 0; i < g.count; i++) queue.push({ kind: 'minion', road: g.road, at: clock + rand(0, 8), raid: i < g.count * RAID.share ? raid : -1 });
      for (let i = 0; i < g.mages; i++) queue.push({ kind: 'mage', road: g.road, at: clock + rand(2, 8), raid: -1 });
      if (g.say) say(g.say, 5);
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      if (queue[i].at > clock) continue;
      const { kind, road, raid } = queue[i];
      const near = scenery.graves.filter((g) => Math.abs(g.x - ROADS[road].line[0][0]) < 12.5);
      const grave = near[Math.floor(rand(0, near.length))];
      horde.spawn(kind, grave.x + rand(-0.8, 0.8), grave.z + rand(-0.8, 0.8), road, raid);
      queue.splice(i, 1);
    }
    weapons.list.forEach((w, i) => {
      const before = w.siege;
      w.siege = 0;
      for (const s of horde.list) if (s.state !== 'spawn' && Math.hypot(s.x - w.x, s.z - w.z) < 5) w.siege++;
      if (w.siege && w.built && !before && w.hp > 0 && clock - alarms[i] > 12) {
        alarms[i] = clock;
        audio.play('creak', w.x, w.z, 1.5, 1.3);
        say(`${w.name} <kbd>${i + 1}</kbd> anfalls av skelett!`, 3);
      }
    });
    // The gates light up before somebody comes
    ROADS.forEach((_, i) => {
      const comes = GROUPS.some((g) => g.road === i && g.at - clock < WARNING && clock - g.at < 14);
      if (comes && !open[i]) {
        audio.play('creak', ROADS[i].line[1][0], -66, 3, 0.6);
        audio.play('moan', ROADS[i].line[1][0], -66, 4, 0.75, 0, 1.2);
      }
      open[i] = comes;
      for (const l of scenery.gates[i]) l.power += ((comes ? 2.6 : 0.15) - l.power) * damp(3, dt);
    });
    bellTimer -= dt;
    for (let i = horde.list.length - 1; i >= 0; i--) {
      const s = horde.list[i];
      if (s.z < 50 || along(s.x, s.z, ROADS[s.road].line).at < ROADS[s.road].long - 1.6) continue;
      // Into the church, where it puts out a candle
      horde.list.splice(i, 1);
      candles--;
      snuffed = 1;
      fx.dirt(s.x, s.y, s.z, 8);
      audio.play('punch', s.x, s.z, 0.8, 0.7);
      if (bellTimer <= 0) {
        bellTimer = 5;
        audio.bell(1);
        say(`De är inne i kyrkan! De kommer från ${['vänster', 'mitten', 'höger'][s.road]}`, 2.5);
      }
    }
  };

  const stepPlay = (dt: number, real: number) => {
    if (phase === 'play') {
      steer();
      if (seat === null) pan(real);
      const before = Math.floor((clock / NIGHT.seconds) * 6);
      clock += dt;
      score.seconds[seat === null ? 0 : seat + 1] += real;
      if (clock < NIGHT.seconds && Math.floor((clock / NIGHT.seconds) * 6) > before) audio.bell(1);
      rise(dt);
      storm -= dt;
      if (storm < 0) {
        storm = rand(22, 48);
        night.lightning();
        audio.thunder();
      }
      if (candles <= 0) {
        candles = 0;
        phase = 'lost';
        endTimer = 2.5;
        audio.defeat();
        goUp();
      } else if (clock >= NIGHT.seconds) {
        phase = 'won';
        endTimer = 4;
        goUp();
        audio.bell(3);
      }
    } else {
      const before = endTimer;
      endTimer -= real;
      // The sun takes those who are left, a few at a time
      if (phase === 'won') for (const s of horde.list) if (Math.random() < dt * 2.2) horde.kill(s, rand(-1, 1), 3, rand(-1, 1), 2);
      if (before > 0 && endTimer <= 0) showEnd(phase === 'won' ? 'GRYNING' : 'MÖRKRET VANN', result(), 'Spela igen');
    }
    if (seat !== null) {
      const w = posts[seat].weapon;
      const k = w ? (w.kind === 'gatling' ? 0.0018 : 0.0016) : 0.0021 * (camera.fov / 60);
      const isReady = fly < 0.2;
      if (w) weapons.control(w, dt, -mouse.x * k, -mouse.y * k, (mouse.down || mouse.clicked) && isReady);
      else sniper.control(dt, -mouse.x * k, -mouse.y * k, mouse.clicked && isReady, mouse.right && (held.has('ShiftLeft') || held.has('ShiftRight')));
    }
    horde.update(dt, audio.ear, orderOf);
    weapons.update(dt);
    sniper.update(dt);
    bolts.update(dt);
    souls.update(dt, weapons.list);
  };

  // ------------------------------------------------------------ Camera
  const view = { fov: 50, pos: new THREE.Vector3(-14, 9, 48), look: new THREE.Vector3(0, 0, -6) };
  const goal = new THREE.Vector3();
  const look = new THREE.Vector3();
  const middle = new THREE.Vector3();
  const moveCamera = (dt: number, t: number) => {
    let fov = 50;
    let stiff = 6;
    let haze = 0.0052;
    const w = seat === null ? null : posts[seat].weapon;
    fly = Math.max(0, fly - dt);
    if (phase === 'menu') {
      goal.set(-13 + Math.sin(t * 0.09) * 5, 7.5, 44);
      look.set(4, 5, -30);
      stiff = 2;
      haze = 0.012;
    } else if (seat === null) {
      fov = 45;
      // Flatter the closer one is
      const steep = lerp(0.62, 0.98, smoothstep(34, 110, above.far));
      look.set(above.x, 0, above.z);
      goal.set(above.x, Math.sin(steep) * above.far, above.z + Math.cos(steep) * above.far);
      haze = 0.55 / (above.far + 40);
      stiff = 9;
    } else if (!w) {
      goal.copy(sniper.eye);
      sniper.look(look).multiplyScalar(60).add(goal);
      fov = mouse.right ? SNIPER.fov : SNIPER.wide;
      stiff = 60;
      haze = 0.0075;
    } else {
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
        goal.set(w.x - s * (7.4 + far * 1.8) - c * 0.6, w.y + 4.8 + Math.min(far, 1.1) * 4.5, w.z - c * (7.4 + far * 1.8) + s * 0.6);
        look.set(w.x + s * w.range * 0.72, lerp(w.y, heightAt(w.x + s * w.range, w.z + c * w.range), 0.7) + 1.4, w.z + c * w.range * 0.72);
        fov = 58 - (w.cooldown > 0 ? 3 : 0);
        stiff = 14;
      }
      haze = w.kind === 'howitzer' ? 0.0068 : 0.0085;
    }
    goal.y = Math.max(goal.y, heightAt(goal.x, goal.z) + 0.6);
    if (fly > 0) stiff = Math.min(stiff, 11);
    view.pos.lerp(goal, damp(stiff, dt));
    view.look.lerp(look, damp(stiff * 1.3, dt));
    view.fov += (fov - view.fov) * damp(fly > 0 ? 7 : 12, dt);
    night.density.value += (haze - night.density.value) * damp(5, dt);
    camera.position.copy(view.pos);
    camera.lookAt(view.look);
    const felt = seat === null ? 0.25 : w ? 1 : 0.3;
    camera.rotateX(fx.shake.y * felt);
    camera.rotateY(fx.shake.x * felt);
    camera.rotateZ(fx.shake.roll * felt);
    if (Math.abs(camera.fov - view.fov) > 0.01) {
      camera.fov = view.fov;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    sight.eye.value.copy(camera.position);
    if (w) sight.target.value.set(w.x, w.y + 1.8, w.z);
    else sight.target.value.copy(camera.position).y -= 99;
  };

  // ------------------------------------------------------------ What is written on the screen
  const hud = { clock: $('#clock b'), bar: $('#clock span'), candles: $('#candles'), hint: $('#hint'), cross: $('#cross'), scope: $('#scope'), combo: $('#combo'), fps: $('#fps'), heat: $('#heat'), souls: $('#souls b') };
  const cards = posts.map((p, i) => {
    const card = document.createElement('button');
    card.className = 'card';
    card.innerHTML = `<kbd>${keyOf(i)}</kbd><u title="Uppgradera">▲</u><b></b><small></small><i><span></span></i>`;
    card.addEventListener('contextmenu', (e) => (e.preventDefault(), openShop(i)));
    card.addEventListener('click', (e) => {
      card.blur();
      if ((e.target as HTMLElement).tagName === 'U') openShop(i);
      else take(i);
    });
    $('#posts').append(card);
    const sign = document.createElement('div');
    sign.className = 'sign';
    $('#hud').append(sign);
    return { card, sign, name: card.querySelector('b')!, up: card.querySelector('u')!, state: card.querySelector('small')!, bar: card.querySelector('span')! };
  });
  const map = createMap($<HTMLCanvasElement>('#map'), posts);
  const point = new THREE.Vector3();
  const places = posts.map(() => ({ x: 0, y: 0 }));
  /** The post under the pointer, or -1. */
  const under = () => {
    let best = -1;
    let near = 75;
    places.forEach((p, i) => {
      const d = Math.hypot(p.x - mouse.px, p.y + 14 - mouse.py);
      if (d < near) (near = d), (best = i);
    });
    return best;
  };
  let hintText = '';
  let candleText = '';
  const drawHud = (real: number) => {
    hud.clock.textContent = time();
    hud.bar.style.width = `${Math.min(1, clock / NIGHT.seconds) * 100}%`;
    const lights = `<b>${'▮'.repeat(candles)}</b><s>${'▮'.repeat(NIGHT.candles - candles)}</s>`;
    if (lights !== candleText) hud.candles.innerHTML = candleText = lights;
    messageTimer -= real;
    posts.forEach((p, i) => {
      point.set(p.x, p.y, p.z).project(camera);
      places[i].x = ((point.x + 1) / 2) * innerWidth;
      places[i].y = ((1 - point.y) / 2) * innerHeight;
    });
    const hot = phase === 'play' && seat === null ? under() : -1;
    canvas.style.cursor = hot >= 0 ? 'pointer' : 'default';
    posts.forEach((p, i) => {
      const { card, sign, name, up, state, bar } = cards[i];
      const w = p.weapon;
      const isEmpty = !!w && !w.built;
      const isBroken = !!w && !isEmpty && w.hp <= 0;
      const kind = isEmpty ? 'empty' : isBroken ? 'broken' : w?.siege ? 'siege' : seat === i ? 'mine' : 'alone';
      card.dataset.state = kind;
      if (name.textContent !== p.name) name.textContent = p.name;
      up.hidden = !w || isEmpty || isBroken || w.level >= LEVELS.length || wealth < priceOf(w.kind, w.level + 1);
      const stars = w && !isEmpty && !isBroken && w.level > 1 ? `${marksOf(w)} ` : '';
      state.textContent = isEmpty ? (wealth >= priceOf('gatling', 1) ? 'Bygg' : 'Ledig') : stars + (isBroken ? (w!.siege ? 'Trasig, omringad' : `Hel om ${Math.ceil(w!.mending)} s`) : w?.siege ? 'Anfalls!' : seat === i ? 'Du styr' : 'Vaktar');
      bar.style.width = `${w ? (w.hp / w.def.hp) * 100 : 100}%`;
      sign.hidden = seat !== null || phase !== 'play';
      sign.style.transform = `translate(${places[i].x}px, ${places[i].y}px) translate(-50%, -100%)`;
      sign.dataset.state = kind;
      sign.dataset.hot = String(hot === i);
      const text = isEmpty ? `<kbd>${keyOf(i)}</kbd>${hot === i || shop === i ? ' Bygg här' : ''}` : `<kbd>${keyOf(i)}</kbd> ${p.name}${w && w.level > 1 ? ` ${marksOf(w)}` : ''}`;
      if (sign.innerHTML !== text) sign.innerHTML = text;
    });
    drawShop();
    wealthBeat = Math.max(0, wealthBeat - real * 4);
    hud.souls.textContent = String(wealth);
    hud.souls.style.transform = `scale(${1 + wealthBeat * 0.18})`;
    map.draw(horde.list, seat, open);
    const w = seat === null ? null : posts[seat].weapon;
    let text = messageTimer > 0 ? message : '';
    if (!text && shop === null && w && w.level < LEVELS.length && wealth >= priceOf(w.kind, w.level + 1) && score.seconds[seat! + 1] >= 9) text = `<kbd>U</kbd> uppgradera för ${priceOf(w.kind, w.level + 1)} själar`;
    if (!text && phase === 'play') {
      if (seat === null) text = shop !== null ? '' : clock < 16 ? 'Klicka på en tom plats för att bygga. Skelett som faller ger själar' : clock < 32 ? 'Klicka på ett vapen för att ta över det. Högerklicka för att uppgradera' : clock < 44 ? 'Dra eller <kbd>W A S D</kbd> flyttar bilden, mushjulet zoomar' : '';
      else if (w?.jammed) text = 'Överhettad!';
      else if (score.seconds[seat + 1] < 9) text = `${!w ? 'Håll in högerknappen för att sikta, klicka för att skjuta. <kbd>Skift</kbd> håller andan' : w.kind === 'gatling' ? 'Håll in musknappen. Släpp innan den blir för varm' : w.kind === 'howitzer' ? 'Musen upp och ner styr längden. Den når långt, men inte nära' : 'Musen upp och ner styr längden. Klicka för att skjuta'}   <kbd>Mellanslag</kbd> upp`;
    }
    if (text !== hintText) hud.hint.innerHTML = hintText = text;
    const isScoped = seat !== null && !w && fly <= 0.1;
    hud.scope.hidden = !isScoped || !mouse.right;
    hud.scope.dataset.ready = String(sniper.wait <= 0);
    hud.scope.style.setProperty('--breath', String(sniper.breath));
    hud.cross.hidden = !(w?.kind === 'gatling' || (isScoped && !mouse.right));
    hud.cross.style.opacity = isScoped && sniper.wait > 0 ? '0.3' : '1';
    hud.heat.hidden = w?.kind !== 'gatling';
    if (w) hud.heat.querySelector('span')!.style.width = `${w.heat * 100}%`;
    comboTimer -= real;
    if (comboTimer <= 0) combo = 0;
    if (combo >= 4) hud.combo.textContent = `${combo} krossade!`;
    hud.combo.style.opacity = combo >= 4 ? String(clamp(comboTimer * 3, 0, 1)) : '0';
    hud.combo.style.transform = `translateX(-50%) scale(${1 + Math.max(0, comboTimer - 0.9) * 2.4})`;
  };

  const buildNumber = $('#build').textContent!.split(' ·')[0];

  // ------------------------------------------------------------ Every frame
  let elapsed = 0;
  let sunrise = 0;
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
    if (phase === 'menu') {
      weapons.update(dt);
      sniper.update(dt);
    } else if (!paused) stepPlay(dt, real);
    fx.update(dt);
    moveCamera(real, elapsed);
    if (phase !== 'menu') drawHud(real);
    mouse.x = mouse.y = 0;
    mouse.clicked = false;
    pressed.clear();
    const w = seat === null ? null : posts[seat].weapon;
    weapons.aim(phase === 'play' ? w : null);
    snuffed = Math.max(0, snuffed - real * 0.8);
    night.hurt.value += ((phase === 'lost' ? 0.9 : snuffed * 0.55) - night.hurt.value) * damp(9, real);
    sunrise += ((phase === 'won' ? 1 : phase === 'play' ? smoothstep(0.93, 1, clock / NIGHT.seconds) * 0.35 : 0) - sunrise) * damp(1.2, real);
    const isAbove = seat === null && phase !== 'menu';
    if (isAbove) middle.set(above.x, 0, above.z);
    else if (w) middle.copy(look).lerp(goal, 0.3);
    else middle.copy(goal).lerp(look, 0.75);
    // The closer, the finer the shadows
    night.update(dt, middle, sunrise, isAbove ? (above.far > 80 ? 92 : 60) : w?.kind === 'howitzer' ? 66 : 48);
    horde.draw();
    if (seat === null) Object.assign(audio.ear, { x: above.x, z: above.z + 14, yaw: Math.PI });
    else Object.assign(audio.ear, { x: posts[seat].x, z: posts[seat].z, yaw: w ? w.yaw : sniper.yaw });
    audio.music.update(phase === 'play' ? horde.list.length : 0, paused, real, phase === 'lost');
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
      hud.fps.textContent = `${buildNumber} · ${pace.fps} bilder/s · ${horde.list.length} skelett`;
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
        horde, weapons, sniper, bolts, audio, night, fx, nav, scenery, view, above, camera, renderer, scene, held, pressed, mouse, pace, score, posts, begin, step, render, take, goUp, result, build, upgrade, sell, openShop, priceOf,
        tuning: { GROUPS, WEAPONS, LEVELS, WAYS, SOULS, RAID },
        get wealth() { return wealth; },
        set wealth(n: number) { wealth = n; },
        get phase() { return phase; },
        get seat() { return seat; },
        get clock() { return clock; },
        get candles() { return candles; },
        loop: (on: boolean) => {
          isTesting = !on;
          last = performance.now();
          return renderer.setAnimationLoop(on ? loop : null);
        },
      },
    });
  }
  await renderer.setAnimationLoop(loop);
  await Promise.race([audio.ready, new Promise((done) => setTimeout(done, 6000))]);
  startButton.disabled = false;
  startButton.textContent = 'Försvara kyrkan';
}

main().catch((error) => {
  console.error(error);
  startButton.textContent = 'Spelet kunde inte starta';
  $('#menu .lead').textContent = `Något gick fel: ${error.message ?? error}`;
});
