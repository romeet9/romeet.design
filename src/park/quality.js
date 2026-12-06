import { useSyncExternalStore } from 'react'

// Adaptive quality for the live page. Three tiers, from the full look down to a cheap one for weak GPUs.
//  - the starting tier comes from ?q=high|medium|low, else the last tier this tab settled on, else a guess from the
//    device (GPU name, cores, memory, phone);
//  - QualityMonitor (ParkCinematic.jsx) watches the real frame time and steps DOWN a tier when the page stays slow,
//    remembering it for the tab (it never steps back up, so the look does not flip-flop);
//  - ?perf shows a small fps / tier readout.
// The offline pre-render (window.__parkHQ) ignores all of this and keeps its own settings.
export const ORDER = ['high', 'medium', 'low']

export const TIERS = {
  // the full look (what the page always used to be)
  high: { dpr: [1, 1.2], shadow: 2048, ao: 'low', aoHalf: true, volume: true, bloomRes: 0.5, bloomLevels: 8, smaa: true, edgeBlur: true, shreds: 700, dust: 90 },
  // no sharpness change, but a cheaper AO, a smaller shadow map and a lighter bloom
  medium: { dpr: 1, shadow: 1024, ao: 'performance', aoHalf: true, volume: true, bloomRes: 0.35, bloomLevels: 6, smaa: true, edgeBlur: true, shreds: 450, dust: 60 },
  // weak GPUs and phones: no AO, no haze pass, a small bloom, no SMAA, and a lower render resolution
  low: { dpr: 0.75, shadow: 1024, ao: null, aoHalf: true, volume: false, bloomRes: 0.25, bloomLevels: 4, smaa: false, shreds: 260, dust: 40 },
}

const KEY = 'park:quality'
const safe = (fn, d) => {
  try { return fn() } catch { return d }
}

function gpuName() {
  return safe(() => {
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl') || c.getContext('experimental-webgl')
    if (!gl) return ''
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  }, '')
}

function guess() {
  const ua = navigator.userAgent || ''
  const phone = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 820)
  const gpu = gpuName()
  if (/SwiftShader|llvmpipe|Software|Basic Render/i.test(gpu)) return 'low'
  let score = 2 // 2 = high, 1 = medium, 0 = low
  if (phone) score -= 1
  if ((navigator.hardwareConcurrency || 8) <= 4) score -= 1
  if (navigator.deviceMemory && navigator.deviceMemory <= 4) score -= 1
  if (/Mali|Adreno|PowerVR|Intel.*(HD|UHD)|Intel\(R\) HD|Vega 3|Vega 8/i.test(gpu)) score -= 1
  return ORDER[2 - Math.max(0, Math.min(2, score))]
}

function initial() {
  const q = safe(() => new URLSearchParams(location.search).get('q'), null)
  if (q && TIERS[q]) return q
  const saved = safe(() => sessionStorage.getItem(KEY), null)
  if (saved && TIERS[saved]) return saved
  return guess()
}

let current = typeof window === 'undefined' ? 'high' : initial()
const subs = new Set()
export const getTier = () => current
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}

export function setTier(name) {
  if (!TIERS[name] || name === current) return
  current = name
  safe(() => sessionStorage.setItem(KEY, name))
  subs.forEach((f) => f())
}
// one tier cheaper; false when already on the cheapest
export function stepDown() {
  const i = ORDER.indexOf(current)
  if (i >= ORDER.length - 1) return false
  setTier(ORDER[i + 1])
  return true
}

export function useQuality() {
  const name = useSyncExternalStore(subscribe, getTier, () => 'high')
  return { name, ...TIERS[name] }
}
