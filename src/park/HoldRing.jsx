import { useEffect, useRef } from 'react'
import { hold } from './holdLife'
import './hold.css'

// The hold prompt: the words "Hold space" at the bottom centre of the screen (no ring any more). Holding the space bar fills the
// hold (holdLife.js); a press that starts on the box works too (an invisible hit area over it) for touch screens and mice.
// One DOM element driven from a requestAnimationFrame loop, no React state. The colour follows hold.q (warm white -> red).
const lerp = (a, b, t) => a + (b - a) * t

export default function HoldRing() {
  const root = useRef()
  const hit = useRef()
  useEffect(() => {
    const el = root.current
    const area = hit.current
    let raf = 0
    let vis = 0
    const frame = () => {
      raf = requestAnimationFrame(frame)
      const on = hold.armed && hold.ok && !hold.done
      vis += ((on ? 1 : 0) - vis) * (on ? 0.05 : 0.14) // fades in slowly once you have arrived, out quickly once it is done
      el.style.opacity = vis < 0.01 ? '0' : String(vis * (hold.down ? 1 : 0.72))
      el.classList.toggle('down', hold.down)
      const q = hold.r // the red build (the quake itself starts on press)
      el.style.setProperty('--c', `${Math.round(lerp(255, 255, q))}, ${Math.round(lerp(238, 84, q))}, ${Math.round(lerp(214, 62, q))}`)
      // the invisible hit area follows the box
      const d = Math.max(120, hold.sr * 2.6)
      area.style.pointerEvents = hold.armed && !hold.done ? 'auto' : 'none'
      area.style.width = area.style.height = d + 'px'
      area.style.transform = `translate(${hold.sx - d / 2}px, ${hold.sy - d / 2}px)`
    }
    frame()
    const key = (e) => e.code === 'Space' || e.key === ' '
    const keydown = (e) => {
      if (!key(e) || !hold.armed || hold.done) return
      if (e.target && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(e.target.tagName)) return
      e.preventDefault() // the space bar must not scroll the page while it is the hold button
      hold.down = true
    }
    const keyup = (e) => { if (key(e)) hold.down = false }
    const blur = () => { hold.down = false }
    const press = (e) => {
      if (!hold.armed || hold.done) return
      e.preventDefault()
      try { area.setPointerCapture(e.pointerId) } catch (err) { /* ignore */ }
      hold.down = true
    }
    const release = () => { hold.down = false }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', keyup)
    window.addEventListener('blur', blur)
    area.addEventListener('pointerdown', press)
    area.addEventListener('pointerup', release)
    area.addEventListener('pointercancel', release)
    area.addEventListener('lostpointercapture', release)
    area.addEventListener('contextmenu', (e) => e.preventDefault())
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', keyup)
      window.removeEventListener('blur', blur)
      area.removeEventListener('pointerdown', press)
      area.removeEventListener('pointerup', release)
      area.removeEventListener('pointercancel', release)
      area.removeEventListener('lostpointercapture', release)
    }
  }, [])
  return (
    <>
      <div ref={hit} className="hold-hit" />
      <div ref={root} className="hold-text" aria-live="polite">Hold space</div>
    </>
  )
}
