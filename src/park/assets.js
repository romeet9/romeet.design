import { useMemo } from 'react'
import { useTexture } from '@react-three/drei'
import * as THREE from 'three'

// Poly Haven CC0 assets live in public/park/
export const BASE = import.meta.env.BASE_URL + 'park/'
export const HDRI = BASE + 'hdri/altanka_2k.hdr' // 2k: the 4k map (a 64 MB float texture + PMREM) was too heavy on the GPU

const FILES = { map: 'diff', normalMap: 'nor', roughnessMap: 'rough' }

// Loads a texture set from public/park/tex/<name>/ and returns per-call clones with their own repeat,
// so the same set can be used at different metre scales without stomping on each other.
export function usePBR(name, repeat = [1, 1], { maps = ['map', 'normalMap', 'roughnessMap'], offset = [0, 0], rotation = 0 } = {}) {
  const urls = Object.fromEntries(maps.map((k) => [k, `${BASE}tex/${name}/${FILES[k]}.jpg`]))
  const src = useTexture(urls)
  const [rx, ry] = repeat
  const [ox, oy] = offset
  return useMemo(() => {
    const out = {}
    for (const k of Object.keys(src)) {
      const t = src[k].clone()
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(rx, ry)
      t.offset.set(ox, oy)
      t.rotation = rotation
      t.anisotropy = 8
      t.colorSpace = k === 'map' ? THREE.SRGBColorSpace : THREE.NoColorSpace
      t.needsUpdate = true
      out[k] = t
    }
    return out
  }, [src, rx, ry, ox, oy, rotation])
}

// Draw into a canvas and wrap it as a colour texture
export function canvasTexture(w, h, draw, { srgb = true, repeat } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  t.anisotropy = 8
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(...repeat)
  }
  return t
}

// Speckle noise helper for canvas textures (sun-faded paint, chalk dust, fabric grain)
export function speckle(ctx, w, h, n, alpha, light = true) {
  for (let i = 0; i < n; i++) {
    const v = light ? 255 : 0
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`
    const s = Math.random() * 2 + 0.5
    ctx.fillRect(Math.random() * w, Math.random() * h, s, s)
  }
}

// World-space anti-tiling: blends in the same map at a second scale and a low-frequency tint,
// so large tiled surfaces (grass, asphalt, paving) don't read as a grid.
export function antiTile(material, { scale = 0.15, second = 0.29, mix = 0.45, dark = [0.8, 0.8, 0.74], light = [1.07, 1.04, 0.95] } = {}) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
float atHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float atNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(atHash(i), atHash(i + vec2(1.0, 0.0)), f.x), mix(atHash(i + vec2(0.0, 1.0)), atHash(i + vec2(1.0, 1.0)), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
  float atN = atNoise(vWPos.xz * ${scale.toFixed(3)}) * 0.65 + atNoise(vWPos.xz * ${(scale * 4.1).toFixed(3)}) * 0.35;
  vec3 atT2 = texture2D(map, vMapUv * ${second.toFixed(3)} + vec2(0.37, 0.11)).rgb * diffuse;
  diffuseColor.rgb = mix(diffuseColor.rgb, atT2, ${mix.toFixed(3)} * smoothstep(0.3, 0.7, atN));
  diffuseColor.rgb *= mix(vec3(${dark.join(',')}), vec3(${light.join(',')}), atN);
#endif`
      )
  }
  material.customProgramCacheKey = () => 'antiTile' + scale + second + mix
  return material
}

// Weathering for stone on vertical faces: blotchy colour variation, rain-streak grime and a darker,
// sooty band near the ground. Works in world space so it reads the same across every block.
export function ageStone(material, { strength = 1, desat = 0 } = {}) {
  material.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos;
float agHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float agNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(agHash(i), agHash(i + vec2(1.0, 0.0)), f.x), mix(agHash(i + vec2(0.0, 1.0)), agHash(i + vec2(1.0, 1.0)), f.x), f.y); }`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
  vec2 agP = vec2(vWPos.x + vWPos.z, vWPos.y);
  float agN = agNoise(agP * 0.45) * 0.6 + agNoise(agP * 1.9 + 7.0) * 0.4;
  float agS = agNoise(vec2(agP.x * 2.7, agP.y * 0.12));
  float agB = 1.0 - smoothstep(0.0, 2.2, vWPos.y);
  float agK = ${strength.toFixed(2)};
  diffuseColor.rgb *= mix(1.0, mix(0.72, 1.18, agN), agK) * mix(1.0, 1.0 - 0.3 * agS * agS, agK) * (1.0 - 0.22 * agB * agK);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), ${desat.toFixed(2)});`
      )
  }
  material.customProgramCacheKey = () => 'ageStone' + strength + '/' + desat
  return material
}

// BoxGeometry with UVs in metres (u/v scaled by each face's real size), so one material with
// repeat = 1/tile works for blocks of any size.
export function meterBox(w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d)
  const uv = g.attributes.uv
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v
      uv.setXY(i, uv.getX(i) * dims[f][0], uv.getY(i) * dims[f][1])
    }
  }
  return g
}

// Pull a texture's own hue toward grey (e.g. warm marble photographed in daylight -> black stone)
export function desaturate(material, amount = 0.8) {
  material.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))), ${amount.toFixed(2)});`
    )
  }
  material.customProgramCacheKey = () => 'desat' + amount
  return material
}
