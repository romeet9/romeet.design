import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { BASE } from './assets'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { timeline } from './timeline'
import { hold, HOLD_SECONDS, KEY_SECONDS, KEY_GAP } from './holdLife'
import { sfx } from './sound'
import MagicDust, { dust } from './MagicDust'
import { BOX_S, BOX_HINGE_Z, BOX_TOP, BOX_FLOOR, LID_MAX, lidOpen, boxGlow, boxSwell } from './boxLife'

// "Box Of Secrets" by nickheitzman (Sketchfab), CC BY 4.0: https://sketchfab.com/3d-models/box-of-secrets-c12a5fcd11b7457c820fbd3b441ae8f5
// public/park/models/box_of_secrets.glb is the original with its textures resized to 1024 and re-encoded (WebP).
const URL = BASE + 'models/box_of_secrets.glb'
useGLTF.preload(URL)

// the lid is exactly these three parts of the model: the top plate, its rim and the gilt rivets on it
const LID_PARTS = ['pPlane1_Main_Box_TopBottom_0', 'pCube33_Main_Box_Sides_0', 'pCube33_Gold_Rivet_0']

// soft additive beam rising out of the opened box (no hard edges: the alpha follows the view angle and the height)
const beamMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uK: { value: 0 }, uColor: { value: new THREE.Color('#ffb95a') } },
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying float vH;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vH = uv.y;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uK; uniform vec3 uColor;
    varying vec3 vN; varying vec3 vV; varying float vH;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
      float h = pow(1.0 - vH, 1.7) * smoothstep(0.0, 0.06, vH);
      float a = edge * h * uK;
      gl_FragColor = vec4(uColor * a, a);
    }`,
})
const glowTex = (() => {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,236,190,1)')
  gr.addColorStop(0.25, 'rgba(255,196,110,0.55)')
  gr.addColorStop(0.6, 'rgba(255,150,60,0.12)')
  gr.addColorStop(1, 'rgba(255,120,40,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})()

// The casket hangs in the oculus light with nothing under it and turns all the way round by itself (one turn per BOX_SPIN_SECONDS).
const BOX_SPIN_SECONDS = 20
const BOX_SPIN = (Math.PI * 2) / BOX_SPIN_SECONDS
const _p = new THREE.Vector3()
const _r = new THREE.Vector3()
const _o = new THREE.Vector3()
const _d = new THREE.Vector3()
const _inv = new THREE.Matrix4()
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }

// ---- after the hold: the lid opens, three cards rise out of the box and fan out in front of you ----
// Seconds after the ring fills (hold.ts): the red space comes in over ~1.6 s, then the lid opens, then the cards.
const LID_AT = 1.9 //    the lid's spring lets go (the opening itself is simulated: LID_* below)
const CARD_AT = 3.1 //   the first card leaves the box
const CARD_STAGGER = 0.45
const CARD_H = 0.5 //    card height in the fan (m); the width follows the box side's proportions
const CARD_T = 0.012 //  thickness (a rounded, gilt-edged plate)
const CARD_NEAR = 0.6 // the fan hangs this far along the way from the camera to the box (it must be in front of the box)
const CARD_VIEW = 0.36 // each card's height as a share of the view height
// ---- real physics for the lid and the cards (integrated from the post-hold clock, so a pinned clock freezes them) ----
// The lid is a rigid plate on a sprung hinge: the spring pops it, gravity pulls on it (closing it below upright, opening it
// past), the hinge has friction, and it slams against its stop at LID_MAX and bounces. The slam and every card that leaves shove
// the box on its tether. Each card is a rigid body: launched up out of the mouth with a spin, falling under gravity with air drag
// and a fluttering aerodynamic torque, then caught by a soft spring (position and orientation) that grows in and carries it into
// its place in the fan, where it overshoots a little and settles. TIME_SLOW slows the world a touch so it reads.
const TIME_SLOW = 0.6
const FACE_K = 14 //   the box's turn to face the viewer after the hold: stiffness and damping (slightly underdamped, a small overshoot)
const FACE_C = 6.6
const LID_L = 0.056 * BOX_S_WORLD() //  lid depth (m), hinge to front edge
const LID_I = (LID_L * LID_L) / 3 //    moment of inertia of a thin plate about its edge (per kg)
const LID_SPRING = 2.0 //   N.m/rad per kg, toward LID_REST (the sprung hinge)
const LID_REST = 2.35 //    rad: where the spring would hold it (past the stop, so it is pushed against it)
const LID_FRICTION = 0.3 // N.m.s/rad per kg (a stiff old hinge: it opens in ~0.65 s, slams, bounces twice)
const LID_BOUNCE = 0.32 //  restitution at the stop
const G = 9.8
function BOX_S_WORLD() { return 6.5 } // = BOX_S (boxLife.js; a function so the order of declarations does not matter)

// ---- then the box burns out: Zero's paper burn (why.zero.university, the money notes: xb() / fragment `bb`) ported to a solid ----
// Zero's notes burn from their edges inward along fbm noise: a dark char band trails a thin, flickering, HDR orange ember line and the
// burnt paper is discarded. The notes are planes with UVs; the box is an atlased model, so the same field runs in the box's own 3D
// space (distance from the casket's centre + 3D fbm): the keys and corners go first, the heart of the box last.
const BURN_AT = 7.2 //   seconds after the hold: once the last card has settled
const BURN_SECS = 3.2
const BURN = { uBurn: { value: 0 }, uBurnT: { value: 0 }, uBoxInv: { value: new THREE.Matrix4() } }
const BURN_VERT_HEAD = /* glsl */ `uniform mat4 uBoxInv;\nvarying vec3 vBurnP;\n`
const BURN_FRAG_HEAD = /* glsl */ `
uniform float uBurn; uniform float uBurnT;
varying vec3 vBurnP;
float bHash(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float bNoise(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bHash(i), bHash(i + vec3(1,0,0)), u.x), mix(bHash(i + vec3(0,1,0)), bHash(i + vec3(1,1,0)), u.x), u.y),
             mix(mix(bHash(i + vec3(0,0,1)), bHash(i + vec3(1,0,1)), u.x), mix(bHash(i + vec3(0,1,1)), bHash(i + vec3(1,1,1)), u.x), u.y), u.z);
}
float bFbm(vec3 p){ float v = 0.0; float a = 0.5; for (int i = 0; i < 3; i++) { v += a * bNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`
// after map_fragment: the burn front (Zero's numbers: ember width 0.025, char width 0.18, ember [4, .75, .05] -> tip [6, 1.5, .25], char ~black)
const BURN_FRAG_BODY = /* glsl */ `
vec3 bEmber = vec3(0.0);
if (uBurn > 0.0) {
  vec3 bp = (vBurnP - vec3(0.0003, 0.033, -0.0016)) / 0.03; // ~ -1..1 across the casket
  float distField = 1.0 - clamp(length(bp) / 3.0, 0.0, 1.0); // out to in (the keys reach ~2.7)
  float threshold = uBurn * 1.5;
  if (distField * 0.5 + 0.5 < threshold) discard;
  float n = bFbm(bp * 1.6) * 0.65 + bFbm(bp * 1.3 + 50.0) * 0.35;
  float edge = distField * 0.5 + n * 0.5 - threshold;
  if (edge < 0.0) discard;
  float charF = 1.0 - smoothstep(0.0, 0.18, edge);
  float emberF = 1.0 - smoothstep(0.0, 0.025 + 0.02 * uBurn, edge);
  vec3 ember = mix(vec3(4.0, 0.75, 0.05), vec3(6.0, 1.5, 0.25), emberF) * (bNoise(bp * 3.0 + uBurnT * 2.5) * 1.6 + 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.01, 0.01), charF);
  bEmber = ember * emberF;
}
`
// patched once, before the first compile (a later patch would recompile every box material mid-scene)
function burnable(m) {
  if (m.userData.burnable) return
  m.userData.burnable = true
  const prev = m.onBeforeCompile
  m.onBeforeCompile = (sh, r) => {
    prev && prev.call(m, sh, r)
    sh.uniforms.uBurn = BURN.uBurn
    sh.uniforms.uBurnT = BURN.uBurnT
    sh.uniforms.uBoxInv = BURN.uBoxInv
    sh.vertexShader = BURN_VERT_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBurnP = (uBoxInv * modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = BURN_FRAG_HEAD + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + BURN_FRAG_BODY)
    if (sh.fragmentShader.includes('#include <emissivemap_fragment>')) sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += bEmber;')
    else sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.rgb += bEmber;\n#include <dithering_fragment>')
  }
  const key = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : () => ''
  m.customProgramCacheKey = () => key() + '|boxburn'
}

// the card face is the box's own front (the keyhole side), photographed once with an orthographic camera
function captureSide(gl, src) {
  const sc = new THREE.Scene()
  sc.add(src)
  src.updateWorldMatrix(true, true)
  // just the front panel (model units, measured from the model): the side frames' outer edges, the bottom rim to the lid's top.
  // The whole model's bounds would take in the side keyholes' fittings that stick out left and right.
  const bb = new THREE.Box3(new THREE.Vector3(-0.0289, 0.0037, -0.031), new THREE.Vector3(0.0297, 0.0627, 0.03))
  const w = bb.max.x - bb.min.x
  const h = bb.max.y - bb.min.y
  const W = 768
  const H = Math.round((W * h) / w)
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 })
  sc.add(new THREE.AmbientLight('#ffffff', 0.55))
  sc.add(new THREE.HemisphereLight('#fff4e0', '#3a2a18', 0.6))
  const key = new THREE.DirectionalLight('#fff1dc', 2.4)
  key.position.set(0.35, 0.6, 1)
  sc.add(key)
  const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.0001, 10)
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  cam.position.set(cx, cy, bb.max.z + 1)
  cam.lookAt(cx, cy, bb.min.z)
  const prev = gl.getRenderTarget()
  const cc = gl.getClearColor(new THREE.Color())
  const ca = gl.getClearAlpha()
  const sh = gl.shadowMap.enabled
  gl.shadowMap.enabled = false
  gl.setRenderTarget(rt)
  gl.setClearColor('#000000', 0)
  gl.clear()
  gl.render(sc, cam)
  gl.setRenderTarget(prev)
  gl.setClearColor(cc, ca)
  gl.shadowMap.enabled = sh
  sc.remove(src)
  return { tex: rt.texture, aspect: w / h, rt }
}
const _cp = new THREE.Vector3()
const _cq = new THREE.Quaternion()
const _cq2 = new THREE.Quaternion()
const _cs = new THREE.Vector3()
const _ce = new THREE.Euler()
const _right = new THREE.Vector3()
const _up = new THREE.Vector3()
const _fwd = new THREE.Vector3()
const _pq = new THREE.Quaternion()
const _pq2 = new THREE.Quaternion()
const _ax2 = new THREE.Vector3()
const _mouth = new THREE.Vector3()
const _mouth2 = new THREE.Vector3()
const _wup = new THREE.Vector3(0, 1, 0)
const CARD_RET = 1.3 // post-hold seconds each card takes to fly back into the box when you scroll back (played at REWIND_RATE)

// Four keys, one at each keyhole (the model has one, hovering at the front keyhole with its glow). Keys are positioned by an offset
// along the keyhole's outward axis (model units, ~0.1 m per 0.015): rest = the authored pose, FAR = gathered out in the dark, MID =
// at the keyhole's lip, IN = the tip in the keyhole.
const KEY_FAR = 0.075
const KEY_MID = 0.014
const KEY_IN = -0.0045
const KEY_AX = 0.0392 // the key's shaft axis in the key node's own units (measured from its geometry): the turn happens about this line
const KEY_AY = 3.10
const BOX_CX = 0.0003 // model-space centre of the casket (x, z)
const BOX_CZ = -0.0016
const KEY_IMPULSE = 0.85 // m/s of recoil as a key seats
const SPRING_K = 70 //     the box on its invisible tether: stiffness and damping (two or three swings)
const SPRING_C = 5.2
const YAW_K = 55 //        and its twist about the vertical, shoved by the turn of each key
const YAW_C = 4.4
const sm = (x) => { x = clamp01(x); return x * x * (3 - 2 * x) }
const easeOut3 = (x) => 1 - Math.pow(1 - clamp01(x), 3)
const easeIn2 = (x) => clamp01(x) * clamp01(x)
// One key, KEY_SECONDS: tau 0..0.66 across its flight (keyPose is fed tau * 0.66, so the old phase boundaries stand).
//   0.00-0.32  out of the dark: spirals in (a rolling, decaying swirl) and fades up, decelerating onto the lip of the keyhole
//   0.32-0.46  aims: a hairline tremor, leaning in
//   0.46-0.66  slides in: eases to just over half way, catches on the pins (a pause with a tremor), then the last stretch goes home fast
//   0.66-      seated: it stays in the keyhole as it went in (no turn)
// Events: touch (0.46), seated (0.66: clunk, shoves the box, flash).
const KEY_SEAT = 0.66
const keyPose = (tau, first) => {
  const start = first ? 0 : KEY_FAR
  const lean = KEY_MID - 0.0016
  let off, roll = 0, sw = 0, tremor = 0, op = 1
  if (tau < 0.32) {
    const a = tau / 0.32
    const e = easeOut3(a)
    off = start + (KEY_MID - start) * e
    sw = 1 - e
    roll = -(1 - e) * 1.1
    op = first ? 1 : sm(a * 2.4)
  } else if (tau < 0.46) {
    const b = (tau - 0.32) / 0.14
    off = KEY_MID + (lean - KEY_MID) * sm(b)
    tremor = (1 - b) * 0.0009
  } else if (tau < 0.66) {
    const c = (tau - 0.46) / 0.2
    let f
    if (c < 0.5) f = 0.55 * sm(c / 0.5)
    else if (c < 0.64) f = 0.55 // the catch
    else f = 0.55 + 0.45 * Math.pow(clamp01((c - 0.64) / 0.36), 2.2)
    off = lean + (KEY_IN - lean) * f
    tremor = c > 0.5 && c < 0.64 ? 0.0012 : 0
  } else {
    off = KEY_IN // seated, and left as it is
  }
  return { off, roll, sw, tremor, op }
}
export default function SecretBox({ y0, z0 }) {
  const { scene } = useGLTF(URL)
  const wrap = useRef()
  const lid = useRef()
  const light = useRef()
  const glow = useRef()
  const beam = useRef()
  const base = useMemo(() => {
    const s = scene.clone(true)
    const seen = new Map()
    s.traverse((o) => {
      if (!o.isMesh) return
      if (o.material && o.material.name === 'Simple_Gray') { o.visible = false; return } // the model's own grey base plate: the pedestal below is the only base
      // one private copy of every material (the glTF cache is shared), a calmer metal in the dark hall
      let m = seen.get(o.material)
      if (!m) {
        m = o.material.clone()
        if (m.name === 'Main_Box_Sides' || m.name === 'Main_Box_TopBottom') m.metalness = Math.min(m.metalness, 0.34)
        if (m.emissive) m.userData.e0 = m.emissiveIntensity
        seen.set(o.material, m)
      }
      o.material = m
      const glowy = /Glow|Symbols/.test(m.name)
      o.castShadow = !glowy
      o.receiveShadow = !glowy
      o.renderOrder = glowy ? 2 : 0
    })
    // one key per keyhole: the key group is cloned three times and hung on pivots at the casket's centre, turned 90 degrees apart
    const kn = s.getObjectByName('pCylinder1')
    const keys = []
    if (kn && kn.parent) {
      const nodes = [kn]
      for (let i = 1; i < 4; i++) { const c = kn.clone(true); kn.parent.add(c); nodes.push(c) }
      s.updateWorldMatrix(true, true)
      nodes.forEach((n, i) => {
        const pv = new THREE.Group()
        pv.position.set(BOX_CX, 0, BOX_CZ)
        s.add(pv)
        pv.updateWorldMatrix(true, false)
        pv.attach(n) // keeps the world transform, then the pivot turns it to its own side
        pv.rotation.y = (i * Math.PI) / 2
        // one private copy of the key's materials (clone() shares them) so each key can fade on its own
        const mats = []
        n.traverse((o) => {
          if (!o.isMesh) return
          o.material = o.material.clone()
          o.material.userData.o0 = o.material.opacity
          mats.push(o.material)
        })
        // the key turns about its own shaft: a spin pivot on that axis (the node's origin is 3 cm off it)
        const spin = new THREE.Group()
        spin.position.set(KEY_AX, KEY_AY, 0)
        n.add(spin)
        ;[...n.children].filter((c) => c !== spin).forEach((c) => spin.attach(c))
        // where the sparks come out: the keyhole (its +z is the way out of the face)
        const anchor = new THREE.Object3D()
        anchor.position.set(n.position.x + KEY_AX * n.scale.x, n.position.y + KEY_AY * n.scale.y, n.position.z + KEY_IN + 0.004)
        pv.add(anchor)
        keys.push({ pv, node: n, spin, mats, anchor, z0: n.position.z, x0: n.position.x, y0: n.position.y, s0: n.scale.clone(), i })
      })
    }
    s.userData.keys = keys
    if (import.meta.env.DEV) window.__keys = keys // dev: inspect the keys
    s.traverse((o) => { if (o.isMesh) burnable(o.material) }) // the box (and its keys) can burn out
    // a copy for the card face: the whole box with its lid, no keys, no grey base plate
    const ud = s.userData
    s.userData = {} // (clone() deep-copies userData through JSON: the key objects must not be in it)
    const face = s.clone(true)
    s.userData = ud
    const drop = []
    face.traverse((o) => { if (o.name === 'pCylinder1' || (o.isMesh && o.material && o.material.name === 'Simple_Gray')) drop.push(o) })
    drop.forEach((o) => o.parent && o.parent.remove(o))
    s.userData.face = face
    return s
  }, [scene])
  const gl = useThree((st) => st.gl)
  const cardsRoot = useRef()
  const deck = useRef(null) // { cards: [mesh], mats, rt, aspect }
  useEffect(() => () => {
    const d = deck.current
    if (!d) return
    d.cards.forEach((m) => m.parent && m.parent.remove(m))
    d.rt.dispose()
    d.geo.dispose()
    d.mats.forEach((m) => m.dispose())
    deck.current = null
  }, [base])
  const sim = useRef({ yaw: 0, yo: 0, yv: 0, px: 0, pz: 0, vx: 0, vz: 0, order: null, ev: [0, 0, 0, 0], flash: [0, 0, 0, 0], flashMax: 0 })

  // hinge the lid: a pivot at its back edge, the three lid meshes re-parented with their transforms kept
  useLayoutEffect(() => {
    const w = wrap.current
    const pv = lid.current
    if (!w || !pv) return
    w.updateWorldMatrix(true, true)
    pv.updateWorldMatrix(true, false)
    const found = []
    base.traverse((o) => { if (o.isMesh && LID_PARTS.includes(o.name)) found.push(o) })
    found.forEach((o) => pv.attach(o))
    return () => found.forEach((o) => base.attach(o))
  }, [base])

  useEffect(() => () => { base.traverse((o) => { if (o.isMesh) o.material.dispose?.() }) }, [base])

  useFrame(({ clock, camera, size }, delta) => {
    const t = clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    const st = sim.current
    // where the box is on screen (CSS px): the hold ring and its hit area follow it
    if (wrap.current) {
      _p.set(0, (BOX_TOP + BOX_FLOOR) / 2, 0)
      wrap.current.localToWorld(_p) // the centre of the casket, not its base
      const dist = camera.position.distanceTo(_p)
      _p.project(camera)
      hold.ok = _p.z < 1
      hold.sx = (_p.x * 0.5 + 0.5) * size.width
      hold.sy = (-_p.y * 0.5 + 0.5) * size.height
      hold.sr = ((0.24 / (dist * Math.tan((camera.fov * Math.PI) / 360))) * size.height) / 2
      // and the pedestal below it (the pull effect keeps both clear)
      _p.set(0, 0.12, z0)
      wrap.current.parent.localToWorld(_p)
      const d2 = camera.position.distanceTo(_p)
      _p.project(camera)
      hold.sy2 = (-_p.y * 0.5 + 0.5) * size.height
      hold.sr2 = ((0.76 / (d2 * Math.tan((camera.fov * Math.PI) / 360))) * size.height) / 2
    }
    const c = window.__boxC ?? timeline.bookC
    // after the hold the lid opens by itself (once the red space has come in) and the light climbs out
    const ts = hold.done ? (import.meta.env.DEV && window.__holdTs != null ? window.__holdTs : hold.ts) : 0 // dev: window.__holdTs pins the lid / cards
    // the lid after the hold: a sprung hinge under gravity (see LID_*), stepped from the post-hold clock
    if (hold.rewinding) {
      // scrolled back: once the cards are back in, the lid swings shut (and lands with a thump that shoves the box)
      const want = LID_MAX * smooth((ts - LID_AT) / 0.7)
      if (want < (st.lidA || 0)) {
        if (want <= 0.001 && st.lidA > 0.02) { hold.kick = Math.max(hold.kick, 0.25); st.vy = (st.vy || 0) - 0.05 }
        st.lidA = want
      }
      st.lidW = 0
      st.lidTs = ts
    } else if (!hold.done || ts < LID_AT) { st.lidA = 0; st.lidW = 0; st.lidTs = LID_AT }
    else {
      let du = Math.min(0.25, Math.max(0, ts - st.lidTs)) * TIME_SLOW
      st.lidTs = ts
      while (du > 1e-6) {
        const h = Math.min(du, 1 / 240)
        du -= h
        const torque = LID_SPRING * (LID_REST - st.lidA) - G * (LID_L / 2) * Math.cos(st.lidA) - LID_FRICTION * st.lidW
        st.lidW += (torque / LID_I) * h
        st.lidA += st.lidW * h
        if (st.lidA > LID_MAX) {
          const hit = st.lidW
          st.lidA = LID_MAX
          st.lidW = -hit * LID_BOUNCE
          if (hit > 0.6) { // the slam shoves the box backwards and down, and jolts the frame
            st.vz -= 0.05 * hit
            st.vy -= 0.035 * hit
            hold.kick = Math.max(hold.kick, Math.min(0.35, 0.05 * hit))
          }
        }
        if (st.lidA < 0) { st.lidA = 0; st.lidW = Math.max(0, st.lidW) }
      }
    }
    const open = Math.max(lidOpen(c), (st.lidA || 0) / LID_MAX)
    const gHold = hold.done ? smooth((ts - LID_AT - 0.2) / 1.0) : 0 // the light out of the opened box after the hold (kept soft: the red space is lit already)
    const g = Math.max(boxGlow(c), 0.5 * gHold)
    const sw = boxSwell(c)
    if (wrap.current) {
      // the turn slows to a stop as the hold builds, so the four sides stay put while the keys come in
      if (import.meta.env.DEV) window.__boxSim = st
      if (hold.done) {
        // once the ring is full the box turns to face you (a torsion spring, ~1.5 s) before its lid lets go, so the lid always opens
        // toward the viewer and the cards come out on your side: its front (+z, the keyhole, hinge at the back) points at the camera
        if (st.faceYaw == null) {
          _o.copy(camera.position)
          wrap.current.parent.worldToLocal(_o)
          _o.sub(wrap.current.position)
          const want = Math.atan2(_o.x, _o.z)
          const cur = st.yaw + st.yo
          st.faceYaw = st.yaw + Math.atan2(Math.sin(want - cur), Math.cos(want - cur)) // the shortest way round
          st.faceV = 0
        }
        st.faceV += (FACE_K * (st.faceYaw - st.yaw) - FACE_C * st.faceV) * dt
        st.yaw += st.faceV * dt
      } else {
        st.faceYaw = null
        st.yaw += dt * BOX_SPIN * (1 - 0.97 * smooth(hold.q * 1.4)) * (import.meta.env.DEV && window.__holdV != null ? 0 : 1)
      }
      // dust: the centre it hangs around, and a puff out of a key's keyhole (world position and outward direction -> the parent's space)
      const par = wrap.current.parent
      dust.centre.set(wrap.current.position.x, wrap.current.position.y + 0.5 * (BOX_TOP + BOX_FLOOR) * BOX_S, wrap.current.position.z)
      const puff = (k, n, speed, spread, size) => {
        k.anchor.getWorldPosition(_o)
        k.anchor.getWorldDirection(_d)
        par.worldToLocal(_o)
        _d.transformDirection(_inv.copy(par.matrixWorld).invert())
        dust.burst(_o, _d, n, speed, spread, 0.06, size)
      }
      if (hold.done && !st.dustDone) { st.dustDone = true; dust.burst(dust.centre, _d.set(0, 1, 0), 320, 0.55, 1, 0.08, 1.2) } // the pane gives: a cloud leaves the box
      if (!hold.done) st.dustDone = false
      // the keys come ONE AFTER ANOTHER as the ring fills (the side nearest the screen's edge first), each with its own second (keyPose)
      const keys = base.userData.keys
      st.flashMax = 0
      if (keys && keys.length) {
        const v = import.meta.env.DEV && window.__holdV != null ? window.__holdV : hold.v // dev: pin the key sequence (window.__holdV = 0..1)
        if (v < 0.005) { st.order = null; st.ev = [0, 0, 0, 0] }
        else if (!st.order) {
          _r.set(1, 0, 0).transformDirection(camera.matrixWorld)
          const arr = keys.map((k, i) => ({ i, d: _o.set(Math.sin((i * Math.PI) / 2), 0, Math.cos((i * Math.PI) / 2)).transformDirection(wrap.current.matrixWorld).dot(_r) }))
          arr.sort((a, b) => Math.abs(b.d) - Math.abs(a.d) || a.d - b.d)
          st.order = arr.map((a) => a.i)
        }
        keys.forEach((k, i) => {
          const rank = st.order ? st.order.indexOf(i) : i
          const first = false // every key, the model's own included, comes out of the dark
          let off = KEY_FAR, roll = 0, sw = 0, tremor = 0, op = 0 // no keys until you hold
          if (st.order) {
            // held time -> this key's flight: KEY_SECONDS in, then KEY_GAP before the next one sets off
            const tau = ((v * HOLD_SECONDS - rank * (KEY_SECONDS + KEY_GAP)) / KEY_SECONDS) * KEY_SEAT
            if (tau > 0) {
              const p = keyPose(Math.min(tau, KEY_SEAT + 0.01), first)
              off = p.off; roll = p.roll; sw = p.sw; tremor = p.tremor; op = p.op
              // events (re-armed when the hold rewinds past them)
              const ev = st.ev
              const edge = (bit, at) => { if (tau >= at && !(ev[i] & bit)) { ev[i] |= bit; return true } if (tau < at - 0.04) ev[i] &= ~bit; return false }
              if (edge(1, 0.46)) { st.flash[i] = Math.max(st.flash[i], 0.15); sfx.key(0, 0.8); sfx.key(1, 0.8); puff(k, 14, 0.12, 0.35, 0.8) } // a few sparks where the tip finds the hole
              if (edge(2, 0.66)) {
                st.flash[i] = 0.45
                puff(k, 70, 0.3, 0.55, 1)
                hold.kick = Math.max(hold.kick, 0.4)
                sfx.key(2, 1)
                // the key drives the box the way it travels (into the keyhole): the recoil is in the box's parent frame
                _o.set(Math.sin((i * Math.PI) / 2), 0, Math.cos((i * Math.PI) / 2)).transformDirection(wrap.current.matrixWorld).negate()
                _d.copy(_o).transformDirection(_inv.copy(wrap.current.parent.matrixWorld).invert())
                st.vx += _d.x * KEY_IMPULSE
                st.vz += _d.z * KEY_IMPULSE
              }
            }
          }
          // the swirl on the way in: the key comes round a decaying spiral, rolling as it comes
          const ph = (1 - sw) * 6.0 + i * 1.7
          k.node.position.x = k.x0 + sw * 0.011 * Math.cos(ph)
          k.node.position.y = k.y0 + sw * 0.011 * Math.sin(ph)
          k.node.position.z = k.z0 + off + (tremor ? tremor * Math.sin(t * 83 + i) : 0)
          k.spin.rotation.z = roll + (tremor ? tremor * 12 * Math.sin(t * 61 + i * 2) : 0)
          const vis = op > 0.004
          k.pv.visible = vis
          if (vis) for (const m of k.mats) { m.transparent = op < 0.995; m.opacity = (m.userData.o0 ?? 1) * op }
          // the keyhole warms for a moment (emissive + the light inside the box); the sparks do the rest
          const f = st.flash[i]
          st.flash[i] *= Math.exp(-dt / 0.2)
          if (f > st.flashMax) st.flashMax = f
        })
      }
      // the twist the keys give the box, a damped spring about the vertical
      st.yv += (-YAW_K * st.yo - YAW_C * st.yv) * dt
      st.yo += st.yv * dt
      wrap.current.rotation.y = st.yaw + st.yo
      // the box on its tether: a damped spring, shoved by each key
      st.vx += (-SPRING_K * st.px - SPRING_C * st.vx) * dt
      st.vz += (-SPRING_K * st.pz - SPRING_C * st.vz) * dt
      st.px += st.vx * dt
      st.pz += st.vz * dt
      wrap.current.position.x = st.px
      wrap.current.position.z = z0 + st.pz
      st.vy = (st.vy || 0) + (-SPRING_K * (st.py || 0) - SPRING_C * (st.vy || 0)) * dt
      st.py = (st.py || 0) + st.vy * dt
      wrap.current.position.y = y0 + 0.012 * Math.sin(t * 0.9) + st.py
    }
    if (lid.current) lid.current.rotation.x = -LID_MAX * open
    // the burn: the box (lid and keys too) burns out after the cards have settled; embers drift off it; gone when it is done
    const burn = hold.done ? clamp01((ts - BURN_AT) / BURN_SECS) : 0
    BURN.uBurn.value = burn
    BURN.uBurnT.value = t
    if (wrap.current) {
      wrap.current.updateWorldMatrix(true, true)
      BURN.uBoxInv.value.copy(wrap.current.matrixWorld).invert()
      wrap.current.visible = burn < 0.999
      if (burn > 0.04 && burn < 0.92 && Math.random() < 0.5) dust.burst(dust.centre, _d.set(0, 1, 0), 5 + Math.round(10 * Math.sin(Math.PI * burn)), 0.22, 0.9, 0.05, 0.9)
    }
    // the keyholes breathe
    base.traverse((o) => {
      const m = o.isMesh && o.material
      if (m && m.userData.e0 != null && /Glow|Keyhole/.test(m.name)) m.emissiveIntensity = m.userData.e0 * (0.88 + 0.12 * Math.sin(t * 1.7 + o.id)) * (1 + 1.2 * g + 0.9 * st.flashMax) * (1 - 0.4 * gHold) // eased after the hold: the seated keys were clipping to white in the red grade
    })
    // the light that comes out of the box
    if (light.current) light.current.intensity = (0.2 + 0.9 * g + 22 * sw * sw + 2.5 * st.flashMax) * (1 - burn) + 2.2 * Math.sin(Math.PI * burn) // the fire lights the cards for a moment
    if (beam.current) {
      beam.current.visible = g > 0.01 && burn < 0.6
      beamMat.uniforms.uK.value = 0.9 * g * (1 + 2.5 * sw) * (1 - 0.45 * gHold) // the column out of the box stays a soft haze, not a pillar
    }
    if (glow.current) {
      glow.current.visible = g > 0.01 && burn < 0.999
      const k = g * (1 + 3 * sw)
      glow.current.material.opacity = Math.min(1, 0.85 * k) * (1 - 0.5 * gHold) * (1 - burn)
      glow.current.scale.setScalar(((0.5 + 0.9 * g + 3 * sw) / BOX_S) * (1 - 0.35 * gHold))
    }
    updateCards(camera, size, t, ts)
  })

  // the three cards: built once (the face is photographed from the box), hidden until the lid is open
  function buildDeck() {
    const f = captureSide(gl, base.userData.face)
    const geo = new RoundedBoxGeometry(CARD_H * f.aspect, CARD_H, CARD_T, 3, CARD_T * 0.45)
    // the face is a metal plate, not a print: it takes its sheen from the hall's environment (scene.environmentIntensity is
    // tiny inside, so envMapIntensity is large), with only a breath of self-light so the gilt reads in the red dark
    const face = new THREE.MeshStandardMaterial({ map: f.tex, emissive: '#ffffff', emissiveMap: f.tex, emissiveIntensity: 0.09, roughness: 0.36, metalness: 0.6, envMapIntensity: 60 })
    const edge = new THREE.MeshStandardMaterial({ color: '#c49a4a', metalness: 0.9, roughness: 0.28, emissive: '#3a2408', emissiveIntensity: 0.5, envMapIntensity: 60 })
    const mats = [edge, edge, edge, edge, face, face]
    const cards = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(geo, mats)
      m.visible = false
      m.castShadow = false
      cardsRoot.current.add(m)
      return m
    })
    deck.current = { cards, geo, mats: [face, edge], rt: f.rt, aspect: f.aspect, snap: null }
  }
  function updateCards(camera, size, t, ts) {
    if (!cardsRoot.current || !wrap.current) return
    const st = sim.current // the box's own state (the cards shove it)
    if (!deck.current) {
      if (!hold.armed) return // photograph the box face once you are in front of it (it costs one small render)
      buildDeck()
    }
    const d = deck.current
    if (!hold.done || ts < CARD_AT) {
      d.cards.forEach((m) => (m.visible = false))
      if (!hold.done) { d.snap = null; d.phys = null; d.lastTs = undefined }
      return
    }
    // where the fan sits: in front of the camera as it was when the first card left (the quake has calmed by then)
    // the mouth of the box, in world space
    const mouth = _mouth.set(0, BOX_TOP, 0)
    wrap.current.localToWorld(mouth)
    if (!d.snap) d.snap = { p: camera.position.clone(), q: camera.quaternion.clone(), asp: size.width / size.height, dist: camera.position.distanceTo(mouth) }
    const sp = d.snap
    const CARD_D = CARD_NEAR * sp.dist
    const tanH = Math.tan((camera.fov * Math.PI) / 360)
    const sizeK = (2 * CARD_D * tanH * CARD_VIEW) / CARD_H // card scale in the fan
    _right.set(1, 0, 0).applyQuaternion(sp.q)
    _up.set(0, 1, 0).applyQuaternion(sp.q)
    _fwd.set(0, 0, -1).applyQuaternion(sp.q)
    const viewW = 2 * CARD_D * tanH * sp.asp
    const cw = CARD_H * d.aspect * sizeK
    const fit = Math.min(1, (viewW * 0.86) / (3 * cw + 2 * 0.06)) // narrow screens: the fan shrinks to fit
    const spacing = (cw + 0.06) * fit
    const par = cardsRoot.current.parent
    par.updateWorldMatrix(true, false)
    par.getWorldQuaternion(_pq).invert()
    // integrate from the post-hold clock
    let du = Math.min(0.25, Math.max(0, ts - (d.lastTs ?? ts))) * TIME_SLOW
    d.lastTs = ts
    if (!d.phys) d.phys = d.cards.map(() => ({ on: false, x: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), age: 0 }))
    d.cards.forEach((m, i) => {
      const P = d.phys[i]
      const u = ts - (CARD_AT + i * CARD_STAGGER)
      if (u <= 0) { m.visible = false; P.on = false; P.ret = null; return }
      if (hold.rewinding && P.on) {
        // scrolled back: the cards fly home, last out first in: up over the mouth in an arc and down into the box, shrinking
        const r = clamp01((CARD_RET - u) / CARD_RET)
        if (r > 0) {
          if (!P.ret) P.ret = { x: P.x.clone(), q: P.q.clone(), s: P.s || 1 }
          const e = r * r * (3 - 2 * r)
          _mouth2.copy(mouth).addScaledVector(_wup, 0.45) // the top of the arc
          _cs.copy(mouth).addScaledVector(_wup, -0.06) //    just inside
          const a = 1 - e
          P.x.copy(P.ret.x).multiplyScalar(a * a).addScaledVector(_mouth2, 2 * a * e).addScaledVector(_cs, e * e)
          P.v.set(0, 0, 0)
          P.w.set(0, 0, 0)
          _cq2.copy(sp.q).multiply(_pq2.setFromEuler(_ce.set(-Math.PI / 2 + 0.25, 0, 0))) // lying flat again, as it went in
          P.q.copy(P.ret.q).slerp(_cq2, e)
          const s0 = 0.22 * Math.min(1, 0.7 / (CARD_H * d.aspect))
          m.visible = true
          m.position.copy(P.x)
          par.worldToLocal(m.position)
          m.quaternion.copy(_pq).multiply(P.q)
          m.scale.setScalar(P.ret.s + (s0 - P.ret.s) * Math.pow(e, 0.7))
          if (r > 0.96 && !P.home) { P.home = true; st.vy = (st.vy || 0) - 0.12; hold.kick = Math.max(hold.kick, 0.06) } // the box catches it
          return
        }
      }
      if (!hold.rewinding) { P.ret = null; P.home = false }
      const k = i - 1 // -1, 0, 1: left, middle, right
      // its place in the fan: side by side in front of the camera, the outer two dipped and turned in like a hand of cards
      _cp.copy(sp.p).addScaledVector(_fwd, CARD_D + 0.03 * Math.abs(k)).addScaledVector(_right, k * spacing).addScaledVector(_up, -0.03 * Math.abs(k) + 0.012 * Math.sin(t * 0.9 + i * 1.3))
      _cq.copy(sp.q)
      _ce.set(0, k * -0.12, -k * 0.07)
      _cq2.setFromEuler(_ce)
      _cq.multiply(_cq2) // target orientation (world)
      if (!P.on) {
        // launch: from just inside the mouth, up and a little toward its side of the fan and toward you, with a spin
        P.on = true
        P.age = 0
        P.x.copy(mouth).addScaledVector(_up.set(0, 1, 0), -0.04)
        P.v.set(0, 3.0 + 0.25 * Math.random(), 0).addScaledVector(_right, k * 0.45).addScaledVector(_fwd, -0.25)
        P.q.copy(_cq).multiply(_cq2.setFromEuler(_ce.set(-Math.PI / 2 + 0.25, (Math.random() - 0.5) * 0.6, 0))) // leaves lying almost flat, like a card pulled from a deck
        P.w.set(0, (k === 0 ? 1 : -k) * (5 + 2 * Math.random()), 0).addScaledVector(_right, 2.5 + Math.random())
        st.vy -= 0.22 // the box kicks down as the card leaves it
        hold.kick = Math.max(hold.kick, 0.08)
        _up.set(0, 1, 0).applyQuaternion(sp.q)
      }
      let rest = du
      while (rest > 1e-6) {
        const h = Math.min(rest, 1 / 240)
        rest -= h
        P.age += h
        const pull = smooth((P.age - 0.12) / 0.7) // the spring that carries it to the fan grows in from near the apex (rises ~0.4 m, dips a little, glides in)
        // forces (per kg): gravity fading as the pull takes over, air drag (more while the card is fast), the fan spring + damping
        _cs.copy(_cp).sub(P.x).multiplyScalar(26 * pull)
        _cs.addScaledVector(P.v, -(0.9 + 7.5 * pull))
        _cs.y -= G * (1 - pull)
        P.v.addScaledVector(_cs, h)
        P.x.addScaledVector(P.v, h)
        // orientation: a torsion spring toward the target, angular damping, and a flutter torque from the air while it flies
        _cq2.copy(_cq).multiply(_pq2.copy(P.q).invert())
        if (_cq2.w < 0) { _cq2.x = -_cq2.x; _cq2.y = -_cq2.y; _cq2.z = -_cq2.z; _cq2.w = -_cq2.w }
        const sa = Math.sqrt(1 - Math.min(1, _cq2.w * _cq2.w))
        const ang = 2 * Math.acos(Math.min(1, _cq2.w))
        _ax2.set(_cq2.x, _cq2.y, _cq2.z)
        if (sa > 1e-5) _ax2.multiplyScalar(ang / sa)
        else _ax2.set(0, 0, 0)
        const speed = P.v.length()
        P.w.addScaledVector(_ax2, 30 * pull * h)
        P.w.multiplyScalar(Math.exp(-(0.8 + 6.5 * pull) * h))
        const fl = 1.6 * speed * (1 - pull)
        P.w.x += Math.sin(P.age * 23 + i * 5) * fl * h
        P.w.z += Math.cos(P.age * 17 + i * 3) * fl * h
        const wl = P.w.length()
        if (wl > 1e-6) { _cq2.setFromAxisAngle(_ax2.copy(P.w).multiplyScalar(1 / wl), wl * h); P.q.premultiply(_cq2).normalize() }
      }
      m.visible = true
      m.position.copy(P.x)
      par.worldToLocal(m.position)
      m.quaternion.copy(_pq).multiply(P.q)
      // it grows as it leaves the box (small enough to come out of the ~36 cm mouth)
      const s0 = 0.22 * Math.min(1, 0.7 / (CARD_H * d.aspect))
      P.s = s0 + (sizeK * fit - s0) * smooth(u / 1.5)
      m.scale.setScalar(P.s)
    })
  }

  const hingeY = BOX_TOP
  return (
    <>
    <MagicDust />
    <group ref={cardsRoot} />
    <group ref={wrap} position={[0, y0, z0]} scale={BOX_S}>
      <primitive object={base} />
      {/* the lid pivots here: back edge, top of the casket */}
      <group ref={lid} position={[0, hingeY, BOX_HINGE_Z]} />
      {/* warm light inside the box: it lights the inner walls the camera dives past, and spills up on the lid underside */}
      <pointLight ref={light} position={[0, BOX_FLOOR + 0.03, 0]} color="#ffc27a" intensity={0.25} distance={0} decay={2} />
      <mesh ref={beam} position={[0, BOX_TOP + 0.13, 0]} visible={false} material={beamMat} frustumCulled={false}>
        <cylinderGeometry args={[0.03, 0.018, 0.26, 40, 1, true]} />
      </mesh>
      <sprite ref={glow} position={[0, BOX_TOP + 0.002, 0]} visible={false}>
        <spriteMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
      </sprite>
    </group>
    </>
  )
}
