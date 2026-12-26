// A page to listen to every sound the way the game plays it: ljud.html. The game does not link to it.
// The numbers here follow those in src/. Change them here too when they change there.
import { createAudio, SOUNDS, type Sound } from '../src/audio';
import { MUSIC } from '../src/tuning';

const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const audio = createAudio();
const wait = (seconds: number) => new Promise((done) => setTimeout(done, seconds * 1000));
const AUTHORS: Record<string, string> = {
  crossbow: 'HolgiB', bolt: 'Pixabay', soul: 'alonsotm', gun: 'Pixabay', smash: 'FelixL-H', crash: 'FelixL-H', moan: 'Pixabay', swing: 'eget',
};
interface Entry {
  name: string;
  when: string;
  sounds?: Sound[]; // Whose files it uses
  files?: string[]; // Others
  from?: string; // Otherwise from the first sound
  isCode?: boolean;
  seek: string;
  /** How far away it always is, for what is never close. */
  far?: number;
  play?: (z: number) => void | Promise<void>;
  loop?: 'wind' | 'calm' | 'fight' | 'battle';
}
const p = (sound: Sound, volume: number, rate = 1, delay = 0) => (z: number) => audio.play(sound, 0, z, volume, rate, 0, delay);
const both = (...all: ((z: number) => void)[]) => (z: number) => all.forEach((f) => f(z));
const burst = (gap: number) => async (z: number) => {
  for (let i = 0; i < 18; i++) {
    audio.shot(0, z);
    await wait(gap);
  }
  await wait(0.05);
  audio.shot(0, z, true);
};

const PARTS: [string, Entry[]][] = [
  ['Vapnen', [
    { name: 'Kulsprutan, du skjuter', when: 'Så länge du håller in knappen, och ekot när du släpper', sounds: ['gun'], files: ['gunTail'], seek: 'heavy gun single shot', play: burst(0.062) },
    { name: 'Kulsprutan, uppgraderad', when: 'Snabbare, två gånger', sounds: ['gun'], files: ['gunTail'], seek: 'heavy gun single shot', play: burst(0.027) },
    { name: 'Kulsprutan sköter sig själv', when: 'Ett skott i taget', sounds: ['gun'], seek: 'heavy gun single shot', play: async (z) => { for (let i = 0; i < 4; i++) { audio.shot(0, z); await wait(0.5); } } },
    { name: 'Kulsprutan överhettas', when: 'När den blir för varm', sounds: ['latch'], seek: 'steam hiss', play: p('latch', 1, 0.7) },
    { name: 'Haubitsen skjuter', when: 'Varje skott', files: ['howitzer'], from: 'EvanBoyerman', seek: 'cannon shot', play: (z) => audio.cannon(0, z) },
    { name: 'Haubitsens nedslag', when: 'Där skottet landar', sounds: ['stone'], files: ['shellLands'], from: 'Pixabay', seek: 'explosion debris', play: (z) => audio.shellLands(0, z, 1) },
    { name: 'Katapulten skjuter', when: 'Varje kast', sounds: ['catapult', 'swing'], from: 'cetsoundcrew', seek: 'catapult launch', play: both(p('catapult', 1.1), p('swing', 0.4, 0.5)) },
    { name: 'Katapultens nedslag', when: 'Där stenen landar, och en gång till när den studsat', files: ['stoneLands'], from: 'LordSonny', seek: 'rock impact heavy', play: async (z) => { audio.stoneLands(0, z, 5.8 / 6, true); await wait(0.7); audio.stoneLands(0, z, (5.8 * 0.75) / 6, false); } },
    { name: 'Krypskytten skjuter', when: 'Varje skott', sounds: ['crossbow'], seek: 'crossbow shot', play: p('crossbow', 1.5) },
    { name: 'Krypskytten träffar', when: 'Strax efter skottet, om det träffar', sounds: ['crossbow', 'bolt'], from: 'HolgiB och Pixabay', seek: 'arrow hit', play: both(p('crossbow', 1.5), p('bolt', 0.7, 1, 0.2)) },
    { name: 'Armborstet är laddat', when: 'Strax innan du kan skjuta igen', sounds: ['click'], seek: 'crossbow reload', play: p('click', 0.6) },
    { name: 'Du tar över ett vapen', when: 'När du ställer dig vid det', sounds: ['latch'], seek: 'metal latch', play: p('latch', 0.9) },
  ]],
  ['Skeletten', [
    { name: 'Ett skelett krossas', when: 'Varje gång ett faller', sounds: ['smash'], seek: 'bones breaking', play: p('smash', 0.6) },
    { name: 'Många krossas på en gång', when: 'När en träff tar minst fyra', sounds: ['crash', 'smash'], seek: 'bones crash', play: both(p('smash', 0.6), p('crash', 1.18, 0.95, 0.12)) },
    { name: 'Skelett stönar', when: 'Med några sekunders mellanrum, från någon nära', sounds: ['moan'], seek: 'skeleton voice', play: p('moan', 0.75, 1.15) },
    { name: 'Rödögt skelett stönar', when: 'De som går mot vapnen, lite mörkare', sounds: ['moan'], seek: 'undead groan', play: p('moan', 0.75, 0.9) },
    { name: 'Magiker stönar', when: 'Mörkast av dem', sounds: ['moan'], seek: 'evil wizard voice', play: p('moan', 0.75, 0.72) },
    { name: 'Skelett skramlar när de går', when: 'Det som är närmast dig', sounds: ['bone'], seek: 'bones rattle', play: async (z) => { for (let i = 0; i < 6; i++) { audio.play('bone', 0, z, 0.22, 1.2 + Math.random() * 0.7); await wait(0.12 + Math.random() * 0.5); } } },
    { name: 'Skelett träffas men håller', when: 'När det tål mer än ett skott', sounds: ['bone'], seek: 'bone hit', play: p('bone', 0.4, 0.8) },
    { name: 'Skelett reser sig ur graven', when: 'När en grupp dyker upp', sounds: ['stone'], seek: 'dirt digging', play: async (z) => { for (let i = 0; i < 5; i++) { audio.play('stone', 0, z, 0.35, 0.6, 0); await wait(0.15); } } },
    { name: 'Skelett slår på ett vapen', when: 'När de har kommit fram till det', sounds: ['metal'], seek: 'metal hit', play: p('metal', 0.6, 0.8) },
    { name: 'Magiker skjuter', when: 'Den gröna kulan ger sig av', isCode: true, seek: 'dark magic cast', play: (z) => audio.zap(0, z) },
    { name: 'Magikerns kula träffar', when: 'När den når ett vapen', sounds: ['crack', 'metal'], seek: 'magic impact', play: both(p('crack', 0.7, 0.9), p('metal', 0.6, 0.8)) },
  ]],
  ['Kyrkan och själarna', [
    { name: 'En själ når kyrkan', when: 'Högst fyra i sekunden', sounds: ['soul'], from: 'alonsotm', seek: 'magic chime', far: 0, play: p('soul', 0.22) },
    { name: 'En värdefull själ', when: 'Från rödögda och magiker', sounds: ['soul'], from: 'alonsotm', seek: 'magic chime', far: 0, play: p('soul', 0.34) },
    { name: 'Kyrkklockan', when: 'När natten börjar, varje minut och när de är inne', files: ['bell'], from: 'kgeshev', seek: 'church bell single', far: 0, play: () => audio.bell(1) },
    { name: 'Gryning', when: 'Tre slag när du har vunnit', files: ['bell'], from: 'kgeshev', seek: 'victory fanfare short', far: 0, play: () => audio.bell(3) },
    { name: 'Du förlorar', when: 'När sista ljuset släcks. Gonggongen kommer samtidigt som texten', files: ['defeat'], from: 'Pixabay', seek: 'dark gong', far: 0, play: () => audio.defeat() },
    { name: 'Ett ljus släcks', when: 'När ett skelett tar sig in i kyrkan', sounds: ['punch'], seek: 'candle blow out', play: p('punch', 0.8, 0.7) },
  ]],
  ['Bygga och reparera', [
    { name: 'Bygga eller uppgradera', when: 'När du köper något', sounds: ['wood', 'latch'], seek: 'hammer wood build', play: both(p('wood', 1, 1.1), p('latch', 1, 0.9)) },
    { name: 'Riva ett vapen', when: 'När du tar bort det', sounds: ['wood'], seek: 'wood break', play: p('wood', 1, 0.6) },
    { name: 'Ett vapen går sönder', when: 'När det inte tål mer', sounds: ['wood'], seek: 'wood crash', play: p('wood', 1, 0.6) },
    { name: 'Ett vapen är helt igen', when: 'När det har lagats', sounds: ['latch'], seek: 'repair', play: p('latch', 1, 1.2) },
    { name: 'Ett vapen anfalls', when: 'Larm när skeletten är framme', sounds: ['creak'], seek: 'alarm horn medieval', play: p('creak', 1.5, 1.3) },
  ]],
  ['Banan', [
    { name: 'En grind öppnas', when: 'Knarr och ett mörkt stön, långt bort', sounds: ['creak', 'moan'], seek: 'gate creak', far: 45, play: both(p('creak', 3, 0.6), p('moan', 4, 0.75, 1.2)) },
    { name: 'Gravstenar går sönder', when: 'När en explosion träffar dem', sounds: ['stone'], seek: 'stone break', play: p('stone', 0.8, 0.8) },
    { name: 'Staket och träd går sönder', when: 'När en explosion träffar dem', sounds: ['wood', 'metal'], seek: 'wood break', play: both(p('wood', 0.8, 0.8), p('metal', 0.8, 0.8)) },
    { name: 'Åska nära', when: 'Strax efter blixten. Åskan hörs en eller ett par gånger i minuten, olika långt bort', files: ['thunder'], from: 'Pixabay', seek: 'thunder clap', far: 0, play: () => audio.thunder(0) },
    { name: 'Åska långt bort', when: 'Ett par sekunder efter blixten', files: ['thunder'], from: 'Pixabay', seek: 'thunder distant', far: 0, play: () => audio.thunder(1) },
    { name: 'Vind', when: 'Hela tiden', isCode: true, seek: 'night wind loop', loop: 'wind' },
  ]],
  ['Musiken', [
    { name: 'Lugnt', when: 'När inga skelett är på väg', files: ['music/calm'], from: 'musik', seek: 'dark ambient loop', loop: 'calm' },
    { name: 'Strid', when: 'När skelett är på väg', files: ['music/fight'], from: 'musik', seek: 'battle music loop', loop: 'fight' },
    { name: 'Stor strid', when: `När de är minst ${MUSIC.many}`, files: ['music/battle'], from: 'musik', seek: 'epic battle loop', loop: 'battle' },
  ]],
];
const MISSING: [string, string][] = [
  ['Nattdjur, till exempel en uggla', 'owl night'], ['Vattnet i bäcken', 'stream water loop'], ['Knapparna i menyn', 'ui click wood'], ['Du har inte råd', 'error soft'],
];
const VERDICTS = ['Bra', 'Byt ut', 'Starkare', 'Svagare', 'Ljusare', 'Mörkare'];
const OPPOSITE: Record<string, string> = { Bra: 'Byt ut', 'Byt ut': 'Bra', Starkare: 'Svagare', Svagare: 'Starkare', Ljusare: 'Mörkare', Mörkare: 'Ljusare' };

type Opinion = { says: string[]; note: string };
const KEY = 'benvakt-ljud';
let opinions: Record<string, Opinion> = {};
try {
  opinions = JSON.parse(localStorage.getItem(KEY) ?? '{}');
} catch { /* Starts afresh */ }
const opinionOf = (name: string) => (opinions[name] ??= { says: [], note: '' });
const hasSaid = (name: string) => !!opinions[name] && (opinions[name].says.length > 0 || opinions[name].note.trim() !== '');

const list = $<HTMLTextAreaElement>('#list');
const show = $<HTMLSelectElement>('#show');
const far = $<HTMLSelectElement>('#far');
const rows: { row: HTMLElement; name: string; isOld: boolean }[] = [];
const refresh = () => {
  localStorage.setItem(KEY, JSON.stringify(opinions));
  const lines = rows.filter((r) => hasSaid(r.name)).map(({ name }) => `- ${name}: ${[opinions[name].says.join(', '), opinions[name].note.trim()].filter(Boolean).join('. ')}`);
  list.value = lines.length ? `Omdömen om ljuden (${lines.length} av ${rows.length}):\n${lines.join('\n')}` : 'Inga än. Markera ljuden ovanför.';
};
const filter = () => {
  for (const r of rows) r.row.hidden = (show.value === 'old' && !r.isOld) || (show.value === 'open' && hasSaid(r.name));
  document.querySelectorAll<HTMLElement>('section').forEach((s) => (s.hidden = ![...s.querySelectorAll<HTMLElement>('.row')].some((r) => !r.hidden)));
};
const link = (seek: string) => `<a href="https://freesound.org/search/?q=${encodeURIComponent(seek)}&f=${encodeURIComponent('license:"Creative Commons 0"')}" target="_blank" rel="noopener">Sök nytt</a>`;

// One loop or one single file at a time
let single: HTMLAudioElement | null = null;
let looping: HTMLButtonElement | null = null;
const hush = () => {
  single?.pause();
  single = null;
  audio.wind(false);
  if (looping) (looping.textContent = '▶'), looping.classList.remove('on');
  looping = null;
};
const urlOf = (file: string) => (file.startsWith('music/') ? `assets/${file}.ogg` : `assets/audio/${file}.ogg`);

for (const [title, entries] of PARTS) {
  const section = document.createElement('section');
  section.innerHTML = `<h2>${title}</h2>`;
  for (const e of entries) {
    const files = [...(e.sounds ?? []).flatMap((s) => SOUNDS[s] as string[]), ...(e.files ?? [])];
    const from = e.isCode ? 'gjort i kod' : e.from ?? AUTHORS[e.sounds![0]] ?? 'Kenney';
    const kind = e.isCode ? 'kod' : from === 'Kenney' || from === 'eget' ? 'gammal' : 'ny';
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<button class="play" aria-label="Spela ${e.name}">▶</button>
      <div class="what"><b>${e.name}</b><span class="from" data-kind="${kind}">${from}</span><small>${e.when}</small>
        <div class="files">${files.length && !e.loop ? `Filer ${files.map((f, i) => `<button data-file="${f}" title="${f}">${i + 1}</button>`).join('')}` : ''} ${link(e.seek)}</div></div>
      <div class="say">${VERDICTS.map((v) => `<button data-says="${v}" aria-pressed="false">${v}</button>`).join('')}<input placeholder="Egen kommentar" aria-label="Kommentar om ${e.name}"></div>`;
    const button = row.querySelector<HTMLButtonElement>('.play')!;
    button.addEventListener('click', async () => {
      await audio.start(true);
      await audio.ready;
      const wasOn = looping === button;
      hush();
      if (!e.loop) {
        button.classList.add('on');
        setTimeout(() => button.classList.remove('on'), 350);
        return void e.play!(e.far ?? Number(far.value));
      }
      if (wasOn) return;
      looping = button;
      button.textContent = '■';
      button.classList.add('on');
      if (e.loop === 'wind') return audio.wind(true);
      single = new Audio(urlOf(`music/${e.loop}`));
      single.loop = true;
      single.volume = MUSIC.volume;
      void single.play();
    });
    row.querySelectorAll<HTMLButtonElement>('[data-file]').forEach((b) => b.addEventListener('click', () => {
      hush();
      single = new Audio(urlOf(b.dataset.file!));
      single.volume = 0.6;
      void single.play();
    }));
    const says = [...row.querySelectorAll<HTMLButtonElement>('[data-says]')];
    const note = row.querySelector('input')!;
    const draw = () => says.forEach((b) => b.setAttribute('aria-pressed', String(!!opinions[e.name]?.says.includes(b.dataset.says!))));
    note.value = opinions[e.name]?.note ?? '';
    draw();
    says.forEach((b) => b.addEventListener('click', () => {
      const o = opinionOf(e.name);
      const v = b.dataset.says!;
      o.says = o.says.includes(v) ? o.says.filter((s) => s !== v) : [...o.says.filter((s) => s !== OPPOSITE[v]), v];
      draw();
      refresh();
    }));
    note.addEventListener('input', () => {
      opinionOf(e.name).note = note.value;
      refresh();
    });
    section.append(row);
    rows.push({ row, name: e.name, isOld: kind !== 'ny' });
  }
  $('#rows').append(section);
}
const missing = document.createElement('div');
missing.innerHTML = `<h2>Saknas helt</h2><ul>${MISSING.map(([name, seek]) => `<li>${name} · ${link(seek).replace('Sök nytt', 'Sök')}</li>`).join('')}</ul>`;
$('#rows').append(missing);
show.addEventListener('change', filter);
refresh();
$('#copy').addEventListener('click', async () => {
  const told = $('#told');
  try {
    await navigator.clipboard.writeText(list.value);
    told.textContent = 'Kopierat';
  } catch {
    list.select();
    told.textContent = 'Kopiera texten längst ner';
  }
  setTimeout(() => (told.textContent = ''), 2500);
});
Object.assign(window, { sounds: { rows, audio } });
