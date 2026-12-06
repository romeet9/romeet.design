import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { BASE } from './assets'
import { timeline } from './timeline'
import { BOX_S, BOX_HINGE_Z, BOX_TOP, BOX_FLOOR, LID_MAX, lidOpen, boxGlow, boxSwell } from './boxLife'

// "Box Of Secrets" by nickheitzman (Sketchfab), CC BY 4.0: https://sketchfab.com/3d-models/box-of-secrets-c12a5fcd11b7457c820fbd3b441ae8f5
// public/park/models/box_of_secrets.glb is the original with its textures resized to 1024 and re-encoded (WebP).
const URL = BASE + 'models/box_of_secrets.glb'
useGLTF.preload(URL)

// the lid is exactly these three parts of the model: the top plate, its rim and the gilt rivets on it
const LID_PARTS = ['pPlane1_Main_Box_TopBottom_0', 'pCube33_Main_Box_Sides_0', 'pCube33_Gold_Rivet_0']

// soft additive beam rising out of the opened box (no hard edges: the alpha follows the view angle and the height)
const beamMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uK: { value: 0 }, uColor: { value: new THREE.Color('#ffb95a') } },
  vertexShader: /* glsl */ `
    varying vec3 vN; varying vec3 vV; varying float vH;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal);
      vV = normalize(-mv.xyz);
      vH = uv.y;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: /* glsl */ `
    uniform float uK; uniform vec3 uColor;
    varying vec3 vN; varying vec3 vV; varying float vH;
    void main() {
      float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
      float h = pow(1.0 - vH, 1.7) * smoothstep(0.0, 0.06, vH);
      float a = edge * h * uK;
      gl_FragColor = vec4(uColor * a, a);
    }`,
})
const glowTex = (() => {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,236,190,1)')
  gr.addColorStop(0.25, 'rgba(255,196,110,0.55)')
  gr.addColorStop(0.6, 'rgba(255,150,60,0.12)')
  gr.addColorStop(1, 'rgba(255,120,40,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
})()

// The casket floats above the plinth, turns very slowly, and on scroll only its lid opens.
export default function SecretBox({ y0, z0 }) {
  const { scene } = useGLTF(URL)
  const wrap = useRef()
  const lid = useRef()
  const light = useRef()
  const glow = useRef()
  const beam = useRef()
  const base = useMemo(() => {
    const s = scene.clone(true)
    const seen = new Map()
    s.traverse((o) => {
      if (!o.isMesh) return
      // one private copy of every material (the glTF cache is shared), a calmer metal in the dark hall
      let m = seen.get(o.material)
      if (!m) {
        m = o.material.clone()
        if (m.name === 'Main_Box_Sides' || m.name === 'Main_Box_TopBottom') m.metalness = Math.min(m.metalness, 0.34)
        if (m.emissive) m.userData.e0 = m.emissiveIntensity
        seen.set(o.material, m)
      }
      o.material = m
      const glowy = /Glow|Symbols/.test(m.name)
      o.castShadow = !glowy
      o.receiveShadow = !glowy
      o.renderOrder = glowy ? 2 : 0
    })
    return s
  }, [scene])

  // hinge the lid: a pivot at its back edge, the three lid meshes re-parented with their transforms kept
  useLayoutEffect(() => {
    const w = wrap.current
    const pv = lid.current
    if (!w || !pv) return
    w.updateWorldMatrix(true, true)
    pv.updateWorldMatrix(true, false)
    const found = []
    base.traverse((o) => { if (o.isMesh && LID_PARTS.includes(o.name)) found.push(o) })
    found.forEach((o) => pv.attach(o))
    return () => found.forEach((o) => base.attach(o))
  }, [base])

  useEffect(() => () => { base.traverse((o) => { if (o.isMesh) o.material.dispose?.() }) }, [base])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const c = window.__boxC ?? timeline.bookC
    const open = lidOpen(c)
    const g = boxGlow(c)
    const sw = boxSwell(c)
    if (wrap.current) {
      wrap.current.position.y = y0 + 0.012 * Math.sin(t * 0.9)
      wrap.current.rotation.y = 0.05 * Math.sin(t * 0.37) // a slow, small turn: the keyhole stays toward the visitor
    }
    if (lid.current) lid.current.rotation.x = -LID_MAX * open
    // the keyholes breathe
    base.traverse((o) => {
      const m = o.isMesh && o.material
      if (m && m.userData.e0 != null && /Glow|Keyhole/.test(m.name)) m.emissiveIntensity = m.userData.e0 * (0.88 + 0.12 * Math.sin(t * 1.7 + o.id)) * (1 + 1.2 * g)
    })
    // the light that comes out of the box
    if (light.current) light.current.intensity = 0.2 + 0.9 * g + 22 * sw * sw
    if (beam.current) {
      beam.current.visible = g > 0.01
      beamMat.uniforms.uK.value = 0.9 * g * (1 + 2.5 * sw)
    }
    if (glow.current) {
      glow.current.visible = g > 0.01
      const k = g * (1 + 3 * sw)
      glow.current.material.opacity = Math.min(1, 0.85 * k)
      glow.current.scale.setScalar((0.5 + 0.9 * g + 3 * sw) / BOX_S * 1)
    }
  })

  const hingeY = BOX_TOP
  return (
    <group ref={wrap} position={[0, y0, z0]} scale={BOX_S}>
      <primitive object={base} />
      {/* the lid pivots here: back edge, top of the casket */}
      <group ref={lid} position={[0, hingeY, BOX_HINGE_Z]} />
      {/* warm light inside the box: it lights the inner walls the camera dives past, and spills up on the lid underside */}
      <pointLight ref={light} position={[0, BOX_FLOOR + 0.03, 0]} color="#ffc27a" intensity={0.25} distance={0} decay={2} />
      <mesh ref={beam} position={[0, BOX_TOP + 0.13, 0]} visible={false} material={beamMat} frustumCulled={false}>
        <cylinderGeometry args={[0.03, 0.018, 0.26, 40, 1, true]} />
      </mesh>
      <sprite ref={glow} position={[0, BOX_TOP + 0.002, 0]} visible={false}>
        <spriteMaterial map={glowTex} transparent depthWrite={false} blending={THREE.AdditiveBlending} opacity={0} />
      </sprite>
    </group>
  )
}
