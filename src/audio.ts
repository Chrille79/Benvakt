import { createMusic } from './music';
import { clamp, pick, rand } from './util';

const FILES = [
  'impactBell_heavy_000', 'impactMetal_heavy_000', 'impactMetal_heavy_001', 'impactMetal_medium_000', 'impactPlank_medium_000', 'impactPlank_medium_001',
  'impactPlank_medium_002', 'impactPlank_medium_003', 'impactWood_light_000', 'impactWood_light_001', 'impactWood_light_002', 'impactWood_heavy_000',
  'impactWood_heavy_001', 'impactMining_000', 'impactMining_001', 'impactMining_002', 'impactPunch_heavy_000', 'impactPunch_heavy_001', 'creak1', 'creak2',
  'metalLatch', 'metalClick', 'swing-1', 'swing-2', 'swing-3', 'swing-4', 'crossbow-1', 'crossbow-2', 'crossbowHit', 'soul', 'howitzer', 'stoneLands', 'shellLands', 'catapult', 'thunder', 'defeat', 'bell',
  'gun-1', 'gun-2', 'gun-3', 'gun-4', 'gunTail',
  'bones-1', 'bones-2', 'bones-3', 'bones-4', 'bonesBig',
  'moan-1', 'moan-2', 'moan-3', 'moan-4', 'moan-5', 'moan-6', 'moan-7',
] as const;
type File = (typeof FILES)[number];
export const SOUNDS = {
  bone: ['impactWood_light_000', 'impactWood_light_001', 'impactWood_light_002'],
  crack: ['impactPlank_medium_000', 'impactPlank_medium_001', 'impactPlank_medium_002', 'impactPlank_medium_003'],
  stone: ['impactMining_000', 'impactMining_001', 'impactMining_002'],
  wood: ['impactWood_heavy_000', 'impactWood_heavy_001'],
  metal: ['impactMetal_heavy_000', 'impactMetal_heavy_001', 'impactMetal_medium_000'],
  punch: ['impactPunch_heavy_000', 'impactPunch_heavy_001'],
  creak: ['creak1', 'creak2'],
  latch: ['metalLatch'],
  click: ['metalClick'],
  crossbow: ['crossbow-1', 'crossbow-2'],
  bolt: ['crossbowHit'],
  soul: ['soul'],
  catapult: ['catapult'],
  gun: ['gun-1', 'gun-2', 'gun-3', 'gun-4'],
  smash: ['bones-1', 'bones-2', 'bones-3', 'bones-4'],
  crash: ['bonesBig'],
  moan: ['moan-1', 'moan-2', 'moan-3', 'moan-4', 'moan-5', 'moan-6', 'moan-7'],
  swing: ['swing-1', 'swing-2', 'swing-3', 'swing-4'],
} satisfies Record<string, File[]>;
export type Sound = keyof typeof SOUNDS;

/** Samples for what is small and hard, and synthesis for what is big: explosions, the bell and the wind. */
export function createAudio() {
  let ctx: AudioContext | null = null;
  let out: AudioNode;
  let noise: AudioBuffer;
  let breeze: GainNode;
  let ending: GainNode | null = null;
  const buffers = new Map<string, AudioBuffer>();
  const ear = { x: 0, z: 0, yaw: 0 };
  const last = new Map<string, number>();
  const music = createMusic();

  // Sound may not start before somebody clicks, but it can be loaded, so that the first bell is heard
  const loader = new OfflineAudioContext(1, 1, 48000);
  const ready = Promise.all(FILES.map(async (f) => {
    try {
      const data = await (await fetch(`assets/audio/${f}.ogg`)).arrayBuffer();
      buffers.set(f, await loader.decodeAudioData(data));
    } catch (e) {
      console.warn(`No sound: ${f}`, e); // The game goes on without it
    }
  }));

  /** `isBare` leaves out the wind and the music, for the page where one listens to the sounds. */
  const start = async (isBare = false) => {
    if (ctx) return void ctx.resume();
    ctx = new AudioContext();
    const squash = ctx.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 5;
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(squash).connect(ctx.destination);
    out = master;
    noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    // Wind
    breeze = ctx.createGain();
    breeze.gain.value = isBare ? 0 : 1;
    breeze.connect(out);
    for (const [freq, gain, speed] of [[240, 0.09, 0.07], [620, 0.03, 0.13]]) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = freq;
      filter.Q.value = 2.2;
      const level = ctx.createGain();
      level.gain.value = gain;
      const wave = ctx.createOscillator();
      wave.frequency.value = speed;
      const depth = ctx.createGain();
      depth.gain.value = freq * 0.45;
      wave.connect(depth).connect(filter.frequency);
      wave.start();
      src.connect(filter).connect(level).connect(breeze);
      src.start();
    }
    if (!isBare) void music.start(ctx);
  };

  /** Where it goes: quieter and duller with distance, and to the side it comes from. */
  const place = (x: number, z: number, volume: number, reach: number) => {
    const dx = x - ear.x;
    const dz = z - ear.z;
    const d = Math.hypot(dx, dz);
    const gain = ctx!.createGain();
    gain.gain.value = volume / (1 + (d / reach) ** 2);
    const pan = ctx!.createStereoPanner();
    pan.pan.value = d < 0.5 ? 0 : clamp((dx * -Math.cos(ear.yaw) + dz * Math.sin(ear.yaw)) / d, -1, 1) * 0.7;
    gain.connect(pan).connect(out);
    return { node: gain, d };
  };

  /** What one feels in the stomach more than one hears. */
  const thump = (node: AudioNode, t: number, volume: number) => {
    const sub = ctx!.createOscillator();
    sub.frequency.setValueAtTime(120, t);
    sub.frequency.exponentialRampToValueAtTime(28, t + 0.45);
    const env = ctx!.createGain();
    env.gain.setValueAtTime(volume, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    sub.connect(env).connect(node);
    sub.start(t);
    sub.stop(t + 0.75);
  };

  /** What is heard over the whole field, a moment after one sees it. `deep` is how much of it one feels. */
  const heavy = (file: File, x: number, z: number, volume: number, rate: number, deep: number) => {
    const buffer = buffers.get(file);
    if (!ctx || !buffer) return;
    const { node, d } = place(x, z, volume, 40);
    const t = ctx.currentTime + d / 340;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate * rand(0.92, 1.04);
    src.connect(node);
    src.start(t);
    thump(node, t, deep);
  };

  return {
    start, ready, ear, music,
    wind: (isOn: boolean) => void breeze?.gain.setTargetAtTime(isOn ? 1 : 0, ctx!.currentTime, 0.2),
    play(sound: Sound, x = ear.x, z = ear.z, volume = 0.5, rate = 1, gap = 0.035, delay = 0) {
      if (!ctx) return;
      if (ctx.currentTime - (last.get(sound) ?? -1) < gap) return;
      last.set(sound, ctx.currentTime);
      const buffer = buffers.get(pick(SOUNDS[sound]));
      if (!buffer) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rate * rand(0.88, 1.14);
      src.connect(place(x, z, volume, 14).node);
      src.start(ctx.currentTime + delay);
    },
    /** The howitzer when it fires. */
    cannon: (x: number, z: number) => heavy('howitzer', x, z, 1, 1, 0.6),
    /** The stone of the catapult when it lands. The second time, after it has bounced, there is less of it. */
    stoneLands: (x: number, z: number, size: number, isFirst: boolean) => heavy('stoneLands', x, z, (isFirst ? 1.1 : 0.6) * size, isFirst ? 0.95 : 1.2, isFirst ? 0.8 : 0.3),
    /** The shell of the howitzer when it lands, and what it throws up. */
    shellLands(x: number, z: number, size: number) {
      heavy('shellLands', x, z, 1.25 * size, 0.92, 1.1);
      const late = Math.hypot(x - ear.x, z - ear.z) / 340;
      this.play('stone', x, z, 0.5 * size, 0.7, 0, late + 0.12);
      this.play('stone', x, z, 0.3 * size, 0.9, 0, late + 0.3);
    },
    /** One shot from the machine gun, or with `isLast` the echo when it falls silent. */
    shot(x: number, z: number, isLast = false) {
      const buffer = buffers.get(isLast ? 'gunTail' : pick(SOUNDS.gun));
      if (!ctx || !buffer) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rand(0.95, 1.06);
      src.connect(place(x, z, isLast ? 0.5 : 0.42, 20).node);
      src.start();
    },
    zap(x: number, z: number) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(720, t);
      osc.frequency.exponentialRampToValueAtTime(130, t + 0.4);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.3, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(env).connect(place(x, z, 0.5, 18).node);
      osc.start(t);
      osc.stop(t + 0.5);
    },
    /** A crystal. The tone climbs when they come in a row. */
    chime(step: number, isBig: boolean) {
      if (!ctx) return;
      const scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
      const base = 880 * 2 ** (scale[Math.min(step, scale.length - 1)] / 12);
      (isBig ? [0.5, 0.75, 1, 1.5] : [1, 2]).forEach((ratio, i) => {
        const t = ctx!.currentTime + (isBig ? i * 0.07 : 0);
        const osc = ctx!.createOscillator();
        osc.type = 'triangle';
        osc.frequency.value = base * ratio;
        const env = ctx!.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(isBig ? 0.16 : 0.13 / (i + 1), t + 0.006);
        env.gain.exponentialRampToValueAtTime(0.0004, t + (isBig ? 1.6 : 0.6));
        osc.connect(env).connect(out);
        osc.start(t);
        osc.stop(t + 1.7);
      });
    },
    /** The church bell, heard all over the map. */
    /** The church bell. Slower than it was recorded, so that it is bigger, with a hum that stays. */
    bell(strokes = 1) {
      const buffer = buffers.get('bell');
      if (!ctx || !buffer) return;
      for (let i = 0; i < strokes; i++) {
        const t = ctx.currentTime + 0.05 + i * 1.7;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = 0.85;
        const level = ctx.createGain();
        level.gain.value = 0.6;
        src.connect(level).connect(out);
        src.start(t);
        const hum = ctx.createOscillator();
        hum.frequency.value = 82;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0, t);
        env.gain.linearRampToValueAtTime(0.12, t + 0.03);
        env.gain.exponentialRampToValueAtTime(0.0004, t + 5);
        hum.connect(env).connect(out);
        hum.start(t);
        hum.stop(t + 5);
      }
    },
    /** The church is dark. The gong in it comes after 2.5 seconds, together with the text. */
    defeat() {
      const buffer = buffers.get('defeat');
      this.hush();
      if (!ctx || !buffer) return;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      ending = ctx.createGain();
      ending.gain.value = 0.9;
      src.connect(ending).connect(out);
      src.start();
    },
    /** A new night does not wait for the last one to ring out. */
    hush() {
      ending?.gain.setTargetAtTime(0, ctx!.currentTime, 0.15);
      ending = null;
    },
    /** `far` from 0 to 1: the farther away, the later after the flash, the weaker and the duller. */
    thunder(far = Math.random()) {
      const buffer = buffers.get('thunder');
      if (!ctx || !buffer) return;
      const t = ctx.currentTime + 0.25 + far * 2;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = rand(0.88, 1.02) - far * 0.12;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 9000 * 0.08 ** far;
      const level = ctx.createGain();
      level.gain.value = 0.8 - far * 0.35;
      const pan = ctx.createStereoPanner();
      pan.pan.value = rand(-0.6, 0.6);
      src.connect(filter).connect(level).connect(pan).connect(out);
      src.start(t);
    },
  };
}
export type Audio = ReturnType<typeof createAudio>;
