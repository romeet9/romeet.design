// Procedural sound for the park story: no audio files, everything is synthesised with the Web Audio API and shaped
// by simple physics so it sits in the scene:
//  - birds are real 3D sources (HRTF panner, inverse-distance law, air absorption that dulls them with distance) placed
//    around the listener, so they pass by and turn with the camera as you walk and look around;
//  - outdoors the bank's flat facade throws back one echo whose delay is 2 x distance / 343 m/s (it shortens as you
//    walk toward it), and the avenue adds a short street-canyon tail;
//  - footsteps are modal impacts (a burst of noise ringing a few resonant modes of the surface: asphalt, stone steps,
//    marble), harder and brighter the faster you move, heel then toe, and they ring through the space you are in;
//  - the banking hall (22 x 34 x 16 m, hard stone) gets a reverb built from its own geometry: first reflections from
//    the walls / floor / ceiling at their true delays, then a diffuse tail that decays faster in the highs (air + stone);
//  - the white-out is a glow swell driven straight by the on-screen flash; the book is a spell: bright glass bells,
//    a rising shimmer and sparkles, with an enchanted hum that grows as you come close.
// createEngine(ctx, { beats }) needs only an AudioContext (or an OfflineAudioContext, which is how it is tested).

const C = 343 // speed of sound, m/s
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const sstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}
const rand = (a, b) => a + Math.random() * (b - a)
const irand = (a, b) => Math.floor(rand(a, b + 1))
const pick = (a) => a[Math.floor(Math.random() * a.length)]

function makeNoise(ctx, seconds) {
  const n = Math.floor(ctx.sampleRate * seconds)
  const b = ctx.createBuffer(1, n, ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1
  return b
}

// Impulse response of the banking hall from its geometry (see the header). rt = RT60 for lows / mids / highs (s).
// Sabine: RT60 = 0.161 V / A, V = 22 x 34 x 16 = 11968 m3, A ~ 0.2 x 3288 m2 of hard stone -> ~2.9 s mid; the lows
// ring longer and the highs die sooner (air absorption).
function hallIR(ctx, { w = 22, l = 34, h = 16, rt = [4.0, 2.9, 1.5] } = {}) {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * Math.max(...rt) * 1.05)
  const buf = ctx.createBuffer(2, len, sr)
  // first reflections for a listener 1.6 m up near the middle: path lengths to the six surfaces (image sources)
  const paths = [2 * (w / 2), 2 * (w / 2) + 1.5, 2 * 14, 2 * 20, 2 * 1.6, 2 * (h - 1.6)]
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let lo = 0
    let mid2 = 0
    for (let i = 0; i < len; i++) {
      const t = i / sr
      const x = Math.random() * 2 - 1
      lo += (x - lo) * 0.04 //     low band: a one-pole low pass of the noise
      mid2 += (x - mid2) * 0.5 //  everything below ~half the sample rate / 4 ...
      const hi = x - mid2 //        ... so this is the high band (a simple high pass)
      const mid = mid2 - lo //     and this the mid band in between
      const g = (r) => Math.exp((-6.91 * t) / r)
      const onset = sstep(0.025, 0.09, t) // the diffuse field builds up after the first reflections
      d[i] = (lo * 2.2 * g(rt[0]) + mid * 0.5 * g(rt[1]) + hi * 0.35 * g(rt[2])) * onset
    }
    paths.forEach((p, k) => {
      const i = Math.floor((p / C + (ch ? 0.0011 : 0)) * sr)
      if (i < len) d[i] += (ch ? -1 : 1) * (0.9 * 3) / (p + 2) * (1 - k * 0.04)
    })
  }
  return buf
}

// A short street-canyon tail for the avenue (buildings on both sides), quiet and dark
function streetIR(ctx, rt = 0.55) {
  const sr = ctx.sampleRate
  const len = Math.floor(sr * rt * 1.2)
  const buf = ctx.createBuffer(2, len, sr)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let lo = 0
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1
      lo += (x - lo) * 0.18
      d[i] = lo * Math.exp((-6.91 * (i / sr)) / rt)
    }
  }
  return buf
}

// Modes of each surface: [frequency Hz, Q, level, ring-down seconds]
const SURFACES = {
  asphalt: { modes: [[170, 3, 0.55, 0.1], [640, 2.2, 0.4, 0.065], [2200, 1.3, 0.3, 0.04]], thump: [135, 62, 0.3], stride: 0.72, scuff: 0.1 },
  stone: { modes: [[240, 6, 0.5, 0.16], [880, 5, 0.42, 0.1], [2400, 4, 0.3, 0.055], [4300, 3, 0.15, 0.03]], thump: [115, 58, 0.26], stride: 0.5, scuff: 0.04 },
  marble: { modes: [[320, 10, 0.45, 0.24], [1180, 12, 0.42, 0.16], [2900, 10, 0.34, 0.1], [5200, 8, 0.2, 0.06]], thump: [105, 55, 0.18], stride: 0.72, scuff: 0.02 },
}

export function createEngine(ctx, { beats, dest = ctx.destination } = {}) {
  const B = beats
  const noise = makeNoise(ctx, 4)

  // ---------- master + spaces ----------
  const out = ctx.createGain()
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -16
  comp.knee.value = 18
  comp.ratio.value = 3.5
  comp.attack.value = 0.01
  comp.release.value = 0.25
  out.connect(comp)
  comp.connect(dest)

  const hallIn = ctx.createGain()
  const hallConv = ctx.createConvolver()
  hallConv.buffer = hallIR(ctx)
  const hallOut = ctx.createGain()
  hallOut.gain.value = 0.55
  hallIn.connect(hallConv)
  hallConv.connect(hallOut)
  hallOut.connect(out)

  const streetIn = ctx.createGain()
  const streetConv = ctx.createConvolver()
  streetConv.buffer = streetIR(ctx)
  const streetOut = ctx.createGain()
  streetOut.gain.value = 0.3
  streetIn.connect(streetConv)
  streetConv.connect(streetOut)
  streetOut.connect(out)

  // the single echo off the bank facade
  const echoIn = ctx.createGain()
  const echoLP = ctx.createBiquadFilter()
  echoLP.type = 'lowpass'
  echoLP.frequency.value = 3200
  const echoDelay = ctx.createDelay(1)
  echoDelay.delayTime.value = 0.12
  const echoOut = ctx.createGain()
  echoOut.gain.value = 0
  echoIn.connect(echoLP)
  echoLP.connect(echoDelay)
  echoDelay.connect(echoOut)
  echoOut.connect(out)

  // a bus feeds the dry mix and the three spaces with its own send levels
  const bus = ({ dry = 1, street = 0, hall = 0, echo = 0 } = {}) => {
    const input = ctx.createGain()
    const mk = (amt, to) => {
      const g = ctx.createGain()
      g.gain.value = amt
      input.connect(g)
      g.connect(to)
      return g
    }
    return { input, dry: mk(dry, out), street: mk(street, streetIn), hall: mk(hall, hallIn), echo: mk(echo, echoIn) }
  }

  const buses = {
    birds: bus({ dry: 1, street: 0.35, echo: 0.35 }),
    asphalt: bus({ dry: 1, street: 0.3, echo: 0.55 }),
    stone: bus({ dry: 1, street: 0.3, echo: 0.5 }),
    marble: bus({ dry: 0.9, hall: 0.95 }),
    smudge: bus({ dry: 1, street: 0.08, hall: 0 }),
    glow: bus({ dry: 0.7, hall: 0.75 }),
    magic: bus({ dry: 0.6, hall: 1.0 }),
    ambient: bus({ dry: 1 }),
  }

  const noiseOnce = (t, dur) => {
    const s = ctx.createBufferSource()
    s.buffer = noise
    s.start(t, Math.random() * (noise.duration - dur - 0.1))
    s.stop(t + dur + 0.05)
    return s
  }
  const noiseLoop = () => {
    const s = ctx.createBufferSource()
    s.buffer = noise
    s.loop = true
    s.start(0, Math.random() * 3)
    return s
  }
  const biquad = (type, f, q = 0.7) => {
    const b = ctx.createBiquadFilter()
    b.type = type
    b.frequency.value = f
    b.Q.value = q
    return b
  }
  const pan = (v) => {
    const p = ctx.createStereoPanner()
    p.pan.value = v
    return p
  }
  // a click-free burst on a gain AudioParam: 0 -> peak over `a`, then an exponential ring-down over `d`
  const burst = (param, t, peak, a, d) => {
    param.setValueAtTime(0.0001, 0) // a fresh GainNode sits at 1 until its first event: keep it silent before the burst
    param.setValueAtTime(0.0001, t)
    param.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a)
    param.exponentialRampToValueAtTime(0.0001, t + a + d)
  }

  // ---------- ambience (always running, level set per frame) ----------
  const air = ctx.createGain() // soft outdoor air / distant city
  air.gain.value = 0
  const airSrc = noiseLoop()
  const airLP = biquad('lowpass', 650, 0.5)
  const airLP2 = biquad('lowpass', 320, 0.5)
  airSrc.connect(airLP)
  airLP.connect(airLP2)
  airLP2.connect(air)
  air.connect(buses.ambient.input)

  const room = ctx.createGain() // the hall's low room tone
  room.gain.value = 0
  const roomSrc = noiseLoop()
  const roomLP = biquad('lowpass', 150, 0.6)
  const roomLP2 = biquad('lowpass', 110, 0.6)
  roomSrc.connect(roomLP)
  roomLP.connect(roomLP2)
  roomLP2.connect(room)
  room.connect(buses.ambient.input)

  // ---------- white-out glow (driven by timeline.flash) ----------
  const glowPad = ctx.createGain()
  glowPad.gain.value = 0
  const padTrem = ctx.createGain()
  padTrem.gain.value = 0.85
  const tremLfo = ctx.createOscillator()
  const tremDepth = ctx.createGain()
  tremLfo.frequency.value = 0.17
  tremDepth.gain.value = 0.15
  tremLfo.connect(tremDepth)
  tremDepth.connect(padTrem.gain)
  tremLfo.start()
  ;[[110, 0.5], [164.81, 0.4], [220, 0.35], [329.63, 0.3], [440, 0.22], [659.25, 0.12]].forEach(([f, a], i) => {
    const o = ctx.createOscillator()
    o.type = i < 2 ? 'sine' : 'triangle'
    o.frequency.value = f
    o.detune.value = rand(-7, 7)
    const g = ctx.createGain()
    g.gain.value = a
    o.connect(g)
    g.connect(padTrem)
    o.start()
  })
  padTrem.connect(glowPad)
  glowPad.connect(buses.glow.input)

  const glowShim = ctx.createGain()
  glowShim.gain.value = 0
  ;[1318.51, 1760, 2637, 3520, 4186].forEach((f) => {
    const o = ctx.createOscillator()
    o.frequency.value = f
    const g = ctx.createGain()
    g.gain.value = 0.5
    const l = ctx.createOscillator()
    l.frequency.value = rand(0.1, 0.32)
    const ld = ctx.createGain()
    ld.gain.value = 0.5
    l.connect(ld)
    ld.connect(g.gain)
    l.start()
    o.connect(g)
    g.connect(glowShim)
    o.start()
  })
  glowShim.connect(buses.glow.input)

  const riserGain = ctx.createGain()
  riserGain.gain.value = 0
  const riserBP = biquad('bandpass', 250, 1.4)
  const riserSrc = noiseLoop()
  riserSrc.connect(riserBP)
  riserBP.connect(riserGain)
  riserGain.connect(buses.glow.input)

  // ---------- the book: an enchanted hum that grows as you come close ----------
  const enchant = ctx.createGain()
  enchant.gain.value = 0
  ;[261.63, 392, 523.25, 783.99, 1046.5].forEach((f, i) => {
    const o = ctx.createOscillator()
    o.type = 'triangle'
    o.frequency.value = f
    o.detune.value = rand(-9, 9)
    const g = ctx.createGain()
    g.gain.value = [0.5, 0.35, 0.3, 0.2, 0.12][i]
    const l = ctx.createOscillator()
    l.frequency.value = rand(0.2, 0.6)
    const ld = ctx.createGain()
    ld.gain.value = g.gain.value * 0.5
    l.connect(ld)
    ld.connect(g.gain)
    l.start()
    o.connect(g)
    g.connect(enchant)
    o.start()
  })
  enchant.connect(buses.magic.input)

  // ---------- one-shot voices ----------
  const prims = {
    // a bird: 1-3D source at `at`, listener-relative HRTF, air absorption by distance
    bird(t, vol, at, listenerPos) {
      const dist = Math.hypot(at[0] - listenerPos[0], at[1] - listenerPos[1], at[2] - listenerPos[2])
      let panner
      try {
        panner = ctx.createPanner()
        panner.panningModel = 'HRTF'
        panner.distanceModel = 'inverse'
        panner.refDistance = 10
        panner.rolloffFactor = 1.1
        panner.maxDistance = 200
        if (panner.positionX) {
          panner.positionX.value = at[0]
          panner.positionY.value = at[1]
          panner.positionZ.value = at[2]
        } else panner.setPosition(at[0], at[1], at[2])
      } catch {
        panner = pan(rand(-0.8, 0.8))
      }
      const absorb = biquad('lowpass', Math.max(2600, 15000 / (1 + dist / 14)), 0.5) // high frequencies die with distance
      absorb.connect(panner)
      panner.connect(buses.birds.input)
      const kind = pick(['tweet', 'tweet', 'cheep', 'warble', 'trill'])
      const f0 = rand(2600, 4200)
      const notes = []
      if (kind === 'tweet') {
        const n = irand(3, 6)
        for (let k = 0; k < n; k++) notes.push({ dt: k * 0.13, f0: f0 * rand(0.97, 1.03), f1: f0 * 1.3, d: 0.075 })
      } else if (kind === 'cheep') {
        const n = irand(1, 3)
        for (let k = 0; k < n; k++) notes.push({ dt: k * 0.2, f0: f0 * 1.4, f1: f0 * 0.85, d: 0.11 })
      } else if (kind === 'warble') {
        const n = irand(10, 18)
        let f = f0
        for (let k = 0; k < n; k++) {
          f = Math.min(5200, Math.max(2200, f * rand(0.85, 1.18)))
          notes.push({ dt: k * 0.055, f0: f, f1: f * rand(0.92, 1.1), d: 0.042 })
        }
      } else {
        const n = irand(8, 14)
        for (let k = 0; k < n; k++) notes.push({ dt: k * 0.04, f0: f0, f1: f0 * 1.06, d: 0.028 })
      }
      notes.forEach((n) => {
        const tt = t + n.dt
        const o = ctx.createOscillator()
        o.type = 'sine'
        o.frequency.setValueAtTime(n.f0, tt)
        o.frequency.exponentialRampToValueAtTime(n.f1, tt + n.d)
        const o2 = ctx.createOscillator() // a faint octave for the bird's brightness
        o2.type = 'sine'
        o2.frequency.setValueAtTime(n.f0 * 2, tt)
        o2.frequency.exponentialRampToValueAtTime(n.f1 * 2, tt + n.d)
        const g = ctx.createGain()
        const g2 = ctx.createGain()
        g2.gain.value = 0.18
        burst(g.gain, tt, vol, Math.min(0.012, n.d * 0.3), n.d)
        o.connect(g)
        o2.connect(g2)
        g2.connect(g)
        g.connect(absorb)
        o.start(tt)
        o2.start(tt)
        o.stop(tt + n.d + 0.06)
        o2.stop(tt + n.d + 0.06)
      })
    },

    // one footstep: heel then toe, each a noise burst ringing the surface's modes. speed (m/s) = how hard / bright.
    footstep(t, surface, speed, foot) {
      const S = SURFACES[surface]
      const dest = buses[surface].input
      const p = pan(foot * 0.12)
      p.connect(dest)
      const hard = clamp01(0.28 + 0.1 * speed) // impact energy
      const bright = clamp01(speed / 3) // faster = more of the high modes
      const gap = Math.min(0.11, Math.max(0.05, 0.11 - 0.012 * speed)) // faster walking: heel and toe closer together
      ;[0, gap].forEach((dt, k) => {
        const tt = t + dt
        const lvl = hard * 2.6 * (k ? 0.55 : 1) * rand(0.85, 1.1) // x2.6: one footfall peaks around 0.3
        S.modes.forEach(([f, q, a, ring], mi) => {
          const src = noiseOnce(tt, 0.02)
          const g0 = ctx.createGain()
          g0.gain.setValueAtTime(1, tt)
          g0.gain.linearRampToValueAtTime(0, tt + 0.012) // the 12 ms contact
          const bp = biquad('bandpass', f * rand(0.96, 1.04) * (k ? 1.12 : 1), q)
          const g = ctx.createGain()
          const modeGain = a * (mi >= 2 ? 0.4 + 0.6 * bright : 1)
          burst(g.gain, tt, lvl * modeGain * 1.6, 0.002, ring * (0.8 + 0.4 * hard))
          src.connect(g0)
          g0.connect(bp)
          bp.connect(g)
          g.connect(p)
        })
        // the body of the footfall
        const th = ctx.createOscillator()
        th.frequency.setValueAtTime(S.thump[0], tt)
        th.frequency.exponentialRampToValueAtTime(S.thump[1], tt + 0.07)
        const tg = ctx.createGain()
        burst(tg.gain, tt, lvl * S.thump[2] * (k ? 0.5 : 1), 0.003, 0.09)
        th.connect(tg)
        tg.connect(p)
        th.start(tt)
        th.stop(tt + 0.14)
        // grit under the sole
        if (S.scuff > 0) {
          const sc = noiseOnce(tt, 0.06)
          const hp = biquad('highpass', 2800, 0.7)
          const sg = ctx.createGain()
          burst(sg.gain, tt + 0.004, lvl * S.scuff, 0.004, 0.04)
          sc.connect(hp)
          hp.connect(sg)
          sg.connect(p)
        }
      })
    },

    // ONE soft swish: a single breath of noise through a band that glides (dir 1 up, dir -1 down), smooth bell-shaped
    // loudness, no rattle. An airy upper band rides the same noise so it stays one coherent gesture.
    smudge(t, { dur = 1.0, level = 0.5, dir = 1, panFrom = -0.3, panTo = 0.3 } = {}) {
      const src = noiseOnce(t, dur)
      const soft = biquad('lowpass', 7000, 0.5)
      src.connect(soft)
      const p = pan(panFrom)
      p.pan.setValueAtTime(panFrom, t)
      p.pan.linearRampToValueAtTime(panTo, t + dur)
      p.connect(buses.smudge.input)
      const env = new Float32Array(96)
      for (let i = 0; i < env.length; i++) {
        const x = i / (env.length - 1)
        env[i] = Math.pow(Math.sin(Math.PI * Math.pow(x, 0.75)), 2.2) // quick-ish rise, long soft fall
      }
      const band = (f0, f1, q, vol) => {
        const bp = biquad('bandpass', dir > 0 ? f0 : f1, q)
        bp.frequency.setValueAtTime(dir > 0 ? f0 : f1, t)
        bp.frequency.exponentialRampToValueAtTime(dir > 0 ? f1 : f0, t + dur)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, 0)
        g.gain.setValueCurveAtTime(env.map((v) => v * vol), t, dur)
        soft.connect(bp)
        bp.connect(g)
        g.connect(p)
      }
      band(380, 2400, 0.9, level * 0.55) // the swish
      band(1500, 5200, 1.1, level * 0.14) // a little air on top, same sweep
    },

    // a key going into the box (stage 0..3): 0 the key touches the lock, 1 it slides home, 2 it seats with a clunk, 3 the lock turns and
    // catches (a double click). All short metal: modal rings on a noise tick, a low thump for the weight of the box.
    key(t, stage, level = 1) {
      const to = buses.marble.input
      const tick = (tt, f, q, vol, dur) => {
        const src = noiseOnce(tt, dur + 0.02)
        const bp = biquad('bandpass', f, q)
        const g = ctx.createGain()
        burst(g.gain, tt, vol * level, 0.0015, dur)
        src.connect(bp); bp.connect(g); g.connect(to)
      }
      const ring = (tt, f, vol, decay) => {
        ;[[1, 1], [2.32, 0.4], [3.87, 0.18]].forEach(([r, a]) => {
          const o = ctx.createOscillator()
          o.frequency.value = f * r * rand(0.995, 1.005)
          const g = ctx.createGain()
          burst(g.gain, tt, vol * a * level, 0.0015, decay / r)
          o.connect(g); g.connect(to)
          o.start(tt); o.stop(tt + decay / r + 0.08)
        })
      }
      if (stage === 0) { // a tiny scrape of metal on metal as the tip finds the hole
        const src = noiseOnce(t, 0.22)
        const bp = biquad('bandpass', 2600, 2.2)
        bp.frequency.setValueAtTime(2200, t)
        bp.frequency.exponentialRampToValueAtTime(3600, t + 0.2)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, 0)
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.05 * level, t + 0.06)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
        src.connect(bp); bp.connect(g); g.connect(to)
        tick(t, 5200, 3, 0.05, 0.02)
      } else if (stage === 1) { // sliding home: a longer, lower scrape that stops dead
        const src = noiseOnce(t, 0.2)
        const bp = biquad('bandpass', 1500, 1.6)
        bp.frequency.setValueAtTime(900, t)
        bp.frequency.exponentialRampToValueAtTime(2300, t + 0.18)
        const g = ctx.createGain()
        g.gain.setValueAtTime(0, 0)
        g.gain.setValueAtTime(0.0001, t)
        g.gain.linearRampToValueAtTime(0.07 * level, t + 0.14)
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
        src.connect(bp); bp.connect(g); g.connect(to)
      } else if (stage === 2) { // seated: the thump of the key hitting its stop, with the box ringing a little
        const o = ctx.createOscillator()
        o.frequency.setValueAtTime(130, t)
        o.frequency.exponentialRampToValueAtTime(52, t + 0.2)
        const g = ctx.createGain()
        burst(g.gain, t, 0.5 * level, 0.004, 0.26)
        o.connect(g); g.connect(to)
        o.start(t); o.stop(t + 0.32)
        tick(t, 3400, 1.4, 0.16, 0.05)
        ring(t, 1180, 0.05, 0.5)
        ring(t + 0.004, 1930, 0.03, 0.35)
      } else { // the turn: tk-tak, the pins falling and the bolt catching
        tick(t, 4200, 2, 0.2, 0.03)
        ring(t, 2400, 0.045, 0.22)
        tick(t + 0.045, 3000, 1.6, 0.22, 0.04)
        ring(t + 0.045, 1700, 0.05, 0.3)
        const o = ctx.createOscillator()
        o.frequency.setValueAtTime(95, t + 0.045)
        o.frequency.exponentialRampToValueAtTime(60, t + 0.2)
        const g = ctx.createGain()
        burst(g.gain, t + 0.045, 0.3 * level, 0.004, 0.18)
        o.connect(g); g.connect(to)
        o.start(t + 0.045); o.stop(t + 0.3)
      }
    },

    // the glass: a hard crack and a deep thump as the pane gives, a rush of air as the shards fly past, then glass tinkling
    // (inharmonic bells, bright and short, panned around), most of it in the first second
    glass(t) {
      const crack = noiseOnce(t, 0.5)
      const hp = biquad('highpass', 1800, 0.6)
      const g = ctx.createGain()
      burst(g.gain, t, 0.55, 0.002, 0.28)
      crack.connect(hp); hp.connect(g); g.connect(buses.marble.input)
      const body = ctx.createOscillator()
      body.frequency.setValueAtTime(95, t)
      body.frequency.exponentialRampToValueAtTime(34, t + 0.5)
      const bg = ctx.createGain()
      burst(bg.gain, t, 0.6, 0.006, 0.55)
      body.connect(bg); bg.connect(buses.glow.input)
      body.start(t); body.stop(t + 0.7)
      const air = noiseOnce(t + 0.05, 1.4)
      const abp = biquad('bandpass', 700, 0.7)
      abp.frequency.setValueAtTime(500, t + 0.05)
      abp.frequency.exponentialRampToValueAtTime(3400, t + 1.1)
      const ag = ctx.createGain()
      burst(ag.gain, t + 0.05, 0.16, 0.25, 1.0)
      air.connect(abp); abp.connect(ag); ag.connect(buses.smudge.input)
      for (let i = 0; i < 46; i++) {
        const tt = t + 0.01 + Math.pow(Math.random(), 1.7) * 2.1
        const f = rand(2300, 9500)
        const p = pan(rand(-0.9, 0.9))
        p.connect(buses.marble.input)
        prims.bell(tt, f, rand(0.012, 0.04), rand(0.12, 0.5), p)
      }
    },

    // the world swap at peak white: a low swell hit with a falling airy sweep and a soft bell
    boom(t) {
      const o = ctx.createOscillator()
      o.frequency.setValueAtTime(64, t)
      o.frequency.exponentialRampToValueAtTime(36, t + 1.4)
      const g = ctx.createGain()
      burst(g.gain, t, 0.25, 0.03, 1.6)
      o.connect(g)
      g.connect(buses.glow.input)
      o.start(t)
      o.stop(t + 1.8)
      const s = noiseOnce(t, 1.4)
      const bp = biquad('bandpass', 6000, 1.1)
      bp.frequency.setValueAtTime(6000, t)
      bp.frequency.exponentialRampToValueAtTime(350, t + 1.2)
      const sg = ctx.createGain()
      burst(sg.gain, t, 0.13, 0.05, 1.3)
      s.connect(bp)
      bp.connect(sg)
      sg.connect(buses.glow.input)
      ;[880, 1318.5].forEach((f, i) => prims.bell(t + 0.04 * i, f, 0.05, 2.6, buses.glow.input))
    },

    // a glass bell: three inharmonic partials with their own ring-downs
    bell(t, f, vol, decay, to) {
      ;[[1, 1, 1], [2.76, 0.35, 0.6], [5.4, 0.12, 0.35]].forEach(([r, a, dm]) => {
        const o = ctx.createOscillator()
        o.frequency.value = f * r
        const g = ctx.createGain()
        burst(g.gain, t, vol * a, 0.004, decay * dm)
        o.connect(g)
        g.connect(to)
        o.start(t)
        o.stop(t + decay * dm + 0.1)
      })
    },

    ping(t, f, vol, decay) {
      const o = ctx.createOscillator()
      o.frequency.value = f
      const g = ctx.createGain()
      const p = pan(rand(-0.9, 0.9))
      burst(g.gain, t, vol, 0.002, decay)
      o.connect(g)
      g.connect(p)
      p.connect(buses.magic.input)
      o.start(t)
      o.stop(t + decay + 0.05)
    },

    // the spell: a rising shimmer, an ascending run of glass bells, a bright chord, then falling sparkles
    magic(t, level = 1) {
      const sub = ctx.createOscillator()
      sub.frequency.setValueAtTime(130, t)
      sub.frequency.exponentialRampToValueAtTime(260, t + 0.9)
      const sg = ctx.createGain()
      burst(sg.gain, t, 0.07 * level, 0.7, 1.6)
      sub.connect(sg)
      sg.connect(buses.magic.input)
      sub.start(t)
      sub.stop(t + 2.4)
      const s = noiseOnce(t, 1.2)
      const bp = biquad('bandpass', 1500, 2)
      bp.frequency.setValueAtTime(1500, t)
      bp.frequency.exponentialRampToValueAtTime(9000, t + 0.95)
      const ng = ctx.createGain()
      burst(ng.gain, t, 0.07 * level, 0.8, 0.3)
      s.connect(bp)
      bp.connect(ng)
      ng.connect(buses.magic.input)
      ;[1046.5, 1174.7, 1318.5, 1568, 1760, 2093, 2349.3, 2637, 3136, 3520].forEach((f, i) => prims.bell(t + 0.15 + i * 0.055, f, 0.05 * level, 1.9, buses.magic.input))
      ;[1046.5, 1568, 2637].forEach((f, i) => prims.bell(t + 0.85 + i * 0.012, f, 0.075 * level, 3.4, buses.magic.input))
      for (let i = 0; i < 24; i++) {
        const tt = t + 0.9 + Math.pow(Math.random(), 1.6) * 2.6
        prims.ping(tt, rand(3200, 9000), rand(0.012, 0.03) * level, rand(0.18, 0.4))
      }
    },
  }

  // ---------- per-frame state ----------
  const st = {
    last: null,
    speed: 0,
    acc: 0,
    foot: 1,
    lastStep: -10,
    nextBird: 0.4,
    lastP: null,
    lastFlash: 0,
    bookFired: false,
    nextSpark: 0,
    interior: false,
    listener: [0, 1.7, 0],
  }

  const setListener = (x, y, z, fx, fy, fz) => {
    const L = ctx.listener
    if (L.positionX) {
      L.positionX.value = x
      L.positionY.value = y
      L.positionZ.value = z
      L.forwardX.value = fx
      L.forwardY.value = fy
      L.forwardZ.value = fz
      L.upX.value = 0
      L.upY.value = 1
      L.upZ.value = 0
    } else {
      L.setPosition(x, y, z)
      L.setOrientation(fx, fy, fz, 0, 1, 0)
    }
  }

  // f = { p, flash, interior, x, y, z, fx, fy, fz, dt, facade }; t = audio time (defaults to now)
  function update(f, t = ctx.currentTime) {
    st.interior = f.interior
    st.listener = [f.x, f.y, f.z]
    setListener(f.x, f.y, f.z, f.fx ?? 1, f.fy ?? 0, f.fz ?? 0)

    // ambience and spaces
    const outdoor = f.interior ? 0 : 1 - sstep(B.CLIMB_END - 0.02, B.ENTER_END - 0.01, f.p)
    air.gain.setTargetAtTime(0.03 * outdoor, t, 0.4)
    buses.birds.input.gain.setTargetAtTime(outdoor, t, 0.35)
    room.gain.setTargetAtTime(f.interior ? 0.07 * sstep(B.WHITE_END, B.FLASH_OUT_END, f.p) : 0, t, 0.5)
    buses.smudge.street.gain.setTargetAtTime(f.interior ? 0 : 0.25, t, 0.1)
    buses.smudge.hall.gain.setTargetAtTime(f.interior ? 0.5 : 0, t, 0.1)
    // the facade echo: delay = 2 d / c, quieter and later the farther you are
    const d = Math.max(4, f.facade ?? 30)
    echoDelay.delayTime.setTargetAtTime(Math.min(0.9, (2 * d) / C), t, 0.25)
    echoOut.gain.setTargetAtTime(f.interior ? 0 : 0.3 * Math.min(1, 14 / d), t, 0.3)

    // white-out glow, a pure function of the on-screen flash (so it follows the scroll in both directions)
    const fl = clamp01(f.flash)
    if (fl > 0.001 || st.lastFlash > 0.001) {
      const tc = fl >= st.lastFlash ? 0.12 : 0.4
      glowPad.gain.setTargetAtTime(0.16 * Math.pow(fl, 1.3), t, tc)
      glowShim.gain.setTargetAtTime(0.045 * Math.pow(fl, 1.8), t, tc)
      riserGain.gain.setTargetAtTime(0.1 * Math.pow(fl, 2.2), t, tc)
      riserBP.frequency.setTargetAtTime(250 + 4200 * fl * fl, t, 0.15)
    }
    st.lastFlash = fl
    // the world swap at peak white (forward only)
    if (st.lastP !== null && st.lastP < B.SWAP && f.p >= B.SWAP && f.p - st.lastP < 0.05) prims.boom(t)

    // the book: an enchanted hum that grows with proximity, and the spell the first time you come close
    const near = f.interior ? sstep(B.HALL_END - 0.06, B.HALL_END - 0.005, f.p) * (1 - sstep(B.HALL_END + 0.03, B.HALL_END + 0.13, f.p)) : 0 // fades as you walk away from the book
    enchant.gain.setTargetAtTime(0.04 * near, t, 0.5)
    if (near > 0.15 && t >= st.nextSpark) {
      prims.ping(t + 0.01, rand(2400, 8000), 0.012 + 0.025 * near, rand(0.2, 0.45))
      st.nextSpark = t + rand(0.25, 0.8) / (0.4 + near)
    }
    if (f.interior && !st.bookFired && f.p >= B.HALL_END - 0.015) {
      st.bookFired = true
      prims.magic(t)
    }
    if (f.p < B.HALL_END - 0.04) st.bookFired = false
    st.lastP = f.p

    // birds: random calls from random places around you (only outdoors)
    st.nextBird -= f.dt
    if (st.nextBird <= 0 && outdoor > 0.05) {
      const az = rand(0, Math.PI * 2)
      const el = rand(0.12, 0.6)
      const dist = rand(12, 48)
      const at = [f.x + Math.cos(az) * Math.cos(el) * dist, f.y + Math.sin(el) * dist, f.z + Math.sin(az) * Math.cos(el) * dist]
      prims.bird(t + 0.02, rand(0.22, 0.4), at, st.listener)
      if (Math.random() < 0.35) prims.bird(t + rand(0.3, 1.2), rand(0.15, 0.28), [at[0] + rand(-8, 8), at[1] + rand(-2, 4), at[2] + rand(-8, 8)], st.listener)
      st.nextBird = rand(1.4, 4.6)
    }

    // footsteps: one per stride of distance walked, on the surface under you
    if (st.last) {
      const dist = Math.hypot(f.x - st.last[0], f.y - st.last[1], f.z - st.last[2])
      if (dist < 2) {
        st.speed += (dist / Math.max(f.dt, 0.001) - st.speed) * 0.2
        const surface = f.p >= B.SWAP ? 'marble' : f.p >= B.WALK_END ? 'stone' : 'asphalt'
        if (st.speed > 0.25 && f.p < B.HALL_END + 0.002) st.acc += dist // no footsteps once the box takes over (the camera is carried, not walking)
        else st.acc = Math.min(st.acc, SURFACES[surface].stride * 0.4)
        if (st.acc >= SURFACES[surface].stride && t - st.lastStep > 0.17) {
          st.acc = 0
          st.lastStep = t
          st.foot = -st.foot
          prims.footstep(t + 0.005, surface, Math.min(st.speed, 4), st.foot)
        } else if (st.acc >= SURFACES[surface].stride) st.acc = SURFACES[surface].stride * 0.9 // too soon: wait out the gap
      }
    }
    st.last = [f.x, f.y, f.z]
  }

  // text: ONE soft swish when a lockup leaves. Anything asked while a swish is still sounding is dropped, so two
  // blocks leaving together (or a quick scroll back and forth) never stack into several swishes.
  let swishUntil = 0
  const swish = (t, o, len) => {
    if (t < swishUntil) return
    swishUntil = t + len * 0.9
    prims.smudge(t, o)
  }
  const smudgeIn = (delays = [0], t = ctx.currentTime) => swish(t + 0.02, { dur: 1.4, level: 1.0, dir: 1, panFrom: -0.3, panTo: 0.3 }, 1.4)
  const smudgeOut = (t = ctx.currentTime) => swish(t + 0.02, { dur: 1.0, level: 1.0, dir: -1, panFrom: 0.3, panTo: -0.3 }, 1.0)

  return {
    update,
    smudgeIn,
    smudgeOut,
    keySound: (stage, level = 1) => prims.key(ctx.currentTime + 0.01, stage, level),
    glassSound: () => prims.glass(ctx.currentTime + 0.01),
    prims,
    setMaster: (v, tc = 0.15) => out.gain.setTargetAtTime(v, ctx.currentTime, tc),
    reset: () => {
      st.last = null
      st.speed = 0
      st.acc = 0
    },
  }
}
