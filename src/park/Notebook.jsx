import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { timeline } from './timeline'
import { WALL } from './cases'
import { BASE } from './assets'
import { rng } from './rand'
import { PAGE_W, PAGE_H, NB_Z, DESK_Y, COVER_T, BLOCK_T, L, Y0, chapter, leafFlip, leafBend, leafY } from './islandPath'

// A modern hard-cover notebook lying open on the desk, bound on the left. The right-hand page is a case-study board; the
// leaves above it turn one by one (bent along an analytic curve in the vertex shader, so each turn is a pure function of
// scroll and exactly reversible). Under the loose leaves is a block of pages: its fore-edge shows the paper stack.

const paperNoise = (ctx, w, h, amt, seed) => {
  const r = rng(seed)
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amt
    d[i] += n; d[i + 1] += n; d[i + 2] += n
  }
  ctx.putImageData(img, 0, 0)
}
const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  return t
}

// the cover page of the notebook: your name, the project, and a nudge
function titlePage() {
  const W = 2048, H = Math.round((2048 * 1785) / 2526)
  const t = canvasTex(W, H, (g, w, h) => {
    g.fillStyle = '#f3f0e8'
    g.fillRect(0, 0, w, h)
    paperNoise(g, w, h, 5, 11)
    g.fillStyle = '#15171c'
    g.textBaseline = 'alphabetic'
    const sans = '"Helvetica Neue", "Inter", Arial, sans-serif'
    g.font = `500 30px ${sans}`
    try { g.letterSpacing = '5px' } catch (e) {}
    g.fillText('ROMEET', 120, 150)
    g.fillStyle = '#8b8d93'
    g.fillText('PORTFOLIO', 120, 196)
    try { g.letterSpacing = '0px' } catch (e) {}
    g.fillStyle = '#15171c'
    g.font = `600 250px ${sans}`
    g.fillText('Blade AI', 112, h - 330)
    g.fillStyle = '#6d6f76'
    g.font = `400 62px ${sans}`
    g.fillText('Case studies', 124, h - 230)
    g.strokeStyle = '#15171c'
    g.lineWidth = 3
    g.beginPath(); g.moveTo(124, h - 170); g.lineTo(w - 124, h - 170); g.stroke()
    g.fillStyle = '#8b8d93'
    g.font = `400 32px ${sans}`
    g.fillText('Scroll to turn the page', 124, h - 110)
    g.textAlign = 'right'
    g.fillText('01 / 05', w - 124, h - 110)
  })
  // the Blade glyph, top right, when its svg arrives
  const img = new Image()
  img.onload = () => {
    const g = t.image.getContext('2d')
    g.drawImage(img, t.image.width - 124 - 150, 100, 150, 150)
    t.needsUpdate = true
  }
  img.src = BASE + 'brand/blade-icon.svg'
  return t
}

// the back of a leaf (the left-hand page once turned) and the inside of the left cover: dot-grid paper with a designer's sketches
function sketchPage(seed) {
  const W = 1024, H = Math.round((1024 * 1785) / 2526)
  return canvasTex(W, H, (g, w, h) => {
    const r = rng(seed * 97 + 5)
    g.fillStyle = '#f1ede3'
    g.fillRect(0, 0, w, h)
    paperNoise(g, w, h, 6, seed + 3)
    g.fillStyle = 'rgba(40,40,40,0.2)'
    for (let y = 40; y < h - 20; y += 26) for (let x = 40; x < w - 20; x += 26) { g.beginPath(); g.arc(x, y, 1.5, 0, 7); g.fill() }
    if (seed < 0) return
    g.strokeStyle = 'rgba(32,34,40,0.78)'
    g.lineCap = 'round'
    const wob = (v) => v + (r() - 0.5) * 3
    const box = (x, y, bw, bh) => {
      g.lineWidth = 2.2
      g.beginPath(); g.moveTo(wob(x), wob(y)); g.lineTo(wob(x + bw), wob(y)); g.lineTo(wob(x + bw), wob(y + bh)); g.lineTo(wob(x), wob(y + bh)); g.closePath(); g.stroke()
    }
    const n = 3 + Math.floor(r() * 3)
    for (let i = 0; i < n; i++) {
      const bw = 130 + r() * 190, bh = 90 + r() * 140
      const x = 60 + r() * (w - bw - 120), y = 60 + r() * (h - bh - 120)
      box(x, y, bw, bh)
      g.lineWidth = 1.6
      for (let k = 0; k < 2 + Math.floor(r() * 3); k++) {
        const yy = y + 22 + k * (bh - 36) / 3
        g.beginPath(); g.moveTo(x + 14, yy); g.lineTo(x + 14 + (bw - 28) * (0.4 + r() * 0.6), yy); g.stroke()
      }
      if (r() < 0.5) { g.beginPath(); g.arc(x + bw - 28, y + 26, 11, 0, 7); g.stroke() }
    }
    // an arrow, a scribble, a highlighter stroke
    g.lineWidth = 2
    const ax = 120 + r() * 300, ay = 80 + r() * (h - 160)
    g.beginPath(); g.moveTo(ax, ay); g.bezierCurveTo(ax + 80, ay - 40, ax + 160, ay + 40, ax + 240, ay); g.stroke()
    g.beginPath(); g.moveTo(ax + 240, ay); g.lineTo(ax + 224, ay - 12); g.moveTo(ax + 240, ay); g.lineTo(ax + 222, ay + 10); g.stroke()
    g.beginPath(); g.moveTo(w - 330, h - 120)
    for (let k = 0; k < 14; k++) g.lineTo(w - 330 + k * 14, h - 120 + (k % 2 ? 14 : -14) * (0.6 + r() * 0.6))
    g.stroke()
    g.fillStyle = 'rgba(255,217,92,0.42)'
    g.fillRect(70 + r() * 80, h - 90, 180 + r() * 120, 22)
  })
}

// fore-edge of a block of pages: fine stripes
function edgeTexture() {
  return canvasTex(8, 64, (g, w, h) => {
    g.fillStyle = '#ece6d6'
    g.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 2) { g.fillStyle = y % 4 ? 'rgba(120,108,84,0.35)' : 'rgba(255,255,255,0.4)'; g.fillRect(0, y, w, 1) }
  })
}
const clothBump = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#808080'
  g.fillRect(0, 0, w, h)
  paperNoise(g, w, h, 70, 5)
  g.globalAlpha = 0.25
  for (let i = 0; i < w; i += 2) { g.fillStyle = i % 4 ? '#000' : '#fff'; g.fillRect(i, 0, 1, h) }
}, false)
const grainBump = () => canvasTex(256, 256, (g, w, h) => {
  g.fillStyle = '#808080'
  g.fillRect(0, 0, w, h)
  paperNoise(g, w, h, 60, 9)
}, false)

function leafGeometry(back) {
  const nx = 40, ny = 8
  const pos = [], uv = [], idx = []
  for (let iy = 0; iy <= ny; iy++) {
    for (let ix = 0; ix <= nx; ix++) {
      pos.push((ix / nx) * PAGE_W, 0, -PAGE_H / 2 + (iy / ny) * PAGE_H)
      uv.push(back ? 1 - ix / nx : ix / nx, 1 - iy / ny)
    }
  }
  for (let iy = 0; iy < ny; iy++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = iy * (nx + 1) + ix, b = a + 1, c = a + nx + 1, d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// vertex bend of a leaf about its spine (the same curve islandPath.leafPoint evaluates for the hand)
function bendShader(shader, u, shade) {
  shader.uniforms.uTh = u.uTh
  shader.uniforms.uK = u.uK
  shader.uniforms.uLy = u.uLy
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
uniform float uTh; uniform float uK; uniform float uLy;
varying float vArc;
vec2 bendPt(float s) {
  float a = uTh + uK * s;
  if (abs(uK) < 1e-5) return vec2(s * cos(uTh), s * sin(uTh));
  return vec2((sin(a) - sin(uTh)) / uK, -(cos(a) - cos(uTh)) / uK);
}`)
    .replace('#include <beginnormal_vertex>', `float bphi = uTh + uK * position.x;
vec3 objectNormal = vec3(-sin(bphi), cos(bphi), 0.0);`)
    .replace('#include <begin_vertex>', `vec2 bp = bendPt(position.x);
vec3 transformed = vec3(bp.x, bp.y + uLy, position.z);
vArc = position.x;`)
  if (shade) {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vArc;')
      .replace('#include <map_fragment>', `#include <map_fragment>
  float gut = smoothstep(0.0, 0.075, vArc);
  diffuseColor.rgb *= mix(0.72, 1.0, gut);`)
  }
}

export default function Notebook({ cfg }) {
  const gl = useThree((s) => s.gl)
  const small = cfg.shreds < 400
  const tex = useMemo(() => {
    const loader = new THREE.TextureLoader()
    const aniso = gl.capabilities.getMaxAnisotropy()
    const boards = WALL.map((w) => {
      const t = loader.load(BASE + (small ? w.file : w.full || w.file))
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = aniso
      return t
    })
    const title = titlePage()
    title.anisotropy = aniso
    const backs = Array.from({ length: L }, (_, i) => sketchPage(i + 1))
    return { boards, title, backs, inside: sketchPage(-1), edge: edgeTexture(), cloth: clothBump(), grain: grainBump() }
  }, [gl, small])
  useEffect(() => () => {
    tex.boards.forEach((t) => t.dispose())
    ;[tex.title, tex.inside, tex.edge, tex.cloth, tex.grain, ...tex.backs].forEach((t) => t.dispose())
  }, [tex])

  // one leaf per turning page: front = the page you read before turning, back = the sketch page that lands on the left
  const leaves = useMemo(() => {
    const geoF = leafGeometry(false)
    const geoB = leafGeometry(true)
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
    return Array.from({ length: L }, (_, i) => {
      const u = { uTh: { value: 0 }, uK: { value: 0 }, uLy: { value: 0 } }
      const frontMap = i === 0 ? tex.title : tex.boards[i - 1]
      const bump = tex.grain.clone()
      bump.wrapS = bump.wrapT = THREE.RepeatWrapping
      bump.repeat.set(26, 18)
      const mk = (map, side) => {
        const m = new THREE.MeshStandardMaterial({ map, color: i === 0 ? '#ffffff' : '#f4f2ec', roughness: 0.82, metalness: 0, side, bumpMap: bump, bumpScale: 0.4 })
        m.onBeforeCompile = (s) => bendShader(s, u, true)
        m.customProgramCacheKey = () => 'leaf-bend'
        return m
      }
      const dm = depth.clone()
      dm.onBeforeCompile = (s) => bendShader(s, u, false)
      dm.customProgramCacheKey = () => 'leaf-depth'
      return { u, geoF, geoB, front: mk(frontMap, THREE.FrontSide), back: mk(tex.backs[i], THREE.BackSide), depth: dm }
    })
  }, [tex])

  useFrame(() => {
    const c = chapter(timeline.vortexU)
    for (let i = 0; i < L; i++) {
      const ff = leafFlip(i, c)
      const { th0, k } = leafBend(ff)
      const u = leaves[i].u
      u.uTh.value = th0
      u.uK.value = k
      u.uLy.value = leafY(i, ff)
    }
  })

  const blockMats = useMemo(() => {
    const side = new THREE.MeshStandardMaterial({ map: tex.edge, roughness: 0.9 })
    const flat = new THREE.MeshStandardMaterial({ color: '#e9e3d4', roughness: 0.95 })
    return [side, side, flat, flat, side, side]
  }, [tex])
  const cover = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 1.0, envMapIntensity: 0.35, bumpMap: tex.cloth, bumpScale: 0.6 }), [tex])
  const ribbon = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#7a1f1c', roughness: 0.4, sheen: 0.4, sheenColor: new THREE.Color('#b8423c'), side: THREE.DoubleSide }), [])
  const gutterShadow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: canvasTex(64, 4, (g, w, h) => {
          const gr = g.createLinearGradient(0, 0, w, 0)
          gr.addColorStop(0, 'rgba(0,0,0,0)')
          gr.addColorStop(0.5, 'rgba(0,0,0,0.5)')
          gr.addColorStop(1, 'rgba(0,0,0,0)')
          g.fillStyle = gr
          g.fillRect(0, 0, w, h)
        }),
        transparent: true,
        depthWrite: false,
        toneMapped: true,
      }),
    []
  )
  const baseMat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex.boards[L - 1], color: '#f4f2ec', roughness: 0.82, bumpMap: tex.grain, bumpScale: 0.4 }), [tex])
  const leftMat = useMemo(() => new THREE.MeshStandardMaterial({ map: tex.inside, roughness: 0.9 }), [tex])

  const by = DESK_Y
  const coverGeo = useMemo(() => new RoundedBoxGeometry(PAGE_W + 0.012, COVER_T, PAGE_H + 0.014, 3, 0.0022), [])
  const ribbonCurve = useMemo(() => new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.002, 0, PAGE_H / 2 - 0.01), new THREE.Vector3(-0.004, -0.0008, PAGE_H / 2 + 0.012), new THREE.Vector3(0.003, -(Y0 - DESK_Y) * 0.8, PAGE_H / 2 + 0.03), new THREE.Vector3(0.0, -(Y0 - DESK_Y) + 0.0006, PAGE_H / 2 + 0.06), new THREE.Vector3(-0.006, -(Y0 - DESK_Y) + 0.0006, PAGE_H / 2 + 0.085)]), [])
  const ribbonGeo = useMemo(() => {
    // a flat ribbon swept along the curve: width across x
    const N = 40, pos = [], idx = [], w = 0.0022
    for (let i = 0; i <= N; i++) { const p = ribbonCurve.getPoint(i / N); pos.push(p.x - w, p.y, p.z, p.x + w, p.y, p.z) }
    for (let i = 0; i < N; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g
  }, [ribbonCurve])
  return (
    <group position={[0, 0, NB_Z]}>
      {/* covers */}
      <mesh geometry={coverGeo} position={[-PAGE_W / 2 - 0.002, by + COVER_T / 2, 0]} material={cover} castShadow receiveShadow />
      <mesh geometry={coverGeo} position={[PAGE_W / 2 + 0.002, by + COVER_T / 2, 0]} material={cover} castShadow receiveShadow />
      {/* page blocks */}
      <mesh position={[PAGE_W / 2, by + COVER_T + BLOCK_T / 2, 0]} material={blockMats} castShadow receiveShadow>
        <boxGeometry args={[PAGE_W, BLOCK_T, PAGE_H]} />
      </mesh>
      <mesh position={[-PAGE_W / 2, by + COVER_T + BLOCK_T / 2, 0]} material={blockMats} castShadow receiveShadow>
        <boxGeometry args={[PAGE_W, BLOCK_T, PAGE_H]} />
      </mesh>
      {/* the page you are reading when no leaf is above it, and the blank left page */}
      <mesh position={[PAGE_W / 2, Y0 + 0.0002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={baseMat} receiveShadow>
        <planeGeometry args={[PAGE_W, PAGE_H]} />
      </mesh>
      <mesh position={[-PAGE_W / 2, Y0 + 0.0002, 0]} rotation={[-Math.PI / 2, 0, 0]} material={leftMat} receiveShadow>
        <planeGeometry args={[PAGE_W, PAGE_H]} />
      </mesh>
      {/* the gutter's soft shadow, both sides of the spine */}
      <mesh position={[0, Y0 + 0.0005, 0]} rotation={[-Math.PI / 2, 0, 0]} material={gutterShadow} renderOrder={2}>
        <planeGeometry args={[0.05, PAGE_H]} />
      </mesh>
      {/* ribbon marker: out of the gutter, over the foot of the left page, and down onto the desk with a little slack */}
      <mesh geometry={ribbonGeo} position={[-0.007, Y0 + 0.0007, 0]} material={ribbon} receiveShadow castShadow />
      {/* the turning leaves */}
      {leaves.map((lf, i) => (
        <group key={i}>
          <mesh geometry={lf.geoF} material={lf.front} customDepthMaterial={lf.depth} castShadow receiveShadow frustumCulled={false} />
          <mesh geometry={lf.geoB} material={lf.back} customDepthMaterial={lf.depth} castShadow receiveShadow frustumCulled={false} />
        </group>
      ))}
    </group>
  )
}
