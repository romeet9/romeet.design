import { useEffect, useRef, useState } from 'react'
import { timeline } from './timeline'
import { CASES } from './cases'
import './case-cue.css'

// The cue under the lit banner: once the train door is open and the station has dimmed (timeline.spot), a pill
// appears saying what to click. The banner itself is clickable too (Station.jsx dispatches `park:case`).
//
// The pill is liquid glass, not a tinted rectangle:
//  - refraction: on Chromium the backdrop goes through an SVG filter whose displacement map is generated for the pill's
//    own size. Inside a bezel along the rim the surface is a convex lens, so the picture behind bends hardest at the
//    edge and not at all in the middle (Snell-style; red, green and blue bend by slightly different amounts, which
//    gives the coloured fringe of real glass). Safari / Firefox cannot refract a backdrop, so they get the frosted blur.
//  - light: a specular rim and a soft glow follow the cursor (or drift slowly when nobody is near).
//  - physics: damped springs. The pill leans toward the cursor, swells on hover, squashes on press and wobbles back.

const IS_CHROMIUM = typeof navigator !== 'undefined' && /Chrome\//.test(navigator.userAgent) && !/Edg\/|OPR\//.test(navigator.userAgent)

// signed distance to a rounded rect centred at the origin with half-size (hx, hy) and corner radius r
function sdRoundRect(px, py, hx, hy, r) {
  const qx = Math.abs(px) - (hx - r)
  const qy = Math.abs(py) - (hy - r)
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
}

// displacement map: R, G = direction * magnitude (0.5 = no shift). Magnitude follows a convex-lens bezel profile.
function displacementMap(w, h, bezel) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  const im = g.createImageData(w, h)
  const r = h / 2
  const e = 0.75
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5 - w / 2
      const py = y + 0.5 - h / 2
      const d = -sdRoundRect(px, py, w / 2, h / 2, r) // depth inside the edge, px
      let mx = 0.5
      let my = 0.5
      if (d >= 0 && d < bezel) {
        const k = 1 - d / bezel // 1 at the rim, 0 where the bezel ends
        const mag = k * k * (3 - 2 * k) // smooth lens slope
        // outward normal from the distance field's gradient
        const nx = sdRoundRect(px + e, py, w / 2, h / 2, r) - sdRoundRect(px - e, py, w / 2, h / 2, r)
        const ny = sdRoundRect(px, py + e, w / 2, h / 2, r) - sdRoundRect(px, py - e, w / 2, h / 2, r)
        const l = Math.hypot(nx, ny) || 1
        mx = 0.5 - 0.5 * (nx / l) * mag // sample from further inside: the rim magnifies the content behind
        my = 0.5 - 0.5 * (ny / l) * mag
      }
      const i = (y * w + x) * 4
      im.data[i] = mx * 255
      im.data[i + 1] = my * 255
      im.data[i + 2] = 128
      im.data[i + 3] = 255
    }
  }
  g.putImageData(im, 0, 0)
  return c.toDataURL()
}

export default function CaseCue() {
  const el = useRef()
  const btn = useRef()
  const feMap = useRef()
  const [note, setNote] = useState('')
  const [dim, setDim] = useState({ w: 0, h: 0 })
  const c = CASES.designSystem
  const open = () => {
    if (c.href) window.open(c.href, '_blank', 'noopener')
    else {
      setNote('This case study opens in the next chapter.')
      setTimeout(() => setNote(''), 2600)
    }
  }

  // size of the pill -> displacement map (only when the size changes)
  useEffect(() => {
    const b = btn.current
    if (!b) return
    const measure = () => {
      const w = Math.round(b.offsetWidth)
      const h = Math.round(b.offsetHeight)
      if (w && h) setDim((d) => (d.w === w && d.h === h ? d : { w, h }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(b)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (!IS_CHROMIUM || !dim.w || !feMap.current) return
    const url = displacementMap(dim.w, dim.h, Math.min(dim.h * 0.24, 13))
    feMap.current.setAttribute('href', url)
  }, [dim])

  useEffect(() => {
    const h = () => timeline.spot > 0.5 && open()
    window.addEventListener('park:case', h)

    // ---- light + springs ----
    const st = {
      px: 0, py: 0, near: 0, hover: false, down: false,
      sx: 1, sy: 1, vsx: 0, vsy: 0, tx: 0, ty: 0, vtx: 0, vty: 0, nx: 0, ny: 0, // squash springs, lean springs
      ang: 200, lx: 0.5, ly: 0.2, // light angle (deg), light position (0..1 across the pill)
    }
    const onMove = (e) => {
      const b = btn.current
      if (!b) return
      const r = b.getBoundingClientRect()
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      st.px = e.clientX - cx
      st.py = e.clientY - cy
      const dx = Math.max(Math.abs(st.px) - r.width / 2, 0)
      const dy = Math.max(Math.abs(st.py) - r.height / 2, 0)
      st.near = Math.max(0, 1 - Math.hypot(dx, dy) / 160) // 0 far .. 1 on the pill
      st.hover = dx === 0 && dy === 0
      st.lx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
      st.ly = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    }
    const down = () => (st.down = true)
    const up = () => (st.down = false)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerdown', down)
    window.addEventListener('pointerup', up)

    let raf
    let last = performance.now()
    const spring = (x, v, target, k, d, dt) => {
      const a = -k * (x - target) - d * v
      v += a * dt
      return [x + v * dt, v]
    }
    const tick = (now) => {
      const dt = Math.min(0.033, (now - last) / 1000)
      last = now
      const s = timeline.spot
      const o = Math.max(0, (s - 0.6) / 0.4)
      const root = el.current
      if (root) {
        root.style.setProperty('--o', String(o))
        root.style.pointerEvents = s > 0.9 ? 'auto' : 'none'
        root.style.visibility = o > 0.001 ? 'visible' : 'hidden'
        if (o > 0.001) {
          // squash & stretch: hover swells it, a press flattens it and widens it, release overshoots (underdamped)
          const tsx = st.down && st.hover ? 1.07 : st.hover ? 1.045 : 1 + 0.012 * st.near
          const tsy = st.down && st.hover ? 0.9 : st.hover ? 1.045 : 1 + 0.012 * st.near
          ;[st.sx, st.vsx] = spring(st.sx, st.vsx, tsx, 260, 11, dt)
          ;[st.sy, st.vsy] = spring(st.sy, st.vsy, tsy, 260, 11, dt)
          // lean toward the cursor (magnetic), softly
          const ttx = st.near > 0 ? Math.max(-14, Math.min(14, st.px * 0.1)) * st.near : 0
          const tty = st.near > 0 ? Math.max(-8, Math.min(8, st.py * 0.1)) * st.near : 0
          ;[st.tx, st.vtx] = spring(st.tx, st.vtx, ttx, 120, 14, dt)
          ;[st.ty, st.vty] = spring(st.ty, st.vty, tty, 120, 14, dt)
          // light: follows the cursor when it is near, otherwise drifts slowly across the glass
          const t = now / 1000
          const driftX = 0.5 + 0.38 * Math.sin(t * 0.55)
          const driftY = 0.3 + 0.1 * Math.sin(t * 0.8)
          st.nx += ((st.near > 0.05 ? st.lx : driftX) - st.nx) * Math.min(1, dt * 7)
          st.ny += ((st.near > 0.05 ? st.ly : driftY) - st.ny) * Math.min(1, dt * 7)
          // rim highlight sits on the side facing the light
          const a = (Math.atan2(st.ny - 0.5, (st.nx - 0.5) * 2.4) * 180) / Math.PI + 90
          st.ang += ((((a - st.ang + 540) % 360) - 180) * Math.min(1, dt * 9))
          const b = btn.current
          if (b) {
            b.style.transform = `translate(${st.tx.toFixed(2)}px, ${st.ty.toFixed(2)}px) scale(${st.sx.toFixed(4)}, ${st.sy.toFixed(4)})`
            b.style.setProperty('--lx', `${(st.nx * 100).toFixed(1)}%`)
            b.style.setProperty('--ly', `${(st.ny * 100).toFixed(1)}%`)
            b.style.setProperty('--ang', `${st.ang.toFixed(1)}deg`)
            b.style.setProperty('--glow', String(0.55 + 0.45 * st.near + (st.down ? 0.3 : 0)))
          }
        }
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      window.removeEventListener('park:case', h)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointerup', up)
      cancelAnimationFrame(raf)
    }
  }, [])

  const fid = 'case-cue-refract'
  const S = 20 // refraction strength, px
  return (
    <div ref={el} className="case-cue" style={{ pointerEvents: 'none', visibility: 'hidden', '--o': 0 }}>
      {IS_CHROMIUM && dim.w > 0 && (
        <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
          <filter id={fid} filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width={dim.w} height={dim.h} colorInterpolationFilters="sRGB">
            <feImage ref={feMap} x="0" y="0" width={dim.w} height={dim.h} preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={S} xChannelSelector="R" yChannelSelector="G" result="dR" />
            <feColorMatrix in="dR" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="R" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={S * 0.92} xChannelSelector="R" yChannelSelector="G" result="dG" />
            <feColorMatrix in="dG" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="G" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={S * 0.84} xChannelSelector="R" yChannelSelector="G" result="dB" />
            <feColorMatrix in="dB" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="B" />
            <feBlend in="R" in2="G" mode="screen" result="RG" />
            <feBlend in="RG" in2="B" mode="screen" />
          </filter>
        </svg>
      )}
      <button
        ref={btn}
        type="button"
        onClick={open}
        className="lg"
        style={IS_CHROMIUM ? { '--lg-filter': `url(#${fid})` } : undefined}
      >
        <span className="lg-glass" aria-hidden="true" />
        {IS_CHROMIUM && <span className="lg-lens" aria-hidden="true" />}
        <span className="lg-glow" aria-hidden="true" />
        <span className="lg-rim" aria-hidden="true" />
        <svg className="case-cue-star" viewBox="0 0 24 24" aria-hidden="true">
          <defs>
            <linearGradient id="cue-star" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffe89a" />
              <stop offset="1" stopColor="#f2b73a" />
            </linearGradient>
          </defs>
          <path d="M12 1.5c.9 5.6 4.9 9.6 10.5 10.5-5.6.9-9.6 4.9-10.5 10.5-.9-5.6-4.9-9.6-10.5-10.5C7.1 11.1 11.1 7.1 12 1.5z" fill="url(#cue-star)" />
        </svg>
        <span className="case-cue-text">{c.cta} <em>{c.title}</em></span>
        <span className="case-cue-arrow">→</span>
      </button>
      {note && <p>{note}</p>}
    </div>
  )
}
