import { bakeAtlas } from './cloudBake'

self.onmessage = (e) => {
  const r = bakeAtlas(e.data.low)
  self.postMessage(r, [r.out.buffer])
}
