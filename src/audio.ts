import { createMusic } from './music';
import { clamp, pick, rand } from './util';

const FILES = [
  'impactBell_heavy_000', 'impactMetal_heavy_000', 'impactMetal_heavy_001', 'impactMetal_medium_000', 'impactPlank_medium_000', 'impactPlank_medium_001',
  'impactPlank_medium_002', 'impactPlank_medium_003', 'impactWood_light_000', 'impactWood_light_001', 'impactWood_light_002', 'impactWood_heavy_000',
  'impactWood_heavy_001', 'impactMining_000', 'impactMining_001', 'impactMining_002', 'impactPunch_heavy_000', 'impactPunch_heavy_001', 'creak1', 'creak2',
  'metalLatch', 'metalClick', 'swing-1', 'swing-2', 'swing-3', 'swing-4', 'crossbow-1', 'crossbow-2', 'crossbowHit',
] as const;
type File = (typeof FILES)[number];
const SOUNDS = {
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
  swing: ['swing-1', 'swing-2', 'swing-3', 'swing-4'],
} satisfies Record<string, File[]>;
export type Sound = keyof typeof SOUNDS;

/** Samples for what is small and hard, and synthesis for what is big: explosions, the bell and the wind. */
export function createAudio() {
  let ctx: AudioContext | null = null;
  let out: AudioNode;
  let noise: AudioBuffer;
  const buffers = new Map<string, AudioBuffer>();
  const ear = { x: 0, z: 0, yaw: 0 };
  const last = new Map<string, number>();
  const music = createMusic();

  const start = async () => {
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
      src.connect(filter).connect(level).connect(out);
      src.start();
    }
    void music.start(ctx);
    await Promise.all(FILES.map(async (f) => {
      const data = await (await fetch(`assets/audio/${f}.ogg`)).arrayBuffer();
      buffers.set(f, await ctx!.decodeAudioData(data));
    }));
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

  return {
    start, ear, music,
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
    boom(x: number, z: number, size: number) {
      if (!ctx) return;
      const { node, d } = place(x, z, 0.95 * size, 34);
      const t = ctx.currentTime + d / 340; // You see it before you hear it
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.playbackRate.value = rand(0.5, 0.7);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3600 / (1 + d / 25), t);
      filter.frequency.exponentialRampToValueAtTime(70, t + 1.3);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(1, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.001, t + 1.5 + size);
      src.connect(filter).connect(env).connect(node);
      src.start(t, rand(0, 1));
      src.stop(t + 2.8);
      const sub = ctx.createOscillator();
      sub.frequency.setValueAtTime(120, t);
      sub.frequency.exponentialRampToValueAtTime(28, t + 0.45);
      const thump = ctx.createGain();
      thump.gain.setValueAtTime(1.1, t);
      thump.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      sub.connect(thump).connect(node);
      sub.start(t);
      sub.stop(t + 0.75);
    },
    shot(x: number, z: number) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(rand(3200, 4400), t);
      filter.frequency.exponentialRampToValueAtTime(260, t + 0.09);
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.6, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      src.connect(filter).connect(env).connect(place(x, z, 0.55, 20).node);
      src.start(t, rand(0, 2));
      src.stop(t + 0.12);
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
    bell(strokes = 1) {
      if (!ctx) return;
      for (let i = 0; i < strokes; i++) {
        const t = ctx.currentTime + 0.05 + i * 1.7;
        for (const [ratio, gain, length] of [[0.5, 0.3, 6], [1, 0.34, 5], [1.19, 0.2, 3.6], [1.56, 0.12, 2.6], [2, 0.16, 2.2], [2.74, 0.07, 1.3], [3.76, 0.04, 0.8]]) {
          const osc = ctx.createOscillator();
          osc.frequency.value = 164 * ratio;
          const env = ctx.createGain();
          env.gain.setValueAtTime(0, t);
          env.gain.linearRampToValueAtTime(gain * 0.5, t + 0.008);
          env.gain.exponentialRampToValueAtTime(0.0004, t + length);
          osc.connect(env).connect(out);
          osc.start(t);
          osc.stop(t + length);
        }
      }
    },
    thunder() {
      this.boom(ear.x + 60, ear.z - 60, 2.2);
    },
  };
}
export type Audio = ReturnType<typeof createAudio>;
