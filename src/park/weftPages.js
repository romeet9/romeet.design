// The pages of the book: case study 01, Weft (the Blade AI design system, weft.getblade.ai, v0.4.0).
// Every figure comes from the live Weft docs (colour, typography, tokens, naming, llms.txt pages). Each page is a list of
// "items"; the page's reveal (0..1, scrubbed by scroll) is shared between its items in order, so a page is written
// in: text appears character by character, swatches and diagrams fade in one after another.
export const PW = 1024
export const PH = 740
const PAPER_A = '#f6eedb'
const PAPER_B = '#ede1c5'
const INK = '#18181b'
const MUTED = '#5f5c55'
const FAINT = '#a89f8a'
const GOLD = '#8a5a1c'
const X0 = 72
const cl = (v) => Math.min(1, Math.max(0, v))
const sans = (w, s) => `${w} ${s}px Geist, "Helvetica Neue", Arial, sans-serif`
const mono = (w, s) => `${w} ${s}px "Geist Mono", ui-monospace, Menlo, monospace`
const serif = (s) => `600 ${s}px Cinzel, "Times New Roman", serif`

// Weft values (colour page)
const LIME = ['#F7FCEB', '#EEF8D6', '#DCF0AE', '#BFE672', '#A3CC52', '#86AD3A', '#688A2C', '#4F6924', '#3E521F', '#33441D', '#1A250B']
const ZINC = ['#FAFAFA', '#F4F4F5', '#E4E4E7', '#D4D4D8', '#9F9FA9', '#71717B', '#52525C', '#3F3F46', '#27272A', '#18181B', '#09090B']
const LIME300 = '#BFE672'
const ZINC1000 = '#09090B'

// text that is written in: characters appear in order, the next one fading in
function write(c, text, x, y, k, font, color, align = 'left') {
  if (k <= 0) return
  c.font = font
  c.fillStyle = color
  c.textAlign = 'left'
  let ax = x
  const full = c.measureText(text).width
  if (align === 'right') ax = x - full
  if (align === 'center') ax = x - full / 2
  const n = Math.floor(text.length * k)
  const frac = text.length * k - n
  c.globalAlpha = 1
  if (n > 0) c.fillText(text.slice(0, n), ax, y)
  if (n < text.length && frac > 0) {
    const w = n > 0 ? c.measureText(text.slice(0, n)).width : 0
    c.globalAlpha = frac
    c.fillText(text[n], ax + w, y)
    c.globalAlpha = 1
  }
}
function wrap(c, text, maxW, font) {
  c.font = font
  const out = []
  let line = ''
  for (const wd of text.split(' ')) {
    const t = line ? line + ' ' + wd : wd
    if (c.measureText(t).width > maxW && line) { out.push(line); line = wd } else line = t
  }
  if (line) out.push(line)
  return out
}
// a paragraph written line after line
function para(c, text, x, y, maxW, lh, k, font, color) {
  const lines = wrap(c, text, maxW, font)
  const total = lines.reduce((n, l) => n + l.length, 0)
  let shown = k * total
  lines.forEach((l, i) => {
    write(c, l, x, y + i * lh, cl(shown / l.length), font, color)
    shown -= l.length
  })
  return lines.length
}
const fade = (c, k, fn) => { if (k <= 0) return; c.save(); c.globalAlpha = cl(k); fn(); c.restore() }
const hair = (c, x, y, w, k, col = FAINT) => { if (k > 0) { c.fillStyle = col; c.fillRect(x, y, w * cl(k), 1.5) } }
const box = (c, x, y, w, h, fill, stroke) => {
  if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h) }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5) }
}
const tick = (c, x, y, col) => { c.strokeStyle = col; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 9, y + 10); c.lineTo(x + 26, y - 12); c.stroke() }
const cross = (c, x, y, col) => { c.strokeStyle = col; c.lineWidth = 4; c.beginPath(); c.moveTo(x, y - 12); c.lineTo(x + 20, y + 8); c.moveTo(x + 20, y - 12); c.lineTo(x, y + 8); c.stroke() }
const heading = (c, k, text, kicker) => {
  write(c, kicker, X0, 84, k * 2, serif(15), GOLD)
  write(c, text, X0, 150, k, sans(500, 50), INK)
}
const button = (c, x, y, w, h, label, fill, ink, stroke) => {
  box(c, x, y, w, h, fill, stroke)
  c.font = sans(500, 24); c.fillStyle = ink; c.textAlign = 'center'; c.fillText(label, x + w / 2, y + h / 2 + 8); c.textAlign = 'left'
}

const PAGES = [
  // 0 - inside the cover: the title page
  [
    (c, k) => write(c, 'CASE STUDY 01  ·  BLADE AI', X0, 96, k, serif(16), GOLD),
    (c, k) => write(c, 'Weft', X0 - 6, 290, k, sans(300, 210), INK),
    (c, k) => write(c, 'The Blade AI design system', X0, 360, k, sans(400, 36), INK),
    (c, k) => hair(c, X0, 404, 880, k),
    (c, k) => write(c, 'v0.4.0   ·   @blade-ai/weft', X0, 462, k, mono(400, 25), MUTED),
    (c, k) => write(c, '55 React components', X0, 512, k, mono(400, 25), MUTED),
    (c, k) => write(c, 'Blade tokens in two tiers', X0, 562, k, mono(400, 25), MUTED),
    (c, k) => write(c, 'An MCP server and a JSON spec for agents', X0, 612, k, mono(400, 25), MUTED),
  ],
  // 1 - four principles
  (() => {
    const rows = [
      ['01', 'Square', 'No rounded corners. Edges, rules and an 8px grid carry the structure.'],
      ['02', 'Quiet', 'Neutral surfaces. Lime is kept for the single most important action.'],
      ['03', 'Accessible', 'Contrast, full keyboard support and correct ARIA, by default.'],
      ['04', 'Agent-readable', 'Every component ships a JSON spec, so an agent builds it like a developer would.'],
    ]
    return [
      (c, k) => heading(c, k, 'Four principles', 'WEFT  ·  PRINCIPLES'),
      ...rows.map(([n, w, d], i) => (c, k) => {
        const y = 232 + i * 124
        hair(c, X0, y - 52, 880, k * 3)
        write(c, n, X0, y, k * 3, mono(500, 22), GOLD)
        write(c, w, X0 + 78, y + 2, k * 2, sans(500, 46), INK)
        para(c, d, X0 + 78, y + 40, 780, 30, k, sans(400, 24), MUTED)
      }),
    ]
  })(),
  // 2 - colour
  [
    (c, k) => heading(c, k, 'Lime, and only once', 'WEFT  ·  COLOUR'),
    (c, k) => para(c, 'One action is allowed to be loud. Everything else sits on a quiet neutral scale.', X0, 204, 860, 34, k, sans(400, 26), MUTED),
    (c, k) => {
      write(c, 'LIME', X0, 292, k * 3, serif(15), GOLD)
      LIME.forEach((col, i) => fade(c, k * 11 - i, () => box(c, X0 + i * 80, 308, 74, 74, col, i < 2 ? '#d9d1ba' : null)))
    },
    (c, k) => {
      fade(c, k, () => {
        c.strokeStyle = INK; c.lineWidth = 3; c.strokeRect(X0 + 3 * 80 - 4, 304, 82, 82)
        c.strokeRect(X0 + 4 * 80 - 4, 304, 82, 82)
      })
      write(c, '300  #BFE672  primary', X0 + 3 * 80 - 4, 414, k, mono(500, 16), INK)
      write(c, '400  hover, pressed', X0 + 4 * 80 + 120, 414, k, mono(400, 16), MUTED)
    },
    (c, k) => {
      write(c, 'ZINC', X0, 480, k * 3, serif(15), GOLD)
      ZINC.forEach((col, i) => fade(c, k * 11 - i, () => box(c, X0 + i * 80, 496, 74, 74, col, i < 3 ? '#d9d1ba' : null)))
    },
    (c, k) => {
      fade(c, k, () => button(c, X0, 620, 220, 70, 'Save', LIME300, ZINC1000))
      write(c, 'interactive.background.primary.default', X0 + 252, 662, k, mono(400, 18), MUTED)
    },
  ],
  // 3 - contrast and feedback
  (() => {
    const cards = [
      { bg: LIME300, ink: ZINC1000, ratio: '14.00 : 1', note: 'Label on lime', ok: true },
      { bg: LIME300, ink: '#FFFFFF', ratio: '1.42 : 1', note: 'White on lime fails', ok: false },
      { bg: '#FFFFFF', ink: '#A3CC52', ratio: '1.86 : 1', note: 'Lime is never text or focus', ok: false, line: '#d9d1ba' },
    ]
    const chips = [
      ['Positive', '#F0FDF4', '#008236'],
      ['Negative', '#FEF2F2', '#C10007'],
      ['Notice', '#FFFBEB', '#973C00'],
      ['Information', '#EFF6FF', '#1447E6'],
      ['Neutral', '#E4E4E7', '#09090B'],
    ]
    return [
      (c, k) => heading(c, k, 'Contrast sets the rules', 'WEFT  ·  ACCESSIBILITY'),
      ...cards.map((cd, i) => (c, k) => {
        const x = X0 + i * 300
        fade(c, k * 2, () => {
          box(c, x, 196, 272, 132, cd.bg, cd.line)
          c.font = sans(500, 44); c.fillStyle = cd.ink; c.textAlign = 'center'; c.fillText('Save', x + 136, 278); c.textAlign = 'left'
        })
        write(c, cd.ratio, x, 372, k, mono(500, 28), INK)
        fade(c, k * 3 - 2, () => (cd.ok ? tick(c, x + 214, 366, '#008236') : cross(c, x + 214, 366, '#C10007')))
        write(c, cd.note, x, 404, k, sans(400, 20), MUTED)
      }),
      (c, k) => write(c, 'FEEDBACK  ·  FIVE INTENTS, EACH IN LIGHT AND DARK', X0, 500, k, serif(15), GOLD),
      ...chips.map(([n, bg, ink], i) => (c, k) => {
        fade(c, k, () => {
          const x = X0 + i * 180
          box(c, x, 524, 164, 70, bg)
          c.font = sans(500, 22); c.fillStyle = ink; c.fillText(n, x + 16, 566)
        })
      }),
      (c, k) => para(c, 'The failures are written down next to the passes, so nobody has to rediscover them.', X0, 650, 860, 32, k, sans(400, 24), MUTED),
    ]
  })(),
  // 4 - tokens
  [
    (c, k) => heading(c, k, 'A value is stored once', 'WEFT  ·  TOKENS'),
    (c, k) => {
      const tiers = [['GLOBAL', '163 tokens', 'raw values'], ['THEME', '83 tokens', 'colour by meaning'], ['COMPONENTS', 'no tokens of their own', 'ask for a purpose']]
      tiers.forEach(([a, b, d], i) => fade(c, k * 3 - i, () => {
        const x = X0 + i * 300
        box(c, x, 196, 252, 120, i === 1 ? '#ece0bd' : null, INK)
        c.font = serif(16); c.fillStyle = GOLD; c.fillText(a, x + 18, 232)
        c.font = sans(500, 26); c.fillStyle = INK; c.fillText(b, x + 18, 274)
        c.font = sans(400, 20); c.fillStyle = MUTED; c.fillText(d, x + 18, 302)
        if (i < 2) { c.fillStyle = INK; c.fillRect(x + 256, 255, 30, 2); c.beginPath(); c.moveTo(x + 286, 255); c.lineTo(x + 276, 249); c.lineTo(x + 276, 263); c.fill() }
      }))
    },
    (c, k) => write(c, 'ONE VALUE, FOLLOWED THROUGH', X0, 392, k, serif(15), GOLD),
    (c, k) => { fade(c, k, () => box(c, X0, 412, 54, 54, LIME300)); write(c, '#BFE672', X0 + 78, 450, k, mono(500, 26), INK) },
    (c, k) => write(c, '--chromatic-lime-300', X0 + 78, 506, k, mono(500, 26), INK),
    (c, k) => write(c, '--interactive-background-primary-default', X0 + 78, 562, k, mono(500, 26), INK),
    (c, k) => { fade(c, k, () => button(c, X0 + 78, 586, 150, 54, 'Save', LIME300, ZINC1000)) },
    (c, k) => write(c, 'group.property.intent.emphasis | state', X0, 690, k, mono(400, 22), GOLD),
  ],
  // 5 - type
  [
    (c, k) => heading(c, k, 'Geist, in six sizes', 'WEFT  ·  TYPE'),
    (c, k) => write(c, 'Aa', 700, 186, k, sans(300, 150), INK),
    (c, k) => write(c, 'Page title', X0, 252, k, sans(300, 62), INK),
    (c, k) => write(c, '48 / 56  ·  300', 640, 252, k, mono(400, 18), FAINT),
    (c, k) => write(c, 'Section heading', X0, 318, k, sans(400, 36), INK),
    (c, k) => write(c, '20 / 28  ·  400', 640, 318, k, mono(400, 18), FAINT),
    (c, k) => write(c, 'Subtitle and large body', X0, 374, k, sans(400, 28), INK),
    (c, k) => write(c, '16 / 26  ·  400', 640, 374, k, mono(400, 18), FAINT),
    (c, k) => write(c, 'Body text and field values', X0, 424, k, sans(400, 25), INK),
    (c, k) => write(c, '14 / 22  ·  400', 640, 424, k, mono(400, 18), FAINT),
    (c, k) => write(c, 'Labels and table cells', X0, 470, k, sans(500, 22), INK),
    (c, k) => write(c, '13 / 20  ·  500', 640, 470, k, mono(400, 18), FAINT),
    (c, k) => write(c, 'Captions and helper text', X0, 510, k, sans(400, 20), MUTED),
    (c, k) => write(c, '12 / 16  ·  400', 640, 510, k, mono(400, 18), FAINT),
    (c, k) => hair(c, X0, 560, 880, k),
    (c, k) => write(c, 'Geist Mono', X0, 618, k, mono(500, 30), INK),
    (c, k) => write(c, 'token names, code values, OTP digits   4 8 1 9', X0 + 232, 618, k, mono(400, 20), MUTED),
    (c, k) => para(c, 'Size, line height and tracking are separate tokens, always applied as a set.', X0, 672, 860, 30, k, sans(400, 22), MUTED),
  ],
  // 6 - components
  [
    (c, k) => heading(c, k, 'Fifty-five components', 'WEFT  ·  COMPONENTS'),
    (c, k) => write(c, '18 actions and inputs   ·   37 display and navigation', X0, 204, k, sans(400, 24), MUTED),
    (c, k) => fade(c, k, () => {
      button(c, X0, 250, 200, 64, 'Save', LIME300, ZINC1000)
      button(c, X0 + 224, 250, 200, 64, 'Cancel', '#F4F4F5', ZINC1000, '#8A8A93')
    }),
    (c, k) => fade(c, k, () => {
      const x = X0, y = 360
      c.font = sans(500, 20); c.fillStyle = INK; c.fillText('Workspace name', x, y)
      box(c, x, y + 14, 424, 60, '#FFFFFF', '#8A8A93')
      c.font = sans(400, 24); c.fillStyle = INK; c.fillText('Blade AI', x + 16, y + 52)
      c.font = sans(400, 18); c.fillStyle = MUTED; c.fillText('Shown to everyone in the workspace.', x, y + 104)
    }),
    (c, k) => fade(c, k, () => {
      // checkboxes and a square switch
      const x = X0 + 480, y = 262
      box(c, x, y - 6, 34, 34, LIME300, ZINC1000); tick(c, x + 6, y + 12, ZINC1000)
      c.font = sans(400, 22); c.fillStyle = INK; c.fillText('Checked', x + 50, y + 20)
      box(c, x, y + 56, 34, 34, '#FFFFFF', '#8A8A93')
      c.fillText('Unchecked', x + 50, y + 82)
      box(c, x + 240, y - 4, 78, 38, LIME300, ZINC1000); box(c, x + 282, y, 32, 30, ZINC1000)
      c.fillText('On', x + 336, y + 22)
    }),
    (c, k) => fade(c, k, () => {
      const x = X0 + 480, y = 400
      box(c, x, y, 118, 44, '#E4E4E7'); c.font = sans(500, 20); c.fillStyle = ZINC1000; c.fillText('Draft', x + 18, y + 29)
      box(c, x + 140, y, 150, 44, '#F0FDF4'); c.fillStyle = '#008236'; c.fillText('Published', x + 158, y + 29)
    }),
    (c, k) => fade(c, k, () => {
      box(c, X0 + 480, 470, 400, 74, '#F0FDF4', '#B9F8CF')
      c.fillStyle = '#008236'; c.fillRect(X0 + 480, 470, 6, 74)
      c.font = sans(500, 22); c.fillText('Changes saved', X0 + 506, 514)
    }),
    (c, k) => fade(c, k, () => {
      box(c, X0, 592, 880, 14, '#E4E4E7'); box(c, X0, 592, 880 * 0.62, 14, LIME300)
    }),
    (c, k) => para(c, 'Each one carries its states, sizes and ARIA pattern, and none of them has a rounded corner.', X0, 660, 860, 32, k, sans(400, 24), MUTED),
  ],
  // 7 - agents
  (() => {
    const steps = [
      ['llms.txt', 'A short index: what Weft is, and where the docs and specs live.'],
      ['MCP server', 'Connects a coding agent straight to Weft’s tooling.'],
      ['spec command', 'Prints one component’s JSON spec by name.'],
      ['JSON spec', 'Props, states mapped to tokens, sizes, keyboard, ARIA.'],
      ['The rule', 'Use token names, never raw colours. Keep it square.'],
    ]
    return [
      (c, k) => heading(c, k, 'Written for agents too', 'WEFT  ·  AI USE'),
      (c, k) => para(c, 'An agent should build a component the way a developer on the team would.', X0, 204, 860, 34, k, sans(400, 26), MUTED),
      ...steps.map(([a, d], i) => (c, k) => {
        const y = 300 + i * 74
        write(c, String(i + 1), X0, y, k * 3, mono(500, 24), GOLD)
        write(c, a, X0 + 52, y, k * 2, mono(500, 28), INK)
        write(c, d, X0 + 52, y + 32, k, sans(400, 22), MUTED)
      }),
      (c, k) => fade(c, k, () => {
        box(c, 640, 480, 312, 190, '#ece0bd', INK)
        c.font = serif(14); c.fillStyle = GOLD; c.fillText('A SPEC HOLDS', 658, 514)
        c.font = mono(400, 22); c.fillStyle = INK
        ;['props', 'states → tokens', 'sizes', 'keyboard', 'aria'].forEach((s, i) => c.fillText(s, 658, 550 + i * 28))
      }),
    ]
  })(),
  // 8 - what is still open, and the way in
  [
    (c, k) => heading(c, k, 'Still being built', 'WEFT  ·  v0.4.0'),
    (c, k) => para(c, 'Overlay and chart tokens are not defined yet.', X0, 232, 860, 32, k, sans(400, 26), INK),
    (c, k) => para(c, 'Layout tokens have names, and their values still need a decision.', X0, 300, 860, 32, k, sans(400, 26), INK),
    (c, k) => para(c, 'A few tokens are waiting for an agreed name.', X0, 368, 860, 32, k, sans(400, 26), INK),
    (c, k) => hair(c, X0, 440, 880, k),
    (c, k) => para(c, 'The system lists what it has not finished, next to what it has.', X0, 490, 860, 32, k, sans(400, 24), MUTED),
    (c, k) => fade(c, k, () => button(c, X0, 570, 460, 78, 'Open weft.getblade.ai', LIME300, ZINC1000)),
    (c, k) => write(c, '→', X0 + 400, 620, k, sans(500, 30), ZINC1000),
  ],
]
export const PAGE_COUNT = PAGES.length

export function paintPage(c, no, r) {
  const g = c.createLinearGradient(0, 0, PW, PH)
  g.addColorStop(0, PAPER_A)
  g.addColorStop(1, PAPER_B)
  c.fillStyle = g
  c.fillRect(0, 0, PW, PH)
  // paper fibre and foxing, seeded by the page number so it is stable
  let s = no * 7919 + 13
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 520; i++) {
    c.fillStyle = `rgba(110,80,40,${0.025 + rnd() * 0.05})`
    c.fillRect(rnd() * PW, rnd() * PH, 1 + rnd() * 2.5, 1 + rnd() * 2.5)
  }
  const vg = c.createRadialGradient(PW / 2, PH / 2, PH * 0.35, PW / 2, PH / 2, PH * 0.9)
  vg.addColorStop(0, 'rgba(120,80,30,0)')
  vg.addColorStop(1, 'rgba(120,80,30,0.2)')
  c.fillStyle = vg
  c.fillRect(0, 0, PW, PH)
  const items = PAGES[no] || []
  c.textBaseline = 'alphabetic'
  const share = r * items.length
  items.forEach((fn, i) => {
    const k = cl(share - i)
    if (k > 0) fn(c, k)
  })
  // the gilt folio at the foot
  if (r > 0.02) {
    c.globalAlpha = cl(r * 3)
    c.font = serif(15)
    c.fillStyle = 'rgba(120,84,28,0.85)'
    c.textAlign = 'center'
    c.fillText(String(no + 1).padStart(2, '0'), PW / 2, PH - 26)
    c.textAlign = 'left'
    c.globalAlpha = 1
  }
}

// the fonts the pages are drawn with (Geist for Weft's own text, Cinzel for the gilt kickers)
export function loadBookFonts(base) {
  const faces = [
    ['Geist', 300, 'geist-sans-latin-300-normal.woff2'], ['Geist', 400, 'geist-sans-latin-400-normal.woff2'],
    ['Geist', 500, 'geist-sans-latin-500-normal.woff2'], ['Geist', 600, 'geist-sans-latin-600-normal.woff2'],
    ['Geist Mono', 400, 'geist-mono-latin-400-normal.woff2'], ['Geist Mono', 500, 'geist-mono-latin-500-normal.woff2'],
  ].map(([fam, w, file]) => new FontFace(fam, `url(${base}fonts/${file})`, { weight: String(w) }))
  faces.push(new FontFace('Cinzel', `url(${base}brand/cinzel-600.woff)`, { weight: '600' }))
  return Promise.all(faces.map((f) => f.load().then((ff) => { document.fonts.add(ff) }).catch(() => null)))
}
