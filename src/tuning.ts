// Everything that decides how the game feels, in one place.

export const HERO = {
  hp: 100,
  speed: 8,
  accel: 14, // How fast it reaches full speed
  turn: 16,
  jump: 12.3, // Upwards, metres a second: about 2.5 m high
  gravity: 30,
  shortJump: 5, // What is left of it when the key is let go early
  late: 0.11, // Seconds after the edge when a jump still counts
  early: 0.13, // And before landing
  perch: 2.5, // Higher than this above the ground, no sword reaches
  dodgeSpeed: 17,
  dodgeTime: 0.36,
  dodgeCooldown: 0.75,
  swingTime: 0.42,
  swingHit: 0.13, // From the click to the hit
  swingReach: 3.3,
  swingArc: 1.25, // Radians to each side
  swingDamage: 1, // Gets you out of trouble. The weapons are what wins the night
  guard: 0.5, // Seconds without new damage after a hit
  regenDelay: 5,
  regen: 6,
  crewRegen: 7, // At a weapon you catch your breath
  leapReach: 7, // How far away one can jump into a weapon
  workReach: 4.4,
};

/** Q changes between the sword and the bow. */
export const BOW = {
  arrows: 12,
  every: 2.4, // Seconds until there is one more
  time: 0.6, // To pull it all the way
  after: 0.32, // The arms stay up this long
  wait: 0.25, // Until the next arrow is on the string
  damage: 3,
  quick: 1, // When it isn't pulled all the way
  speed: 48,
  gravity: 7,
  pace: 0.5, // How fast one walks while pulling
};

export type SkeletonKind = 'minion' | 'rogue' | 'warrior' | 'mage';
export const SKELETONS: Record<SkeletonKind, { hp: number; speed: number; run: boolean; damage: number; scale: number }> = {
  minion: { hp: 2, speed: 2.6, run: false, damage: 7, scale: 1 },
  rogue: { hp: 2, speed: 6.4, run: true, damage: 6, scale: 0.95 },
  warrior: { hp: 5, speed: 2.9, run: false, damage: 14, scale: 1.18 },
  mage: { hp: 3, speed: 3.2, run: false, damage: 10, scale: 1.05 },
};

export const HORDE = {
  max: 260,
};
/** Those who sleep around the crystals, and wake when somebody comes for them. */
export const DENS = {
  apart: 11.5, // Metres along the trail between two crystals
  first: 2, // How many at the first one
  more: 6, // And so many more at the last
  leash: 40, // Further away than this they give up
  // One big crystal by every weapon
  big: [
    { say: 'Gravarna öppnar sig. Ta katapulten!', count: 28, warriors: 2, mages: 0, at: [-55, -9] as [number, number] },
    { say: 'Kryptan vaknar. Haubitsen står laddad!', count: 32, warriors: 5, mages: 1, at: [1, -59.5] as [number, number] },
    { say: 'Hela byn är full av dem. Till kulsprutan!', count: 42, warriors: 6, mages: 2, at: [52, -14] as [number, number] },
    { say: 'De kommer ur fältet. Ta katapulten!', count: 36, warriors: 7, mages: 2, at: [26, 45] as [number, number] },
  ],
};
/** What the crystals give, in turn. */
export const STRONGER = { every: 5, gifts: ['arrows', 'life', 'sword'] as const, arrows: 4, life: 20, sword: 0.5 };
/** From here a mage stops and throws at the hero. */
export const CAST_FROM = 13;
/** Mages throw these at whoever has climbed out of reach. */
export const BOLT = { speed: 12, damage: 9, reach: 24, follow: 0.9, wait: 2.4, patience: 3 };
/** Pushed over the edge of a cliff they break. */
export const FALL = { height: 2.4, damage: 4 };

export type WeaponKind = 'catapult' | 'howitzer' | 'gatling';
export const WEAPONS: Record<
  WeaponKind,
  { name: string; hp: number; ammo: number; ammoEvery: number; reload: number; autoReload: number; minRange: number; maxRange: number; blast: number; damage: number }
> = {
  catapult: { name: 'Katapult', hp: 260, ammo: 12, ammoEvery: 5, reload: 0.95, autoReload: 4.4, minRange: 6, maxRange: 46, blast: 5.8, damage: 6 },
  howitzer: { name: 'Haubits', hp: 300, ammo: 10, ammoEvery: 7, reload: 1.6, autoReload: 6.5, minRange: 9, maxRange: 85, blast: 8.5, damage: 14 },
  gatling: { name: 'Kulspruta', hp: 240, ammo: 320, ammoEvery: 0.12, reload: 0.062, autoReload: 0.16, minRange: 0, maxRange: 46, blast: 0, damage: 1 },
};
/** What a weapon gains from somebody standing at it. */
export const CREW = {
  blast: 1.3,
  damage: 2,
  guard: 0.4, // Seconds between the blows that a weapon takes
  slam: { radius: 8, power: 17, wait: 7 }, // The shock wave when somebody jumps in
  shove: { catapult: 6.5, howitzer: 7.5 }, // Every shot throws back those who stand closest
};
export const CRANK_SECONDS = 32; // How long a weapon goes on by itself
export const CRANK_TIME = 0.9; // How long it takes to wind it up, or to repair a third
export const GRAVITY = 22;
export const MUSIC = {
  volume: 0.5,
  paused: 0.35,
  reach: 30, // The dead who are awake this near are heard in the music
  many: 12, // So many make it a battle
  few: 5, // And with fewer than this it no longer is
  linger: 4, // Seconds without anybody before it is calm again
  wake: 0.5, // Seconds to fade
  grow: 1.2,
  calmDown: 3.5,
};
