import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { BASE, canvasTexture } from './assets'
import { WALL } from './cases'
import { useBladeGlyph } from './brand'
import { rng } from './rand'
import { timeline } from './timeline'
import { bookLife, READ_END, BOOK_W, BOOK_H, READ_SCALE } from './bookLife'

// The levitating leather notebook that floats over the plinth in the banking hall. Closed, it is the same object as before
// (gilt-tooled oxblood leather, the Blade glyph on the cover); scrolling opens it: it turns toward the viewer, the cover
// swings over and one leaf turns: its four pages ARE the four case-study boards of the subway wall (cases.js `WALL`, A4 landscape),
// each one filling a whole page edge to edge (the page has exactly the board's proportions). Everything is one scrubbed value,
// `timeline.bookC` (the chapter share, bookLife.js), so scrolling back closes it again. Dev: window.__bookC overrides it,
// window.__bookEm sets how much the paper glows.
//
// Built in a "page" frame (spine along y, page normal +z) and laid flat by the wrapper group (rotation.x = -90 deg).
const W = BOOK_W // page width, spine to fore-edge
const H = BOOK_H // page height
const T = 0.045 // closed thickness, boards included
const BOARD = 0.007
const LEAVES = 2 // leaf 0 turns (its front is page 1, its back page 2); leaf 1 stays as the right-hand page 3, page 0 lines the cover
const TURN = 1
const PAGES = 4 // the four boards, in WALL order: spread 1 = pages 0 | 1, spread 2 = pages 2 | 3
const ASPECT_IMG = 1447 / 2048 // the boards' height / width
const ZTOP = T / 2 - BOARD - 0.0012 // first leaf, lying on the stack
const ZLOW = -T / 2 + BOARD + 0.0012 // first leaf once turned, lying on the back board
const STEP = 0.0016
const ROWS = 6 // rows per leaf (soft top / bottom fall-off)
const SEG = 32 // columns per leaf (the gutter shading and the curl need them fine near the spine)
const PAPER_K = 0.24 // brightness of the boards (unlit; the hall's exposure multiplies it)
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t
const UP = new THREE.Vector3(0, 1, 0)
const PAPER_TINT = [1, 0.985, 0.955] // the hall's warm light on white paper, kept slight so the boards' own colours hold
const LIGHT = new THREE.Vector2(-0.6, 0.8).normalize() // key light on the leaves, in the leaf's x-z plane

function edgeTexture() {
  return canvasTexture(512, 64, (c, w, h) => {
    c.fillStyle = '#efe4c8'
    c.fillRect(0, 0, w, h)
    for (let y = 0; y < h; y += 1.6) {
      c.fillStyle = `rgba(120,95,60,${0.03 + Math.random() * 0.06})`
      c.fillRect(0, y, w, 0.7)
    }
  })
}

export default function OpenBook({ m, x0 = 0, y0, z0 }) {
  const root = useRef()
  const cover = useRef()
  const leaf = useRef([])
  const glyph = useBladeGlyph(0.1)
  const tmp = useMemo(() => ({ cp: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion(), e: new THREE.Euler() }), [])

  // one texture per page: the board image itself (2048 px wide; the leaf k shows page 2k+1 on its front and 2k+2 on its back, page 0 lines the cover)
  const pages = useMemo(() => {
    const loader = new THREE.TextureLoader()
    return Array.from({ length: PAGES }, (_, i) => {
      const tex = loader.load(`${BASE}${WALL[i].file}`)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = 16
      tex.generateMipmaps = true
      tex.minFilter = THREE.LinearMipmapLinearFilter
      return { tex }
    })
  }, [])
  useEffect(() => () => pages.forEach((p) => p.tex.dispose()), [pages])

  const mats = useMemo(() => {
    // The pages are UNLIT (MeshBasicMaterial): the boards show their own colours and contrast, whatever the hall lights do.
    // `PAPER_K` is the one brightness knob (the hall's exposure multiplies it; window.__bookEm overrides it while tuning).
    const paper = (map, extra) => new THREE.MeshBasicMaterial({ map, vertexColors: true, color: new THREE.Color(PAPER_K, PAPER_K, PAPER_K), ...extra })
    const edge = edgeTexture()
    // gold leaf for the cover: the hall's own gilt is a pure metal, which reflects nothing here (the environment is almost black)
    // and so reads as brown paint; this one keeps some metal glint and a faint warm self-light so it stays gold at any angle
    const gold = new THREE.MeshStandardMaterial({ color: '#dcaf55', metalness: 0.8, roughness: 0.28, emissive: '#6e4812', emissiveIntensity: 0.28 })
    return {
      gold,
      edge: new THREE.MeshStandardMaterial({ map: edge, roughness: 0.88, color: '#efe3c6' }),
      lining: paper(pages[0].tex),
      front: Array.from({ length: LEAVES }, (_, k) => paper(pages[2 * k + 1].tex)),
      back: Array.from({ length: LEAVES }, (_, k) => paper((pages[2 * k + 2] || pages[3]).tex, { side: THREE.BackSide })),
    }
  }, [pages])

  const block = useMemo(() => {
    // slightly irregular page block (hand-bound pages never line up perfectly): the fore-edge and the head / tail wander by 1-2 mm
    const th = ZTOP - STEP * (LEAVES - 1) - 0.001 - (-T / 2 + BOARD) // block top just under the leaf stack
    const g = new THREE.BoxGeometry(W - 0.012, H - 0.01, th, 12, 10, 3)
    const pos = g.attributes.position
    const r = rng(12)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i)
      if (Math.abs(x) > (W - 0.012) / 2 - 0.01) pos.setX(i, x + (r() - 0.5) * 0.0025)
      if (Math.abs(y) > (H - 0.01) / 2 - 0.01) pos.setY(i, y + (r() - 0.5) * 0.0025)
    }
    return { g, z: -T / 2 + BOARD + th / 2 }
  }, [])

  // vertex colours: a soft shadow in the gutter and a slight fall-off toward the fore-edge. `d` maps a vertex x to its distance from the spine.
  const shadePage = (g, d) => {
    const pos = g.attributes.position
    const col = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const x = d(pos.getX(i))
      const yy = Math.abs(pos.getY(i)) / (g.parameters.height / 2)
      const k = 1 - 0.42 * Math.exp(-x / 0.016) - 0.1 * Math.pow(x / (W - 0.008), 3) - 0.07 * Math.pow(yy, 4)
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.max(0.5, k)
    }
    g.userData.base = col.slice()
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  }

  const leafGeo = useMemo(() => {
    const Wl = W - 0.008, Hl = Wl * ASPECT_IMG
    return Array.from({ length: LEAVES }, () => {
      const mk = (flip) => {
        const g = new THREE.PlaneGeometry(Wl, Hl, SEG, ROWS)
        g.translate(Wl / 2, 0, 0)
        shadePage(g, (x) => x)
        g.userData.side = flip ? -1 : 1
        if (flip) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)) }
        return g
      }
      return { f: mk(false), b: mk(true), Wl }
    })
  }, [])

  // a leaf turning about the spine: it rises, curls and lies down on the other side
  const bendLeaf = (geo, Wl, f) => {
    const p = geo.attributes.position
    const colA = geo.attributes.color
    const base = geo.userData.base
    const side = geo.userData.side
    const n = SEG
    const beta = Math.PI * f
    const curl = 0.9 * Math.sin(beta)
    let x = 0, z = 0
    for (let j = 0; j <= n; j++) {
      const bj = beta - curl * (Math.min(j + 1, n) / n) // tangent angle of this column (the next segment's for the first)
      if (j > 0) { const bq = beta - curl * (j / n); x += (Wl / n) * Math.cos(bq); z += (Wl / n) * Math.sin(bq) }
      // a soft key light from above-left: the page's normal against it, so a turning leaf shades as it curls
      const d = side * (-Math.sin(bj) * LIGHT.x + Math.cos(bj) * LIGHT.y)
      const sh = 0.5 + 0.5 * clamp01((d + 0.1) / 0.9)
      for (let row = 0; row <= ROWS; row++) {
        const idx = j + row * (n + 1)
        p.setX(idx, x); p.setZ(idx, z)
        const v = base[idx * 3] * sh
        colA.setXYZ(idx, v, v, v)
      }
    }
    p.needsUpdate = true
    colA.needsUpdate = true
    geo.computeBoundingSphere()
  }

  useFrame(({ camera, clock }) => {
    const g = root.current
    if (!g) return
    const dev = window.__bookC
    const c = dev != null ? dev : timeline.bookC
    const t = bookLife(c)
    const exiting = c > READ_END
    const time = clock.elapsedTime
    const { cp, a, b, n, q0, q1, e } = tmp

    // ---- pose: hovering over the plinth, or turned toward the camera for reading ----
    a.set(x0, y0 + 0.03 * Math.sin((time * Math.PI) / 2), z0) // ~4 s bob
    q0.setFromEuler(e.set(0.05 * Math.sin(time * 0.31), 0.35 + time * 0.06, 0.04 * Math.sin(time * 0.23 + 1)))
    const fly = ss(0, 0.12, t)
    const open = ss(0.12, 0.24, t)
    if (fly > 0 && g.parent) {
      camera.getWorldPosition(cp)
      g.parent.worldToLocal(cp)
      // the page faces the camera; the spread is centred on the spine, so the book slides over as the cover opens
      b.set(x0, y0 + 0.05, z0)
      n.copy(cp).sub(b).normalize()
      q1.setFromUnitVectors(UP, n)
      b.x += (W / 2) * READ_SCALE * open
      g.position.lerpVectors(a, b, fly)
      g.position.y += Math.sin(Math.PI * fly) * 0.03
      g.quaternion.copy(q0).slerp(q1, fly)
      g.scale.setScalar(lerp(1, READ_SCALE, fly))
    } else {
      g.position.copy(a)
      g.quaternion.copy(q0)
      g.scale.setScalar(1)
    }

    // ---- the cover swings over the spine and settles level with the back board ----
    if (cover.current) {
      cover.current.rotation.y = -Math.PI * open
      cover.current.position.z = lerp(T / 2 - BOARD / 2, -T / 2 + BOARD / 2, ss(0.5, 1, open))
    }

    // ---- the leaves ----
    const u = clamp01((t - 0.5) / 0.38) * TURN // the one leaf turns after the first spread has been read
    for (let k = 0; k < LEAVES; k++) {
      const f = k < TURN ? ss(0, 0.55, clamp01(u - k)) : 0 // turns in the first half of its slot; leaf 1 stays
      const lf = leaf.current[k]
      if (!lf) continue
      bendLeaf(leafGeo[k].f, leafGeo[k].Wl, f)
      bendLeaf(leafGeo[k].b, leafGeo[k].Wl, f)
      lf.position.z = lerp(ZTOP - k * STEP, ZLOW + k * STEP, f) + Math.sin(Math.PI * f) * 0.012
    }

    if (!exiting) {
      const em = window.__bookEm ?? PAPER_K
      mats.lining.color.setRGB(em * PAPER_TINT[0], em * PAPER_TINT[1], em * PAPER_TINT[2])
      for (let k = 0; k < LEAVES; k++) { mats.front[k].color.setRGB(em * PAPER_TINT[0], em * PAPER_TINT[1], em * PAPER_TINT[2]); mats.back[k].color.copy(mats.front[k].color) }
    }
  })

  const tool = 0.004
  const inset = 0.016
  const ZC = BOARD / 2 + 0.0004 // the face of the front cover
  return (
    <group ref={root} position={[x0, y0, z0]}>
      <group position={[-W / 2, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        {/* back board, rounded spine with gilt bands, page block */}
        <RoundedBox args={[W, H, BOARD]} radius={0.003} smoothness={2} position={[W / 2, 0, -T / 2 + BOARD / 2]} material={m.leather} castShadow receiveShadow />
        <mesh position={[0.004, 0, 0]} scale={[0.6, 1, 1]} material={m.leather} castShadow>
          <cylinderGeometry args={[T / 2, T / 2, H, 24, 1, false, Math.PI, Math.PI]} />
        </mesh>
        {[-0.12, 0, 0.12].map((y) => (
          <group key={y} position={[0.004, y, 0]} scale={[0.6, 1, 1]}>
            <mesh rotation={[Math.PI / 2, 0, Math.PI / 2]} material={mats.gold}>
              <torusGeometry args={[T / 2 + 0.0006, 0.0018, 6, 24, Math.PI]} />
            </mesh>
          </group>
        ))}
        <mesh geometry={block.g} position={[W / 2 + 0.004, 0, block.z]} material={mats.edge} castShadow receiveShadow />

        {/* the front board hinges on the spine; its inside carries page 0 */}
        <group ref={cover} position={[0, 0, T / 2 - BOARD / 2]}>
          <RoundedBox args={[W, H, BOARD]} radius={0.003} smoothness={2} position={[W / 2, 0, 0]} material={m.leather} castShadow receiveShadow />
          <mesh position={[W / 2, 0, -BOARD / 2 - 0.0005]} rotation={[0, Math.PI, 0]} material={mats.lining}>
            <planeGeometry ref={(g) => { if (g && !g.attributes.color) shadePage(g, (x) => (W - 0.008) / 2 - x) }} args={[W - 0.008, (W - 0.008) * ASPECT_IMG, SEG, ROWS]} />
          </mesh>
          {/* gold tooling: double border and corner bosses */}
          {[inset, inset + 0.008].map((o, i) => (
            <group key={o} position={[W / 2, 0, ZC]}>
              <mesh position={[0, H / 2 - o, 0]} material={mats.gold}><boxGeometry args={[W - o * 2, tool * (i ? 0.5 : 1), 0.0012]} /></mesh>
              <mesh position={[0, -H / 2 + o, 0]} material={mats.gold}><boxGeometry args={[W - o * 2, tool * (i ? 0.5 : 1), 0.0012]} /></mesh>
              <mesh position={[W / 2 - o, 0, 0]} material={mats.gold}><boxGeometry args={[tool * (i ? 0.5 : 1), H - o * 2, 0.0012]} /></mesh>
              <mesh position={[-W / 2 + o, 0, 0]} material={mats.gold}><boxGeometry args={[tool * (i ? 0.5 : 1), H - o * 2, 0.0012]} /></mesh>
            </group>
          ))}
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => (
            <mesh key={`${sx}${sy}`} position={[W / 2 + sx * (W / 2 - inset), sy * (H / 2 - inset), ZC + 0.0006]} scale={[1, 1, 0.35]} material={mats.gold}>
              <sphereGeometry args={[0.006, 12, 8]} />
            </mesh>
          ))}
          {/* embossed Blade glyph in gold */}
          <mesh geometry={glyph} position={[W / 2 + 0.012, 0, ZC + 0.0001]} scale={[1, 1, 0.08]} material={mats.gold} castShadow />
        </group>

        {/* the leaves */}
        {leafGeo.map((geo, k) => (
          <group key={k} ref={(el) => (leaf.current[k] = el)} position={[0, 0, ZTOP - k * STEP]}>
            <mesh geometry={geo.f} material={mats.front[k]} frustumCulled={false} />
            <mesh geometry={geo.b} material={mats.back[k]} frustumCulled={false} />
          </group>
        ))}
      </group>
    </group>
  )
}
