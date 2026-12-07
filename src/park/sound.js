import { useSyncExternalStore } from 'react'
import { BEAT } from './CameraRig'
import { BANK } from './layout'
import { createEngine } from './soundEngine.js'

// The page's sound: a singleton around the synthesised engine (soundEngine.js).
// Browsers only allow audio after a user gesture, so the AudioContext is created on the first click / key press / tap
// (or the sound button) and the sound then follows the scroll. The choice to mute is remembered.
// Nothing runs for the offline pre-render (window.__parkHQ).
const OFF = typeof window === 'undefined' || !!window.__parkHQ
const KEY = 'park:sound'
const read = () => {
  try { return localStorage.getItem(KEY) === 'off' } catch { return false }
}
// true: also swish while text arrives. Default: only when it leaves (opening wordmark and hall lockups).
const SMUDGE_ON_ENTRY = false
let state = { muted: read(), running: false }
let ctx = null
let engine = null
const subs = new Set()
const emit = (patch) => {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}

function ensure() {
  if (ctx || OFF) return !!ctx
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return false
  try {
    ctx = new AC({ latencyHint: 'interactive' })
    engine = createEngine(ctx, { beats: BEAT })
  } catch (e) {
    console.warn('[park] audio unavailable', e)
    ctx = null
    engine = null
    return false
  }
  ctx.addEventListener?.('statechange', () => emit({ running: ctx.state === 'running' && !state.muted }))
  return true
}

function resume() {
  if (!ensure()) return
  engine.setMaster(state.muted ? 0 : 1, 0.05)
  if (state.muted) return
  ctx.resume().then(() => emit({ running: ctx.state === 'running' }), () => {})
}

const gesture = () => {
  if (OFF || state.muted) return
  if (!ctx || ctx.state !== 'running') resume()
  if (ctx && ctx.state === 'running') {
    ;['pointerdown', 'keydown', 'touchend', 'click'].forEach((e) => removeEventListener(e, gesture, true))
    emit({ running: true })
  }
}
if (!OFF) {
  ;['pointerdown', 'keydown', 'touchend', 'click'].forEach((e) => addEventListener(e, gesture, true))
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    if (document.hidden) ctx.suspend?.()
    else if (!state.muted) ctx.resume?.()
  })
}

export const sfx = {
  // the sound button: start if waiting for a gesture, otherwise mute / unmute
  toggle() {
    if (OFF) return
    if (!state.running && !state.muted) {
      resume()
      return
    }
    const muted = !state.muted
    try { localStorage.setItem(KEY, muted ? 'off' : 'on') } catch { /* private mode */ }
    emit({ muted, running: muted ? false : state.running })
    if (muted) {
      engine?.setMaster(0, 0.05)
      setTimeout(() => { if (state.muted) ctx?.suspend?.() }, 400)
    } else {
      resume()
      addEventListener('pointerdown', gesture, true)
    }
  },
  // every frame, from inside the canvas: where the camera is and what the story is doing
  update(frame) {
    if (!engine || !state.running) return
    engine.update({ ...frame, facade: BANK.x - frame.x })
  },
  smudgeIn(delays) {
    if (!SMUDGE_ON_ENTRY) return // the swish plays when the text goes away, not when it arrives
    if (engine && state.running) engine.smudgeIn(delays)
  },
  smudgeOut() {
    if (engine && state.running) engine.smudgeOut()
  },
  // the hold on the box: a key touches / slides / seats / turns (stage 0..3), and the glass breaks
  key(stage, level = 1) {
    if (engine && state.running) engine.keySound(stage, level)
  },
  glass() {
    if (engine && state.running) engine.glassSound()
  },
}

export function useSound() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state, () => state)
}
