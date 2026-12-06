import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { timeline } from './timeline'
import { rng } from './rand'
import { PAGE_W, PAGE_H, NB_Z, DESK_Y, L, chapter, flipOf, leafBend, leafPoint, leafY, leafFlip, T_REACH, T_FLIP } from './islandPath'

// Your right hand: it rests at the edge of the desk, reaches for the corner of the page, pinches it, carries the leaf over
// and lets go. Built from tapered limbs on a joint hierarchy (palm, four fingers of three phalanges, a thumb of three),
// shaded as skin (sheen, a warm shadow side, pores in the bump), with a rolled shirt sleeve. The pinch pose of the thumb is
// solved once at start-up so the pad really meets the index finger, whatever the dimensions.

const D = Math.PI / 180
const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = (v) => Math.min(1, Math.max(0, v))
const smooth = (t) => { t = clamp01(t); return t * t * (3 - 2 * t) }

function skinBump() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#808080'
  g.fillRect(0, 0, 256, 256)
  const r = rng(7)
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.12)'
    g.beginPath(); g.arc(r() * 256, r() * 256, 0.8 + r() * 1.6, 0, 7); g.fill()
  }
  g.strokeStyle = 'rgba(0,0,0,0.1)'
  for (let i = 0; i < 90; i++) { // fine creases across the finger
    const y = r() * 256, x = r() * 256
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + 20 + r() * 50, y + (r() - 0.5) * 3); g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(3, 2)
  return t
}
function fabricMap() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#d3d9e1'
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 256; i += 2) { g.fillStyle = i % 4 ? 'rgba(80,100,130,0.07)' : 'rgba(255,255,255,0.09)'; g.fillRect(i, 0, 1, 256); g.fillRect(0, i, 256, 1) }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(6, 10)
  t.anisotropy = 8
  return t
}

function makeHand() {
  const bump = skinBump()
  const skin = new THREE.MeshPhysicalMaterial({ color: '#a9774f', roughness: 0.55, sheen: 0.7, sheenColor: new THREE.Color('#ff8f6d'), sheenRoughness: 0.45, bumpMap: bump, bumpScale: 0.35, emissive: '#4a1608', emissiveIntensity: 0.1 })
  const nail = new THREE.MeshPhysicalMaterial({ color: '#d9a58b', roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.2 })
  const cloth = new THREE.MeshStandardMaterial({ map: fabricMap(), roughness: 0.92, side: THREE.DoubleSide })
  const geo = new Map()
  const G = (key, make) => { if (!geo.has(key)) geo.set(key, make()); return geo.get(key) }

  const root = new THREE.Group() // hand frame: wrist at the origin, fingers toward -z, back of the hand +y, thumb toward -x
  const mesh = (parent, geometry, material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, material)
    m.position.set(x, y, z)
    m.castShadow = true
    m.receiveShadow = true
    parent.add(m)
    return m
  }
  const ball = (parent, r, x = 0, y = 0, z = 0) => mesh(parent, G('s' + r, () => new THREE.SphereGeometry(r, 16, 12)), skin, x, y, z)
  const seg = (parent, r0, r1, len) => mesh(parent, G(`c${r0}-${r1}-${len}`, () => {
    const g = new THREE.CylinderGeometry(r1, r0, len, 18, 1, true)
    g.rotateX(-Math.PI / 2)
    g.translate(0, 0, -len / 2)
    return g
  }), skin)

  // palm: a flattened ellipsoid, a knuckle bar, the thenar and hypothenar pads, the wrist
  const palm = ball(root, 1, 0, 0, -0.052)
  palm.scale.set(0.043, 0.0135, 0.056)
  const bar = mesh(root, G('bar', () => { const g = new THREE.CapsuleGeometry(0.0105, 0.064, 6, 14); g.rotateZ(Math.PI / 2); return g }), skin, 0, 0.0015, -0.094)
  bar.scale.set(1, 0.92, 1)
  const thenar = ball(root, 1, -0.027, -0.005, -0.04); thenar.scale.set(0.021, 0.012, 0.03)
  const hypo = ball(root, 1, 0.028, -0.004, -0.05); hypo.scale.set(0.016, 0.01, 0.032)
  const wrist = mesh(root, G('wrist', () => { const g = new THREE.CylinderGeometry(0.0285, 0.0295, 0.04, 20, 1, false); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.0); return g }), skin)
  wrist.scale.set(1, 0.74, 1)

  const finger = (x, z, lens, rad, splay) => {
    const base = new THREE.Group()
    base.position.set(x, 0, z)
    base.rotation.y = splay
    root.add(base)
    const j1 = new THREE.Group(); base.add(j1)
    ball(j1, rad[0] * 1.04)
    seg(j1, rad[0], rad[1], lens[0])
    const j2 = new THREE.Group(); j2.position.z = -lens[0]; j1.add(j2)
    ball(j2, rad[1] * 1.02)
    seg(j2, rad[1], rad[2], lens[1])
    const j3 = new THREE.Group(); j3.position.z = -lens[1]; j2.add(j3)
    ball(j3, rad[2] * 1.02)
    seg(j3, rad[2], rad[3], lens[2])
    ball(j3, rad[3], 0, 0, -lens[2])
    const n = mesh(j3, G('nail', () => new THREE.SphereGeometry(1, 12, 8)), nail, 0, rad[3] * 0.62, -lens[2] * 0.55)
    n.scale.set(rad[3] * 0.72, 0.0012, lens[2] * 0.42)
    const tip = new THREE.Object3D(); tip.position.set(0, 0, -lens[2]); j3.add(tip)
    return { base, joints: [j1, j2, j3], tip }
  }
  const idx = finger(-0.0265, -0.094, [0.043, 0.025, 0.02], [0.0095, 0.0086, 0.0077, 0.0069], 3 * D)
  const mid = finger(-0.0088, -0.097, [0.047, 0.029, 0.021], [0.0098, 0.0089, 0.008, 0.0071], 0)
  const rng_ = finger(0.0092, -0.094, [0.043, 0.027, 0.02], [0.0092, 0.0084, 0.0075, 0.0067], -3 * D)
  const pnk = finger(0.0262, -0.087, [0.034, 0.019, 0.018], [0.0082, 0.0074, 0.0067, 0.006], -9 * D)
  const fingers = [idx, mid, rng_, pnk]

  // thumb: base group (rotation y spreads it, x lifts it, z rolls it) and three phalanges
  const tb = new THREE.Group()
  tb.position.set(-0.03, -0.008, -0.04)
  root.add(tb)
  const t1 = new THREE.Group(); tb.add(t1)
  ball(t1, 0.0135)
  seg(t1, 0.0135, 0.0118, 0.046)
  const t2 = new THREE.Group(); t2.position.z = -0.046; t1.add(t2)
  ball(t2, 0.0122)
  seg(t2, 0.0122, 0.0104, 0.034)
  const t3 = new THREE.Group(); t3.position.z = -0.034; t2.add(t3)
  ball(t3, 0.0106)
  seg(t3, 0.0106, 0.0092, 0.029)
  ball(t3, 0.0092, 0, 0, -0.029)
  const tn = mesh(t3, G('nail', () => new THREE.SphereGeometry(1, 12, 8)), nail, 0, 0.0066, -0.016)
  tn.scale.set(0.0072, 0.0012, 0.0125)
  const tTip = new THREE.Object3D(); tTip.position.set(0, 0, -0.029); t3.add(tTip)
  const thumb = { tb, joints: [t1, t2, t3], tip: tTip }

  // ---- poses (degrees). fingers: [mcp, pip, dip] curls (negative bends the tip down). thumb: [spread y, lift x, roll z, mcp x, ip x]
  const POSE = {
    relaxed: { f: [[-12, -20, -10], [-16, -26, -12], [-22, -32, -14], [-28, -36, -16]], t: [36, -6, 0, -10, -8] },
    open: { f: [[-3, -8, -4], [-18, -26, -12], [-26, -34, -14], [-32, -38, -16]], t: [54, -4, 8, -4, -2] },
    pinch: { f: [[-24, -36, -22], [-50, -64, -30], [-58, -70, -32], [-64, -72, -34]], t: [30, -30, 10, -24, -12] },
  }
  const apply = (f, t) => {
    for (let i = 0; i < 4; i++) for (let k = 0; k < 3; k++) fingers[i].joints[k].rotation.x = f[i][k] * D
    thumb.tb.rotation.set(t[1] * D, t[0] * D, t[2] * D, 'YXZ')
    thumb.joints[0].rotation.x = 0
    thumb.joints[1].rotation.x = t[3] * D
    thumb.joints[2].rotation.x = t[4] * D
  }

  // solve the thumb so its tip pad meets the index tip (coordinate descent on the five thumb angles)
  const tipPos = (o) => { root.updateMatrixWorld(true); return o.getWorldPosition(new THREE.Vector3()) }
  const solve = () => {
    const p = POSE.pinch
    apply(p.f, p.t)
    const target = tipPos(idx.tip)
    const lim = [[10, 70], [-60, 10], [-30, 40], [-60, 5], [-50, 10]]
    let cur = p.t.slice()
    const err = (a) => { apply(p.f, a); return Math.abs(tipPos(thumb.tip).distanceTo(target) - 0.0125) }
    let best = err(cur)
    for (let step = 12; step > 0.3; step *= 0.7) {
      for (let it = 0; it < 6; it++) {
        for (let k = 0; k < 5; k++) {
          for (const s of [step, -step]) {
            const a = cur.slice()
            a[k] = Math.min(lim[k][1], Math.max(lim[k][0], a[k] + s))
            const e = err(a)
            if (e < best - 1e-6) { best = e; cur = a }
          }
        }
      }
    }
    p.t = cur
    apply(p.f, cur)
    const a = tipPos(idx.tip), b = tipPos(thumb.tip)
    return a.add(b).multiplyScalar(0.5) // pinch point in the hand frame (root is at the origin, untransformed)
  }
  const pinchPoint = solve()

  // forearm and rolled sleeve, along +z from the wrist (separate group: it points at the elbow, not along the hand)
  const arm = new THREE.Group()
  const fore = mesh(arm, G('fore', () => { const g = new THREE.CylinderGeometry(0.04, 0.0295, 0.34, 20, 1, false); g.rotateX(Math.PI / 2); g.translate(0, 0, 0.17); return g }), skin)
  fore.scale.set(1, 0.76, 1)
  ball(arm, 0.0285, 0, 0, 0).scale.set(1, 0.76, 1)
  const sleeveGeo = new THREE.CylinderGeometry(0.058, 0.047, 0.5, 40, 12, true)
  sleeveGeo.rotateX(Math.PI / 2)
  sleeveGeo.translate(0, 0, 0.115 + 0.25)
  {
    const p = sleeveGeo.attributes.position
    const r = rng(3)
    const ph = [r() * 6, r() * 6, r() * 6]
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      const a = Math.atan2(y, x), rr = Math.hypot(x, y)
      const f = 1 + 0.07 * Math.sin(a * 5 + ph[0] + z * 6) + 0.045 * Math.sin(a * 9 + ph[1] - z * 11) + 0.03 * Math.sin(z * 24 + a * 2 + ph[2])
      p.setXY(i, Math.cos(a) * rr * f, Math.sin(a) * rr * f * 0.9)
    }
    sleeveGeo.computeVertexNormals()
  }
  mesh(arm, sleeveGeo, cloth)
  const cuff = mesh(arm, G('cuff', () => { const g = new THREE.TorusGeometry(0.047, 0.005, 10, 40); g.translate(0, 0, 0.115); return g }), cloth)
  cuff.scale.set(1, 0.92, 1)

  root.scale.setScalar(0.95)
  const rig = new THREE.Group()
  rig.add(root, arm)
  return { rig, root, arm, fingers, thumb, POSE, apply, pinchPoint }
}

const REST = { p: new THREE.Vector3(0.34, DESK_Y + 0.05, NB_Z + 0.42), yaw: 22, pitch: -3, roll: -4 }
const ELBOW = new THREE.Vector3(0.72, DESK_Y - 0.02, NB_Z + 0.98)
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _w = new THREE.Vector3()
const poseQ = (yaw, pitch, roll) => _q.setFromEuler(_e.set(pitch * D, yaw * D, roll * D, 'YXZ')).clone()

export default function Hand() {
  const h = useMemo(makeHand, [])
  useEffect(() => () => h.rig.traverse((o) => { if (o.geometry) o.geometry.dispose() }), [h])

  useFrame(() => {
    const c = chapter(timeline.vortexU)
    // which turn the hand is working on
    const k = Math.min(L - 1, Math.floor(Math.min(c.page, L - 1e-4)))
    const f = c.page >= L ? 0 : c.page - k
    const active = c.a >= 1 && c.page < L && f > 0
    const reach = active ? smooth(f / T_REACH) : 0
    const retreat = active ? smooth((f - T_FLIP) / (1 - T_FLIP)) : 0
    const w = reach * (1 - retreat) // 0 at home, 1 on the corner
    const pinch = active ? smooth((f - T_REACH * 0.5) / (T_REACH * 0.5)) * (1 - smooth((f - T_FLIP) / 0.07)) : 0
    const ff = active ? flipOf(f) : 0

    // the free corner of the leaf being turned
    const { th0, k: kk } = leafBend(ff)
    const [cx, cy] = leafPoint(th0, kk, PAGE_W)
    const corner = _v.set(cx - 0.014, leafY(k, ff) + cy - 0.002, NB_Z + PAGE_H / 2 - 0.012)

    // hand frame at the corner: fingers aimed up-left, turning to follow the leaf, tipping up as it lifts
    const lift = Math.sin(Math.PI * ff)
    const qe = poseQ(lerp(30, 8, ff), -8 + 26 * lift, -10 * lift)
    const pe = _w.copy(h.pinchPoint).multiplyScalar(0.95).applyQuaternion(qe)
    const engaged = new THREE.Vector3().copy(corner).sub(pe)
    const qr = poseQ(REST.yaw, REST.pitch, REST.roll)
    h.root.quaternion.copy(qr).slerp(qe, w)
    h.root.position.copy(REST.p).lerp(engaged, w)
    h.root.position.y += 0.05 * Math.sin(Math.PI * reach) * (1 - retreat) + 0.04 * Math.sin(Math.PI * retreat)
    h.root.updateMatrixWorld(true)

    // fingers: relaxed -> open on the way in -> pinch
    const P = h.POSE
    const open = smooth(w * 1.4)
    const mixp = (a, b, t) => a.map((v, i) => (Array.isArray(v) ? mixp(v, b[i], t) : lerp(v, b[i], t)))
    const fr = mixp(P.relaxed.f, P.open.f, open)
    const tr = mixp(P.relaxed.t, P.open.t, open)
    h.apply(mixp(fr, P.pinch.f, pinch), mixp(tr, P.pinch.t, pinch))

    // the forearm leaves the wrist for the elbow
    const wristW = _w.set(0, 0, 0.012).applyQuaternion(h.root.quaternion).add(h.root.position) // island-local, like ELBOW
    h.arm.position.copy(wristW)
    _m.lookAt(ELBOW, wristW, new THREE.Vector3(0, 1, 0)) // +z of the arm toward the elbow
    h.arm.quaternion.setFromRotationMatrix(_m)
    h.rig.visible = timeline.vortex
  })

  return <primitive object={h.rig} />
}
