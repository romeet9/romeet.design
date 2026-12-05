import { useEffect, useRef } from 'react'
import DATA from './hallTextData.js'
import { createReveal, DUR_IN, outExpo, smooth, clamp01 } from './revealGL.js'
import { timeline } from './timeline'
import { sfx } from './sound.js'
import './hero.css'

// The two text lockups inside the banking hall (Paper frames "Frame 2" and "Frame 3"), revealed with the same
// Zero-style text shader as the opening wordmark (revealGL.js). They are fixed on the screen, exactly where the Paper
// frames put them (the camera is fixed to the story: the cursor does not move the view), and triggered like Zero's text:
// a block APPEARS when the scroll progress crosses its `appearAt` (a timed reveal, 4 s outExpo, so it does not depend on
// how fast you scroll), and DISAPPEARS (0.3 s, the shader run backwards) when you pass its `disappearAt` or scroll back
// above `appearAt`. x / y / w are the lockup's position and width inside the 1710 x 1073 Paper frame.
const FRAME_W = 1710
const FRAME_H = 1073
const BLOCKS = [
  // "When I joined Blade dammm*": left, as you stand at the entrance and look around the hall
  { key: 'a', data: DATA.a, x: 234.19, y: 267.78, w: 385.14, appearAt: 0.872, disappearAt: 0.935 },
  // "Everything was Messedup / So, I had to help them !": centre, as you near the pedestal; stays to the end.
  // y is 38 px above the Paper frame (318) so it clears the book in the live scene
  { key: 'b', data: DATA.b, x: 587, y: 280, w: 536, appearAt: 0.945, disappearAt: 0.975 },
]
const DUR_OUT = 0.9 // s (Zero uses 0.3, slowed here)
const OUT_STAGGER = 0.1 // s between lines on the way out

const HIDDEN = 0
const SHOWN = 1 // appearing, then visible
const LEAVING = 3

export default function HallText() {
  const els = useRef([])
  const cvs = useRef([])

  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const blocks = BLOCKS.map((b, i) => {
      const cv = cvs.current[i]
      const reveal = createReveal(cv, {
        viewW: b.data.vw,
        viewH: b.data.vh,
        lines: b.data.lines.map((ln) => ({ paths: b.data.paths.slice(ln.from, ln.to + 1) })),
      })
      return { ...b, cv, el: els.current[i], reveal, state: HIDDEN, t0: 0, snap: [], ps: b.data.lines.map(() => 0), settled: true }
    })
    // a block starts to appear / starts to leave: restart its timer and play the matching swish
    const show = (b, now) => {
      b.state = SHOWN
      b.t0 = now
      b.settled = false
      if (!still) sfx.smudgeIn(b.data.lines.map((l) => l.delay))
    }
    const leave = (b, now) => {
      b.state = LEAVING
      b.t0 = now
      b.snap = b.ps.slice()
      b.settled = false
      sfx.smudgeOut()
    }
    let last = -1
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const now = performance.now()
      const p = timeline.p
      const fwd = p >= last
      last = p
      for (const b of blocks) {
        // Zero's trigger rules
        if (fwd) {
          if (b.state !== SHOWN && b.state !== LEAVING && p >= b.appearAt && p < b.disappearAt) { show(b, now) }
          else if (b.state === SHOWN && p >= b.disappearAt) { leave(b, now) }
          else if (b.state === LEAVING && p < b.disappearAt && p >= b.appearAt) { show(b, now) }
        } else if ((b.state === HIDDEN || b.state === LEAVING) && p < b.disappearAt && p >= b.appearAt) { show(b, now) }
        else if (b.state === SHOWN && p < b.appearAt) { leave(b, now) }
        if (b.settled) continue
        const s = (now - b.t0) / 1000
        let busy = false
        b.ps = b.data.lines.map((ln, i) => {
          if (b.state === SHOWN) {
            const k = (s - ln.delay) / DUR_IN
            if (k < 1) busy = true
            return still ? 1 : outExpo(clamp01(k))
          }
          const k = (s - i * OUT_STAGGER) / DUR_OUT
          if (k < 1) busy = true
          return (b.snap[i] ?? 0) * (1 - smooth(clamp01(k)))
        })
        if (b.state === LEAVING && !busy) { b.state = HIDDEN; b.ps = b.ps.map(() => 0) }
        b.el.style.visibility = b.state === HIDDEN ? 'hidden' : 'visible'
        b.reveal.draw(b.ps)
        if (!busy) b.settled = true
      }
    }
    const onResize = () => blocks.forEach((b) => { b.reveal.build(); b.reveal.draw(b.ps) })
    addEventListener('resize', onResize, { passive: true })
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      removeEventListener('resize', onResize)
      blocks.forEach((b) => b.reveal.dispose())
    }
  }, [])

  return (
    <>
      {BLOCKS.map((b, i) => (
        <div
          key={b.key}
          ref={(n) => { els.current[i] = n }}
          className="hall-text"
          aria-hidden="true"
          style={{
            left: `${(b.x / FRAME_W) * 100}vw`,
            top: `${(b.y / FRAME_H) * 100}vh`,
            width: `clamp(200px, ${(b.w / FRAME_W) * 100}vw, 92vw)`,
            visibility: 'hidden',
          }}
        >
          <canvas ref={(n) => { cvs.current[i] = n }} className="hall-text__canvas" style={{ aspectRatio: `${b.data.vw} / ${b.data.vh}` }} />
        </div>
      ))}
    </>
  )
}
