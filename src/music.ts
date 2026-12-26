import { MUSIC } from './tuning';

export type Mood = 'calm' | 'fight' | 'battle';
const MOODS: Mood[] = ['calm', 'fight', 'battle'];
const BEAT = 0.5; // Of the calm song. The two others are in step with each other, at 140 beats a minute
const PHRASE = (12 / 7) * 4;

/** Three songs that take turns: one when it is calm, one when the dead are awake, and the same with more in it when they are many. */
export function createMusic() {
  let ctx: AudioContext | null = null;
  let all: GainNode;
  let mood: Mood = 'calm';
  let calmFor = 0;
  let fightFrom = 0; // Where in the song the next fight takes over
  let fightStart = 0;
  let began = 0;
  let left = -99; // When the last fight ended
  let fights: AudioBufferSourceNode[] = [];
  let volume = 1;
  const buffers = {} as Record<Mood, AudioBuffer>;
  const gains = {} as Record<Mood, GainNode>;

  const fade = (which: Mood, to: number, at: number, seconds: number) => {
    const g = gains[which].gain;
    g.cancelAndHoldAtTime ? g.cancelAndHoldAtTime(at) : g.cancelScheduledValues(at);
    g.setTargetAtTime(to, at, seconds / 3);
  };
  const play = (which: Mood, at: number, offset: number) => {
    const source = ctx!.createBufferSource();
    source.buffer = buffers[which];
    source.loop = true;
    source.connect(gains[which]);
    source.start(at, offset);
    return source;
  };
  const change = (next: Mood) => {
    const now = ctx!.currentTime + 0.03;
    // On the beat of the calm song when that is what plays
    const at = mood === 'calm' ? began + Math.ceil((now - began) / BEAT) * BEAT : now;
    // If the last fight can still be heard, it just comes back
    if (mood === 'calm' && now - left > MUSIC.calmDown * 2) {
      for (const s of fights) s.stop(at);
      fights = [play('fight', at, fightFrom), play('battle', at, fightFrom)];
      fightStart = at - fightFrom;
    }
    if (next === 'calm') {
      left = at;
      // The next fight goes on where this one ended, from the start of a phrase
      const long = buffers.fight.duration;
      fightFrom = (Math.ceil(((at - fightStart) % long) / PHRASE) * PHRASE) % long;
      if (long - fightFrom < 1) fightFrom = 0;
    }
    const seconds = next === 'calm' ? MUSIC.calmDown : mood === 'calm' ? MUSIC.wake : MUSIC.grow;
    for (const m of MOODS) fade(m, m === next ? 1 : 0, at, seconds);
    mood = next;
  };

  return {
    get mood() { return mood; },
    get isPlaying() { return began > 0; },
    gains,
    async start(context: AudioContext) {
      if (ctx) return;
      ctx = context;
      all = ctx.createGain();
      all.gain.value = MUSIC.volume;
      all.connect(ctx.destination);
      await Promise.all(MOODS.map(async (m) => {
        gains[m] = ctx!.createGain();
        gains[m].gain.value = 0;
        gains[m].connect(all);
        buffers[m] = await ctx!.decodeAudioData(await (await fetch(`assets/music/${m}.ogg`)).arrayBuffer());
      }));
      began = ctx.currentTime + 0.05;
      play('calm', began, 0);
      fade('calm', 1, began, 2);
    },
    /** `near` is how many of the dead are awake on their way. */
    update(near: number, isPaused: boolean, dt: number, isLost = false) {
      if (!began) return;
      const wanted = isLost ? MUSIC.lost : isPaused ? MUSIC.paused : 1;
      if (wanted !== volume) all.gain.setTargetAtTime(MUSIC.volume * (volume = wanted), ctx!.currentTime, 0.25);
      if (isPaused) return;
      calmFor = near ? 0 : calmFor + dt;
      const next: Mood = near >= MUSIC.many || (mood === 'battle' && near >= MUSIC.few) ? 'battle' : near || (mood !== 'calm' && calmFor < MUSIC.linger) ? 'fight' : 'calm';
      if (next !== mood) change(next);
    },
  };
}
export type Music = ReturnType<typeof createMusic>;
