import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { Environment, useProgress } from '@react-three/drei'
import { EffectComposer, EffectGroup, N8AO, Bloom, ToneMapping, SMAA } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import * as THREE from 'three'
import { HDRI } from './assets'
import Road from './Road'
import Ground from './Ground'
import Building from './BuildingCinematic'
import Street from './Street'
import { chapter } from './islandPath'
import CameraRig, { BEAT, SCROLL_HEIGHT, START, USE_SUBWAY, USE_ISLAND, STOP_AT_BOX } from './CameraRig'
import Interior, { INTERIOR_HDRI } from './InteriorCinematicV2'
import { timeline } from './timeline'
import { useHeroScroll, hero } from './heroScroll.js'
import { useQuality, stepDown } from './quality.js'
import { sfx } from './sound.js'
import SoundToggle from './SoundToggle.jsx'
import CaseCue from './CaseCue.jsx'
import HoldRing from './HoldRing.jsx'
import { SUN_E, SKY_ENV, VolumeEffect, ExposureEffect, GradeEffect, EdgeBlurEffect, clipSun, volume } from './cinema'
import { hold } from './holdLife'

const DEG = Math.PI / 180

// Set only by scripts/prerender.mjs ({ dpr }): the offline render can afford what the live page cannot
// (supersampling, full-resolution AO / bloom / depth of field, a 4096 shadow map). Never set in the browser.
const HQ = typeof window !== 'undefined' ? window.__parkHQ : undefined
const HQ_CFG = HQ && { name: 'hq', dpr: HQ.dpr, shadow: 4096, ao: 'high', aoHalf: false, volume: true, bloomRes: 1, bloomLevels: 8, smaa: true }
// The live settings for the current quality tier (quality.js); the offline pre-render keeps its own.
const useCfg = () => {
  const q = useQuality()
  return HQ_CFG || q
}

// The story opens across the avenue from the Blade bank, so the park behind the viewer (bench, stall, lamps,
// trees, hedges, grass) is never on screen. Leaving it out keeps the first load light on low-end machines:
// its models and textures are never requested. Set to true to bring the park back.
const PARK_SCENERY = false
const ParkScenery = PARK_SCENERY ? lazy(() => import('./ParkScenery')) : null

// Sun: low (32°) from behind-left. The altanka HDRI's sun sits at u≈0.654, v≈0.322 (elevation 32°,
// atan2(z,x) = 0.968 rad via three's equirectUv). Rotating the environment by -1.388 rad about Y moves
// it to atan2(z,x) = 135° (behind-left), so the HDRI sun and the shadow-casting light agree.
const SUN_EL = 32 * DEG
const SUN_AZ = 135 * DEG
const SUN_DIR = new THREE.Vector3(Math.cos(SUN_AZ) * Math.cos(SUN_EL), Math.sin(SUN_EL), Math.sin(SUN_AZ) * Math.cos(SUN_EL))
const ENV_ROT = [0, 0.968 - SUN_AZ, 0]
const FOG = '#d9dbd2' // HDRI horizon haze (light)

// Shadow frustum fitted (in light space) around what is still drawn: the crossing along the path and the
// facades on the avenue (the far-left park canopy points are gone with the park).
const SHADOW_POINTS = [[12, 0, 10], [25, 0, -12], [25, 12, 10], [39, 0, 22], [39, 0, -24], [46, 22, -19], [46, 22, 15], [39, 22, -26], [39, 22, 24]]
function useShadowFrustum(dist) {
  return useMemo(() => {
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize()
    const up = new THREE.Vector3().crossVectors(SUN_DIR, right)
    const xs = [], ys = [], ds = []
    for (const q of SHADOW_POINTS) {
      const v = new THREE.Vector3(...q)
      xs.push(v.dot(right)); ys.push(v.dot(up)); ds.push(dist - v.dot(SUN_DIR))
    }
    const m = 2
    return { left: Math.min(...xs) - m, right: Math.max(...xs) + m, bottom: Math.min(...ys) - m, top: Math.max(...ys) + m, near: Math.max(0.5, Math.min(...ds) - 10), far: Math.max(...ds) + 10 }
  }, [dist])
}

function Sun({ size }) {
  const target = useMemo(() => new THREE.Object3D(), [])
  const light = useRef(null)
  // a new shadow-map size only takes effect once the old map is thrown away
  useEffect(() => {
    const sh = light.current && light.current.shadow
    if (sh && sh.map) {
      sh.map.dispose()
      sh.map = null
    }
  }, [size])
  const DIST = 90
  const f = useShadowFrustum(DIST)
  const pos = useMemo(() => SUN_DIR.clone().multiplyScalar(DIST), [])
  return (
    <>
      <primitive object={target} />
      <directionalLight
        ref={light}
        position={pos}
        target={target}
        color="#ffe2bf"
        intensity={SUN_E}
        castShadow
        shadow-mapSize={[size, size]}
        shadow-camera-left={f.left}
        shadow-camera-right={f.right}
        shadow-camera-top={f.top}
        shadow-camera-bottom={f.bottom}
        shadow-camera-near={f.near}
        shadow-camera-far={f.far}
        shadow-bias={-0.0003}
        shadow-normalBias={0.035}
        shadow-radius={2.5}
      />
    </>
  )
}

// The park's HDRI with its sun disk clipped out: the sky fills the shadows, the directional light is the sun.
function SkyEnvironment() {
  const tex = useLoader(HDRLoader, HDRI)
  useMemo(() => {
    if (!tex.userData.sunClipped) {
      clipSun(tex, 12)
      tex.userData.sunClipped = true
    }
    tex.mapping = THREE.EquirectangularReflectionMapping
  }, [tex])
  return <Environment map={tex} background environmentIntensity={SKY_ENV} backgroundIntensity={1.0} environmentRotation={ENV_ROT} backgroundRotation={ENV_ROT} />
}

// Only one world is ever drawn: the park until peak white, then the banking hall. The swap also trades
// the scene's background / environment / fog, and restores them when scrolling back out.
function WorldSwap({ outdoor, indoor, station, vortex }) {
  const scene = useThree((s) => s.scene)
  const env = useLoader(HDRLoader, INTERIOR_HDRI)
  const saved = useRef(null)
  const inside = useMemo(() => {
    env.mapping = THREE.EquirectangularReflectionMapping
    return { bg: new THREE.Color('#010101'), vbg: new THREE.Color('#06150f'), sky: new THREE.Color('#9db9d8'), fog: new THREE.FogExp2('#030303', 0.01) }
  }, [env])
  useFrame(() => {
    const isIn = timeline.interior
    const onPlatform = isIn && timeline.station
    const inVortex = isIn && timeline.vortex
    volume.mode = inVortex ? 0 : isIn ? (onPlatform ? 3 : 2) : timeline.glow > 0 ? 1 : 0
    if (outdoor.current) outdoor.current.visible = !isIn
    if (indoor.current) indoor.current.visible = isIn && !onPlatform && !inVortex
    if (station.current) station.current.visible = onPlatform
    if (vortex.current) vortex.current.visible = inVortex
    const island = USE_ISLAND && inVortex
    if (isIn) scene.environmentIntensity = island ? SKY_ENV * 0.8 : onPlatform ? 0.012 : 0.008 // the platform keeps the hall's whisper of environment
    if (isIn && saved.current) {
      scene.background = inVortex ? (island ? inside.sky : inside.vbg) : inside.bg
      scene.environment = island ? saved.current.env : env
      scene.environmentRotation.set(0, island ? ENV_ROT[1] : 0, 0)
      scene.fog = island ? null : inside.fog
    }
    if (isIn && !saved.current) {
      saved.current = { bg: scene.background, env: scene.environment, fog: scene.fog, ei: scene.environmentIntensity, er: scene.environmentRotation.clone() }
      scene.background = inside.bg
      scene.environment = env
      // a whisper of the hall's own surroundings so gilt and brass have something to reflect
      scene.environmentIntensity = 0.008
      scene.environmentRotation.set(0, 0, 0)
      scene.fog = inside.fog
    } else if (!isIn && saved.current) {
      const o = saved.current
      scene.background = o.bg
      scene.environment = o.env
      scene.environmentIntensity = o.ei
      scene.environmentRotation.copy(o.er)
      scene.fog = o.fog
      saved.current = null
    }
  })
  return null
}

// The banking hall is built in the background right after the park has loaded, while the visitor is still standing at
// the kerb, instead of when they reach the bank steps: building it (textures drawn on canvases, materials, geometry)
// takes a few hundred ms of main-thread time, and doing that on the first step froze the climb. It stays hidden (an
// invisible group costs no draw calls, lights or shadow passes) until the swap at the white-out, where its shaders compile.
const HALL_MOUNT_AT = BEAT.DOOR_OPEN_START - 0.06 // the latest it may wait (if the idle mount below never fired)
function HallGate() {
  const [on, setOn] = useState(false)
  const st = useRef({ readyAt: 0, idle: 0, asked: false })
  const mount = () => {
    setOn(true)
    if (USE_SUBWAY) loadStation() // fetch the subway chunk early (network only; it is built later, in the white-out)
    else if (!STOP_AT_BOX) loadVortex() // the whirlpool chunk (small, no network assets) is fetched with the hall
  }
  useEffect(() => () => st.current.idle && window.cancelIdleCallback?.(st.current.idle), [])
  useFrame(() => {
    if (on) return
    if (timeline.p >= HALL_MOUNT_AT) return mount()
    const s = st.current
    if (s.asked) return
    // read the loader's state without subscribing (a subscription re-rendered this gate while the hall was rendering)
    const { active, progress } = useProgress.getState()
    if (active || progress < 100) return void (s.readyAt = 0)
    if (!s.readyAt) s.readyAt = performance.now()
    // a moment after the loader clears, in an idle slot, so the opening frame has settled first
    if (performance.now() - s.readyAt < 1200) return
    s.asked = true
    s.idle = window.requestIdleCallback ? window.requestIdleCallback(mount, { timeout: 1500 }) : (setTimeout(mount, 0), 0)
  })
  return on ? (
    <Suspense fallback={null}>
      <Interior />
    </Suspense>
  ) : null
}

// The subway platform is a third world, its own small chunk. Building it (textures, materials, geometry) takes a moment
// of main-thread time, so it is done during the FIRST white-out, where the stall is hidden, never at the book (where it
// stalled the lights and the spell sound). It is drawn only after the second white-out.
const loadStation = () => import('./Station')
const Station = lazy(loadStation)
const STATION_MOUNT_AT = BEAT.SWAP
function StationGate() {
  const [on, setOn] = useState(false)
  useFrame(() => {
    if (USE_SUBWAY && !on && timeline.p >= STATION_MOUNT_AT) setOn(true)
  })
  return on ? (
    <Suspense fallback={null}>
      <Station />
    </Suspense>
  ) : null
}

// The whirlpool is the story's last world. Its textures and shaders are built when the box starts to open, then it is
// drawn only after the white-out that follows the dive.
const loadVortex = () => (USE_ISLAND ? import('./Island') : import('./Vortex'))
const VortexWorld = lazy(loadVortex)
function VortexGate() {
  const cfg = useCfg()
  const [on, setOn] = useState(false)
  useFrame(() => {
    if (!STOP_AT_BOX && !USE_SUBWAY && !on && timeline.p >= BEAT.HALL_END + 0.55 * (BEAT.BOOK_OPEN_START - BEAT.HALL_END)) setOn(true)
  })
  return on ? (
    <Suspense fallback={null}>
      <VortexWorld cfg={cfg} />
    </Suspense>
  ) : null
}

function Scene() {
  const cfg = useCfg()
  const three = useThree()
  if (import.meta.env.DEV) window.__park = three // dev: inspect the renderer / scene from the console
  const outdoor = useRef()
  const indoor = useRef()
  const station = useRef()
  const vortex = useRef()
  return (
    <>
      <SkyEnvironment />
      <fogExp2 attach="fog" args={[FOG, 0.0035]} />
      <WorldSwap outdoor={outdoor} indoor={indoor} station={station} vortex={vortex} />
      <group ref={indoor} visible={false}>
        <HallGate />
      </group>
      <group ref={station} visible={false}>
        <StationGate />
      </group>
      <group ref={vortex} visible={false}>
        <VortexGate />
      </group>
      <group ref={outdoor}>
      <Sun size={cfg.shadow} />
      <Ground />
      <Road />
      <Building />
      <Street />
      {ParkScenery && <ParkScenery />}
      </group>
    </>
  )
}

// Eye adaptation, bloom and the film finish follow the story. Bloom is thresholded in display terms
// (threshold / exposure), so glare tracks what the eye sees: sunlit highlights outdoors, the gilt,
// window patches and the book in the hall, and a swelling white-out at the threshold.
function GradeDriver({ fx }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const motion = useRef({ prev: null, speed: 0, amt: 0, glow: 0 })
  useFrame((_, dt) => {
    const { bloom, exposure, grade } = fx
    // peripheral motion blur follows how fast the camera is really moving (a jump, like the world swap, is ignored)
    const m = motion.current
    const pos = camera.position
    const world = timeline.interior ? (timeline.vortex ? 3 : timeline.station ? 2 : 1) : 0
    if (m.interior !== world) { m.prev = null; m.interior = world } // the world swap moves the camera: not motion
    if (m.prev && dt > 0) {
      const v = Math.min(8, Math.hypot(pos.x - m.prev.x, pos.y - m.prev.y, pos.z - m.prev.z) / dt)
      m.speed += (v - m.speed) * (1 - Math.exp(-dt / 0.12))
    }
    m.prev = (m.prev || new THREE.Vector3()).copy(pos)
    window.__parkMotion = m
    const want = sstep(0.35, 3.5, m.speed) * 0.7 * (1 - Math.min(1, timeline.veil * 1.5))
    m.amt += (want - m.amt) * (1 - Math.exp(-dt / (want > m.amt ? 0.15 : 0.45))) // quick in, slow out
    fx.edge.uniforms.get('uAmount').value = HQ ? 0 : m.amt
    const e = timeline.exposure
    const inside = timeline.interior
    const isl = USE_ISLAND && timeline.vortex ? 1 : 0
    m.glow += (isl - m.glow) * (1 - Math.exp(-dt / 0.6)) // the heavenly glow fades in with the island
    const swell = inside ? 0 : sstep(0.2, 1, timeline.flash)
    exposure.uniforms.get('uExposure').value = e
    if (bloom.current) {
      const b = bloom.current
      b.intensity = (inside ? 0.55 : 0.38) + 0.2 * m.glow + 2.2 * swell
      b.luminanceMaterial.threshold = ((inside ? 0.95 : 0.95) * (1 - 0.7 * swell) * (1 - 0.08 * m.glow)) / e
    }
    const g = grade.uniforms
    g.get('uVeil').value = timeline.veil
    g.get('uGlow').value = m.glow * (1 - 0.65 * (isl ? chapter(timeline.vortexU).lean : 0)) * (1 - Math.min(1, timeline.veil * 1.5)) // eases off while you read, so the case studies stay crisp
    g.get('uVignette').value = inside ? Math.min(0.92, 0.55 - 0.12 * m.glow + 0.35 * timeline.red) : 0.22 // the island keeps most of the hall's vignette
    g.get('uIsland').value = m.glow
    g.get('uRed').value = timeline.red * (0.93 + 0.07 * Math.sin(performance.now() * 0.0028)) // a slow pulse under the red
    const ik = (import.meta.env.DEV && window.__islK) || null // dev: window.__islK = [desat, warmth, contrast] tunes the island grade live
    g.get('uIsK').value.set(ik ? ik[0] : 0.5, ik ? ik[1] : 0.85, ik ? ik[2] : 0.22)
    g.get('uGrain').value = window.__parkNoGrain ? 0 : inside ? 0.016 : 0.03 // the dark hall showed the grain as noise: a fine, faint film grain there // the pre-render adds grain in CSS instead (it compresses far better)
    g.get('uToe').value = inside ? 0.45 : 0.22
    g.get('uHero').value = HQ ? 0 : hero.v // the opening dark / monochrome look, eased out by scroll (the pre-rendered film is graded by its player instead)
  })
  return null
}
const sstep = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function Effects() {
  const cfg = useCfg()
  const bloom = useRef(null)
  const camera = useThree((s) => s.camera)
  const fx = useMemo(() => ({ bloom, volume: new VolumeEffect(), exposure: new ExposureEffect(), grade: new GradeEffect(), edge: new EdgeBlurEffect() }), [])
  fx.volume.cam = camera
  // the chain depends on the quality tier: heavy passes are left out entirely on weaker devices
  // (no depth of field: its only use, the rack focus on the Blade glyph, was removed)
  const passes = []
  if (cfg.ao) passes.push(<N8AO key="ao" aoRadius={1.2} distanceFalloff={0.6} intensity={1.8} quality={cfg.ao} halfRes={cfg.aoHalf} color="#17202a" />)
  if (cfg.volume) {
    // haze scattering gets its own pass so the bloom below sees the beams
    passes.push(
      <EffectGroup key="volume">
        <primitive object={fx.volume} />
      </EffectGroup>,
    )
  }
  passes.push(<Bloom key={'bloom' + cfg.bloomLevels} ref={bloom} luminanceThreshold={1} luminanceSmoothing={0.35} intensity={0.38} mipmapBlur levels={cfg.bloomLevels} radius={0.82} resolutionScale={cfg.bloomRes} />)
  if (cfg.edgeBlur && !HQ) passes.push(<primitive key="edge" object={fx.edge} />)
  passes.push(<primitive key="exposure" object={fx.exposure} />)
  passes.push(<ToneMapping key="tone" mode={ToneMappingMode.AGX} />)
  passes.push(<primitive key="grade" object={fx.grade} />)
  // cheap edge antialiasing (MSAA on the HDR buffers was too heavy)
  if (cfg.smaa) passes.push(<SMAA key="smaa" />)
  return (
    <>
      <EffectComposer ref={(c) => { if (import.meta.env.DEV) window.__composer = c }} multisampling={0} resolutionScale={1}>
        {passes}
      </EffectComposer>
      <GradeDriver fx={fx} />
    </>
  )
}

// Watches the real frame time and steps the quality tier down when the page stays slow (never back up).
// Spikes (shader compiles, the hall loading in) are ignored by taking the median of a window of frames.
// ?perf shows a small fps / tier readout.
const SLOW_MS = 28 //    median frame time above this (< ~36 fps) counts as slow
const WINDOW = 90 //     frames per check
const SLOW_CHECKS = 2 // consecutive slow windows before a step down
function QualityMonitor() {
  const q = useQuality()
  const st = useRef({ dts: [], slow: 0, start: performance.now(), hold: 0, el: null })
  useEffect(() => {
    if (!new URLSearchParams(location.search).has('perf')) return
    const el = document.createElement('div')
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;padding:4px 8px;font:12px/1.3 ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.6);border-radius:4px;pointer-events:none'
    document.body.appendChild(el)
    st.current.el = el
    return () => { el.remove(); st.current.el = null }
  }, [])
  useEffect(() => {
    // a fresh tier gets a short grace period before it is judged
    st.current.dts.length = 0
    st.current.slow = 0
    st.current.hold = performance.now() + 2500
  }, [q.name])
  useFrame((_, delta) => {
    const s = st.current
    const ms = delta * 1000
    if (s.el && s.dts.length % 20 === 0) s.el.textContent = `${q.name} · ${ms > 0 ? Math.round(1000 / ms) : 0} fps · ${Math.round(ms)} ms`
    if (HQ || location.search.includes('nodrop')) return // ?nodrop: stay on the chosen tier (for inspecting on a slow GPU)
    const now = performance.now()
    if (now - s.start < 3500 || now < s.hold || now < (timeline.sharpUntil || 0) || document.hidden || ms > 400) return // loading, grace period, tab switches
    s.dts.push(ms)
    if (s.dts.length < WINDOW) return
    const sorted = s.dts.slice().sort((a, b) => a - b)
    const median = sorted[sorted.length >> 1]
    s.dts.length = 0
    s.slow = median > SLOW_MS ? s.slow + 1 : 0
    if (s.slow >= SLOW_CHECKS) {
      s.slow = 0
      stepDown()
    }
  })
  return null
}

// Crisp reading: the 3D boards are drawn at the render scale (dpr 1 to 1.2), which is below a Retina screen, so small
// type goes soft. Once the camera has rested for a moment on the case-study wall, the canvas is rendered at the screen's
// own pixel ratio (high: up to 2, medium: 1.5); it drops back to the tier's scale the moment you scroll again.
function ReadSharpness() {
  const q = useQuality()
  const setDpr = useThree((s) => s.setDpr)
  const st = useRef({ p: 0, still: 0, boosted: false })
  useFrame((_, delta) => {
    const s = st.current
    const p = timeline.p
    const moving = Math.abs(p - s.p) > 1e-5
    s.p = p
    s.still = moving ? 0 : s.still + delta
    const want = q.name !== 'low' && p >= BEAT.SPOT_END - 0.002 && s.still > 0.35
    if (want === s.boosted) return
    s.boosted = want
    timeline.sharpUntil = want ? Infinity : performance.now() + 2500 // the quality monitor ignores frames drawn at the boosted scale
    const native = Math.min(window.devicePixelRatio || 1, q.name === 'high' ? 2 : 1.5)
    setDpr(want ? Math.max(native, 1) : Array.isArray(q.dpr) ? Math.min(q.dpr[1], window.devicePixelRatio || 1) : q.dpr)
  })
  return null
}

// Sound follows the camera and the story (see sound.js / soundEngine.js): footsteps from the distance walked, birds
// and the facade echo from where you stand, the white-out glow from the flash, the spell near the book.
const _dir = new THREE.Vector3()
function SoundDriver() {
  useFrame(({ camera }, delta) => {
    camera.getWorldDirection(_dir)
    sfx.update({ p: timeline.p, flash: timeline.flash, interior: timeline.interior, x: camera.position.x, y: camera.position.y, z: camera.position.z, fx: _dir.x, fy: _dir.y, fz: _dir.z, dt: Math.min(delta, 0.1) })
  })
  return null
}

function Loader() {
  const { active, progress } = useProgress()
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!active && progress >= 100) {
      const id = setTimeout(() => setDone(true), 500)
      return () => clearTimeout(id)
    }
  }, [active, progress])
  return (
    <div className={'park-loader' + (done ? ' is-done' : '')} aria-hidden={done}>
    </div>
  )
}

function ScrollHint() {
  const [hidden, setHidden] = useState(false)
  useEffect(() => {
    const on = () => setHidden(window.scrollY > 24)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <div className={'park-hint' + (hidden ? ' is-hidden' : '')} aria-hidden="true">
      <span>Scroll</span>
      <i />
    </div>
  )
}

// Dev-only flicker probe: logs shader recompiles, slow frames, resizes and context loss as warnings
// (the capture tool prints warnings), so periodic hitches show up with a timestamp.
function Diagnostics() {
  const gl = useThree((s) => s.gl)
  const st = useRef({ programs: -1, t: performance.now(), w: 0, h: 0 })
  useFrame(() => {
    const s = st.current
    const now = performance.now()
    const n = gl.info.programs ? gl.info.programs.length : 0
    if (s.programs >= 0 && n !== s.programs) console.warn(`[park:diag] programs ${s.programs} -> ${n} at ${(now / 1000).toFixed(1)}s p=${timeline.p.toFixed(3)}`)
    s.programs = n
    if (now - s.t > 45 && s.programs > 0) console.warn(`[park:diag] slow frame ${(now - s.t).toFixed(0)}ms at ${(now / 1000).toFixed(1)}s p=${timeline.p.toFixed(3)}`)
    s.t = now
    const c = gl.domElement
    if (c.width !== s.w || c.height !== s.h) {
      if (s.w) console.warn(`[park:diag] canvas resized ${s.w}x${s.h} -> ${c.width}x${c.height}`)
      s.w = c.width
      s.h = c.height
    }
  })
  return null
}

export default function Park() {
  const dof = useRef(null) // (no depth-of-field pass any more: CameraRig skips it when this stays empty)
  const cfg = useCfg()
  useHeroScroll()
  // the wordmark plays in once the loader has lifted
  const { active, progress } = useProgress()
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!active && progress >= 100) {
      const id = setTimeout(() => setReady(true), 500)
      return () => clearTimeout(id)
    }
  }, [active, progress])
  return (
    <>
      {/* the page scrolls; the canvas stays fixed and the scroll drives the walk */}
      <div className="park-scroll" style={{ height: SCROLL_HEIGHT }} />
      <div className="park-stage">
        <Canvas
          shadows="percentage"
          dpr={cfg.dpr}
          camera={{ position: [START.x, START.y, START.z], fov: START.fov, near: 0.05, far: 1200 }}
          gl={{ antialias: false, powerPreference: 'high-performance', precision: 'highp', stencil: false, preserveDrawingBuffer: false }}
          onCreated={({ gl }) => {
            const c = gl.domElement
            // Safari restores WebGL itself. Reloading here caused the visible 5–10 second reset loop.
            c.addEventListener('webglcontextlost', (event) => {
              event.preventDefault()
              console.warn('[park] WebGL context lost; waiting for the browser to restore it.', {
                memory: { ...gl.info.memory },
                render: { ...gl.info.render },
              })
            })
            c.addEventListener('webglcontextrestored', () => {
              console.info('[park] WebGL context restored without reloading the page.')
            })
          }}
        >
          <color attach="background" args={[FOG]} />
          {import.meta.env.DEV && <Diagnostics />}
          <CameraRig dof={dof} />
          <QualityMonitor />
          {!HQ && <ReadSharpness />}
          <SoundDriver />
          <Suspense fallback={null}>
            <Scene />
            <Effects />
          </Suspense>
        </Canvas>
        <div className="story-vignette" aria-hidden="true" />
      </div>
      <CaseCue />
      {STOP_AT_BOX && !HQ && <HoldRing />}
      {!HQ && <SoundToggle />}
      <Loader />
    </>
  )
}
