// The three case studies of the story. Station.jsx shows the first one on a banner inside the train; clicking the
// banner (or the "Open the case study" pill, CaseCue.jsx) opens `href`. Leave `href` empty until the page exists:
// the click then shows a "coming next" note instead.
export const CASES = {
  designSystem: {
    no: '01',
    kicker: 'Case study',
    title: 'Blade AI',
    sub: 'Reconciliation & BI',
    blurb: 'Finance teams reconcile books against bank data; Blade brings both together, with business intelligence on top.',
    cta: 'Open the case study',
    href: '', // e.g. 'https://…'
  },
}

// The boards on the platform wall, left to right (A4 landscape images in public/park/case/, 2048 px wide). The middle two
// are the lit pair you stop in front of. Add, remove or reorder files here; Station.jsx lays them out evenly.
// `gain` is the backlight multiplier of the 3D board (white pages need less than dark ones). `full` is the native-size
// image (2526 x 1785) used as the board's texture on the tiers that can afford it (mipmapped, max anisotropy).
export const WALL = [
  { file: 'case/business-intelligence-light.jpg', full: 'case/full/business-intelligence-light.jpg', gain: 0.62 },
  { file: 'case/problem-light-panel.jpg', full: 'case/full/problem-light-panel.jpg', gain: 0.62 },
  { file: 'case/problem-dark-panel.jpg', full: 'case/full/problem-dark-panel.jpg', gain: 0.62 },
  { file: 'case/business-intelligence-dark.jpg', full: 'case/full/business-intelligence-dark.jpg', gain: 1.0 },
]
