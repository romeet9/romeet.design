import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BASE, usePBR } from './assets'
import { rng } from './rand'
import { useLeafMaterial, gust } from './Trees'
import { tuftGeometry, grassMaterial } from './Grass'

// The distant floating islands: shapes from "Floating Islands" by ItamarBN (CC BY 4.0,
// https://sketchfab.com/3d-models/floating-islands-ed0cae6e05e545e9a333e0bbb2744b17), stripped to the bare rock
// (public/park/island/islands.glb: no weeds, no painted tree, no painted textures). They are dressed here with the
// same real fieldstone and grass as the main island, projected triplanar in world space, with the horizon haze.


const CLUSTERS = [
  { p: [-34, 9, -88], s: 3.6, ry: 0.5, bob: 0.0 },
  { p: [52, 20, -125], s: 3.0, ry: 2.4, bob: 1.7 },
  { p: [22, -15, -52], s: 1.7, ry: 4.1, bob: 3.1 },
  // a low chain near the horizon, below the eye line, so their green tops and waterfalls show behind the desk
  { p: [-8, -13, -80], s: 2.5, ry: 1.0, bob: 0.9 },
  { p: [-66, -15, -100], s: 3.0, ry: 3.3, bob: 2.2 },
  { p: [48, -14, -92], s: 2.7, ry: 5.0, bob: 4.0 },
]
// the model's own centre, so a cluster turns round its middle
const CENTRE = [-0.5, -0.6, -0.6]

function useRockMaterial(rock, grass, low) {
  return useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0, envMapIntensity: 1.1 })
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uRockMap = { value: rock.map }
      sh.uniforms.uRockNrm = { value: rock.normalMap }
      sh.uniforms.uRockRough = { value: rock.roughnessMap }
      sh.uniforms.uGrassMap = { value: grass.map }
      sh.uniforms.uTile = { value: 0.24 }
      sh.uniforms.uRockTint = { value: new THREE.Color('#bfa98c') }
      sh.uniforms.uGrassTint = { value: new THREE.Color('#8fc95a') }
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 fp = vec4(position, 1.0); vec3 fn = normal;
#ifdef USE_INSTANCING
fp = instanceMatrix * fp; fn = mat3(instanceMatrix) * fn;
#endif
vWPos = (modelMatrix * fp).xyz; vWN = normalize(mat3(modelMatrix) * fn);`)
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vWPos; varying vec3 vWN;
uniform sampler2D uRockMap, uRockNrm, uRockRough, uGrassMap;
uniform float uTile; uniform vec3 uRockTint, uGrassTint;`
        )
        .replace(
          '#include <map_fragment>',
          `vec3 wn0 = normalize(vWN);
vec3 bw = pow(abs(wn0), vec3(5.0)); bw /= (bw.x + bw.y + bw.z);
vec3 rp = vWPos * uTile;
vec3 rc = texture2D(uRockMap, rp.zy).rgb * bw.x + texture2D(uRockMap, rp.xz).rgb * bw.y + texture2D(uRockMap, rp.xy).rgb * bw.z;
float lowN = texture2D(uRockMap, vWPos.xz * uTile * 0.21).g;
// break the repeat: a second, larger sample, a slow tone drift and faint horizontal strata
vec3 rpb = rp * 0.29 + 7.3;
vec3 rc2 = texture2D(uRockMap, rpb.zy).rgb * bw.x + texture2D(uRockMap, rpb.xz).rgb * bw.y + texture2D(uRockMap, rpb.xy).rgb * bw.z;
float drip = texture2D(uRockMap, vec2((vWPos.x + vWPos.z * 0.7) * uTile * 0.5, vWPos.y * uTile * 0.025)).g;
rc = mix(rc, rc2 * 1.15, 0.5) * (0.62 + 0.8 * drip) * (0.78 + 0.44 * lowN) * (0.88 + 0.12 * sin(vWPos.y * 1.7 + lowN * 5.0));
float top = smoothstep(0.6, 0.82, wn0.y + (lowN - 0.5) * 0.4);
vec3 gc = texture2D(uGrassMap, vWPos.xz * uTile * 1.6).rgb;
vec3 base = mix(rc * uRockTint, gc * uGrassTint, top);
base *= mix(0.74, 1.0, smoothstep(-0.9, 0.3, wn0.y)); // the underside sits in shadow, but the cloud sea bounces light up
diffuseColor.rgb *= base;`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float rr = texture2D(uRockRough, rp.zy).g * bw.x + texture2D(uRockRough, rp.xz).g * bw.y + texture2D(uRockRough, rp.xy).g * bw.z;
float roughnessFactor = mix(clamp(rr + 0.05, 0.3, 1.0), 0.95, top);`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `{
  vec3 tx = texture2D(uRockNrm, rp.zy).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(uRockNrm, rp.xz).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(uRockNrm, rp.xy).xyz * 2.0 - 1.0;
  tx = vec3(tx.xy + wn0.zy, abs(tx.z) * wn0.x);
  ty = vec3(ty.xy + wn0.xz, abs(ty.z) * wn0.y);
  tz = vec3(tz.xy + wn0.xy, abs(tz.z) * wn0.z);
  vec3 wnn = normalize(tx.zyx * bw.x + ty.xzy * bw.y + tz.xyz * bw.z);
  wnn = normalize(mix(wnn, wn0, top * 0.6));
  normal = normalize((viewMatrix * vec4(wnn, 0.0)).xyz);
}`
        )
        .replace(
          '#include <fog_fragment>',
          `float dd = distance(vWPos, cameraPosition);
float hz = 1.0 - exp(-dd * 0.0022);
float under = smoothstep(0.15, -0.85, wn0.y);
gl_FragColor.rgb += vec3(1.0, 0.86, 0.68) * under * 0.085 * (0.6 + 0.4 * texture2D(uRockMap, vWPos.xz * uTile * 0.21).g);
gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.66, 0.77, 0.92), hz);`
        )
    }
    m.customProgramCacheKey = () => 'far-islands'
    return m
  }, [rock, grass, low])
}

// ------------------------------------------------------------------ detail on the islands
const HAZE = 'vec3(0.66, 0.77, 0.92)'
const paint = (g, col) => {
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) { a[3 * i] = c.r; a[3 * i + 1] = c.g; a[3 * i + 2] = c.b }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3))
  return g
}
const flat = (g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n }
// ---- the park's trees and grass, scaled to the far lands: the same lathed bark trunk and limbs, the same alpha-cut leaf-card canopy
// (the leaves atlas) and the same curved-blade grass tufts. Each tree is baked into one bark geometry and one leaf geometry, so
// any number of instances costs two draw calls per variant.
const LEAF_TINTS = ['#ffffff', '#e4e8c8', '#cfd6b0', '#f1e2b0', '#b9c49e', '#dcd2a2']
const CARD = new THREE.PlaneGeometry(1, 1)
export function bakeTree(spec) {
  const r = rng(spec.seed)
  const { h, tr, cy, rx, ry, cards, size, blobs } = spec
  const prof = [[1.55, 0], [1.2, 0.1], [1.02, 0.32], [0.93, 0.8], [0.86, h * 0.55], [0.74, h * 0.95], [0.6, h]]
  const bark = [new THREE.LatheGeometry(prof.map(([k, y]) => new THREE.Vector2(k * tr, y)), 12)]
  const pivot = new THREE.Vector3(0, h * 0.9, 0)
  const list = []
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + r() * 0.7
    const d = i === 0 ? 0 : rx * (0.38 + r() * 0.32)
    list.push({ c: new THREE.Vector3(Math.cos(a) * d, cy + (i === 0 ? ry * 0.35 : (r() - 0.45) * ry * 0.7), Math.sin(a) * d), br: rx * (i === 0 ? 0.62 : 0.42 + r() * 0.18) })
  }
  // main limbs from the crown to each blob
  list.slice(1).forEach((b) => {
    const from = new THREE.Vector3(0, h * 0.82, 0), to = new THREE.Vector3(b.c.x * 0.75, b.c.y - b.br * 0.3, b.c.z * 0.75)
    const len = from.distanceTo(to)
    const cg = new THREE.CylinderGeometry(tr * 0.18, tr * 0.42, len, 6, 1)
    cg.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()))
    cg.translate(...from.clone().add(to).multiplyScalar(0.5).toArray())
    bark.push(cg)
  })
  const per = Math.floor(cards / blobs)
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), n = new THREE.Vector3(), sc = new THREE.Vector3()
  const Z = new THREE.Vector3(0, 0, 1), col = new THREE.Color(), quads = []
  list.forEach((b) => {
    for (let k = 0; k < per; k++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2
      const dir = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(th), u, Math.sqrt(1 - u * u) * Math.sin(th))
      p.copy(b.c).addScaledVector(dir, b.br * (0.45 + 0.55 * Math.cbrt(r()))).sub(pivot)
      p.y = Math.max(p.y * 0.8, -h * 0.1)
      p.add(pivot)
      n.copy(dir).add(new THREE.Vector3((r() - 0.5) * 1.2, 0.7 + r() * 0.4, (r() - 0.5) * 1.2)).normalize()
      q.setFromUnitVectors(Z, n); q2.setFromAxisAngle(n, r() * Math.PI * 2); q.premultiply(q2)
      const s0 = size * (0.75 + r() * 0.5)
      m.compose(p, q, sc.set(s0, s0, s0))
      const g = CARD.clone().applyMatrix4(m)
      col.set(LEAF_TINTS[Math.floor(r() * LEAF_TINTS.length)]).multiplyScalar(0.82 + r() * 0.22 + (dir.y > 0.3 ? 0.08 : -0.06))
      const c = new Float32Array(12); for (let i = 0; i < 4; i++) { c[3 * i] = col.r; c[3 * i + 1] = col.g; c[3 * i + 2] = col.b }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3))
      quads.push(g)
    }
  })
  return { bark: mergeGeometries(bark), leaf: mergeGeometries(quads) }
}
// a shrub: one blob of leaf cards close to the ground
export function bakeShrub(seed) {
  const r = rng(seed), m = new THREE.Matrix4(), q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), p = new THREE.Vector3(), n = new THREE.Vector3(), sc = new THREE.Vector3()
  const Z = new THREE.Vector3(0, 0, 1), col = new THREE.Color(), quads = []
  for (let k = 0; k < 70; k++) {
    const u = r() * 2 - 1, th = r() * Math.PI * 2
    const dir = new THREE.Vector3(Math.sqrt(1 - u * u) * Math.cos(th), Math.abs(u) * 0.8, Math.sqrt(1 - u * u) * Math.sin(th))
    p.copy(dir).multiplyScalar(0.55 * (0.5 + 0.5 * Math.cbrt(r()))); p.y += 0.12
    n.copy(dir).add(new THREE.Vector3((r() - 0.5), 0.6, (r() - 0.5))).normalize()
    q.setFromUnitVectors(Z, n); q2.setFromAxisAngle(n, r() * Math.PI * 2); q.premultiply(q2)
    const s0 = 0.34 * (0.75 + r() * 0.5)
    m.compose(p, q, sc.set(s0, s0, s0))
    const g = CARD.clone().applyMatrix4(m)
    col.set(LEAF_TINTS[Math.floor(r() * LEAF_TINTS.length)]).multiplyScalar(0.7 + r() * 0.2 + (dir.y > 0.4 ? 0.06 : -0.05))
    const c = new Float32Array(12); for (let i = 0; i < 4; i++) { c[3 * i] = col.r; c[3 * i + 1] = col.g; c[3 * i + 2] = col.b }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    quads.push(g)
  }
  return mergeGeometries(quads)
}

// a small marble pavilion: plinth, four columns, a half-fallen roof slab and one column on its side
function ruin() {
  const box = (w, h, d, x, y, z, c) => paint(flat(new THREE.BoxGeometry(w, h, d).translate(x, y, z)), c)
  const col = (x, y, z, h, c) => paint(flat(new THREE.CylinderGeometry(0.026, 0.03, h, 10).translate(x, y, z)), c)
  const fall = flat(new THREE.CylinderGeometry(0.026, 0.03, 0.22, 10)); fall.rotateZ(Math.PI / 2); fall.rotateY(0.6); fall.translate(0.2, 0.028, 0.2)
  return mergeGeometries([
    box(0.56, 0.035, 0.32, 0, 0.0175, 0, '#d8d1bf'), box(0.5, 0.02, 0.27, 0, 0.045, 0, '#e6e0cf'),
    col(-0.2, 0.2, -0.1, 0.3, '#eee8d8'), col(0.2, 0.2, -0.1, 0.3, '#eee8d8'), col(-0.2, 0.2, 0.1, 0.3, '#eee8d8'), col(0.2, 0.17, 0.1, 0.24, '#e6e0cf'),
    box(0.5, 0.04, 0.12, 0, 0.375, -0.1, '#d8d1bf'), box(0.2, 0.035, 0.12, -0.16, 0.375, 0.1, '#d8d1bf'),
    paint(fall, '#e6e0cf'),
  ])
}

const ssm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
// cliffs, not a smooth wedge: push the flanks in and out with lumps and horizontal strata (the grassy top is left alone)
function craggy(root) {
  root.updateMatrixWorld(true)
  const inv = root.matrixWorld.clone().invert(), v = new THREE.Vector3()
  root.traverse((o) => {
    if (!o.isMesh || o.geometry.userData.crag) return
    const g = o.geometry; g.userData.crag = true
    const m = inv.clone().multiply(o.matrixWorld), mi = m.clone().invert(), P = g.attributes.position
    const box = new THREE.Box3(), pr = []
    for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(m); pr.push(v.clone()); box.expandByPoint(v) }
    const ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), h = Math.max(sz.y, 1e-3)
    const A = 0.26 * Math.min(1, Math.max(sz.x, sz.z) / 6)
    for (let i = 0; i < P.count; i++) {
      const q = pr[i], mask = ssm(0.03, 0.22, (box.max.y - q.y) / h)
      if (mask <= 0) continue
      const n1 = Math.sin(q.x * 1.9 + 1.3) * Math.sin(q.y * 2.4 + 0.7) * Math.sin(q.z * 2.1 + 0.2)
      const n2 = Math.sin(q.x * 4.7 + q.y * 3.9) * Math.sin(q.z * 5.3 - q.y * 2.1)
      const strata = 1 - 2 * Math.abs(Math.sin(q.y * 6.5 + Math.sin(q.x * 2.7 + q.z * 2.3) * 1.4))
      const d = A * (0.55 * n1 + 0.3 * n2 + 0.32 * strata) * mask
      v.set(q.x - ctr.x, (q.y - ctr.y) * 0.4, q.z - ctr.z).normalize().multiplyScalar(d).add(q).applyMatrix4(mi)
      P.setXYZ(i, v.x, v.y, v.z)
    }
    if (g.index) g.computeVertexNormals()
    g.computeBoundingSphere()
  })
}

function useTops(gltf, low) {
  return useMemo(() => {
    const root = gltf.scene
    craggy(root)
    root.updateMatrixWorld(true)
    const inv = root.matrixWorld.clone().invert()
    const tris = [], meshes = []
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3()
    const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nm = new THREE.Matrix3()
    root.traverse((o) => {
      if (!o.isMesh) return
      const m = inv.clone().multiply(o.matrixWorld)
      nm.getNormalMatrix(m)
      const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, I = g.index
      const cnt = (I ? I.count : P.count) / 3, mi = meshes.length
      const mesh = { area: 0, cx: 0, cz: 0 }
      for (let k = 0; k < cnt; k++) {
        const i0 = I ? I.getX(3 * k) : 3 * k, i1 = I ? I.getX(3 * k + 1) : 3 * k + 1, i2 = I ? I.getX(3 * k + 2) : 3 * k + 2
        n.fromBufferAttribute(N, i0).add(t.fromBufferAttribute(N, i1)).add(t.fromBufferAttribute(N, i2)).applyMatrix3(nm).normalize()
        if (n.y < 0.9) continue
        a.fromBufferAttribute(P, i0).applyMatrix4(m); b.fromBufferAttribute(P, i1).applyMatrix4(m); c.fromBufferAttribute(P, i2).applyMatrix4(m)
        const area = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() * 0.5
        if (area < 1e-6) continue
        tris.push({ a: a.clone(), b: b.clone(), c: c.clone(), area, mesh: mi })
        mesh.area += area; mesh.cx += (a.x + b.x + c.x) / 3 * area; mesh.cz += (a.z + b.z + c.z) / 3 * area
      }
      if (mesh.area > 0) { mesh.cx /= mesh.area; mesh.cz /= mesh.area }
      meshes.push(mesh)
    })
    const R = rng(77)
    const total = tris.reduce((s, q) => s + q.area, 0)
    const cum = []; tris.reduce((s, q, i) => (cum[i] = s + q.area), 0)
    const pickTri = () => { const r = R() * total; let lo = 0, hi = cum.length - 1; while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < r) lo = mid + 1; else hi = mid }; return tris[lo] }
    const pointOn = (q, pull = 0.05) => {
      let u = R(), v = R(); if (u + v > 1) { u = 1 - u; v = 1 - v }
      const x = q.a.x + u * (q.b.x - q.a.x) + v * (q.c.x - q.a.x), y = q.a.y + u * (q.b.y - q.a.y) + v * (q.c.y - q.a.y), z = q.a.z + u * (q.b.z - q.a.z) + v * (q.c.z - q.a.z)
      const m = meshes[q.mesh]
      return [x + (m.cx - x) * pull, y - 0.004, z + (m.cz - z) * pull] // a touch inland, and sunk a hair into the turf
    }
    const biggest = Math.max(...meshes.map((m) => m.area))
    const mainMeshes = meshes.map((m, i) => ({ ...m, i })).filter((m) => m.area > biggest * 0.28)
    // ruins at the heart of each main island, waterfalls at two rim points
    const ruins = [], falls = []
    mainMeshes.forEach((m) => {
      const mine = tris.filter((q) => q.mesh === m.i)
      let best = mine[0], bd = 1e9
      mine.forEach((q) => { const d = Math.hypot((q.a.x + q.b.x + q.c.x) / 3 - m.cx, (q.a.z + q.b.z + q.c.z) / 3 - m.cz); if (d < bd) { bd = d; best = q } })
      ruins.push({ p: pointOn(best, 0), s: 1.0 + R() * 0.3, ry: R() * 6.283 })
      for (let f = 0; f < 2; f++) {
        const th = R() * 6.283, dx = Math.cos(th), dz = Math.sin(th)
        let far = mine[0], fd = -1e9
        mine.forEach((q) => { const d = ((q.a.x + q.b.x + q.c.x) / 3 - m.cx) * dx + ((q.a.z + q.b.z + q.c.z) / 3 - m.cz) * dz; if (d > fd) { fd = d; far = q } })
        const pp = pointOn(far, 0)
        falls.push({ p: [pp[0] + dx * 0.03, pp[1] + 0.01, pp[2] + dz * 0.03], w: 0.22 + R() * 0.16, len: 3.2 + R() * 2.6 })
      }
    })
    const ruinNear = (x, z) => ruins.some((q) => Math.hypot(q.p[0] - x, q.p[2] - z) < 0.5)
    // groves: trees thicken where a slow field is high
    const grove = (x, z) => 0.5 + 0.5 * Math.sin(x * 1.1 + 0.6) * Math.sin(z * 1.4 + 1.3)
    const round = [[], [], [], []], bushes = [], boulders = [], tufts = [[], [], []]
    const nT = Math.min(low ? 260 : 620, Math.round(total * 3))
    for (let k = 0, placed = 0; k < nT * 3 && placed < nT; k++) {
      const q = pickTri(), p = pointOn(q, 0.06)
      if (R() > 0.12 + 0.88 * grove(p[0], p[2]) ** 1.6 || ruinNear(p[0], p[2])) continue
      placed++
      round[Math.floor(R() * 4)].push({ p, s: 0.05 + R() * R() * 0.045 + R() * 0.012, sy: 0.88 + R() * 0.3, ry: R() * 6.283 })
    }
    const nB = Math.min(low ? 200 : 520, Math.round(total * 2.6))
    for (let k = 0; k < nB * 2 && bushes.length < nB; k++) {
      const q = pickTri(), p = pointOn(q, 0.04)
      if (ruinNear(p[0], p[2])) continue
      bushes.push({ p, s: 0.08 + R() * R() * 0.16, sy: 0.8 + R() * 0.4, ry: R() * 6.283 })
    }
    // grass: the park's curved-blade tufts, the same tints
    const tints = ['#ffffff', '#ebe5c4', '#d6dcb6', '#f1e3b4', '#c9d1a6']
    const nG = Math.min(low ? 900 : 2400, Math.round(total * 100))
    for (let k = 0; k < nG; k++) {
      const q = pickTri(), p = pointOn(q, 0.02)
      if (ruinNear(p[0], p[2])) continue
      tufts[k % 3].push({ p: [p[0], p[1] + 0.004, p[2]], s: 0.2 + R() * 0.14, sy: 0.85 + R() * 0.4, ry: R() * 6.283, c: new THREE.Color(tints[Math.floor(R() * tints.length)]).multiplyScalar(0.85 + R() * 0.25) })
    }
    // small boulders resting on the grass
    for (let k = 0; k < (low ? 30 : 80); k++) {
      const q = pickTri(), p = pointOn(q, 0.03)
      if (ruinNear(p[0], p[2])) continue
      boulders.push({ p: [p[0], p[1] + 0.01, p[2]], s: 0.025 + R() * R() * 0.09, ry: R() * 6.283, sy: 0.6 + R() * 0.4 })
    }
    // loose rocks drifting round the cluster
    const box = new THREE.Box3()
    tris.forEach((q) => { box.expandByPoint(q.a); box.expandByPoint(q.c) })
    const ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3())
    const pebbles = []
    for (let k = 0; k < (low ? 10 : 24); k++) {
      const th = R() * 6.283, rr = 0.62 + R() * 0.45
      pebbles.push({ p: [ctr.x + Math.cos(th) * sz.x * rr, box.min.y - 2.5 + R() * (sz.y + 9), ctr.z + Math.sin(th) * sz.z * rr], s: 0.12 + R() * R() * 0.7, ry: 0, c: new THREE.Color('#ffffff') })
    }
    if (typeof window !== 'undefined') window.__farDetail = { total, trees: round.flat().length, bushes: bushes.length, ruins: ruins.length, falls: falls.length, size: sz.toArray() }
    return { round, bushes, boulders, tufts, ruins, falls, pebbles }
  }, [gltf, low])
}

function Inst({ geo, mat, items, tint = true }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3()
    items.forEach((it, i) => {
      q.setFromEuler(e.set(0, it.ry || 0, 0)); sc.set(it.s || 1, (it.s || 1) * (it.sy || 1), it.s || 1)
      m.compose(new THREE.Vector3(...it.p), q, sc)
      ref.current.setMatrixAt(i, m)
      if (tint && it.c) ref.current.setColorAt(i, it.c)
    })
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
  }, [items, tint])
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />
}

function useDetailKit(leafBase, barkTex) {
  return useMemo(() => {
    const haze = (m, key = 'far-detail') => {
      const prev = m.onBeforeCompile
      m.onBeforeCompile = (sh, rr) => {
        if (prev) prev.call(m, sh, rr)
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 fw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
fw = instanceMatrix * fw;
#endif
vWPos = (modelMatrix * fw).xyz;`)
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
          .replace('#include <fog_fragment>', `float hzd = 1.0 - exp(-distance(vWPos, cameraPosition) * 0.0022);
gl_FragColor.rgb = mix(gl_FragColor.rgb, ${HAZE}, hzd);`)
      }
      m.customProgramCacheKey = () => key
      return m
    }
    // the leaves glow a little where the sun comes through them (it sits behind the far lands)
    const leaf = (() => { const m = leafBase.clone(); m.vertexColors = true; m.emissive = new THREE.Color('#2e4a1a'); m.emissiveIntensity = 0.26; return haze(m, 'far-leaf') })()
    const stone = haze(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0, emissive: new THREE.Color('#4a4636'), emissiveIntensity: 0.18 }))
    const bark = haze(new THREE.MeshStandardMaterial({ ...barkTex, color: '#d6cfc0', roughness: 1, normalScale: new THREE.Vector2(1.3, 1.3) }), 'far-bark')
    const grassUni = { uTime: { value: 0 }, uGust: { value: 0.5 } }
    const grass = haze(grassMaterial(grassUni), 'far-grass')
    const trees = [
      { seed: 201, h: 3.4, tr: 0.34, cy: 6.4, rx: 4.0, ry: 2.3 },
      { seed: 202, h: 4.4, tr: 0.3, cy: 7.6, rx: 2.9, ry: 2.9 },
      { seed: 203, h: 2.8, tr: 0.38, cy: 5.0, rx: 4.6, ry: 1.9 },
      { seed: 204, h: 3.8, tr: 0.32, cy: 6.8, rx: 3.4, ry: 2.6 },
    ].map((t) => bakeTree({ ...t, cards: 200, blobs: 6, size: 1.5 }))
    const rr = rng(311)
    const fall = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `varying vec2 vUv; varying vec3 vW; uniform float uTime;
void main(){ vUv = uv; vec3 pp = position; float fall = 1.0 - uv.y;
  pp.x *= 1.0 + fall * 0.9; pp.x += sin(position.y * 0.9 + uTime * 0.4) * 0.06 * fall + sin(position.y * 2.7 + uTime * 1.1) * 0.02;
  vec4 w = modelMatrix * vec4(pp, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vW; uniform float uTime;
float hs(float n){ return fract(sin(n * 91.7) * 437.5); }
void main(){
  float x = vUv.x, y = vUv.y;
  float edge = smoothstep(0.0, 0.3, x) * smoothstep(1.0, 0.7, x);
  float cell = floor(x * 12.0), h = hs(cell + 1.0);
  float v = fract(y * (4.0 + h * 5.0) + uTime * (0.45 + h * 0.7) + h * 9.0);
  float streak = smoothstep(0.0, 0.35, v) * smoothstep(1.0, 0.45, v);
  float a = edge * (0.4 + 0.6 * streak) * smoothstep(0.0, 0.55, y) * smoothstep(1.0, 0.96, y);
  float hz = 1.0 - exp(-distance(vW, cameraPosition) * 0.0022);
  vec3 c = mix(vec3(0.74, 0.88, 1.0), vec3(1.0), streak);
  c = mix(c, ${HAZE}, hz * 0.8);
  gl_FragColor = vec4(c, a * 0.6 * (1.0 - hz * 0.45));
}`,
    })
    const pebble = (() => {
      const g = flat(new THREE.IcosahedronGeometry(1, 2)), P = g.attributes.position
      for (let i = 0; i < P.count; i++) {
        const px = P.getX(i), py = P.getY(i), pz = P.getZ(i)
        const k = 1 + 0.28 * Math.sin(px * 3.1 + 1.0) * Math.cos(py * 2.7 + pz * 3.3) + 0.1 * Math.sin(pz * 7.0 + px * 5.0)
        P.setXYZ(i, px * k, py * k * 0.8, pz * k)
      }
      g.computeVertexNormals(); return g
    })()
    return { leaf, bark, grass, grassUni, stone, fall, pebble, treeBark: trees.map((t) => t.bark), treeLeaf: trees.map((t) => t.leaf), shrub: bakeShrub(7), tuft: [tuftGeometry(rr), tuftGeometry(rr), tuftGeometry(rr)], ruin: ruin(), fallGeo: (w, len) => new THREE.PlaneGeometry(w, len, 1, 24).translate(0, -len / 2, 0) }
  }, [])
}

function Falls({ falls, kit }) {
  const geos = useMemo(() => falls.map((f) => kit.fallGeo(f.w, f.len)), [falls, kit])
  return (
    <>
      {falls.map((f, i) => (
        <group key={i} position={f.p}>
          <mesh geometry={geos[i]} material={kit.fall} frustumCulled={false} />
          <mesh geometry={geos[i]} material={kit.fall} rotation={[0, Math.PI / 2, 0]} frustumCulled={false} />
        </group>
      ))}
    </>
  )
}

export default function FarIslands({ cfg }) {
  const gltf = useGLTF(BASE + 'island/islands.glb')
  const rock = usePBR('wall')
  const grass = usePBR('grass')
  const low = !!(cfg && cfg.dust < 50)
  const mat = useRockMaterial(rock, grass, low)
  const leafBase = useLeafMaterial()
  const barkTex = usePBR('bark', [1.5, 2])
  const kit = useDetailKit(leafBase, barkTex)
  const det = useTops(gltf, low)
  const refs = useRef([])
  const copies = useMemo(
    () =>
      CLUSTERS.map(() => {
        const g = gltf.scene.clone(true)
        g.traverse((o) => {
          if (o.isMesh) { o.material = mat; o.castShadow = false; o.receiveShadow = false; o.frustumCulled = false }
        })
        return g
      }),
    [gltf, mat]
  )
  useFrame((s) => {
    const t = s.clock.elapsedTime
    kit.fall.uniforms.uTime.value = t
    kit.grassUni.uTime.value = t; kit.grassUni.uGust.value = gust(t)
    CLUSTERS.forEach((c, i) => {
      const g = refs.current[i]
      if (!g) return
      g.position.set(c.p[0], c.p[1] + Math.sin(t * 0.17 + c.bob) * 0.9, c.p[2])
      g.rotation.y = c.ry + t * 0.004
    })
  })
  useEffect(() => () => { mat.dispose(); kit.leaf.dispose(); kit.stone.dispose(); kit.bark.dispose(); kit.grass.dispose(); kit.fall.dispose() }, [mat, kit])
  return (
    <>
      {CLUSTERS.map((c, i) => (
        <group key={i} ref={(el) => (refs.current[i] = el)} position={c.p} scale={c.s} rotation={[0, c.ry, 0]}>
          <group position={[-CENTRE[0], -CENTRE[1], -CENTRE[2]]}>
            <primitive object={copies[i]} />
            {det.round.map((items, k) => (
              <group key={'r' + k}>
                <Inst geo={kit.treeBark[k]} mat={kit.bark} items={items} tint={false} />
                <Inst geo={kit.treeLeaf[k]} mat={kit.leaf} items={items} tint={false} />
              </group>
            ))}
            {det.tufts.map((items, k) => <Inst key={'g' + k} geo={kit.tuft[k]} mat={kit.grass} items={items} />)}
            <Inst geo={kit.pebble} mat={mat} items={det.boulders} tint={false} />
            <Inst geo={kit.shrub} mat={kit.leaf} items={det.bushes} tint={false} />
            <Inst geo={kit.ruin} mat={kit.stone} items={det.ruins} tint={false} />
            <Inst geo={kit.pebble} mat={mat} items={det.pebbles} tint={false} />
            <Falls falls={det.falls} kit={kit} />
          </group>
        </group>
      ))}
    </>
  )
}
