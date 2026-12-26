import * as THREE from 'three/webgpu';
import {
  bool, cameraPosition, densityFogFactor, dot, exp, float, Fn, fog, mix, mx_fractal_noise_float, mx_noise_float, normalize, pass, positionWorld,
  screenCoordinate, screenUV, smoothstep, time, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { bayer16 } from 'three/examples/jsm/tsl/math/Bayer.js';
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js';
import { fxaa } from 'three/examples/jsm/tsl/display/FXAANode.js';
import { gaussianBlur } from 'three/examples/jsm/tsl/display/GaussianBlurNode.js';
import { heightAt, MOON_DIR } from './layout';
import type { Lamp } from './scenery';
import { damp } from './util';

export const FOG_LAYER = 10;
const LAMP_LIGHTS = 9;

/** Sky, moon, fog and lamps, and the picture that comes out of it. */
export function createNight(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, lamps: Lamp[]) {
  /** 0 is night, 1 is sunrise. */
  const dawn = uniform(0);
  const hurt = uniform(0);
  const flashUniform = uniform(0);
  /** Thin when one looks from above, so that the whole field is seen. */
  const density = uniform(0.006);

  // ------------------------------------------------------------ Sky
  const sky = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, fog: false });
  sky.colorNode = Fn(() => {
    const dir: any = normalize(positionWorld.sub(cameraPosition));
    const moonDir = vec3(MOON_DIR.x, MOON_DIR.y, MOON_DIR.z);
    const up = dir.y.max(0);
    const night = mix(vec3(0.028, 0.06, 0.115), vec3(0.005, 0.009, 0.03), smoothstep(0, 0.55, up));
    const morning = mix(vec3(1.0, 0.42, 0.2), vec3(0.2, 0.3, 0.55), smoothstep(0, 0.5, up));
    const base: any = mix(night, morning, dawn).toVar();
    // The moon: a big one, with seas
    const side = normalize(moonDir.cross(vec3(0, 1, 0)));
    const local: any = vec2(dot(dir, side), dot(dir, side.cross(moonDir))).div(0.125);
    const r = local.length();
    const isFront = dot(dir, moonDir).greaterThan(0);
    const disc = float(1).sub(smoothstep(0.97, 1.0, r)).mul(isFront.select(1, 0));
    const seas = mx_fractal_noise_float(vec3(local.mul(1.6), 3.7), 4).mul(0.5).add(0.62).clamp(0.38, 1);
    const halo = exp(r.negate().mul(1.5)).mul(0.42).add(exp(r.negate().mul(0.4)).mul(0.07)).mul(isFront.select(1, 0));
    const stars = smoothstep(0.71, 0.8, mx_noise_float(dir.mul(95))).mul(smoothstep(0.08, 0.4, up)).mul(0.9);
    base.addAssign(vec3(0.5, 0.68, 1).mul(halo).mul(float(1).sub(dawn.mul(0.8))));
    base.addAssign(stars.mul(float(1).sub(disc)).mul(float(1).sub(dawn)));
    base.assign(mix(base, vec3(1.0, 0.95, 0.8).mul(seas).mul(1.0), disc.mul(float(1).sub(dawn.mul(0.75)))));
    // Thin clouds that slide in front of it
    const drift = vec3(dir.x.div(up.add(0.22)).mul(1.3).add(time.mul(0.012)), dir.z.div(up.add(0.22)).mul(1.3), time.mul(0.006));
    const cloud = smoothstep(0.02, 0.55, mx_fractal_noise_float(drift, 4)).mul(smoothstep(0.02, 0.2, up));
    const lit = mix(vec3(0.03, 0.05, 0.09), vec3(0.3, 0.38, 0.5), exp(r.negate().mul(0.55)));
    base.assign(mix(base, lit.add(vec3(0.4, 0.2, 0.12).mul(dawn)), cloud.mul(0.72)));
    base.addAssign(vec3(0.5, 0.6, 0.9).mul(flashUniform).mul(cloud.add(0.25)));
    return base;
  })() as any;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(420, 48, 24), sky);
  dome.frustumCulled = false;
  dome.renderOrder = -10;
  scene.add(dome);

  const haze = mix(vec3(0.014, 0.029, 0.054), vec3(0.42, 0.3, 0.26), dawn);
  scene.fogNode = fog(haze as any, densityFogFactor(density as any) as any);

  // ------------------------------------------------------------ Light
  const moon = new THREE.DirectionalLight(0x9dbdff, 1.35);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.05;
  Object.assign(moon.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 260 });
  moon.layers.enable(FOG_LAYER);
  const ambient = new THREE.HemisphereLight(0x5876b8, 0x241c2c, 0.55);
  scene.add(moon, moon.target, ambient);

  const lampLights = Array.from({ length: LAMP_LIGHTS }, () => {
    const light = new THREE.PointLight(0xffffff, 0, 17, 1.7);
    light.layers.enable(FOG_LAYER);
    scene.add(light);
    return { light, lamp: null as Lamp | null, level: 0 };
  });
  // Muzzles and explosions
  const flashes = Array.from({ length: 2 }, () => {
    const light = new THREE.PointLight(0xffa040, 0, 42, 1.5);
    light.layers.enable(FOG_LAYER);
    scene.add(light);
    return { light, power: 0, fade: 8 };
  });
  let nextFlash = 0;

  // ------------------------------------------------------------ Fog on the ground
  const holes = Array.from({ length: 4 }, () => uniform(new THREE.Vector4(0, -100, 0, 1)));
  let nextHole = 0;
  const thickness = uniform(1);
  const floorY = uniform(0);
  const volume = new THREE.VolumeNodeMaterial();
  volume.steps = 14;
  (volume as any).offsetNode = bayer16(screenCoordinate as any);
  volume.scatteringNode = (Fn as any)(({ positionRay }: any) => {
    const p = positionRay;
    const drift = vec3(time.mul(0.35), 0, time.mul(0.16));
    const cloud = mx_noise_float(p.mul(vec3(0.13, 0.3, 0.13)).add(drift.mul(0.3))).mul(0.5).add(0.5);
    const wisps = mx_noise_float(p.mul(vec3(0.42, 0.7, 0.42)).add(drift)).mul(0.5).add(0.5);
    const low = exp(p.y.sub(floorY).max(0).mul(-0.62));
    let density: any = cloud.mul(wisps.mul(0.8).add(0.4)).mul(low.mul(1.15)).add(0.018);
    // Blasts push it aside
    for (const h of holes as any[]) density = density.mul(smoothstep(h.w.mul(0.45), h.w, p.sub(h.xyz).length()));
    return density.mul(thickness);
  }) as any;
  const fogBox = new THREE.Mesh(new THREE.BoxGeometry(110, 15, 110), volume);
  fogBox.receiveShadow = true;
  fogBox.frustumCulled = false;
  fogBox.layers.disableAll();
  fogBox.layers.enable(FOG_LAYER);
  scene.add(fogBox);

  // ------------------------------------------------------------ The picture
  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const depth = scenePass.getTextureNode('depth');
  (volume as any).depthNode = (depth as any).sample(screenUV);
  const fogPass = pass(scene, camera, { depthBuffer: false });
  const only = new THREE.Layers();
  only.disableAll();
  only.enable(FOG_LAYER);
  fogPass.setLayers(only);
  fogPass.setResolutionScale(0.28);
  const soft: any = gaussianBlur(fogPass as any, 0.8 as any);
  const lit: any = vec4((scenePass as any).rgb.mul(soft.a.oneMinus().max(0)).add(soft.rgb), 1);
  const glow = bloom(lit, 0.5, 0.55, 0.95);
  const picture = Fn(() => {
    const c: any = lit.rgb.add((glow as any).rgb).toVar();
    const edge = screenUV.sub(0.5).length();
    c.mulAssign(float(1).sub(smoothstep(0.42, 0.85, edge).mul(0.62)));
    c.assign(mix(c, vec3(0.5, 0.015, 0.02), smoothstep(0.25, 0.75, edge).mul(hurt)));
    return vec4(c, 1);
  })();
  pipeline.outputColorTransform = false;
  pipeline.outputNode = fxaa((picture as any).renderOutput()) as any;
  void bool;

  const focus = new THREE.Vector3();
  let lightning = 0;
  let clock = 0;
  let wide = 48; // Metres to each side that have shadows and fog
  return {
    moon, pipeline, dawn, hurt, density, fogPass, fogBox,
    flash(x: number, y: number, z: number, power: number, color = 0xffa040, fade = 8) {
      const f = flashes[nextFlash++ % flashes.length];
      f.light.position.set(x, y, z);
      f.light.color.setHex(color);
      f.power = power;
      f.fade = fade;
    },
    pushFog(x: number, y: number, z: number, radius: number) {
      holes[nextHole++ % holes.length].value.set(x, y, z, radius);
    },
    lightning: () => void (lightning = 1),
    /** Everything follows whoever is in the picture: shadows, lamps and fog. */
    update(dt: number, at: THREE.Vector3, dawnLevel: number, reach = 48) {
      if (reach !== wide) {
        wide = reach;
        Object.assign(moon.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide });
        moon.shadow.camera.updateProjectionMatrix();
        fogBox.scale.set(wide / 48, 1, wide / 48);
      }
      clock += dt;
      dawn.value = dawnLevel;
      dome.position.copy(camera.position);
      const step = (wide * 2) / 2048; // Whole texels, or the shadows crawl
      focus.set(Math.round(at.x / step) * step, 0, Math.round(at.z / step) * step);
      moon.target.position.copy(focus);
      moon.position.copy(focus).addScaledVector(MOON_DIR, 130);
      lightning = Math.max(0, lightning - dt * 1.6);
      const strike = lightning > 0 ? Math.pow(lightning, 2) * (Math.sin(clock * 55) > -0.3 ? 1 : 0.25) : 0;
      flashUniform.value = strike;
      moon.color.setHex(0x9dbdff).lerp(new THREE.Color(0xffa060), dawnLevel);
      moon.intensity = 1.35 + strike * 11 + dawnLevel * 1.6;
      ambient.intensity = 0.55 + strike * 2 + dawnLevel * 2.2;
      thickness.value = 1 - dawnLevel * 0.55;
      // It stays below, so that the cliffs rise out of it
      floorY.value += (heightAt(at.x, at.z) - 0.3 - floorY.value) * damp(3, dt || 0.016);
      fogBox.position.set(at.x, floorY.value + 5.5, at.z);
      for (const h of holes) h.value.w = Math.max(0.01, h.value.w - dt * 1.1);
      for (const f of flashes) {
        f.power *= Math.exp(-f.fade * dt);
        f.light.intensity = f.power;
      }

      // The nearest lamps get the few lights there are. They fade over, so nobody sees the swap
      const near = [...lamps].sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z)).slice(0, LAMP_LIGHTS);
      const missing = near.filter((l) => !lampLights.some((s) => s.lamp === l));
      for (const s of lampLights) {
        const keep = s.lamp && near.includes(s.lamp);
        s.level += ((keep ? 1 : 0) - s.level) * damp(6, dt || 0.016);
        if (!keep && s.level < 0.04) {
          s.lamp = missing.shift() ?? null;
          s.level = 0;
          if (s.lamp) {
            s.light.position.set(s.lamp.x, s.lamp.y, s.lamp.z);
            s.light.color.setHex(s.lamp.color);
          }
        }
        const flicker = 0.88 + 0.12 * Math.sin(clock * 9 + s.light.position.x * 7) * Math.sin(clock * 13.7 + s.light.position.z);
        s.light.intensity = s.lamp ? s.level * s.lamp.power * 44 * flicker * (1 - dawnLevel * 0.7) : 0;
      }
    },
  };
}
export type Night = ReturnType<typeof createNight>;
