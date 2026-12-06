import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { timeline } from './timeline'
import { WALL } from './cases'
import { BASE } from './assets'
import { L, chapter, flipOf } from './islandPath'

// The case studies on the desk monitor. One material for the screen: it samples the board that is showing and the next one
// and cross-fades by the page turn's own progress (a pure function of scroll, so it is exactly reversible). Each board
// (A4 landscape, 2526 x 1785) is fitted inside the 16:9 screen; beyond its edges the edge pixels stretch, which reads as
// a clean margin for these boards. View 0 is a title page, then the boards in WALL order.

export const SCREEN_W = 0.598
export const SCREEN_H = 0.336

function titleTexture() {
  const W = 2048, H = Math.round((2048 * 1785) / 2526)
  const c = document.createElement('canvas')
  c.width = W; c.height = H
  const g = c.getContext('2d')
  g.fillStyle = '#f3f0e8'; g.fillRect(0, 0, W, H)
  const sans = '"Helvetica Neue", "Inter", Arial, sans-serif'
  g.fillStyle = '#15171c'; g.font = `500 30px ${sans}`
  try { g.letterSpacing = '5px' } catch (e) {}
  g.fillText('ROMEET', 120, 150)
  g.fillStyle = '#8b8d93'; g.fillText('PORTFOLIO', 120, 196)
  try { g.letterSpacing = '0px' } catch (e) {}
  g.fillStyle = '#15171c'; g.font = `600 250px ${sans}`; g.fillText('Blade AI', 112, H - 330)
  g.fillStyle = '#6d6f76'; g.font = `400 62px ${sans}`; g.fillText('Case studies', 124, H - 230)
  g.strokeStyle = '#15171c'; g.lineWidth = 3
  g.beginPath(); g.moveTo(124, H - 170); g.lineTo(W - 124, H - 170); g.stroke()
  g.fillStyle = '#8b8d93'; g.font = `400 32px ${sans}`; g.fillText('Scroll to read', 124, H - 110)
  g.textAlign = 'right'; g.fillText('01 / 05', W - 124, H - 110)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  const img = new Image()
  img.onload = () => { g.drawImage(img, W - 124 - 150, 100, 150, 150); t.needsUpdate = true }
  img.src = BASE + 'brand/blade-icon.svg'
  return t
}

export function useShowScreen(cfg) {
  const gl = useThree((s) => s.gl)
  const small = cfg.shreds < 400
  const o = useMemo(() => {
    const loader = new THREE.TextureLoader()
    const aniso = gl.capabilities.getMaxAnisotropy()
    const views = [titleTexture(), ...WALL.map((w) => loader.load(BASE + (small ? w.file : w.full || w.file)))]
    views.forEach((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso })
    const u = { uA: { value: views[0] }, uB: { value: views[1] }, uMix: { value: 0 }, uGain: { value: 1.0 }, uAsp: { value: SCREEN_W / SCREEN_H / (2526 / 1785) } }
    const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1)
    dummy.needsUpdate = true
    const m = new THREE.MeshBasicMaterial({ color: '#ffffff', map: dummy })
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u)
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uA; uniform sampler2D uB; uniform float uMix; uniform float uGain; uniform float uAsp;')
        .replace('#include <map_fragment>', `vec2 q = (vMapUv - 0.5) * vec2(uAsp, 1.0) + 0.5;
  vec3 sc = mix(texture2D(uA, q).rgb, texture2D(uB, q).rgb, uMix) * uGain;
  sc = mix(sc, sc * sc * (3.0 - 2.0 * sc), 0.45); // a gentle S-curve: deeper text, cleaner whites, so the page does not look milky
  diffuseColor.rgb *= sc;`)
    }
    m.customProgramCacheKey = () => 'show-screen'
    return { views, u, m }
  }, [gl, small])
  useEffect(() => () => { o.views.forEach((t) => t.dispose()); o.m.dispose() }, [o])
  useFrame(() => {
    const c = chapter(timeline.vortexU)
    const pg = Math.min(c.page, L)
    const i = Math.min(Math.floor(pg), L - 1)
    o.u.uA.value = o.views[i]
    o.u.uB.value = o.views[i + 1]
    o.u.uMix.value = flipOf(pg - i)
  })
  return o.m
}
