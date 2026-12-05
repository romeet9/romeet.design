import { useEffect } from 'react'

// Drives the opening look from the scroll position: --hero is 1 at the very top (dark, monochrome, vignetted) and
// eases to 0 over the first 0.7 screen of scrolling (full colour). html.story-hero-on is only set while it matters,
// so the CSS filter on the film / canvas disappears completely once you are past it.
// the same value for the WebGL page, which applies the look in its post chain instead of a CSS filter
export const hero = { v: 1 }

export function useHeroScroll() {
  useEffect(() => {
    const root = document.documentElement
    const on = () => {
      const h = Math.min(1, Math.max(0, scrollY / (innerHeight * 0.7)))
      hero.v = 1 - h
      root.style.setProperty('--hero', (1 - h).toFixed(3))
      root.classList.toggle('story-hero-on', h < 1)
    }
    on()
    addEventListener('scroll', on, { passive: true })
    addEventListener('resize', on, { passive: true })
    return () => {
      removeEventListener('scroll', on)
      removeEventListener('resize', on)
      root.classList.remove('story-hero-on')
    }
  }, [])
}
