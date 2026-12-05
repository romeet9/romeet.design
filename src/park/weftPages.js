// The pages of the book: case study 01, Weft (the Blade AI design system, weft.getblade.ai, v0.4.0).
// Every figure comes from the live Weft docs (colour, typography, tokens, naming, llms.txt pages). Each page is a list of
// "items"; the page's reveal (0..1, scrubbed by scroll) is shared between its items in order, so a page is written
// in: text appears character by character, swatches and diagrams fade in one after another.
export const PW = 1024
export const PH = 1310 // portrait pages (0.28 x 0.36 m in the book): taller than wide, so there is room to breathe
// the gilt button on the last page (px), used by OpenBook.jsx for its click area
export const CTA = { x: 84, y: 980, w: 856, h: 116 }
const PAPER_A = '#f8f3e6'
const PAPER_B = '#f1e9d3'
const INK = '#111113'
const MUTED = '#45423b'
const FAINT = '#a39a84'
const GOLD = '#74480f'
const X0 = 84
const CW = 856 // content width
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
const hair = (c, x, y, w, k, col = FAINT) => { if (k > 0) { c.fillStyle = col; c.fillRect(x, y, w * cl(k), 2) } }
const box = (c, x, y, w, h, fill, stroke) => {
  if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h) }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2) }
}
const tick = (c, x, y, col) => { c.strokeStyle = col; c.lineWidth = 7; c.beginPath(); c.moveTo(x, y); c.lineTo(x + 14, y + 16); c.lineTo(x + 40, y - 18); c.stroke() }
const cross = (c, x, y, col) => { c.strokeStyle = col; c.lineWidth = 7; c.beginPath(); c.moveTo(x, y - 18); c.lineTo(x + 34, y + 16); c.moveTo(x + 34, y - 18); c.lineTo(x, y + 16); c.stroke() }
// kicker + title + rule: the same on every page so the eye always starts in the same place
const heading = (c, k, text, kicker) => {
  write(c, kicker, X0, 118, k * 2, serif(24), GOLD)
  write(c, text, X0, 214, k, sans(500, 76), INK)
  hair(c, X0, 248, CW, k * 2, '#c9bfa6')
}
const button = (c, x, y, w, h, label, fill, ink, stroke) => {
  box(c, x, y, w, h, fill, stroke)
  c.font = sans(500, Math.min(40, h * 0.4)); c.fillStyle = ink; c.textAlign = 'center'; c.fillText(label, x + w / 2, y + h / 2 + Math.min(40, h * 0.4) * 0.34); c.textAlign = 'left'
}

const PAGES = [
  // 0 - inside the cover: the title page
  [
    (c, k) => write(c, 'CASE STUDY 01  ·  BLADE AI', X0, 140, k, serif(26), GOLD),
    (c, k) => write(c, 'Weft', X0 - 10, 520, k, sans(300, 290), INK),
    (c, k) => write(c, 'The Blade AI design system', X0, 626, k, sans(400, 48), INK),
    (c, k) => hair(c, X0, 684, CW, k, '#c9bfa6'),
    (c, k) => write(c, 'v0.4.0', X0, 770, k, mono(500, 36), INK),
    (c, k) => write(c, '@blade-ai/weft', X0, 836, k, mono(400, 34), MUTED),
    (c, k) => write(c, '55 React components', X0, 902, k, mono(400, 34), MUTED),
    (c, k) => write(c, 'Two tiers of tokens', X0, 968, k, mono(400, 34), MUTED),
    (c, k) => write(c, 'An MCP server for agents', X0, 1034, k, mono(400, 34), MUTED),
  ],
  // 1 - four principles
  (() => {
    const rows = [
      ['01', 'Square', 'No rounded corners. Edges, rules and an 8px grid carry the structure.'],
      ['02', 'Quiet', 'Neutral surfaces. Lime is kept for the single most important action.'],
      ['03', 'Accessible', 'Contrast, full keyboard support and correct ARIA by default.'],
      ['04', 'Agent-readable', 'Every component ships a JSON spec an agent can build from.'],
    ]
    return [
      (c, k) => heading(c, k, 'Four principles', 'WEFT  ·  PRINCIPLES'),
      ...rows.map(([n, w, d], i) => (c, k) => {
        const y = 350 + i * 228
        write(c, n, X0, y, k * 3, mono(500, 30), GOLD)
        write(c, w, X0 + 96, y + 8, k * 2, sans(500, 62), INK)
        para(c, d, X0 + 96, y + 62, 730, 42, k, sans(400, 32), MUTED)
        if (i < 3) hair(c, X0, y + 152, CW, k * 3, '#ddd3ba')
      }),
    ]
  })(),
  // 2 - colour
  [
    (c, k) => heading(c, k, 'Lime, only once', 'WEFT  ·  COLOUR'),
    (c, k) => para(c, 'One action is allowed to be loud. Everything else sits on a quiet neutral scale.', X0, 334, CW, 46, k, sans(400, 34), MUTED),
    (c, k) => {
      write(c, 'LIME', X0, 510, k * 3, serif(26), GOLD)
      LIME.forEach((col, i) => fade(c, k * 11 - i, () => box(c, X0 + i * 78, 534, 70, 120, col, i < 2 ? '#d3c9ae' : null)))
    },
    (c, k) => {
      fade(c, k, () => {
        c.strokeStyle = INK; c.lineWidth = 5
        c.strokeRect(X0 + 3 * 78 - 4, 530, 78, 128)
        c.strokeRect(X0 + 4 * 78 - 4, 530, 78, 128)
      })
      write(c, '300 · #BFE672 · primary action', X0, 712, k, mono(500, 28), INK)
      write(c, '400 · #A3CC52 · hover, pressed', X0, 754, k, mono(400, 28), MUTED)
    },
    (c, k) => {
      write(c, 'ZINC', X0, 850, k * 3, serif(26), GOLD)
      ZINC.forEach((col, i) => fade(c, k * 11 - i, () => box(c, X0 + i * 78, 874, 70, 120, col, i < 3 ? '#d3c9ae' : null)))
    },
    (c, k) => {
      fade(c, k, () => button(c, X0, 1090, 300, 100, 'Save', LIME300, ZINC1000))
      write(c, 'interactive.', X0 + 336, 1124, k, mono(400, 28), MUTED)
      write(c, 'background.primary.', X0 + 336, 1160, k, mono(400, 28), MUTED)
      write(c, 'default', X0 + 336, 1196, k, mono(400, 28), MUTED)
    },
  ],
  // 3 - contrast and feedback
  (() => {
    const cards = [
      { bg: LIME300, ink: ZINC1000, ratio: '14.00 : 1', note: 'Label on lime', ok: true },
      { bg: LIME300, ink: '#FFFFFF', ratio: '1.42 : 1', note: 'White on lime fails', ok: false },
      { bg: '#FFFFFF', ink: '#A3CC52', ratio: '1.86 : 1', note: 'Lime is never text', ok: false, line: '#d3c9ae' },
    ]
    const chips = [
      ['Positive', '#F0FDF4', '#008236', 0, 0],
      ['Negative', '#FEF2F2', '#C10007', 1, 0],
      ['Notice', '#FFFBEB', '#973C00', 2, 0],
      ['Information', '#EFF6FF', '#1447E6', 0, 1],
      ['Neutral', '#E4E4E7', '#09090B', 1, 1],
    ]
    return [
      (c, k) => heading(c, k, 'Contrast first', 'WEFT  ·  ACCESSIBILITY'),
      ...cards.map((cd, i) => (c, k) => {
        const y = 310 + i * 212
        fade(c, k * 2, () => {
          box(c, X0, y, 330, 176, cd.bg, cd.line)
          c.font = sans(500, 58); c.fillStyle = cd.ink; c.textAlign = 'center'; c.fillText('Save', X0 + 165, y + 110); c.textAlign = 'left'
        })
        write(c, cd.ratio, X0 + 370, y + 78, k, mono(500, 54), INK)
        fade(c, k * 3 - 2, () => (cd.ok ? tick(c, X0 + 790, y + 62, '#008236') : cross(c, X0 + 790, y + 62, '#C10007')))
        write(c, cd.note, X0 + 370, y + 134, k, sans(400, 32), MUTED)
      }),
      (c, k) => write(c, 'FEEDBACK  ·  FIVE INTENTS', X0, 1000, k, serif(26), GOLD),
      ...chips.map(([n, bg, ink, col, row]) => (c, k) => {
        fade(c, k, () => {
          const x = X0 + col * 296
          const y = 1030 + row * 98
          box(c, x, y, 264, 80, bg, '#d9d2bf')
          c.font = sans(500, 32); c.fillStyle = ink; c.fillText(n, x + 22, y + 52)
        })
      }),
    ]
  })(),
  // 4 - tokens
  [
    (c, k) => heading(c, k, 'One source of truth', 'WEFT  ·  TOKENS'),
    (c, k) => {
      const tiers = [['GLOBAL', '163 tokens', 'raw values'], ['THEME', '83 tokens', 'colour by meaning'], ['COMPONENTS', 'no tokens of their own', 'they ask for a purpose']]
      tiers.forEach(([a, b, d], i) => fade(c, k * 3 - i, () => {
        const y = 300 + i * 188
        box(c, X0, y, CW, 150, i === 1 ? '#efe4c3' : null, INK)
        c.font = serif(26); c.fillStyle = GOLD; c.fillText(a, X0 + 28, y + 46)
        c.font = sans(500, 46); c.fillStyle = INK; c.fillText(b, X0 + 28, y + 100)
        c.font = sans(400, 30); c.fillStyle = MUTED; c.fillText(d, X0 + 28, y + 136)
        if (i < 2) { c.fillStyle = INK; c.fillRect(X0 + CW / 2 - 1.5, y + 152, 3, 22); c.beginPath(); c.moveTo(X0 + CW / 2, y + 186); c.lineTo(X0 + CW / 2 - 10, y + 172); c.lineTo(X0 + CW / 2 + 10, y + 172); c.fill() }
      }))
    },
    (c, k) => write(c, 'ONE VALUE, FOLLOWED THROUGH', X0, 912, k, serif(26), GOLD),
    (c, k) => { fade(c, k, () => box(c, X0, 944, 64, 64, LIME300, '#7d9a3a')); write(c, '#BFE672', X0 + 96, 990, k, mono(500, 40), INK) },
    (c, k) => write(c, '--chromatic-lime-300', X0 + 96, 1058, k, mono(500, 34), INK),
    (c, k) => write(c, '--interactive-background-', X0 + 96, 1116, k, mono(500, 32), INK),
    (c, k) => write(c, '   primary-default', X0 + 96, 1156, k, mono(500, 32), INK),
    (c, k) => write(c, 'group.property.intent.emphasis | state', X0, 1232, k, mono(400, 28), GOLD),
  ],
  // 5 - type
  (() => {
    const rows = [
      ['Page title', sans(300, 76), '48 / 56  ·  300'],
      ['Section heading', sans(400, 54), '20 / 28  ·  400'],
      ['Subtitle, large body', sans(400, 42), '16 / 26  ·  400'],
      ['Body text and values', sans(400, 36), '14 / 22  ·  400'],
      ['Labels and table cells', sans(500, 32), '13 / 20  ·  500'],
      ['Captions and helper text', sans(400, 28), '12 / 16  ·  400'],
    ]
    return [
      (c, k) => heading(c, k, 'Geist, six sizes', 'WEFT  ·  TYPE'),
      ...rows.map(([t, f, spec], i) => (c, k) => {
        const y = 366 + i * 134
        write(c, t, X0, y, k, f, INK)
        write(c, spec, X0, y + 46, k, mono(400, 28), MUTED)
      }),
      (c, k) => hair(c, X0, 1130, CW, k, '#c9bfa6'),
      (c, k) => write(c, 'Geist Mono', X0, 1196, k, mono(500, 44), INK),
      (c, k) => write(c, 'tokens, code, 4 8 1 9', X0, 1244, k, mono(400, 30), MUTED),
    ]
  })(),
  // 6 - components
  [
    (c, k) => heading(c, k, '55 components', 'WEFT  ·  COMPONENTS'),
    (c, k) => write(c, '18 actions and inputs', X0, 324, k, sans(400, 32), MUTED),
    (c, k) => write(c, '37 display and navigation', X0, 368, k, sans(400, 32), MUTED),
    (c, k) => fade(c, k, () => {
      button(c, X0, 424, 270, 92, 'Save', LIME300, ZINC1000)
      button(c, X0 + 298, 424, 270, 92, 'Cancel', '#F4F4F5', ZINC1000, '#71717B')
    }),
    (c, k) => fade(c, k, () => {
      const y = 600
      c.font = sans(500, 30); c.fillStyle = INK; c.fillText('Workspace name', X0, y)
      box(c, X0, y + 20, CW, 84, '#FFFFFF', '#71717B')
      c.font = sans(400, 34); c.fillStyle = INK; c.fillText('Blade AI', X0 + 24, y + 76)
    }),
    (c, k) => fade(c, k, () => {
      const y = 760
      box(c, X0, y, 52, 52, LIME300, ZINC1000); tick(c, X0 + 10, y + 28, ZINC1000)
      c.font = sans(400, 34); c.fillStyle = INK; c.fillText('Checked', X0 + 76, y + 38)
      box(c, X0 + 330, y + 2, 112, 52, LIME300, ZINC1000); box(c, X0 + 392, y + 8, 44, 40, ZINC1000)
      c.fillText('On', X0 + 468, y + 38)
    }),
    (c, k) => fade(c, k, () => {
      const y = 860
      box(c, X0, y, 150, 62, '#E4E4E7'); c.font = sans(500, 30); c.fillStyle = ZINC1000; c.fillText('Draft', X0 + 24, y + 42)
      box(c, X0 + 176, y, 210, 62, '#F0FDF4', '#B9F8CF'); c.fillStyle = '#008236'; c.fillText('Published', X0 + 200, y + 42)
    }),
    (c, k) => fade(c, k, () => {
      box(c, X0, 968, CW, 110, '#F0FDF4', '#B9F8CF')
      c.fillStyle = '#008236'; c.fillRect(X0, 968, 9, 110)
      c.font = sans(500, 36); c.fillText('Changes saved', X0 + 40, 1036)
    }),
    (c, k) => fade(c, k, () => { box(c, X0, 1150, CW, 20, '#E4E4E7'); box(c, X0, 1150, CW * 0.62, 20, LIME300) }),
    (c, k) => write(c, 'Not one rounded corner.', X0, 1230, k, sans(400, 32), MUTED),
  ],
  // 7 - agents
  (() => {
    const steps = [
      ['llms.txt', 'A short index of what Weft is and where its docs and specs live.'],
      ['MCP server', 'Connects a coding agent straight to Weft’s tooling.'],
      ['spec command', 'Prints one component’s JSON spec, by name.'],
      ['JSON spec', 'Props, states mapped to tokens, sizes, keyboard, ARIA.'],
      ['The rule', 'Token names, never raw colours. Keep it square.'],
    ]
    return [
      (c, k) => heading(c, k, 'Built for agents', 'WEFT  ·  AI USE'),
      (c, k) => para(c, 'An agent should build a component the way a developer on the team would.', X0, 334, CW, 46, k, sans(400, 34), MUTED),
      ...steps.map(([a, d], i) => (c, k) => {
        const y = 520 + i * 148
        write(c, String(i + 1), X0, y, k * 3, mono(500, 32), GOLD)
        write(c, a, X0 + 66, y, k * 2, mono(500, 44), INK)
        para(c, d, X0 + 66, y + 46, 760, 38, k, sans(400, 30), MUTED)
      }),
    ]
  })(),
  // 8 - what is still open, and the way in
  [
    (c, k) => heading(c, k, 'Still open', 'WEFT  ·  v0.4.0'),
    (c, k) => para(c, 'Overlay and chart tokens are not defined yet.', X0, 372, CW, 56, k, sans(400, 38), INK),
    (c, k) => para(c, 'Layout tokens have names. Their values still need a decision.', X0, 488, CW, 56, k, sans(400, 38), INK),
    (c, k) => para(c, 'A few tokens are waiting for an agreed name.', X0, 648, CW, 56, k, sans(400, 38), INK),
    (c, k) => hair(c, X0, 820, CW, k, '#c9bfa6'),
    (c, k) => para(c, 'The system lists what it has not finished, next to what it has.', X0, 884, CW, 42, k, sans(400, 32), MUTED),
    (c, k) => fade(c, k, () => button(c, CTA.x, CTA.y + 60, CTA.w, CTA.h, 'Open weft.getblade.ai  →', LIME300, ZINC1000)),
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
  for (let i = 0; i < 700; i++) {
    c.fillStyle = `rgba(110,80,40,${0.02 + rnd() * 0.04})`
    c.fillRect(rnd() * PW, rnd() * PH, 1 + rnd() * 2.5, 1 + rnd() * 2.5)
  }
  // the page curves into the gutter: left pages (even) shade on their right edge, right pages (odd) on their left
  const gx = no % 2 === 0 ? PW : 0
  const gut = c.createLinearGradient(gx, 0, gx + (no % 2 === 0 ? -150 : 150), 0)
  gut.addColorStop(0, 'rgba(70,45,15,0.26)')
  gut.addColorStop(1, 'rgba(70,45,15,0)')
  c.fillStyle = gut
  c.fillRect(0, 0, PW, PH)
  const vg = c.createRadialGradient(PW / 2, PH / 2, PH * 0.4, PW / 2, PH / 2, PH * 0.85)
  vg.addColorStop(0, 'rgba(120,80,30,0)')
  vg.addColorStop(1, 'rgba(120,80,30,0.1)')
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
    c.font = serif(24)
    c.fillStyle = 'rgba(116,72,15,0.9)'
    c.textAlign = 'center'
    c.fillText(String(no + 1).padStart(2, '0'), PW / 2, PH - 38)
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
