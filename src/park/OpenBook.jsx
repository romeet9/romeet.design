import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { BASE, canvasTexture } from './assets'
import { useBladeGlyph } from './brand'
import { rng } from './rand'
import { timeline } from './timeline'
import { bookLife, READ_END, BOOK_W, BOOK_H, READ_SCALE } from './bookLife'
import { PW, PH, PAGE_COUNT, CTA, paintPage, loadBookFonts } from './weftPages'

// The levitating leather notebook that floats over the plinth in the banking hall. Closed, it is the same object as before
// (gilt-tooled oxblood leather, the Blade glyph on the cover); scrolling opens it: it turns toward the viewer, the cover
// swings over, four leaves turn and the Weft case study (weftPages.js) is written onto them. Everything is one scrubbed value,
// `timeline.bookC` (the chapter share, bookLife.js), so scrolling back closes it again. Dev: window.__bookC overrides it,
// window.__bookEm sets how much the paper glows.
//
// Built in a "page" frame (spine along y, page normal +z) and laid flat by the wrapper group (rotation.x = -90 deg).
const W = BOOK_W // page width, spine to fore-edge
const H = BOOK_H // page height
const T = 0.045 // closed thickness, boards included
const BOARD = 0.007
const LEAVES = 4
const PAGES = LEAVES * 2 + 1
const ZTOP = T / 2 - BOARD - 0.0012 // first leaf, lying on the stack
const ZLOW = -T / 2 + BOARD + 0.0012 // first leaf once turned, lying on the back board
const STEP = 0.0016
const PAPER_K = 0.26
const WEFT_URL = 'https://weft.getblade.ai'
const H_LEAF = H - 0.012
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const ss = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t) }
const lerp = (a, b, t) => a + (b - a) * t
const UP = new THREE.Vector3(0, 1, 0)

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
  const cta = useRef(false) // true while the last spread is open and written (the button is live)
  const glyph = useBladeGlyph(0.1)
  const tmp = useMemo(() => ({ cp: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), n: new THREE.Vector3(), q0: new THREE.Quaternion(), q1: new THREE.Quaternion(), e: new THREE.Euler() }), [])

  // one canvas per page (the leaf k shows page 2k+1 on its front and 2k+2 on its back; page 0 lines the cover)
  const pages = useMemo(
    () =>
      Array.from({ length: PAGES }, () => {
        const cv = document.createElement('canvas')
        cv.width = PW
        cv.height = PH
        const tex = new THREE.CanvasTexture(cv)
        tex.colorSpace = THREE.SRGBColorSpace
        tex.anisotropy = 16
        tex.generateMipmaps = true
        tex.minFilter = THREE.LinearMipmapLinearFilter
        return { cv, tex, rev: -1 }
      }),
    [],
  )
  useEffect(() => {
    let live = true
    loadBookFonts(BASE).then(() => { if (live) pages.forEach((p) => { p.rev = -1 }) })
    return () => { live = false }
  }, [pages])

  const mats = useMemo(() => {
    // The paper is UNLIT (MeshBasicMaterial): its colours and contrast are exactly what weftPages.js draws, whatever the hall lights do.
    // `PAPER_K` is the one brightness knob (the hall's exposure multiplies it; window.__bookEm overrides it while tuning).
    const paper = (map, extra) => new THREE.MeshBasicMaterial({ map, color: new THREE.Color(PAPER_K, PAPER_K, PAPER_K), ...extra })
    const edge = edgeTexture()
    // the last right-hand page is still blank: the same paper as the written ones (gutter shading included)
    const blank = document.createElement('canvas')
    blank.width = PW
    blank.height = PH
    paintPage(blank.getContext('2d'), 9, 0)
    const blankTex = new THREE.CanvasTexture(blank)
    blankTex.colorSpace = THREE.SRGBColorSpace
    const plain = paper(blankTex)
    return {
      edge: new THREE.MeshStandardMaterial({ map: edge, roughness: 0.88, color: '#efe3c6' }),
      plain,
      lining: paper(pages[0].tex),
      front: pages.map((p, i) => (i % 2 === 1 ? paper(p.tex) : null)),
      back: pages.map((p, i) => (i % 2 === 0 && i > 0 ? paper(p.tex, { side: THREE.BackSide }) : null)),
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

  const leafGeo = useMemo(() => {
    const Wl = W - 0.008, Hl = H - 0.012
    return Array.from({ length: LEAVES }, () => {
      const mk = (flip) => {
        const g = new THREE.PlaneGeometry(Wl, Hl, 16, 1)
        g.translate(Wl / 2, 0, 0)
        if (flip) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)) }
        return g
      }
      return { f: mk(false), b: mk(true), Wl }
    })
  }, [])

  // a leaf turning about the spine: it rises, curls and lies down on the other side
  const bendLeaf = (geo, Wl, f) => {
    const p = geo.attributes.position
    const n = 16
    const beta = Math.PI * f
    const curl = 0.9 * Math.sin(beta)
    let x = 0, z = 0
    for (let j = 0; j <= n; j++) {
      if (j > 0) { const bj = beta - curl * (j / n); x += (Wl / n) * Math.cos(bj); z += (Wl / n) * Math.sin(bj) }
      for (const row of [0, 1]) { const idx = j + row * (n + 1); p.setX(idx, x); p.setZ(idx, z) }
    }
    p.needsUpdate = true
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
    const u = clamp01((t - 0.32) / 0.68) * LEAVES
    for (let k = 0; k < LEAVES; k++) {
      const f = ss(0, 0.55, clamp01(u - k)) // flips in the first half of its slot, the second half is the dwell
      const lf = leaf.current[k]
      if (!lf) continue
      bendLeaf(leafGeo[k].f, leafGeo[k].Wl, f)
      bendLeaf(leafGeo[k].b, leafGeo[k].Wl, f)
      lf.position.z = lerp(ZTOP - k * STEP, ZLOW + k * STEP, f) + Math.sin(Math.PI * f) * 0.012
    }

    cta.current = t > 0.97 && !exiting

    // ---- the text: the spread that has just turned to is written in ----
    const dwell = (idx) => clamp01((u - idx - 0.55) / 0.4)
    const reveal = (pg) => {
      if (pg === 0) return ss(0.15, 0.27, t) // the inside of the cover is written as it opens
      if (pg === 1) return ss(0.19, 0.31, t) // the first right-hand page, under the cover
      const leafK = Math.floor((pg - 1) / 2)
      return dwell(pg % 2 === 1 ? leafK - 1 : leafK)
    }
    if (!exiting) {
      const em = window.__bookEm ?? PAPER_K
      for (let no = 0; no < PAGES; no++) {
        const p = pages[no]
        const r = Math.round(reveal(no) * 50) / 50
        if (r !== p.rev) {
          p.rev = r
          paintPage(p.cv.getContext('2d'), Math.min(no, PAGE_COUNT - 1), r)
          p.tex.needsUpdate = true
        }
        const mt = no % 2 === 1 ? mats.front[no] : no === 0 ? mats.lining : mats.back[no]
        if (mt) mt.color.setScalar(em)
      }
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
            <mesh rotation={[Math.PI / 2, 0, Math.PI / 2]} material={m.gilt}>
              <torusGeometry args={[T / 2 + 0.0006, 0.0018, 6, 24, Math.PI]} />
            </mesh>
          </group>
        ))}
        <mesh geometry={block.g} position={[W / 2 + 0.004, 0, block.z]} material={[mats.edge, mats.edge, mats.edge, mats.edge, mats.plain, mats.edge]} castShadow receiveShadow />

        {/* the front board hinges on the spine; its inside carries page 0 */}
        <group ref={cover} position={[0, 0, T / 2 - BOARD / 2]}>
          <RoundedBox args={[W, H, BOARD]} radius={0.003} smoothness={2} position={[W / 2, 0, 0]} material={m.leather} castShadow receiveShadow />
          <mesh position={[W / 2, 0, -BOARD / 2 - 0.0005]} rotation={[0, Math.PI, 0]} material={mats.lining}>
            <planeGeometry args={[W - 0.008, H - 0.012]} />
          </mesh>
          {/* gold tooling: double border and corner bosses */}
          {[inset, inset + 0.008].map((o, i) => (
            <group key={o} position={[W / 2, 0, ZC]}>
              <mesh position={[0, H / 2 - o, 0]} material={m.gilt}><boxGeometry args={[W - o * 2, tool * (i ? 0.5 : 1), 0.0012]} /></mesh>
              <mesh position={[0, -H / 2 + o, 0]} material={m.gilt}><boxGeometry args={[W - o * 2, tool * (i ? 0.5 : 1), 0.0012]} /></mesh>
              <mesh position={[W / 2 - o, 0, 0]} material={m.gilt}><boxGeometry args={[tool * (i ? 0.5 : 1), H - o * 2, 0.0012]} /></mesh>
              <mesh position={[-W / 2 + o, 0, 0]} material={m.gilt}><boxGeometry args={[tool * (i ? 0.5 : 1), H - o * 2, 0.0012]} /></mesh>
            </group>
          ))}
          {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => (
            <mesh key={`${sx}${sy}`} position={[W / 2 + sx * (W / 2 - inset), sy * (H / 2 - inset), ZC + 0.0006]} scale={[1, 1, 0.35]} material={m.gilt}>
              <sphereGeometry args={[0.006, 12, 8]} />
            </mesh>
          ))}
          {/* embossed Blade glyph in gold */}
          <mesh geometry={glyph} position={[W / 2 + 0.012, 0, ZC + 0.0001]} scale={[1, 1, 0.08]} material={m.gilt} castShadow />
        </group>

        {/* the leaves */}
        {leafGeo.map((geo, k) => (
          <group key={k} ref={(el) => (leaf.current[k] = el)} position={[0, 0, ZTOP - k * STEP]}>
            <mesh geometry={geo.f} material={mats.front[2 * k + 1]} frustumCulled={false} />
            <mesh geometry={geo.b} material={mats.back[2 * k + 2]} frustumCulled={false} />
            {/* the "Open weft.getblade.ai" button on the last written page: an invisible hit area over it (page px -> leaf metres) */}
            {k === LEAVES - 1 && (
              <mesh
                position={[-geo.Wl + (geo.Wl * (CTA.x + CTA.w / 2)) / PW, H_LEAF / 2 - (H_LEAF * (CTA.y + 60 + CTA.h / 2)) / PH, 0.0015]}
                onClick={(e) => { if (cta.current) { e.stopPropagation(); window.open(WEFT_URL, '_blank', 'noopener') } }}
                onPointerOver={() => { if (cta.current) document.body.style.cursor = 'pointer' }}
                onPointerOut={() => { document.body.style.cursor = '' }}
              >
                <planeGeometry args={[(geo.Wl * CTA.w) / PW, (H_LEAF * CTA.h) / PH]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
            )}
          </group>
        ))}
      </group>
    </group>
  )
}
