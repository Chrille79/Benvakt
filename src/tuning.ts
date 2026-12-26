// Everything that decides how the game feels, in one place.

export type SkeletonKind = 'minion' | 'mage';
export const SKELETONS: Record<SkeletonKind, { hp: number; speed: number; run: boolean; scale: number }> = {
  minion: { hp: 2, speed: 2.7, run: false, scale: 1 },
  mage: { hp: 4, speed: 3.4, run: false, scale: 1.12 },
};
export const HORDE = { max: 300, wade: 0.5 };

/** Six minutes from midnight to six. */
export const NIGHT = { seconds: 360, candles: 20 };
/** A gate lights up so many seconds before somebody comes out of it. */
export const WARNING = 9;
/**
 * When they rise, in seconds, on which road (0 is the left one, 1 the middle and 2 the right), and how many. One road opens at a time,
 * and at the end all three are open.
 */
export const GROUPS: { at: number; road: number; count: number; mages: number; say?: string }[] = [
  { at: 4, road: 1, count: 20, mages: 0, say: 'Mittengrinden öppnas. Släpp inte in dem i kyrkan!' },
  { at: 22, road: 1, count: 26, mages: 0 },
  { at: 40, road: 1, count: 32, mages: 1 },
  { at: 62, road: 0, count: 32, mages: 0, say: 'Vänstra grinden öppnas. De går mot vadet' },
  { at: 78, road: 0, count: 40, mages: 2 },
  { at: 92, road: 1, count: 42, mages: 0 },
  { at: 108, road: 0, count: 42, mages: 0 },
  // A breath
  { at: 134, road: 2, count: 32, mages: 0, say: 'Högra grinden öppnas. Spången är dåligt bevakad!' },
  { at: 148, road: 2, count: 40, mages: 2 },
  { at: 162, road: 1, count: 58, mages: 2 },
  { at: 178, road: 2, count: 50, mages: 1 },
  { at: 192, road: 0, count: 55, mages: 4 },
  // A breath
  { at: 222, road: 1, count: 78, mages: 4, say: 'Två grindar på en gång!' },
  { at: 226, road: 2, count: 56, mages: 1 },
  { at: 244, road: 0, count: 71, mages: 3 },
  { at: 248, road: 2, count: 59, mages: 3 },
  { at: 268, road: 1, count: 84, mages: 4, say: 'Alla grindar står öppna. Håll ut till gryningen!' },
  { at: 272, road: 0, count: 71, mages: 1 },
  { at: 276, road: 2, count: 65, mages: 3 },
  { at: 296, road: 1, count: 93, mages: 1 },
  { at: 300, road: 0, count: 74, mages: 4 },
  { at: 304, road: 2, count: 68, mages: 1 },
];

/**
 * Some of them leave the road to hack a weapon to pieces: the ones with red eyes. A whole group goes for the same one.
 * `share` is how many of a group, `rest` the seconds between two blows and `damage` what each takes.
 * They stand more than the others and walk faster: `speed` times as fast.
 */
export const RAID = { share: 0.4, from: 20, near: 34, rest: 0.7, damage: 5, hp: 5, speed: 1.3 };

/** They stop here along the road, by the gate of the graveyard, and throw at the weapons. */
export const MAGE = { stand: 25, aside: 9, rest: 4.2 };
export const BOLT = { speed: 17, damage: 14 };
export const FALL = { height: 2.4, damage: 4 };

export type WeaponKind = 'catapult' | 'howitzer' | 'gatling';
export interface WeaponDef { name: string; the: string; about: string; cost: number; hp: number; reload: number; minRange: number; maxRange: number; blast: number; damage: number }
export const WEAPONS: Record<WeaponKind, WeaponDef> = {
  catapult: { name: 'Katapult', the: 'Katapulten', about: 'Stora träffar mot klungor', cost: 100, hp: 200, reload: 1.4, minRange: 9, maxRange: 54, blast: 5.8, damage: 6 },
  // Reaches every crossing, but not the gates close to it
  howitzer: { name: 'Haubits', the: 'Haubitsen', about: 'Når nästan hela fältet, men inte nära', cost: 160, hp: 260, reload: 5, minRange: 46, maxRange: 102, blast: 7.5, damage: 14 },
  gatling: { name: 'Kulspruta', the: 'Kulsprutan', about: 'Snabb, på nära håll', cost: 70, hp: 170, reload: 0.062, minRange: 0, maxRange: 36, blast: 0, damage: 1 },
};
/** What every level is times the first, whichever way one chose. The price is times what the weapon costs. */
export const LEVELS = [
  { price: 1, damage: 1, reach: 1, blast: 1 },
  { price: 0.8, damage: 1.5, reach: 1.08, blast: 1.1 },
  { price: 1.3, damage: 2, reach: 1.16, blast: 1.2 },
];
/** Every upgrade goes one of two ways, and the same way twice counts twice. `mend` is how long a broken one takes. */
export type Way = 'fast' | 'tough';
export const WAYS: Record<Way, { name: string; about: string; mark: string; reload: number; hp: number; mend: number }> = {
  fast: { name: 'Snabbare', about: 'Skjuter en halv gång oftare', mark: '»', reload: 0.66, hp: 1, mend: 1 },
  tough: { name: 'Tåligare', about: 'Tål dubbelt så mycket och lagas fortare', mark: '◆', reload: 1, hp: 2, mend: 0.6 },
};
/** What one has when the night begins. `spot` counts from 0. */
export const START: { souls: number; weapons: { spot: number; kind: WeaponKind }[] } = { souls: 90, weapons: [{ spot: 1, kind: 'catapult' }, { spot: 4, kind: 'gatling' }] };
/** How much a fallen one is worth, and how much of the price comes back when a weapon is taken down. */
export const SOULS = { minion: 1, raider: 2, mage: 4, back: 0.6 };
/** When nobody stands at them they shoot by themselves: slowly, and not so well. */
export const ALONE = {
  reload: { catapult: 10, howitzer: 13, gatling: 0.5 } as Record<WeaponKind, number>,
  miss: 4.5, // Metres that a stone may land wrong
  spread: 0.06, // Radians for the machine gun
  think: 1.1, // Seconds between two looks for something to shoot at
};
/** What a weapon gains from somebody standing at it. */
export const CREW = { blast: 1.3, damage: 2 };
/** A broken weapon is whole again after so many seconds, but not while any of them stand around it. */
export const MEND = 18;

export const SNIPER = {
  name: 'Krypskytt',
  reload: 2,
  damage: 10,
  through: 2, // So many in a row fall to one bolt
  reach: 125,
  width: 0.5, // Metres beside somebody that still hit
  fov: 17,
  wide: 44, // Without the scope, which is there while the right button is held
  sway: 0.0075,
  breath: 3, // Seconds one can hold it
  alone: { reload: 4, hits: 0.65, reach: 62 },
};
export const GRAVITY = 22;
export const MUSIC = {
  volume: 0.5,
  paused: 0.35, lost: 0.12,
  many: 45, // So many make it a battle
  few: 22, // And with fewer than this it no longer is
  linger: 4, // Seconds without anybody before it is calm again
  wake: 0.5, // Seconds to fade
  grow: 1.2,
  calmDown: 3.5,
};
