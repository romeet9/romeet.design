import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { canvasTexture, speckle, usePBR, antiTile, BASE } from './assets'
import { rng } from './rand'
import { timeline } from './timeline'
import { STATION, CASE_X, BAY } from './layout'
import { boardFocus } from './CameraRig'
import { WALL } from './cases'
import { volume, SUN_E, GLASS_T, HALL_EXPOSURE } from './cinema'

const K = 2.5 / HALL_EXPOSURE // every light below was tuned at exposure 2.5; the platform now shares the hall's exposure
import { useQuality } from './quality'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { flutedShaft, capitalGeometry, baseGeometry } from './BuildingCinematic'
import { useHallMaterials } from './InteriorCinematicV2'

RectAreaLightUniformsLib.init()

// A New York subway platform, lit and textured like the banking hall: photoscanned PBR sets (granite slab floor, cast
// concrete, painted and rusted steel, old timber), glazed tile with a real normal map, tube lights that cast shadows
// from the columns and girders, a street grate in the ceiling with a shaft of sun through it (a spot with the
// grate's silhouette as a cookie, the same trick as the hall's windows) plus the haze pass (cinema.js, mode 3), and
// a bounce light off the sunlit patch on the floor. No train: the case-study wall across the tracks is the point.
// Local frame (see STATION in layout.js): x along the tracks, platform z > 0 (floor y = 0, edge at z = 0), the track
// below it (rails at y = -1.15) and the tiled case-study wall at z = -5.5.
const LEN = 90 // platform / tunnel length (x from -45 to 45)
const HALF = LEN / 2
const FAR_Z = -5.5
const CEIL = 4.4
const TRACK_Z = -1.8

// the street grate in the ceiling and the sun through it (S points toward the sun)
const S = new THREE.Vector3(0.22, 1, -0.3).normalize()
const GRATE = { x: -26.5, z: 1.9, hx: 1.5, hz: 1.05 } // the window you arrive under; the others repeat every WIN_DX along the platform
const WIN_X0 = GRATE.x
const WIN_DX = 13.5
const WIN_N = 1 // one street window only
const WINS = Array.from({ length: WIN_N }, (_, i) => WIN_X0 + i * WIN_DX)
const WIN_GROUPS = [WINS] // one sun spot (cookie + shadow map) for the window(s)
const SUN_DIST = 100
const SUN_I = SUN_E * GLASS_T
const patchOf = (wx) => ({ x: wx - (S.x / S.y) * CEIL, z: GRATE.z - (S.z / S.y) * CEIL }) // where a window's beam lands // where the beam lands
// shadow-casting tube fixtures near the camera, and the tubes that only glow
const FIX = [[-32, -2.5], [-24, -2.5]] // over the track
const FIX_Y = CEIL - 0.2

// ---------------- textures ----------------
// glazed tile in running bond with a real height-derived normal map and a roughness map (grout rough, glaze smooth)
// (one texture tile = 1.22 m: 8 x 16 tiles of 15 x 7.6 cm)
function tileMaps() {
  const N = 1024
  const tw = 128
  const th = 64
  const r = rng(7)
  const H = new Float32Array(N * N)
  const dirt = new Float32Array(N * N)
  const col = new Float32Array(N * N * 3)
  // a smooth wrapping noise for dirt streaks
  const lf = []
  for (let i = 0; i < 64; i++) lf.push(r())
  const smooth = (x, y) => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const g = (a, b) => lf[(((a % 8) + 8) % 8) * 8 + (((b % 8) + 8) % 8)]
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    return (g(xi, yi) * (1 - sx) + g(xi + 1, yi) * sx) * (1 - sy) + (g(xi, yi + 1) * (1 - sx) + g(xi + 1, yi + 1) * sx) * sy
  }
  for (let row = 0; row < N / th; row++) {
    const off = row % 2 ? tw / 2 : 0
    for (let c = -1; c <= N / tw; c++) {
      const x0 = c * tw + off
      const y0 = row * th
      const k = 0.9 + r() * 0.1
      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
          const px = (((x0 + x) % N) + N) % N
          const py = y0 + y
          if (py >= N) continue
          const e = Math.min(x, tw - 1 - x, (y - 0) * 1.0, th - 1 - y)
          const edge = Math.min(1, Math.max(0, (e - 1.5) / 4.5))
          const i = py * N + px
          H[i] = edge * edge * (3 - 2 * edge) + (r() - 0.5) * 0.008
          col[i * 3] = 205 * k
          col[i * 3 + 1] = 200 * k
          col[i * 3 + 2] = 182 * k
        }
      }
    }
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x
      if (H[i] <= 0.02) {
        col[i * 3] = 92
        col[i * 3 + 1] = 88
        col[i * 3 + 2] = 78
      }
      const streak = smooth(x / 64, y / 512 + 3) * 0.6 + smooth(x / 16, y / 40) * 0.4
      dirt[i] = streak
    }
  }
  const mk = (fn, srgb) => {
    const c = document.createElement('canvas')
    c.width = c.height = N
    const ctx = c.getContext('2d')
    const id = ctx.createImageData(N, N)
    fn(id.data)
    ctx.putImageData(id, 0, 0)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    return t
  }
  const map = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const yy = Math.floor(i / N) / N
      const g = (1 - 0.5 * Math.max(0, dirt[i] - 0.3)) * (0.78 + 0.22 * Math.sin(yy * Math.PI * 2 + 1)) * (1 - 0.25 * Math.max(0, 1 - Math.abs(yy - 0.9) * 6))
      const gl = H[i] > 0.02 ? 1 : 0.8
      d[i * 4] = col[i * 3] * g * gl
      d[i * 4 + 1] = col[i * 3 + 1] * g * gl
      d[i * 4 + 2] = col[i * 3 + 2] * g * gl * 0.97
      d[i * 4 + 3] = 255
    }
  }, true)
  const normalMap = mk((d) => {
    const k = 2.6
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x
        const dx = H[y * N + ((x + 1) % N)] - H[y * N + ((x + N - 1) % N)]
        const dy = H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]
        let nx = -dx * k
        let ny = dy * k
        let nz = 1
        const l = Math.hypot(nx, ny, nz)
        nx /= l
        ny /= l
        nz /= l
        d[i * 4] = (nx * 0.5 + 0.5) * 255
        d[i * 4 + 1] = (ny * 0.5 + 0.5) * 255
        d[i * 4 + 2] = (nz * 0.5 + 0.5) * 255
        d[i * 4 + 3] = 255
      }
    }
  }, false)
  const roughnessMap = mk((d) => {
    for (let i = 0; i < N * N; i++) {
      const v = H[i] > 0.02 ? 0.2 + 0.22 * dirt[i] : 0.95
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(1, v) * 255
      d[i * 4 + 3] = 255
    }
  }, false)
  return { map, normalMap, roughnessMap }
}

const withRepeat = (set, rx, ry) => {
  const out = {}
  for (const k of Object.keys(set)) {
    const t = set[k].clone()
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(rx, ry)
    t.needsUpdate = true
    out[k] = t
  }
  return out
}

function tactileTexture(repX) {
  return canvasTexture(
    128,
    64,
    (c, w, h) => {
      c.fillStyle = '#8f7127'
      c.fillRect(0, 0, w, h)
      for (let y = 8; y < h; y += 16) {
        for (let x = 8; x < w; x += 16) {
          c.fillStyle = '#6a501a'
          c.beginPath()
          c.arc(x + 1.5, y + 1.5, 5, 0, 7)
          c.fill()
          c.fillStyle = '#b0903a'
          c.beginPath()
          c.arc(x, y, 4.5, 0, 7)
          c.fill()
        }
      }
      speckle(c, w, h, 300, 0.2, false)
    },
    { repeat: [repX, 1] }
  )
}

// the Blade glyph (getblade.ai), gilt on dark green marble, as a small plate on each column
const GLYPH = 'M8.21387 3.15918H11.3721V8.21387H13.2676V3.15918H16.4268V0H24.6406V8.21387H21.4814V11.3721H16.4268V13.2676H21.4814V16.4268H24.6406V24.6406H16.4268V21.4814H13.2676V16.4268H11.3721V21.4814H8.21387V24.6406H0V16.4268H3.15918V13.2676H8.21387V11.3721H3.15918V8.21387H0V0H8.21387V3.15918Z'
function emblemTexture() {
  return canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = '#0b1612'
    c.fillRect(0, 0, w, h)
    c.strokeStyle = '#b08a3e'
    c.lineWidth = 6
    c.strokeRect(12, 12, w - 24, h - 24)
    c.strokeStyle = 'rgba(201,160,74,0.5)'
    c.lineWidth = 2
    c.strokeRect(24, 24, w - 48, h - 48)
    const s = 118 / 24.64
    c.save()
    c.translate((w - 24.64 * s) / 2, (h - 24.64 * s) / 2)
    c.scale(s, s)
    c.fillStyle = '#e2b65e'
    c.fill(new Path2D(GLYPH))
    c.restore()
  })
}


// ---------------- the case-study wall: the real case-study boards, backlit in steel frames ----------------
// The boards are A4 landscape (2526 x 1785 px, public/park/case/*.jpg at 2048 wide), one per column bay (BAY m apart,
// the first at CASE_X) so a column never stands in front of the one you are reading. WALL in cases.js lists them left
// to right. The camera (CameraRig.stationPose) frames one board at a time and glides bay to bay as you scroll; the board
// in front of you is the lit one, the others dim.
const BOARD_W = 4.0
const BOARD_H = BOARD_W * (1785 / 2526)
const boardX = (i) => CASE_X + i * BAY
const BOARD_FILES = WALL.map((b) => b.file)
const BOARD_FULL = WALL.map((b) => b.full)
function useBoardTextures(files) {
  const placeholder = useMemo(() => canvasTexture(8, 8, (c, w, h) => { c.fillStyle = '#14161b'; c.fillRect(0, 0, w, h) }), [])
  const [tex, setTex] = useState(() => files.map(() => null))
  const { gl } = useThree()
  useEffect(() => {
    let dead = false
    const made = []
    files.forEach((f, i) => {
      new THREE.TextureLoader().load(BASE + f, (t) => {
        t.colorSpace = THREE.SRGBColorSpace
        t.anisotropy = gl.capabilities.getMaxAnisotropy()
        t.generateMipmaps = true
        t.minFilter = THREE.LinearMipmapLinearFilter
        t.magFilter = THREE.LinearFilter
        made.push(t)
        if (dead) return t.dispose()
        setTex((cur) => cur.map((x, k) => (k === i ? t : x)))
      })
    })
    return () => {
      dead = true
      made.forEach((t) => t.dispose())
    }
  }, [files, gl])
  return tex.map((t) => t || placeholder)
}

// fine paper / print-grain relief for the boards: tiny tileable fibres, read as a bump map so the lights rake across it
function paperGrain() {
  const r = rng(11)
  const N = 256
  const c = document.createElement('canvas')
  c.width = c.height = N
  const g = c.getContext('2d')
  const im = g.createImageData(N, N)
  for (let i = 0; i < N * N; i++) {
    const v = 128 + (r() - 0.5) * 70
    im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v
    im.data[i * 4 + 3] = 255
  }
  g.putImageData(im, 0, 0)
  g.globalAlpha = 0.35
  for (let i = 0; i < 700; i++) {
    g.strokeStyle = r() > 0.5 ? '#fff' : '#000'
    g.lineWidth = 0.6
    const x = r() * N, y = r() * N, a = r() * Math.PI, l = 4 + r() * 10
    for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke() }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(BOARD_W / 0.25, BOARD_H / 0.25)
  t.anisotropy = 8
  return t
}

// ---------------- the sun through the ceiling grate: a cookie of the grate's silhouette ----------------
function useGrateSuns() {
  return useMemo(() => WIN_GROUPS.map((xs) => {
    const xm = (xs[0] + xs[xs.length - 1]) / 2
    const centre = new THREE.Vector3(xm, CEIL, GRATE.z)
    const pos = centre.clone().addScaledVector(S, SUN_DIST)
    const diag = Math.hypot((xs[xs.length - 1] - xs[0]) / 2 + GRATE.hx, GRATE.hz)
    const angle = Math.atan((diag * 1.15) / SUN_DIST)
    const cam = new THREE.PerspectiveCamera((2 * angle * 180) / Math.PI, 1, 80, 130)
    cam.position.copy(pos)
    cam.lookAt(centre)
    cam.updateMatrixWorld()
    const N = 512
    const px = (v) => {
      const q = v.clone().project(cam)
      return [(q.x * 0.5 + 0.5) * N, (1 - (q.y * 0.5 + 0.5)) * N]
    }
    const [cx, cy] = px(centre)
    const [ex, ey] = px(centre.clone().add(new THREE.Vector3(1, 0, 0)))
    const [zx, zy] = px(centre.clone().add(new THREE.Vector3(0, 0, 1)))
    const cookie = canvasTexture(N, N, (c) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, N, N)
      c.setTransform(ex - cx, ey - cy, zx - cx, zy - cy, cx, cy) // metres in the ceiling plane -> cookie pixels
      for (const wx of xs) {
        const o = wx - xm
        c.fillStyle = '#fff1d6'
        c.fillRect(o - GRATE.hx, -GRATE.hz, GRATE.hx * 2, GRATE.hz * 2)
        c.strokeStyle = '#000'
        c.lineWidth = 0.08
        for (let x = -GRATE.hx; x <= GRATE.hx + 0.001; x += 0.5) {
          c.beginPath()
          c.moveTo(o + x, -GRATE.hz)
          c.lineTo(o + x, GRATE.hz)
          c.stroke()
        }
        for (let z = -GRATE.hz; z <= GRATE.hz + 0.001; z += 0.525) {
          c.beginPath()
          c.moveTo(o - GRATE.hx, z)
          c.lineTo(o + GRATE.hx, z)
          c.stroke()
        }
        c.strokeRect(o - GRATE.hx, -GRATE.hz, GRATE.hx * 2, GRATE.hz * 2)
      }
    })
    const target = new THREE.Object3D()
    target.position.copy(centre)
    return { pos, angle, cookie, target, centre }
  }), [])
}

// hand the platform's light rig to the haze pass
function StationVolume({ dimRef }) {
  useFrame(() => {
    const v = volume.station
    const d = dimRef.current
    v.origin[0] = STATION.x
    v.origin[1] = STATION.z
    v.grate = [WIN_X0, GRATE.z, GRATE.hx, GRATE.hz]
    v.win = [WIN_DX, WIN_N]
    v.sun.copy(S)
    v.sunE = SUN_I * (0.35 + 0.65 * d) * 0.55
    v.haze = 0.045
    v.fix0.set(FIX[0][0], FIX_Y, FIX[0][1])
    v.fix1.set(FIX[1][0], FIX_Y, FIX[1][1])
    v.fixE = 0.3 * K * d
  })
  return null
}

// The one big light is the strip over the track, so a column is lit on its track side and falls away toward the platform,
// and lowest where the light has the longest way to come (three's area lights are two-sided and cast no shadows, so the
// pillar's back would otherwise glow as much as its front). Scales the lit terms of the surface only, by the world
// normal (+z faces the platform) and the height above the floor.
function darkenBack(material, strength = 0.9) {
  if (material.userData.back) return
  material.userData.back = true
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBackN; varying float vBackY;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 bwp = vec4(transformed, 1.0);
        vec3 bwn = objectNormal;
        #ifdef USE_INSTANCING
          bwp = instanceMatrix * bwp;
          bwn = mat3(instanceMatrix) * bwn;
        #endif
        bwp = modelMatrix * bwp;
        vBackN = normalize(mat3(modelMatrix) * bwn);
        vBackY = bwp.y;`
      )
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBackN; varying float vBackY;')
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        {
          float bside = smoothstep(-0.4, 0.55, normalize(vBackN).z);
          float blow = 1.0 - smoothstep(0.0, 3.2, vBackY);
          float bk = 1.0 - ${strength.toFixed(2)} * bside * (0.78 + 0.22 * blow);
          reflectedLight.directDiffuse *= bk;
          reflectedLight.directSpecular *= bk;
          reflectedLight.indirectDiffuse *= bk;
          reflectedLight.indirectSpecular *= bk;
        }`
      )
  }
  material.customProgramCacheKey = () => 'stationBack' + strength
  material.needsUpdate = true
}

// ---------------- street furniture: wire-mesh litter bins and cast-iron garden chairs beside the columns ----------------
function usePlatformProps() {
  return useMemo(() => {
    const E = new THREE.Euler()
    const Q = new THREE.Quaternion()
    const part = (geo, pos = [0, 0, 0], rot = [0, 0, 0]) => {
      const g = geo.index ? geo.toNonIndexed() : geo
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), Q.setFromEuler(E.set(...rot)), new THREE.Vector3(1, 1, 1)))
      return g
    }
    const arc = (r, a, y, tube = 0.011) => {
      const g = new THREE.TorusGeometry(r, tube, 8, 24, a)
      g.rotateZ(-Math.PI / 2 - a / 2)
      g.rotateX(Math.PI / 2)
      g.translate(0, y, 0)
      return g.toNonIndexed()
    }
    // chair: round slatted-look seat, splayed legs, curved back rail, ring stretcher
    const chairParts = [
      part(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 28), [0, 0.45, 0]),
      part(new THREE.TorusGeometry(0.21, 0.012, 8, 28), [0, 0.45, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.17, 0.007, 6, 24), [0, 0.2, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.BoxGeometry(0.4, 0.014, 0.02), [0, 0.425, 0.04]),
      part(new THREE.BoxGeometry(0.02, 0.014, 0.4), [0, 0.425, 0]),
      arc(0.21, Math.PI * 0.47, 0.86),
      arc(0.21, Math.PI * 0.47, 0.66, 0.008),
    ]
    for (const sx of [-1, 1]) {
      chairParts.push(part(new THREE.CylinderGeometry(0.011, 0.009, 0.45, 8), [sx * 0.165, 0.225, 0.15], [0.05, 0, -sx * 0.06]))
      chairParts.push(part(new THREE.CylinderGeometry(0.011, 0.009, 0.88, 8), [sx * 0.14, 0.44, -0.155]))
    }
    for (const k of [-0.16, 0, 0.16]) {
      const a = -Math.PI / 2 + k * Math.PI
      chairParts.push(part(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6), [0.21 * Math.cos(a), 0.76, 0.21 * Math.sin(a)]))
    }
    const chair = mergeGeometries(chairParts, false)
    // litter bin: slatted drum, rim, base ring and ribs; an open top with a dark liner
    const binParts = [
      part(new THREE.CylinderGeometry(0.26, 0.23, 0.8, 32, 1, true), [0, 0.46, 0]),
      part(new THREE.TorusGeometry(0.26, 0.016, 8, 32), [0, 0.86, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.235, 0.014, 8, 32), [0, 0.1, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.TorusGeometry(0.248, 0.008, 6, 32), [0, 0.5, 0], [Math.PI / 2, 0, 0]),
      part(new THREE.CylinderGeometry(0.235, 0.235, 0.03, 24), [0, 0.04, 0]),
    ]
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      binParts.push(part(new THREE.BoxGeometry(0.014, 0.78, 0.012), [0.248 * Math.cos(a), 0.46, 0.248 * Math.sin(a)], [0, -a, 0]))
    }
    const bin = mergeGeometries(binParts, false)
    const liner = new THREE.CircleGeometry(0.25, 24)
    liner.rotateX(-Math.PI / 2)
    liner.translate(0, 0.66, 0)
    const iron = new THREE.MeshStandardMaterial({ color: '#2b2a27', roughness: 0.5, metalness: 0.75 })
    const green = new THREE.MeshStandardMaterial({ color: '#21392f', roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide })
    const black = new THREE.MeshStandardMaterial({ color: '#080807', roughness: 1 })
    const M = new THREE.Matrix4()
    const inst = (geo, mat, items) => {
      const mesh = new THREE.InstancedMesh(geo, mat, items.length)
      items.forEach(([x, z, yaw], i) => mesh.setMatrixAt(i, M.compose(new THREE.Vector3(x, 0, z), Q.setFromEuler(E.set(0, yaw, 0)), new THREE.Vector3(1, 1, 1))))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      return mesh
    }
    // beside columns (x = multiples of 5, face at z = 1.17); chairs face the tracks (-z), a little off-square
    const bins = [[-24.4, 1.5, 0], [-14.4, 1.5, 0], [-4.4, 1.5, 0], [10.6, 1.5, 0], [25.6, 1.5, 0], [35.6, 1.5, 0], [-39.4, 1.5, 0]]
    const chairs = [
      [-20.58, 1.75, Math.PI + 0.12], [-19.42, 1.72, Math.PI - 0.2],
      [-10.55, 1.75, Math.PI - 0.1], [-9.5, 1.8, Math.PI + 0.35],
      [0.56, 1.72, Math.PI + 0.05], [14.45, 1.75, Math.PI - 0.15], [15.55, 1.72, Math.PI + 0.1],
      [30.5, 1.75, Math.PI + 0.2], [-35.55, 1.74, Math.PI - 0.08], [-34.45, 1.78, Math.PI + 0.18],
    ]
    return [inst(chair, iron, chairs), inst(bin, green, bins), inst(liner, black, bins)]
  }, [])
}

// ---------------- the station ----------------
export default function Station() {
  const cfg = useQuality()
  const rich = cfg.volume // shadows from the tubes only on the tiers that can afford them
  const hemi = useRef()
  const areas = useRef([])
  const spots = useRef([])
  const sunLights = useRef([])
  const wash = useRef()
  const dim = useRef(1)
  const boardMats = useRef([])
  const suns = useGrateSuns()

  const granite = usePBR('granite', [1, 1])
  const road = usePBR('road', [1, 1])
  const painted = usePBR('painted', [1, 1])
  const rail = usePBR('metal', [1, 1])
  const wood = usePBR('rustic', [1, 1])
  const marble = usePBR('marble', [1, 1])
  const tile = useMemo(() => tileMaps(), [])
  const hm = useHallMaterials() // the banking hall's own marble, gilding and floor

  const t = useMemo(() => {
    const mat = (o) => new THREE.MeshStandardMaterial(o)
    const rep = (set, rx, ry) => withRepeat(set, rx, ry)
    // the hall's polished black-green and cream marble, same finish
    const floorM = new THREE.MeshPhysicalMaterial({ ...rep(hm.floor, LEN / 3, 9 / 3), roughness: 0.42, metalness: 0.02, clearcoat: 0.85, clearcoatRoughness: 0.1, envMapIntensity: 0, color: '#5f594d' }) // polished: the strip light lies along it as a long streak
    const bedM = mat({ ...rep(road, LEN / 2.5, 5.5 / 2.5), color: '#332e27', roughness: 0.78 })
    antiTile(bedM, { scale: 0.13, second: 0.31 })
    const ceilM = mat({ ...rep(road, LEN / 3, 14.5 / 3), color: '#4f483d', roughness: 1 })
    antiTile(ceilM, { scale: 0.1, second: 0.27 })
    return {
      tileWall: mat({ ...withRepeat(tile, LEN / 1.22, (CEIL + 1.15) / 1.22), roughness: 1, metalness: 0, color: '#9d9279', normalScale: new THREE.Vector2(0.7, 0.7) }),
      tileBack: mat({ ...withRepeat(tile, LEN / 1.22, CEIL / 1.22), roughness: 1, metalness: 0, color: '#9d9279' }),
      floor: floorM,
      strip: mat({ map: tactileTexture(LEN / 0.5), roughness: 0.55 }),
      bed: bedM,
      face: mat({ ...rep(road, LEN / 3, 0.4), color: '#665e50', roughness: 1 }),
      rail: mat({ ...rep(rail, 40, 0.25), color: '#b9aa9a', metalness: 0.92, roughness: 0.34 }), // worn steel: the strip over the track runs along the polished head
      sleeper: mat({ ...rep(wood, 1, 1), color: '#6d5a48', roughness: 1 }),
      // the hall's column language, at platform scale: honed cream marble shaft, dark green marble base, gilt capital
      shaft: hm.column,
      base: hm.green,
      gilt: hm.gilt,
      ivory: new THREE.MeshStandardMaterial({ ...rep(marble, LEN / 3, 0.3), color: '#9f9178', roughness: 0.82 }),
      steel: mat({ ...rep(painted, 2, 0.2), color: '#2e2b26', roughness: 1, metalness: 0.4 }),
      timber: mat({ ...rep(wood, 1, 1), color: '#8a6e50', roughness: 1 }),
      band: mat({ color: '#143327', roughness: 0.4 }),
      ceil: ceilM,
      housing: mat({ color: '#1c1c1a', roughness: 0.7, metalness: 0.5 }),
      plaque: (() => { const tx = emblemTexture(); return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.45, metalness: 0.25, emissive: new THREE.Color('#ffffff'), emissiveMap: tx, emissiveIntensity: 0.1 }) })(),
      black: new THREE.MeshBasicMaterial({ color: '#000000' }),
      lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6 * K, 2.4 * K, 1.9 * K) }),
      // the light well above the grate: weathered cast concrete, shaded (the beam is the middle of it), warmed by the street's bounce
      well: mat({ ...rep(road, 1.4, 1.2), color: '#8d8270', roughness: 1, side: THREE.DoubleSide, emissive: new THREE.Color('#a47c46'), emissiveIntensity: 1.1 }),
      // cast steel: dark, a little rust, real metal texture
      grate: mat({ ...rep(rail, 1, 1), color: '#4b443b', metalness: 0.55, roughness: 0.75 }),
      sky: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6 * K, 2.4 * K, 1.9 * K), side: THREE.DoubleSide }),
      frame: mat({ color: '#2a2218', metalness: 0.75, roughness: 0.35 }),
    }
  }, [granite, road, painted, rail, wood, tile, marble, hm])
  useMemo(() => [t.shaft, t.base, t.gilt].forEach((m) => darkenBack(m)), [t])

  const boards = useBoardTextures(rich ? BOARD_FULL : BOARD_FILES)
  const grain = useMemo(() => paperGrain(), [])
  const cursorOff = () => (document.body.style.cursor = '')
  useEffect(() => () => cursorOff(), [])

  const furniture = usePlatformProps()
  const instanced = useMemo(() => {
    const m4 = new THREE.Matrix4()
    const make = (geo, mat, items, cast = false, recv = false) => {
      const mesh = new THREE.InstancedMesh(geo, mat, items.length)
      items.forEach((p, i) => mesh.setMatrixAt(i, m4.makeTranslation(...p)))
      mesh.frustumCulled = false
      mesh.castShadow = cast
      mesh.receiveShadow = recv
      return mesh
    }
    // hall column parts scaled to fit under the architrave (total height 11.1 m * CS = CEIL - 0.35)
    const CS = (CEIL - 0.35) / 11.1
    const makeS = (geo, mat, items) => {
      const mesh = new THREE.InstancedMesh(geo, mat, items.length)
      items.forEach((p, i) => mesh.setMatrixAt(i, m4.compose(new THREE.Vector3(...p), new THREE.Quaternion(), new THREE.Vector3(CS, CS, CS))))
      mesh.frustumCulled = false
      mesh.castShadow = true
      mesh.receiveShadow = true
      return mesh
    }
    const colX = []
    for (let x = -40; x <= 40; x += 5) colX.push(x)
    const lampX = []
    for (let x = -42; x <= 42; x += 14) lampX.push(x)
    const sleepers = []
    for (let x = -HALF; x <= HALF; x += 0.7) sleepers.push([x, -1.07, TRACK_Z])
    const tubes = [[0, CEIL - 0.1, -2.5]] // ONE continuous strip light along the track; the platform has none
    const girderX = []
    for (let x = -42.5; x <= 42.5; x += 5) girderX.push(x)
    return {
      shafts: makeS(flutedShaft(0.55, 0.48, 9.5), t.shaft, colX.map((x) => [x, (0.6 + 4.75) * CS, 1.0])),
      caps: makeS(capitalGeometry(), t.gilt, colX.map((x) => [x, 10.1 * CS, 1.0])),
      bases: makeS(baseGeometry(), t.base, colX.map((x) => [x, 0, 1.0])),
      frames: make(new THREE.BoxGeometry(0.42, 0.42, 0.05), t.gilt, colX.map((x) => [x, 2.4, 1.0 + 0.2]), true, true),
      plaques: make(new THREE.PlaneGeometry(0.35, 0.35), t.plaque, colX.map((x) => [x, 2.4, 1.0 + 0.228])),
      lamps: make(new THREE.BoxGeometry(84, 0.06, 0.28), t.lamp, tubes),
      housings: make(new THREE.BoxGeometry(84.3, 0.12, 0.5), t.housing, tubes.map(([x, y, z]) => [x, y + 0.06, z]), true),
      sleepers: make(new THREE.BoxGeometry(0.22, 0.16, 2.4), t.sleeper, sleepers, false, true),
      girders: make(new THREE.BoxGeometry(0.22, 0.4, 14.4), t.steel, girderX.map((x) => [x, CEIL - 0.2, (9 + FAR_Z) / 2]), true, true),
    }
  }, [t])

  // the ceiling, with the grate opening cut out of it
  const ceilGeo = useMemo(() => {
    const sh = new THREE.Shape()
    sh.moveTo(-HALF, FAR_Z)
    sh.lineTo(HALF, FAR_Z)
    sh.lineTo(HALF, 9)
    sh.lineTo(-HALF, 9)
    sh.closePath()
    for (const wx of WINS) {
      const hole = new THREE.Path()
      hole.moveTo(wx - GRATE.hx, GRATE.z - GRATE.hz)
      hole.lineTo(wx - GRATE.hx, GRATE.z + GRATE.hz)
      hole.lineTo(wx + GRATE.hx, GRATE.z + GRATE.hz)
      hole.lineTo(wx + GRATE.hx, GRATE.z - GRATE.hz)
      hole.closePath()
      sh.holes.push(hole)
    }
    const g = new THREE.ShapeGeometry(sh)
    g.rotateX(Math.PI / 2) // (x, z) in the shape -> the ceiling plane, facing down
    g.translate(0, CEIL, 0)
    return g
  }, [])
  const bars = useMemo(() => {
    const items = []
    for (const wx of WINS) {
      // cast-steel grate: deep bearing bars along x, thinner cross bars below them, and a stout perimeter frame
      for (let x = -GRATE.hx; x <= GRATE.hx + 0.001; x += 0.5) items.push([wx + x, CEIL + 0.05, GRATE.z, 0.08, 0.08, GRATE.hz * 2])
      for (let z = -GRATE.hz; z <= GRATE.hz + 0.001; z += 0.525) items.push([wx, CEIL + 0.03, GRATE.z + z, GRATE.hx * 2, 0.05, 0.07])
      items.push([wx - GRATE.hx - 0.07, CEIL + 0.045, GRATE.z, 0.11, 0.11, GRATE.hz * 2 + 0.3])
      items.push([wx + GRATE.hx + 0.07, CEIL + 0.045, GRATE.z, 0.11, 0.11, GRATE.hz * 2 + 0.3])
      items.push([wx, CEIL + 0.045, GRATE.z - GRATE.hz - 0.07, GRATE.hx * 2 + 0.3, 0.11, 0.11])
      items.push([wx, CEIL + 0.045, GRATE.z + GRATE.hz + 0.07, GRATE.hx * 2 + 0.3, 0.11, 0.11])
    }
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), t.grate, items.length)
    const m4 = new THREE.Matrix4()
    items.forEach(([x, y, z, sx, sy, sz], i) => m.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sz))))
    m.frustumCulled = false
    return m
  }, [t])

  const bounces = (rich ? WINS : [GRATE.x]).map((wx) => { const q = patchOf(wx); return [q.x, -0.02, q.z] })
  const fixTargets = useMemo(() => FIX.map(([x, z]) => { const o = new THREE.Object3D(); o.position.set(x, 0, z - 1.4); return o }), [])

  useFrame(({ clock }) => {
    const sp = timeline.spot
    const d = 1 - 0.78 * sp
    dim.current = d
    if (hemi.current) hemi.current.intensity = 0.05 * K * d
    areas.current.forEach((a) => a && (a.intensity = 1.5 * K * d))
    spots.current.forEach((a) => a && (a.intensity = 26 * K * d))
    sunLights.current.forEach((l) => l && (l.intensity = SUN_I * (0.35 + 0.65 * d)))
    t.lamp.color.setRGB(1.6 * K * d, 1.45 * K * d, 1.15 * K * d)
    const pk = 0.82 * d + 0.18
    t.plaque.color.setRGB(pk, pk, pk)
    t.plaque.emissiveIntensity = 0.1 * pk
    if (wash.current) wash.current.intensity = 16 * K * sp
    const pulse = 1 + 0.08 * Math.sin(clock.elapsedTime * 2.4) * sp
    // the two middle boards are the lit pair; the outer ones dim when the spot comes on
    const kh = (0.4 + 0.26 * sp * pulse) * K // white boards: keep paper at ~0.7 after exposure so the type stays crisp
    const kp = 0.42 * (1 - 0.5 * sp) * K
    const focus = boardFocus(timeline.p)
    boardMats.current.forEach((m, i) => {
      if (!m) return
      const w = Math.max(0, 1 - Math.abs(focus - i) * 1.5) // the board in front of you is lit, its neighbours fade out
      const k = (kp + (kh - kp) * w) * WALL[i].gain
      m.emissiveIntensity = k // the backlight shining through the print
      m.color.setRGB(0.05 * K * 2.4, 0.05 * K * 2.4, 0.05 * K * 2.4) // the print's own diffuse, lit by the room lights
    })
    if (wash.current) wash.current.position.x = CASE_X + BAY * focus
  })

  const HERO_W = BOARD_W // the wash light over the board you are reading
  return (
    <group position={[STATION.x, 0, STATION.z]}>
      <StationVolume dimRef={dim} />
      <hemisphereLight ref={hemi} args={['#e8d8bc', '#17140f', 0.05]} />

      {/* tube light: shadow-casting cones under two fixtures, soft area lights where the tubes glow */}
      {FIX.map(([x, z], i) => (
        <group key={x}>
          <primitive object={fixTargets[i]} />
          <spotLight
            ref={(el) => (spots.current[i] = el)}
            position={[x, FIX_Y, z]}
            target={fixTargets[i]}
            color="#ffdcaa"
            intensity={26}
            angle={0.95}
            penumbra={1}
            decay={2}
            distance={0}
            castShadow={rich}
            shadow-mapSize={[1024, 1024]}
            shadow-camera-near={0.2}
            shadow-camera-far={12}
            shadow-bias={-0.0006}
            shadow-normalBias={0.03}
            shadow-radius={5}
          />
        </group>
      ))}
      {[-40, -28, -16, -4].map((x, i) => (
        <rectAreaLight key={i} ref={(el) => (areas.current[i] = el)} position={[x, CEIL - 0.14, -2.5]} rotation={[-Math.PI / 2, 0, 0]} width={12} height={0.28} intensity={1.5} color="#ffe2b0" />
      ))}

      {/* the sun through the street windows: far spots whose cookies are the windows' silhouettes (one spot per pair), shadowed by columns and girders */}
      {(rich ? suns : suns.slice(0, 1)).map((sn, i) => (
        <group key={i}>
          <primitive object={sn.target} />
          <spotLight
            ref={(el) => (sunLights.current[i] = el)}
            position={sn.pos}
            target={sn.target}
            map={sn.cookie}
            color="#ffe3bd"
            intensity={SUN_I}
            angle={sn.angle}
            penumbra={0}
            decay={0}
            distance={0}
            castShadow
            shadow-mapSize={[cfg.shadow >= 2048 ? 2048 : 1024, cfg.shadow >= 2048 ? 2048 : 1024]}
            shadow-camera-near={80}
            shadow-camera-far={130}
            shadow-bias={-0.0003}
            shadow-normalBias={0.02}
            shadow-radius={3}
          />
        </group>
      ))}
      {/* one-bounce fill off each sunlit patch (warm, from the floor), as in the hall */}
      {bounces.map((b, i) => (
        <rectAreaLight key={i} position={b} rotation={[-Math.PI / 2, 0, 0]} width={GRATE.hx * 2} height={GRATE.hz * 2} color="#e2c9a0" intensity={(0.3 * SUN_I * S.y * 0.5) / Math.PI} />
      ))}
      {/* windows: the grates, the bright street above them, and the shafts */}
      <primitive object={bars} />
      {WINS.map((wx) => (
        <group key={wx}>
          <mesh position={[wx, CEIL + 1.65, GRATE.z]} rotation={[Math.PI / 2, 0, 0]} material={t.sky}>
            <planeGeometry args={[GRATE.hx * 2 + 4, GRATE.hz * 2 + 4]} />
          </mesh>
          {[[GRATE.hx + 0.15, 0, 0.3, GRATE.hz * 2 + 0.6], [-GRATE.hx - 0.15, 0, 0.3, GRATE.hz * 2 + 0.6], [0, GRATE.hz + 0.15, GRATE.hx * 2, 0.3], [0, -GRATE.hz - 0.15, GRATE.hx * 2, 0.3]].map(([dx, dz, w, d], i) => (
            <mesh key={i} position={[wx + dx, CEIL + 0.8, GRATE.z + dz]} material={t.well} receiveShadow>
              <boxGeometry args={[w, 1.6, d]} />
            </mesh>
          ))}
        </group>
      ))}

      {/* platform: granite slab, tactile edge strip, the vertical face down to the track */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 4.5]} material={t.floor} receiveShadow>
        <planeGeometry args={[LEN, 9]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0.3]} material={t.strip} receiveShadow>
        <planeGeometry args={[LEN, 0.5]} />
      </mesh>
      <mesh position={[0, -0.575, 0]} material={t.face} receiveShadow>
        <planeGeometry args={[LEN, 1.15]} />
      </mesh>

      {/* the track bed, rails and sleepers */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.15, FAR_Z / 2]} material={t.bed} receiveShadow>
        <planeGeometry args={[LEN, -FAR_Z]} />
      </mesh>
      <primitive object={instanced.sleepers} />
      {[-0.7175, 0.7175].map((o) => (
        <mesh key={o} position={[0, -1.0, TRACK_Z + o]} material={t.rail} receiveShadow>
          <boxGeometry args={[LEN, 0.17, 0.07]} />
        </mesh>
      ))}

      {/* the tiled case-study wall (real normal map: bevelled glazed tiles in running bond) with a dark green band */}
      <mesh position={[0, (CEIL - 1.15) / 2, FAR_Z]} material={t.tileWall} receiveShadow>
        <planeGeometry args={[LEN, CEIL + 1.15]} />
      </mesh>
      <mesh position={[0, 0.55, FAR_Z + 0.012]} material={t.band}>
        <planeGeometry args={[LEN, 0.36]} />
      </mesh>
      <mesh position={[0, 3.95, FAR_Z + 0.012]} material={t.band}>
        <planeGeometry args={[LEN, 0.36]} />
      </mesh>

      {/* the case-study boards (A4 landscape), each in a steel frame, backlit, hung level on the tile */}
      {WALL.map((f, i) => (
        <group key={f.file} position={[boardX(i), 2.25, FAR_Z + 0.05]}>
          <mesh position={[0, 0, -0.012]} material={t.frame} castShadow>
            <boxGeometry args={[BOARD_W + 0.16, BOARD_H + 0.16, 0.09]} />
          </mesh>
          <mesh
            position={[0, 0, 0.04]}
            onClick={(e) => {
              e.stopPropagation()
              window.dispatchEvent(new CustomEvent('park:case', { detail: 'blade' }))
            }}
            onPointerOver={() => (document.body.style.cursor = timeline.spot > 0.5 ? 'pointer' : '')}
            onPointerOut={cursorOff}
          >
            <planeGeometry args={[BOARD_W, BOARD_H]} />
            <meshPhysicalMaterial
              ref={(el) => (boardMats.current[i] = el)}
              map={boards[i]}
              emissiveMap={boards[i]}
              emissive="#ffffff"
              emissiveIntensity={0.3}
              color="#222222"
              roughness={0.62}
              metalness={0}
              bumpMap={grain}
              bumpScale={0.12}
              clearcoat={1}
              clearcoatRoughness={0.05}
              envMapIntensity={0}
            />
          </mesh>
        </group>
      ))}
      {/* wash the hero from above */}
      <rectAreaLight ref={wash} position={[CASE_X, 3.75, FAR_Z + 0.5]} rotation={[-Math.PI / 2, 0, 0]} width={HERO_W} height={0.3} color="#ffe6bd" intensity={0} />

      {/* back wall, the ceiling (grate cut out), girders and a longitudinal beam, the tube lights and their housings */}
      <mesh position={[0, CEIL / 2, 9]} rotation={[0, Math.PI, 0]} material={t.tileBack} receiveShadow>
        <planeGeometry args={[LEN, CEIL]} />
      </mesh>
      <mesh position={[0, 3.55, 8.99]} rotation={[0, Math.PI, 0]} material={t.band}>
        <planeGeometry args={[LEN, 0.36]} />
      </mesh>
      <mesh geometry={ceilGeo} material={t.ceil} receiveShadow />
      <primitive object={instanced.girders} />
      {/* stone architrave carried by the colonnade, with a gilt fillet, as in the hall */}
      <mesh position={[0, CEIL - 0.175, 1.0]} material={t.ivory} castShadow receiveShadow>
        <boxGeometry args={[LEN, 0.35, 0.8]} />
      </mesh>
      <mesh position={[0, CEIL - 0.36, 1.0]} material={t.gilt}>
        <boxGeometry args={[LEN, 0.03, 0.86]} />
      </mesh>
      {[7.6, -3.4].map((z) => (
        <mesh key={z} position={[0, CEIL - 0.45, z]} rotation={[0, 0, Math.PI / 2]} material={t.steel} castShadow>
          <cylinderGeometry args={[0.07, 0.07, LEN, 12]} />
        </mesh>
      ))}
      <primitive object={instanced.housings} />
      <primitive object={instanced.lamps} />
      <primitive object={instanced.shafts} />
      <primitive object={instanced.caps} />
      <primitive object={instanced.bases} />
      <primitive object={instanced.frames} />
      <primitive object={instanced.plaques} />

      {furniture.map((o, i) => (
        <primitive key={i} object={o} />
      ))}

      {/* a bench: timber slats on steel legs */}
      <group position={[-31.5, 0, 6.6]}>
        {[-0.18, 0, 0.18].map((z) => (
          <mesh key={z} position={[0, 0.46, z]} material={t.timber} castShadow receiveShadow>
            <boxGeometry args={[2.1, 0.045, 0.15]} />
          </mesh>
        ))}
        {[-0.9, 0.9].map((x) => (
          <mesh key={x} position={[x, 0.22, 0]} material={t.steel} castShadow>
            <boxGeometry args={[0.05, 0.44, 0.5]} />
          </mesh>
        ))}
        <mesh position={[0, 0.78, -0.27]} material={t.timber} castShadow>
          <boxGeometry args={[2.1, 0.3, 0.04]} />
        </mesh>
      </group>

      {/* the tunnel mouths and the ends of the platform are plain black */}
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * (HALF + 0.5), 1.65, 1.75]} material={t.black}>
          <boxGeometry args={[1, 5.6, 14.5]} />
        </mesh>
      ))}
    </group>
  )
}
