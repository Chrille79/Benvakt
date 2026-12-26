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
  { at: 62, road: 0, count: 26, mages: 0, say: 'Vänstra grinden öppnas. De går mot vadet' },
  { at: 78, road: 0, count: 32, mages: 2 },
  { at: 92, road: 1, count: 34, mages: 0 },
  { at: 108, road: 0, count: 34, mages: 0 },
  // A breath
  { at: 134, road: 2, count: 26, mages: 0, say: 'Högra grinden öppnas. Spången är dåligt bevakad!' },
  { at: 148, road: 2, count: 32, mages: 2 },
  { at: 162, road: 1, count: 46, mages: 1 },
  { at: 178, road: 2, count: 40, mages: 0 },
  { at: 192, road: 0, count: 44, mages: 3 },
  // A breath
  { at: 222, road: 1, count: 50, mages: 3, say: 'Två grindar på en gång!' },
  { at: 226, road: 2, count: 36, mages: 0 },
  { at: 244, road: 0, count: 46, mages: 2 },
  { at: 248, road: 2, count: 38, mages: 2 },
  { at: 268, road: 1, count: 54, mages: 3, say: 'Alla grindar står öppna. Håll ut till gryningen!' },
  { at: 272, road: 0, count: 46, mages: 0 },
  { at: 276, road: 2, count: 42, mages: 2 },
  { at: 296, road: 1, count: 60, mages: 0 },
  { at: 300, road: 0, count: 48, mages: 3 },
  { at: 304, road: 2, count: 44, mages: 0 },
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
export const WEAPONS: Record<WeaponKind, { hp: number; reload: number; minRange: number; maxRange: number; blast: number; damage: number }> = {
  catapult: { hp: 200, reload: 1.4, minRange: 9, maxRange: 54, blast: 5.8, damage: 6 },
  // Reaches every crossing, but not the gates close to it
  howitzer: { hp: 260, reload: 5, minRange: 46, maxRange: 102, blast: 7.5, damage: 14 },
  gatling: { hp: 170, reload: 0.062, minRange: 0, maxRange: 36, blast: 0, damage: 1 },
};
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
  name: 'Krypskytten',
  reload: 2,
  damage: 10,
  through: 2, // So many in a row fall to one bolt
  reach: 125,
  width: 0.5, // Metres beside somebody that still hit
  fov: 17,
  wide: 44, // Beside the scope, with the right button
  sway: 0.0075,
  breath: 3, // Seconds one can hold it
  alone: { reload: 4, hits: 0.65, reach: 62 },
};
export const GRAVITY = 22;
export const MUSIC = {
  volume: 0.5,
  paused: 0.35,
  many: 45, // So many make it a battle
  few: 22, // And with fewer than this it no longer is
  linger: 4, // Seconds without anybody before it is calm again
  wake: 0.5, // Seconds to fade
  grow: 1.2,
  calmDown: 3.5,
};
