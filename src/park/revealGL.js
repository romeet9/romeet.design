// A tiny raw-WebGL "text reveal" engine, shared by the opening wordmark and the hall text.
// It re-creates the text shader of why.zero.university (read from their bundle): every line is a textured quad with
// its own noise seed and a progress value 0..1. A noisy sweep front travels left -> right (mask = x*0.5 + noise*0.5);
// behind the front the letters are crisp and solid, ahead of it they are transparent and blurred (6-tap blur whose
// radius grows with the distance to the front), and a short saturation / brightness "flare" rides on the front.
// Run backwards (progress falling) it wipes the text away from the right.

const VERT = `
attribute vec2 aPos; attribute vec2 aUv; uniform vec4 uRect; varying vec2 vUv;
void main() { vUv = aUv; gl_Position = vec4(uRect.xy + aPos * uRect.zw, 0.0, 1.0); }`

// Zero's text fragment shader (non-"lite" path), adapted only for premultiplied alpha
const FRAG = `
precision highp float;
varying vec2 vUv; uniform sampler2D uTexture; uniform float uMaxBlur; uniform float uProgress; uniform float uNoiseSeed; uniform float uAspect;
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.zyx + 31.32); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
vec3 flareBoost(vec3 rgb, float flare) { float luma = dot(rgb, vec3(0.299, 0.587, 0.114)); return mix(vec3(luma), rgb, 1.0 + 3.0 * flare) * (1.0 + 0.25 * flare); }
void main() {
  vec2 suv = vUv;
  if (uProgress >= 0.999) { gl_FragColor = texture2D(uTexture, suv); return; }
  float ep = uProgress * 1.3;
  float n = vnoise(vec2(suv.x * uAspect, suv.y) * 4.0 + uNoiseSeed);
  float mask = suv.x * 0.5 + n * 0.5;
  float flare = smoothstep(ep - 0.85, ep + 0.1, mask);
  flare *= 1.0 - smoothstep(0.8, 1.0, uProgress);
  float alpha = 1.0 - smoothstep(ep - 0.1, ep + 0.3, mask); // = smoothstep(ep + 0.3, ep - 0.1, mask)
  if (alpha < 0.005) discard;
  float blurFactor = smoothstep(ep - 0.5, ep + 0.3, mask);
  if (blurFactor < 0.03) { vec4 c0 = texture2D(uTexture, suv); gl_FragColor = vec4(flareBoost(c0.rgb, flare), c0.a) * alpha; return; }
  float r = blurFactor * uMaxBlur * 0.003;
  vec4 color = texture2D(uTexture, suv) * 2.0;
  color += texture2D(uTexture, clamp(suv + vec2(r, 0.0), 0.0, 1.0));
  color += texture2D(uTexture, clamp(suv + vec2(r * 0.5, r * 0.866), 0.0, 1.0));
  color += texture2D(uTexture, clamp(suv + vec2(-r * 0.5, r * 0.866), 0.0, 1.0));
  color += texture2D(uTexture, clamp(suv + vec2(-r, 0.0), 0.0, 1.0));
  color += texture2D(uTexture, clamp(suv + vec2(-r * 0.5, -r * 0.866), 0.0, 1.0));
  color += texture2D(uTexture, clamp(suv + vec2(r * 0.5, -r * 0.866), 0.0, 1.0));
  color /= 8.0;
  gl_FragColor = vec4(flareBoost(color.rgb, flare), color.a) * alpha;
}`

export const REVEAL_FRAG = FRAG
export const MAX_BLUR = 6 // as on Zero
export const DUR_IN = 5.5 // s (Zero uses 4, slowed a little here), outExpo
export const outExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t))
export const smooth = (t) => t * t * (3 - 2 * t)
export const clamp01 = (v) => Math.min(1, Math.max(0, v))

function compile(gl, type, src) {
  const s = gl.createShader(type)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
  return s
}

// bounding box (viewBox units) of every line, measured from the real geometry
export function measureLines(viewW, viewH, lines) {
  const NS = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(NS, 'svg')
  svg.setAttribute('viewBox', `0 0 ${viewW} ${viewH}`)
  svg.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden;pointer-events:none'
  document.body.appendChild(svg)
  const boxes = lines.map((ln) => {
    const g = document.createElementNS(NS, 'g')
    ln.paths.forEach((d) => {
      const p = document.createElementNS(NS, 'path')
      p.setAttribute('d', d)
      g.appendChild(p)
    })
    svg.appendChild(g)
    const b = g.getBBox()
    if (!b.width || !b.height) return { x: 0, y: 0, w: viewW, h: viewH } // measuring failed: use the whole box
    return { x: b.x - 1, y: b.y - 1, w: b.width + 2, h: b.height + 2 }
  })
  svg.remove()
  return boxes
}

export function lineCanvas(ln, box, scale, colors) {
  const c = document.createElement('canvas')
  c.width = Math.max(2, Math.ceil(box.w * scale))
  c.height = Math.max(2, Math.ceil(box.h * scale))
  const x = c.getContext('2d')
  x.scale(c.width / box.w, c.height / box.h)
  x.translate(-box.x, -box.y)
  const g = x.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h)
  g.addColorStop(0, colors[0])
  g.addColorStop(1, colors[1])
  x.fillStyle = g
  ln.paths.forEach((d) => x.fill(new Path2D(d)))
  return c
}

// lines: [{ paths: string[] }]; the canvas should be styled to the viewBox aspect (viewW : viewH)
export function createReveal(cv, { viewW, viewH, lines, colors = ['#ffffff', '#e4e4e4'] }) {
  const boxes = measureLines(viewW, viewH, lines)
  const seeds = lines.map(() => Math.random() * 8)
  let gl = null
  try {
    gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
  } catch { /* falls back to a 2D fade */ }
  let ctx2d = null
  let prog = null
  let sprites = []
  let loc = null

  const build = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2)
    const wCss = cv.clientWidth || 1
    cv.width = Math.round(wCss * dpr)
    cv.height = Math.round((wCss * viewH * dpr) / viewW)
    const scale = cv.width / viewW
    const sources = lines.map((ln, i) => lineCanvas(ln, boxes[i], scale, colors))
    if (!gl) {
      ctx2d = cv.getContext('2d')
      sprites = sources.map((src, i) => ({ src, box: boxes[i] }))
      return
    }
    gl.viewport(0, 0, cv.width, cv.height)
    if (!prog) {
      prog = gl.createProgram()
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT))
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG))
      gl.linkProgram(prog)
      gl.useProgram(prog)
      loc = {}
      ;['uRect', 'uProgress', 'uMaxBlur', 'uNoiseSeed', 'uAspect'].forEach((n) => { loc[n] = gl.getUniformLocation(prog, n) })
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      // aPos (0..1 across the rect, y down) + aUv (the same), two triangles
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 1, 1, 1]), gl.STATIC_DRAW)
      const aPos = gl.getAttribLocation(prog, 'aPos')
      const aUv = gl.getAttribLocation(prog, 'aUv')
      gl.enableVertexAttribArray(aPos)
      gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0)
      gl.enableVertexAttribArray(aUv)
      gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    }
    sprites.forEach((s) => gl.deleteTexture(s.tex))
    sprites = sources.map((src, i) => {
      const tex = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      return { tex, box: boxes[i], aspect: boxes[i].w / boxes[i].h }
    })
  }

  // ps[i] = progress (0..1) of line i
  const draw = (ps) => {
    if (gl) {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    } else if (ctx2d) ctx2d.clearRect(0, 0, cv.width, cv.height)
    sprites.forEach((s, i) => {
      const p = ps[i] || 0
      if (p <= 0.001) return
      const b = s.box
      if (!gl) {
        ctx2d.globalAlpha = p
        ctx2d.drawImage(s.src, (b.x / viewW) * cv.width, (b.y / viewH) * cv.height, (b.w / viewW) * cv.width, (b.h / viewH) * cv.height)
        return
      }
      gl.uniform4f(loc.uRect, (b.x / viewW) * 2 - 1, 1 - (b.y / viewH) * 2, (b.w / viewW) * 2, -(b.h / viewH) * 2)
      gl.uniform1f(loc.uProgress, p)
      gl.uniform1f(loc.uMaxBlur, MAX_BLUR)
      gl.uniform1f(loc.uNoiseSeed, seeds[i])
      gl.uniform1f(loc.uAspect, s.aspect)
      gl.bindTexture(gl.TEXTURE_2D, s.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
    })
  }

  const dispose = () => {
    if (gl) sprites.forEach((s) => gl.deleteTexture(s.tex))
    sprites = []
  }

  build()
  return { build, draw, dispose }
}
