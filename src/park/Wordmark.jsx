import { useEffect, useRef } from 'react'
import DATA from './wordmarkData.js'
import { createReveal, DUR_IN, outExpo, smooth, clamp01 } from './revealGL.js'
import './hero.css'

// The opening wordmark ("Hello / Romeet / This side"), revealed with the Zero-style text shader (revealGL.js):
// in = a timed reveal (4 s, outExpo) once the film / scene is ready; out = the same shader run backwards, scrubbed
// by scroll. Lines: "Hello", "Romeet" (the omeet letters + the big script R), "This side".
const LINES = [
  { name: 'hello', from: 0, to: 4, delay: 0 },
  { name: 'romeet', from: 13, to: 18, delay: 0.3 },
  { name: 'this', from: 5, to: 12, delay: 0.6 },
]
const VB_W = 585.17
const VB_H = 291.36
const STAGGER_OUT = 0.12 //  fraction of the scroll range between lines
const EXIT_SCREENS = 1.0 //  the exit completes after this many screens of scrolling (slower than the colour coming back)

export default function Wordmark({ ready, onShow, onHide }) {
  const canvas = useRef(null)
  const api = useRef({ run: () => {} })
  const state = useRef({ t0: 0, shown: false, exit: 0, raf: 0, leaving: false })
  const cb = useRef({})
  cb.current = { onShow, onHide } // optional sound hooks: called as the lettering starts to appear / starts to leave
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  useEffect(() => {
    const cv = canvas.current
    const st = state.current
    const reveal = createReveal(cv, {
      viewW: VB_W,
      viewH: VB_H,
      lines: LINES.map((ln) => ({ paths: DATA.paths.slice(ln.from, ln.to + 1) })),
    })
    const draw = (now) => {
      const hidden = st.exit >= 1
      cv.style.visibility = hidden ? 'hidden' : 'visible'
      let busy = false
      const ps = LINES.map((ln, i) => {
        const since = st.shown ? (now - st.t0) / 1000 - ln.delay : -1
        if (st.shown && !still && since < DUR_IN) busy = true
        const pin = still ? (st.shown ? 1 : 0) : outExpo(clamp01(since / DUR_IN))
        const outT = clamp01((st.exit - i * STAGGER_OUT) / (1 - (LINES.length - 1) * STAGGER_OUT))
        return hidden ? 0 : pin * (1 - smooth(outT))
      })
      reveal.draw(ps)
      st.raf = busy ? requestAnimationFrame(draw) : 0
    }
    const run = () => {
      if (!st.raf) st.raf = requestAnimationFrame(draw)
    }
    api.current = { run }
    const onScroll = () => {
      st.exit = clamp01(scrollY / (innerHeight * EXIT_SCREENS))
      if (st.shown && !st.leaving && st.exit > 0.04) { st.leaving = true; cb.current.onHide?.() }
      else if (st.leaving && st.exit < 0.02) { st.leaving = false; cb.current.onShow?.([0]) }
      run()
    }
    const onResize = () => {
      reveal.build()
      onScroll()
    }
    onScroll()
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onResize, { passive: true })
    return () => {
      removeEventListener('scroll', onScroll)
      removeEventListener('resize', onResize)
      cancelAnimationFrame(st.raf)
      st.raf = 0
      reveal.dispose()
    }
  }, [still])

  useEffect(() => {
    if (!ready) return
    state.current.t0 = performance.now() + 250 // a beat after the loader lifts
    state.current.shown = true
    cb.current.onShow?.(LINES.map((ln) => ln.delay + 0.25)) // the reveal itself starts 250 ms from now
    api.current.run()
  }, [ready])

  return (
    <h1 className="story-hero" aria-label="Hello Romeet, this side">
      <canvas ref={canvas} className="story-hero__canvas" aria-hidden="true" />
    </h1>
  )
}
