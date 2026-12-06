import { useEffect, useRef } from 'react'
import { timeline } from './timeline'

// CC BY 4.0 asks for visible credit. It sits quietly at the bottom left, only after the box (the sky island chapter).
const LINKS = [
  ['Box Of Secrets', 'nickheitzman', 'https://sketchfab.com/3d-models/box-of-secrets-c12a5fcd11b7457c820fbd3b441ae8f5'],
  ['Floating Islands', 'ItamarBN', 'https://sketchfab.com/3d-models/floating-islands-ed0cae6e05e545e9a333e0bbb2744b17'],
]

export default function Credits() {
  const ref = useRef()
  useEffect(() => {
    let raf, shown = false
    const tick = () => {
      const on = !!timeline.vortex
      if (on !== shown && ref.current) { shown = on; ref.current.style.opacity = on ? '0.7' : '0'; ref.current.style.pointerEvents = on ? 'auto' : 'none' }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <div
      ref={ref}
      style={{
        position: 'fixed', left: 20, bottom: 20, zIndex: 6, opacity: 0, pointerEvents: 'none', transition: 'opacity .8s ease',
        font: '500 10.5px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif', letterSpacing: '.02em', color: 'rgba(255,255,255,.92)',
        textShadow: '0 1px 6px rgba(20,30,50,.55)', maxWidth: 340,
      }}
    >
      3D models via Sketchfab, CC BY 4.0:{' '}
      {LINKS.map(([t, a, h], i) => (
        <span key={t}>
          {i ? ' · ' : ''}
          <a href={h} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2 }}>
            “{t}”
          </a>{' '}
          by {a}
        </span>
      ))}
    </div>
  )
}
