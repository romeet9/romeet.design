import * as THREE from 'three'
import { Effect, EffectAttribute, BlendFunction } from 'postprocessing'

// ---------------------------------------------------------------------------------------------
// One light scale for the whole film. 1 unit = the irradiance three's lights deliver at intensity 1.
// Outdoors the camera sits at exposure 1. Direct sun at normal incidence is SUN_E; the clipped sky
// dome adds roughly a third of that on a horizontal surface (clear-sky ratio, sun ~32 deg).
// Inside, the same sun comes through old amber glass, and the eye opens up by HALL_EXPOSURE.
// ---------------------------------------------------------------------------------------------
export const SUN_E = 6.5
export const SKY_ENV = 0.42 // environmentIntensity of the sun-clipped sky
export const GLASS_T = 0.38 // transmittance of the hall's dusty leaded glass
export const STATION_EXPOSURE = 6.2 // the subway platform shares the hall's dark-adapted exposure (= HALL_EXPOSURE) so the two read as one place
export const HALL_EXPOSURE = 6.2 // the dark-adapted eye (raised from 4.2 so the whole hall reads while you look around) in the hall, relative to daylight
export const VORTEX_EXPOSURE = 1.25 // the whirlpool is lit by its own embers and the note's fire, not by the hall's sun
export const ISLAND_EXPOSURE = 0.95 // the sky island is in full daylight, like the park
export const BOOK_E = 11 // oculus sun on the book cover: the brightest thing in the hall

// Shared state the scene writes and the post effects read every frame (all in metres, world space).
export const volume = {
  mode: 0, // 0 off, 1 doorway haze, 2 banking hall
  door: { origin: [0, 0], light: new THREE.Vector3(), power: 0, half: 0 },
  station: { origin: [0, 0], grate: [0, 0, 1, 1], sun: new THREE.Vector3(0, 1, 0), sunE: 0, haze: 0, fix0: new THREE.Vector3(), fix1: new THREE.Vector3(), fixE: 0, win: [1, 1] },
  hall: { origin: [0, 0], sun: new THREE.Vector3(), sunE: 0, bookTop: new THREE.Vector3(), bookE: 0, bookY: 1.28, haze: 0 },
}

const common = /* glsl */ `
float sst(float a, float b, float x){ float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / (12.5663706 * pow(1.0 + g2 - 2.0 * g * c, 1.5)); }
// world -> the building's / hall's local frame (both are rotated -90 deg about y: local = (wz - oz, wy, ox - wx))
vec3 toLocal(vec3 w, vec2 o){ return vec3(w.z - o.y, w.y, o.x - w.x); }
vec3 toLocalDir(vec3 d){ return vec3(d.z, d.y, -d.x); }
vec2 slab(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax){
  vec3 inv = 1.0 / rd; vec3 a = (bmin - ro) * inv; vec3 b = (bmax - ro) * inv;
  vec3 lo = min(a, b); vec3 hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), lo.z), min(min(hi.x, hi.y), hi.z));
}`

// Single-scattering through haze, ray-marched against the depth buffer so beams stop at walls and
// columns and never show a hard volume edge. Lights are analytic: inverse square for the doorway lamp
// and the oculus spot, parallel sun through the arched windows (with column and beam occlusion).
const volumeFrag = /* glsl */ `
uniform int uMode;
uniform vec2 uOrigin;
uniform mat4 uProjInv;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uDoorLight; uniform float uDoorPower; uniform float uDoorHalf;
uniform vec3 uSun; uniform float uSunE; uniform float uHaze;
uniform vec3 uBookTop; uniform float uBookE; uniform float uBookY;
uniform vec4 uStn; uniform vec3 uStnS; uniform float uStnE; uniform float uStnH; uniform vec3 uFix0; uniform vec3 uFix1; uniform float uFixE; uniform vec2 uStnW;
${common}

const vec3 DOOR_COL = vec3(1.0, 0.86, 0.66);
const vec3 SUN_COL = vec3(1.0, 0.84, 0.62);
const vec3 BOOK_COL = vec3(1.0, 0.8, 0.55);

vec3 doorSample(vec3 p, vec3 rd){
  float dens;
  if (p.z < 0.0) {
    // inside the vestibule: uniform dust, bounded by its stone walls
    dens = (0.02 + 0.05 * sst(0.0, -17.0, p.z)) * step(abs(p.x), 1.7) * step(2.0, p.y) * step(p.y, 8.4);
    // (the mist thickens toward the light, as if it pours out with it)
  } else {
    // outside: the haze thins quickly with distance from the opening
    dens = 0.05 * exp(-p.z / 2.2) * sst(5.0, 1.0, abs(p.x)) * sst(10.0, 6.0, p.y);
  }
  vec3 L = uDoorLight - p;
  float r2 = dot(L, L) + 0.6;
  float ap = 1.0;
  if (p.z > 0.0) {
    // light only leaves through the opening between the swinging leaves (soft edged aperture)
    vec3 a = p + L * (-p.z / L.z);
    ap = sst(uDoorHalf + 0.25, uDoorHalf - 0.25, abs(a.x)) * sst(8.7, 8.1, a.y) * sst(1.7, 2.3, a.y);
  }
  return DOOR_COL * dens * ap * uDoorPower / r2 * hg(dot(normalize(L), rd), 0.45);
}

// arched window aperture on the sun-side wall (x = -11): rectangle 2.2 x 4.4 with a semicircular head
const float WIN_Y = 6.8;
float windowMask(vec3 q, float pen){
  float zc = clamp(floor((q.z + 8.0) / 4.0 + 0.5) * 4.0 - 8.0, -8.0, 12.0);
  float u = q.z - zc; float v = q.y - WIN_Y;
  float d = v < 4.4 ? max(abs(u) - 1.1, -v) : length(vec2(u, v - 4.4)) - 1.1;
  float m = sst(pen, -pen, d);
  // leaded glazing bars cast fine lines through the beams
  float bars = min(min(abs(u), abs(abs(u) - 0.55)), 9.0);
  float rows = abs(fract(v / 1.1 + 0.5) - 0.5) * 1.1;
  m *= mix(0.25, 1.0, sst(0.02, 0.05 + pen, bars)) * mix(0.35, 1.0, sst(0.015, 0.04 + pen, rows));
  return m;
}
float columnShadow(vec3 p, vec3 S, float t){
  if (p.x < -6.4) return 1.0;
  float o = 1.0;
  vec2 sx = S.xz;
  float ss = dot(sx, sx);
  for (int k = 0; k < 7; k++) {
    vec2 c = vec2(-7.0, -10.0 + 4.0 * float(k));
    float s = clamp(dot(c - p.xz, sx) / ss, 0.0, t);
    float y = p.y + S.y * s;
    float d = length(p.xz + sx * s - c);
    o *= mix(1.0, sst(0.45, 0.62, d), step(y, 10.6));
  }
  // the architrave carried by the colonnade (y 11.1 .. 12.3)
  float sb = (-7.0 - p.x) / S.x;
  float yb = p.y + S.y * sb;
  o *= 1.0 - sst(10.9, 11.15, yb) * sst(12.5, 12.25, yb);
  return o;
}
vec3 sunSample(vec3 p, vec3 rd){
  vec3 S = normalize(uSun - p);
  if (S.x > -0.01) return vec3(0.0);
  float t = (-11.0 - p.x) / S.x;
  vec3 q = p + S * t;
  float m = windowMask(q, 0.03 + 0.0093 * t);
  if (m <= 0.001) return vec3(0.0);
  m *= columnShadow(p, S, t);
  float dens = uHaze * (0.5 + 0.5 * sst(1.5, 8.0, p.y)) * sst(0.4, 3.0, p.y);
  return SUN_COL * dens * m * uSunE * hg(dot(S, rd), 0.55);
}
// ---- the subway platform (station-local frame = world - origin): sun through a ceiling grate + the tube fixtures ----
const float ST_CEIL = 4.4;
// the sun shaft through the street window (sampled densely inside a tight box around the beam: sparse steps made it shimmer)
vec3 stationSun(vec3 p, vec3 rd){
  float dens = uStnH * (0.55 + 0.45 * sst(0.0, 3.0, p.y));
  vec3 S = uStnS;
  float t = (ST_CEIL - p.y) / S.y;
  if (t <= 0.0) return vec3(0.0);
  vec3 q = p + S * t;
  float kx = clamp(floor((q.x - uStn.x) / uStnW.x + 0.5), 0.0, uStnW.y - 1.0);
  vec2 wc = vec2(uStn.x + kx * uStnW.x, uStn.y);
  vec2 d = abs(q.xz - wc) - uStn.zw;
  float m = sst(0.05 + 0.012 * t, -0.05, max(d.x, d.y));
  if (m < 0.001) return vec3(0.0);
  m *= 0.86; // the grate's bars take a sixth of the beam (their stripes are too fine to march, the floor patch shows them)
  // the columns (every 5 m along z = 1.0) shadow the beam
  float cx0 = floor(p.x / 5.0 + 0.5) * 5.0;
  vec2 sx = S.xz; float ss = max(dot(sx, sx), 1e-4);
  for (int k = 0; k < 3; k++) {
    vec2 c = vec2(cx0 + (float(k) - 1.0) * 5.0, 1.0);
    float s = clamp(dot(c - p.xz, sx) / ss, 0.0, t);
    float d2 = length(p.xz + sx * s - c);
    m *= sst(0.15, 0.27, d2);
  }
  return vec3(1.0, 0.86, 0.66) * dens * m * uStnE * hg(dot(S, rd), 0.35);
}
// the strip light over the track: soft downward cones with inverse-square falloff (smooth, so few steps do)
vec3 stationFix(vec3 p, vec3 rd){
  float dens = uStnH * (0.55 + 0.45 * sst(0.0, 3.0, p.y));
  vec3 L0 = uFix0 - p; float r0 = dot(L0, L0) + 0.6;
  vec3 L1 = uFix1 - p; float r1 = dot(L1, L1) + 0.6;
  float c0 = sst(0.3, 0.8, -L0.y / sqrt(r0)); float c1 = sst(0.3, 0.8, -L1.y / sqrt(r1));
  return vec3(1.0, 0.82, 0.58) * dens * uFixE * (c0 / r0 * hg(dot(normalize(L0), rd), 0.3) + c1 / r1 * hg(dot(normalize(L1), rd), 0.3));
}
vec3 bookSample(vec3 p, vec3 rd){
  float h = uBookTop.y - p.y;
  float r = length(p.xz - uBookTop.xz);
  float R = max(0.046 * h, 0.04);
  float cone = sst(R, R * 0.35, r);
  // the levitating book shadows the beam below it
  cone *= mix(1.0, sst(0.1, 0.2, r), step(p.y, uBookY - 0.03));
  float I = uBookE * 14.6 * 14.6 / max(h * h, 1.0);
  float dens = uHaze * 2.0 * exp(-p.y / 5.0) * sst(0.2, 1.4, p.y);
  return BOOK_COL * dens * cone * I * hg(-rd.y, 0.35);
}

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor){
  outputColor = inputColor;
  if (uMode == 0) return;
  vec4 vp = uProjInv * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 vd = vp.xyz / vp.w;
  float dist = depth >= 0.99999 ? 1e4 : getViewZ(depth) / vd.z * length(vd);
  vec3 rdW = normalize(mat3(uCamWorld) * vd);
  vec3 ro = toLocal(uCamPos, uOrigin);
  vec3 rd = toLocalDir(rdW);
  float j = ign(gl_FragCoord.xy);
  vec3 acc = vec3(0.0);
  if (uMode == 1) {
    vec2 tt = slab(ro, rd, vec3(-6.0, 0.0, -19.6), vec3(6.0, 11.0, 9.0));
    tt.x = max(tt.x, 0.0); tt.y = min(tt.y, dist);
    if (tt.y > tt.x) {
      float dt = (tt.y - tt.x) / 24.0;
      for (int i = 0; i < 24; i++) acc += doorSample(ro + rd * (tt.x + (float(i) + j) * dt), rd);
      acc *= dt;
    }
  } else if (uMode == 3) {
    vec3 so = uCamPos - vec3(uOrigin.x, 0.0, uOrigin.y);
    vec2 tt = slab(so, rdW, vec3(-45.0, -1.2, -5.5), vec3(45.0, ST_CEIL, 9.0));
    tt.x = max(tt.x, 0.0); tt.y = min(tt.y, dist);
    if (tt.y > tt.x) {
      float dt = (tt.y - tt.x) / 14.0;
      vec3 fx = vec3(0.0);
      for (int i = 0; i < 14; i++) fx += stationFix(so + rdW * (tt.x + (float(i) + j) * dt), rdW);
      acc += fx * dt;
    }
    // the beam: its own tight box (window to floor patch), 32 steps
    vec2 sOff = -uStnS.xz / uStnS.y * ST_CEIL;
    vec2 cLo = uStn.xy - uStn.zw;
    vec2 cHi = vec2(uStn.x + (uStnW.y - 1.0) * uStnW.x, uStn.y) + uStn.zw;
    vec2 bLo = min(cLo, cLo + sOff) - 0.4;
    vec2 bHi = max(cHi, cHi + sOff) + 0.4;
    vec2 ts = slab(so, rdW, vec3(bLo.x, 0.0, bLo.y), vec3(bHi.x, ST_CEIL, bHi.y));
    ts.x = max(ts.x, 0.0); ts.y = min(ts.y, dist);
    if (ts.y > ts.x) {
      float dts = (ts.y - ts.x) / 32.0;
      vec3 sn = vec3(0.0);
      for (int i = 0; i < 32; i++) sn += stationSun(so + rdW * (ts.x + (float(i) + j) * dts), rdW);
      acc += sn * dts;
    }
  } else {
    vec2 tt = slab(ro, rd, vec3(-10.9, 0.0, -13.9), vec3(10.9, 15.9, 19.9));
    tt.x = max(tt.x, 0.0); tt.y = min(tt.y, dist);
    if (tt.y > tt.x) {
      float dt = (tt.y - tt.x) / 26.0;
      for (int i = 0; i < 26; i++) acc += sunSample(ro + rd * (tt.x + (float(i) + j) * dt), rd);
      acc *= dt;
    }
    vec2 tb = slab(ro, rd, vec3(uBookTop.x - 1.1, 0.0, uBookTop.z - 1.1), vec3(uBookTop.x + 1.1, uBookTop.y, uBookTop.z + 1.1));
    tb.x = max(tb.x, 0.0); tb.y = min(tb.y, dist);
    if (tb.y > tb.x) {
      float dt = (tb.y - tb.x) / 20.0;
      vec3 b = vec3(0.0);
      for (int i = 0; i < 20; i++) b += bookSample(ro + rd * (tb.x + (float(i) + j) * dt), rd);
      acc += b * dt;
    }
  }
  outputColor = vec4(inputColor.rgb + acc, inputColor.a);
}`

export class VolumeEffect extends Effect {
  constructor() {
    super('VolumeEffect', volumeFrag, {
      attributes: EffectAttribute.DEPTH,
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map(
        Object.entries({
          uMode: 0, uOrigin: new THREE.Vector2(), uProjInv: new THREE.Matrix4(), uCamWorld: new THREE.Matrix4(), uCamPos: new THREE.Vector3(),
          uDoorLight: new THREE.Vector3(), uDoorPower: 0, uDoorHalf: 0,
          uSun: new THREE.Vector3(), uSunE: 0, uHaze: 0, uBookTop: new THREE.Vector3(), uBookE: 0, uBookY: 1.28,
          uStn: new THREE.Vector4(), uStnS: new THREE.Vector3(0, 1, 0), uStnE: 0, uStnH: 0, uFix0: new THREE.Vector3(), uFix1: new THREE.Vector3(), uFixE: 0, uStnW: new THREE.Vector2(1, 1),
        }).map(([k, v]) => [k, new THREE.Uniform(v)])
      ),
    })
    this.cam = null
  }
  update() {
    const u = this.uniforms
    const c = this.cam
    if (c) {
      u.get('uProjInv').value.copy(c.projectionMatrixInverse)
      u.get('uCamWorld').value.copy(c.matrixWorld)
      u.get('uCamPos').value.setFromMatrixPosition(c.matrixWorld)
    }
    u.get('uMode').value = volume.mode
    if (volume.mode === 1) {
      u.get('uOrigin').value.set(volume.door.origin[0], volume.door.origin[1])
      u.get('uDoorLight').value.copy(volume.door.light)
      u.get('uDoorPower').value = volume.door.power
      u.get('uDoorHalf').value = volume.door.half
      if (volume.door.power <= 0) u.get('uMode').value = 0
    } else if (volume.mode === 3) {
      const s = volume.station
      u.get('uOrigin').value.set(s.origin[0], s.origin[1])
      u.get('uStn').value.set(s.grate[0], s.grate[1], s.grate[2], s.grate[3])
      u.get('uStnS').value.copy(s.sun)
      u.get('uStnE').value = s.sunE
      u.get('uStnH').value = s.haze
      u.get('uFix0').value.copy(s.fix0)
      u.get('uFix1').value.copy(s.fix1)
      u.get('uFixE').value = s.fixE
      u.get('uStnW').value.set(s.win[0], s.win[1])
    } else if (volume.mode === 2) {
      const h = volume.hall
      u.get('uOrigin').value.set(h.origin[0], h.origin[1])
      u.get('uSun').value.copy(h.sun)
      u.get('uSunE').value = h.sunE
      u.get('uHaze').value = h.haze
      u.get('uBookTop').value.copy(h.bookTop)
      u.get('uBookE').value = h.bookE
      u.get('uBookY').value = h.bookY
    }
  }
}

// Eye adaptation: scene-referred exposure applied after bloom is composited, before tone mapping
export class ExposureEffect extends Effect {
  constructor() {
    super('ExposureEffect', /* glsl */ `uniform float uExposure;
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){ outputColor = vec4(inputColor.rgb * uExposure, inputColor.a); }`, {
      uniforms: new Map([['uExposure', new THREE.Uniform(1)]]),
    })
  }
}

// Peripheral motion blur: a radial "zoom" smear that grows toward the screen edges and with how fast the camera moves
// (uAmount, 0..1, driven from the camera speed). Eight taps toward the centre, nothing at all at rest. It samples the
// linear HDR buffer, so it is its own pass (CONVOLUTION) ahead of exposure / tone mapping.
export class EdgeBlurEffect extends Effect {
  constructor() {
    super('EdgeBlurEffect', /* glsl */ `uniform float uAmount;
      ${common}
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec2 d = uv - 0.5;
        float m = sst(0.2, 0.7, length(d * vec2(1.0, 0.72))) * uAmount;
        if (m < 0.004) { outputColor = inputColor; return; }
        float j = ign(gl_FragCoord.xy);
        vec3 acc = inputColor.rgb;
        for (int i = 0; i < 7; i++) {
          float k = (float(i) + 0.5 + j) / 7.0;
          acc += texture2D(inputBuffer, uv - d * m * 0.17 * k).rgb;
        }
        outputColor = vec4(acc / 8.0, inputColor.a);
      }`, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([['uAmount', new THREE.Uniform(0)]]),
    })
  }
}

// Hold on the box: everything except the box and its red ray is pulled towards the box like matter falling into a black hole.
// A radial zoom blur toward the box's screen position that samples from ever farther out (the picture shrinks into the hole and
// streaks), with a faint swirl and a darkening towards the rim. The box and the vertical column of the ray are masked out so they
// stay sharp and untouched. Own pass (it samples the linear HDR buffer); nothing at all while uAmt is 0.
// Display-referred finish: a gentle filmic toe (AgX lifts its blacks), warm halation tint in the
// highlights, optical vignette, luminance-weighted film grain, and the white veil at peak white.
export class GradeEffect extends Effect {
  constructor() {
    super('GradeEffect', /* glsl */ `uniform float uVeil; uniform float uVignette; uniform float uGrain; uniform float uToe; uniform float uHero; uniform float uGlow; uniform float uIsland; uniform vec3 uIsK; uniform float uRed;
      ${common}
      float h12(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
        vec3 c = clamp(inputColor.rgb, 0.0, 1.0);
        // deepen the toe: AgX maps near-black too high for a cinematic night interior
        c = mix(c, c * c * (3.0 - 2.0 * c) * 0.9 + c * 0.1, uToe);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // the sky island wears the hall's grade so the two read as one film: the sky's blues and the greens sit closer to the hall's
        // umber / gilt palette (a partial desaturation), the shadows go warm instead of cool, the highlights amber, and a little more
        // contrast gives the same deep-shadow, pools-of-light weight. Colour and tone only: nothing in the scene changes.
        if (uIsland > 0.0001) {
          c = mix(vec3(l), c, 1.0 - uIsK.x * uIsland);
          c *= mix(vec3(1.0), mix(vec3(1.0, 1.0, 1.0) + vec3(0.06, -0.005, -0.09) * uIsK.y, vec3(1.0) + vec3(0.14, 0.0, -0.2) * uIsK.y, sst(0.2, 0.8, l)), uIsland);
          c = mix(c, c * c * (3.0 - 2.0 * c), uIsK.z * uIsland);
          l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        }
        c = mix(c, c * vec3(1.03, 1.0, 0.95), sst(0.55, 1.0, l)); // warm the highlights like film halation
        // hold on the box: the amber hall turns red (the real lights are tinted too, see RedLights in the hall); this carries the
        // emissive windows, gilt and haze with them, keeping the picture's own light and dark
        if (uRed > 0.0001) {
          float lr = dot(c, vec3(0.2126, 0.7152, 0.0722));
          vec3 red = vec3(1.0, 0.13, 0.07) * pow(lr, 0.82) * 1.9 + vec3(0.012, 0.0, 0.0);
          c = clamp(mix(c, red, 0.84 * uRed), 0.0, 1.0);
        }
        vec2 d = (uv - 0.5) * vec2(1.0, 0.72);
        c *= mix(1.0, sst(0.85, 0.15, length(d)), uVignette);
        float g = h12(gl_FragCoord.xy + fract(time * 13.7) * 977.0) - 0.5;
        c += g * uGrain * (0.15 + 0.85 * sqrt(max(l, 0.0))) * (1.0 - l * 0.6); // grain lives in the mid-tones, barely in the blacks
        // a heavenly glow (the sky island): a soft warm lift that gathers toward the top of the frame and in the lights, with
        // a faint cool shadow, all in display space so it costs nothing extra
        if (uGlow > 0.0001) {
          float top = 1.0 - uv.y;
          vec3 warm = vec3(1.0, 0.92, 0.78);
          c += (1.0 - c) * warm * uGlow * (0.006 + 0.03 * pow(top, 2.0));
          c += warm * uGlow * 0.03 * sst(0.55, 1.0, l) * (0.6 + 0.4 * top);
          c = mix(c, c * vec3(0.96, 0.985, 1.03), uGlow * (1.0 - uIsland) * (1.0 - sst(0.0, 0.35, l)) * 0.35); // the hall's shadows are warm, so the island's are not tinted cool
        }
        c = mix(c, vec3(1.0, 0.985, 0.955), uVeil);
        // the opening look (dark, monochrome), eased out by scroll: the same grayscale / brightness / contrast the CSS filter
        // used to apply on top of the canvas, done here in display (gamma) space so it costs nothing extra on the browser side
        if (uHero > 0.0001) {
          vec3 s = pow(max(c, 0.0), vec3(1.0 / 2.2));
          s = mix(s, vec3(dot(s, vec3(0.2126, 0.7152, 0.0722))), uHero);
          s *= 1.0 - uHero * 0.54;
          s = (s - 0.5) * (1.0 - uHero * 0.19) + 0.5;
          c = pow(max(s, 0.0), vec3(2.2));
        }
        outputColor = vec4(c, inputColor.a);
      }`, {
      uniforms: new Map([['uVeil', new THREE.Uniform(0)], ['uVignette', new THREE.Uniform(0.25)], ['uGrain', new THREE.Uniform(0.03)], ['uToe', new THREE.Uniform(0.2)], ['uHero', new THREE.Uniform(0)], ['uGlow', new THREE.Uniform(0)], ['uIsland', new THREE.Uniform(0)], ['uIsK', new THREE.Uniform(new THREE.Vector3(0.5, 0.85, 0.22))], ['uRed', new THREE.Uniform(0)]]),
    })
  }
}

// Clip the sun disk out of an equirect HDR (half-float data, in place) so image-based light is the
// sky alone and the shadow-casting directional light carries the sun. Positive half floats sort like
// their bit patterns, so the clamp is a plain integer compare.
export function clipSun(texture, maxLum = 12) {
  const d = texture.image.data
  const lim = THREE.DataUtils.toHalfFloat(maxLum)
  if (d instanceof Uint16Array) {
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] > lim || d[i + 1] > lim || d[i + 2] > lim) {
        d[i] = Math.min(d[i], lim)
        d[i + 1] = Math.min(d[i + 1], lim)
        d[i + 2] = Math.min(d[i + 2], lim)
      }
    }
  } else {
    for (let i = 0; i < d.length; i++) if (i % 4 !== 3) d[i] = Math.min(d[i], maxLum)
  }
  texture.needsUpdate = true
  return texture
}
