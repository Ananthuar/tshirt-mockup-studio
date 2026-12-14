/**
 * Procedural PBR cotton fabric textures, studio softbox IBL environments, and
 * adaptive cloth sheen utilities for GarmentViewer.
 *
 * Designed for Intel Iris Xe efficiency:
 * - Compact 512x512 procedural jersey knit normal + roughness maps (generated once)
 * - Compact 256x256 1x1 ribbed knit normal map for the crew-neck collar band
 * - Lightweight procedural studio softbox PMREM environments for Studio & Cinematic modes
 * - Radial soft studio contact shadow texture
 * - Explicit disposal for every GPU texture / render target
 */

import * as THREE from 'three'
import type { LightingMode } from '../types/design.ts'

export interface FabricTextureSet {
  cottonNormal: THREE.DataTexture
  cottonRoughness: THREE.DataTexture
  collarRibNormal: THREE.DataTexture
  contactShadow: THREE.CanvasTexture
  dispose: () => void
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function valueNoise2D(x: number, y: number, period: number): number {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)

  const x0 = ((xi % period) + period) % period
  const x1 = (x0 + 1) % period
  const y0 = ((yi % period) + period) % period
  const y1 = (y0 + 1) % period

  const a = hash2D(x0, y0)
  const b = hash2D(x1, y0)
  const c = hash2D(x0, y1)
  const d = hash2D(x1, y1)

  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v
}

function heightFieldToNormalData(
  height: Float32Array,
  size: number,
  strength: number,
): Uint8Array {
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    const ym = (y - 1 + size) % size
    const yp = (y + 1) % size
    for (let x = 0; x < size; x += 1) {
      const xm = (x - 1 + size) % size
      const xp = (x + 1) % size

      const hL = height[y * size + xm]
      const hR = height[y * size + xp]
      const hD = height[ym * size + x]
      const hU = height[yp * size + x]

      let nx = (hL - hR) * strength
      let ny = (hD - hU) * strength
      let nz = 1.0
      const invLen = 1 / Math.hypot(nx, ny, nz)
      nx *= invLen
      ny *= invLen
      nz *= invLen

      const idx = (y * size + x) * 4
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255)
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255)
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255)
      data[idx + 3] = 255
    }
  }
  return data
}

/**
 * Generate seamless 256x256 cotton jersey knit normal + roughness maps,
 * 1x1 ribbed collar normal map, and soft radial contact shadow texture.
 */
export function createFabricTextureSet(): FabricTextureSet {
  const size = 256
  const height = new Float32Array(size * size)
  const roughnessData = new Uint8Array(size * size * 4)

  // Seamless single-jersey cotton knit: fine vertical V-shaped wales + horizontal courses + organic cotton slub
  const wales = 32
  const courses = 40
  for (let y = 0; y < size; y += 1) {
    const v = y / size
    for (let x = 0; x < size; x += 1) {
      const u = x / size
      // V-stitch loop offset alternating left/right leg of each cotton jersey stitch
      const walePos = u * wales
      const waleFrac = walePos - Math.floor(walePos)
      const vShift = Math.abs(waleFrac - 0.5) * 1.15
      const coursePhase = (v * courses + vShift) * Math.PI * 2
      const walePhase = walePos * Math.PI * 2

      const stitchLoop =
        0.48 * Math.sin(walePhase) * (0.65 + 0.35 * Math.cos(coursePhase)) +
        0.34 * Math.cos(coursePhase)

      // Subtle organic cotton yarn slub (two tileable octaves)
      const slubLow = valueNoise2D(u * 8, v * 8, 8) - 0.5
      const slubHigh = valueNoise2D(u * 24, v * 24, 24) - 0.5
      const microGrain = hash2D(x * 1.7, y * 1.7) - 0.5

      const h = 0.5 + stitchLoop * 0.24 + slubLow * 0.14 + slubHigh * 0.08 + microGrain * 0.05
      height[y * size + x] = h

      // Roughness stays strictly matte cotton [0.85, 0.98], slightly higher in knit valleys
      const roughNorm = THREE.MathUtils.clamp(0.91 - stitchLoop * 0.045 + slubHigh * 0.05, 0.84, 0.98)
      const rByte = Math.round(roughNorm * 255)
      const idx = (y * size + x) * 4
      roughnessData[idx] = rByte
      roughnessData[idx + 1] = rByte
      roughnessData[idx + 2] = rByte
      roughnessData[idx + 3] = 255
    }
  }

  const normalBytes = heightFieldToNormalData(height, size, 1.65)
  const cottonNormal = new THREE.DataTexture(normalBytes, size, size, THREE.RGBAFormat)
  cottonNormal.wrapS = THREE.RepeatWrapping
  cottonNormal.wrapT = THREE.RepeatWrapping
  cottonNormal.repeat.set(20, 20)
  cottonNormal.generateMipmaps = true
  cottonNormal.minFilter = THREE.LinearMipmapLinearFilter
  cottonNormal.magFilter = THREE.LinearFilter
  cottonNormal.anisotropy = 4
  cottonNormal.needsUpdate = true

  const cottonRoughness = new THREE.DataTexture(roughnessData, size, size, THREE.RGBAFormat)
  cottonRoughness.wrapS = THREE.RepeatWrapping
  cottonRoughness.wrapT = THREE.RepeatWrapping
  cottonRoughness.repeat.set(20, 20)
  cottonRoughness.anisotropy = 4
  cottonRoughness.needsUpdate = true

  // 1x1 ribbed crew-neck collar normal map (pronounced vertical ribs running around neckband)
  const ribSize = 128
  const ribHeight = new Float32Array(ribSize * ribSize)
  const ribCount = 24
  for (let y = 0; y < ribSize; y += 1) {
    const v = y / ribSize
    for (let x = 0; x < ribSize; x += 1) {
      const u = x / ribSize
      const ribWave = Math.cos(u * ribCount * Math.PI * 2)
      const fineKnit = Math.sin(v * 36 * Math.PI * 2) * 0.16
      const slub = (valueNoise2D(u * 12, v * 12, 12) - 0.5) * 0.12
      ribHeight[y * ribSize + x] = 0.5 + ribWave * 0.36 + fineKnit + slub
    }
  }
  const ribNormalBytes = heightFieldToNormalData(ribHeight, ribSize, 1.75)
  const collarRibNormal = new THREE.DataTexture(ribNormalBytes, ribSize, ribSize, THREE.RGBAFormat)
  collarRibNormal.wrapS = THREE.RepeatWrapping
  collarRibNormal.wrapT = THREE.RepeatWrapping
  collarRibNormal.repeat.set(6, 1.4)
  collarRibNormal.generateMipmaps = true
  collarRibNormal.minFilter = THREE.LinearMipmapLinearFilter
  collarRibNormal.magFilter = THREE.LinearFilter
  collarRibNormal.anisotropy = 4
  collarRibNormal.needsUpdate = true

  // Soft studio contact shadow plane texture (drawn once)
  const shadowSize = 256
  const shadowCanvas = document.createElement('canvas')
  shadowCanvas.width = shadowSize
  shadowCanvas.height = shadowSize
  const ctx = shadowCanvas.getContext('2d')
  if (ctx) {
    ctx.clearRect(0, 0, shadowSize, shadowSize)
    const cx = shadowSize * 0.5
    const cy = shadowSize * 0.5
    const grad = ctx.createRadialGradient(cx, cy, shadowSize * 0.04, cx, cy, shadowSize * 0.48)
    grad.addColorStop(0.0, 'rgba(15, 23, 42, 0.34)')
    grad.addColorStop(0.35, 'rgba(15, 23, 42, 0.20)')
    grad.addColorStop(0.7, 'rgba(15, 23, 42, 0.06)')
    grad.addColorStop(1.0, 'rgba(15, 23, 42, 0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, shadowSize, shadowSize)
  }
  const contactShadow = new THREE.CanvasTexture(shadowCanvas)
  contactShadow.needsUpdate = true

  return {
    cottonNormal,
    cottonRoughness,
    collarRibNormal,
    contactShadow,
    dispose: () => {
      cottonNormal.dispose()
      cottonRoughness.dispose()
      collarRibNormal.dispose()
      contactShadow.dispose()
    },
  }
}

/**
 * Create a lightweight procedural photography studio softbox environment texture
 * via PMREMGenerator so cotton folds, shoulders, and dark fabrics show subtle
 * directional wrap-around modeling with zero external HDR asset downloads.
 */
export function createStudioEnvironmentTexture(
  renderer: THREE.WebGLRenderer,
  mode: LightingMode,
): { envMap: THREE.Texture; dispose: () => void } {
  const pmrem = new THREE.PMREMGenerator(renderer)
  pmrem.compileEquirectangularShader()

  const envScene = new THREE.Scene()
  const isCinematic = mode === 'cinematic'
  envScene.background = new THREE.Color(isCinematic ? '#0e1422' : '#d8dfe8')

  const disposables: Array<{ dispose: () => void }> = []
  const addSoftbox = (
    position: readonly [number, number, number],
    lookAt: readonly [number, number, number],
    size: readonly [number, number],
    colorHex: string,
    intensity: number,
  ) => {
    const geo = new THREE.PlaneGeometry(size[0], size[1])
    const col = new THREE.Color(colorHex).multiplyScalar(intensity)
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(position[0], position[1], position[2])
    mesh.lookAt(lookAt[0], lookAt[1], lookAt[2])
    envScene.add(mesh)
    disposables.push(geo, mat)
  }

  if (isCinematic) {
    // Dramatic editorial studio softboxes: directional warm key, crisp cool rim, deep floor contrast
    addSoftbox([4.2, 3.8, 3.6], [0, 0, 0], [3.8, 3.2], '#fff3e0', 2.4)
    addSoftbox([-4.4, 2.2, 2.2], [0, 0, 0], [3.0, 2.6], '#93c5fd', 0.95)
    addSoftbox([0.0, 5.2, 0.5], [0, 0, 0], [4.8, 3.6], '#cbd5e1', 0.85)
    addSoftbox([-3.2, 1.8, -4.4], [0, 0, 0], [3.4, 4.0], '#60a5fa', 2.1)
    addSoftbox([3.4, 1.6, -4.2], [0, 0, 0], [3.0, 3.6], '#f8fafc', 1.45)
    addSoftbox([0, -4.2, 0], [0, 0, 0], [8, 8], '#111827', 0.35)
  } else {
    // Sculptural daylight fashion cyclorama: directional key-to-fill ratio that reveals cloth folds cleanly
    addSoftbox([4.2, 3.8, 3.4], [0, 0, 0], [4.4, 3.6], '#fffbf4', 1.85)
    addSoftbox([-4.6, 2.2, 2.8], [0, 0, 0], [4.0, 3.2], '#e6eef9', 0.88)
    addSoftbox([0.5, 5.6, 1.0], [0, 0, 0], [5.2, 4.2], '#ffffff', 1.15)
    addSoftbox([0.0, 2.2, -4.8], [0, 0, 0], [5.2, 3.8], '#f1f5f9', 1.15)
    addSoftbox([4.8, 1.4, -2.6], [0, 0, 0], [2.8, 3.4], '#ffffff', 1.05)
    addSoftbox([-4.8, 1.4, -2.6], [0, 0, 0], [2.8, 3.4], '#dbe4f0', 0.95)
    addSoftbox([0, -4.5, 0], [0, 0, 0], [9, 9], '#94a3b8', 0.55)
  }

  const renderTarget = pmrem.fromScene(envScene, 0.04)
  pmrem.dispose()
  for (const item of disposables) {
    item.dispose()
  }

  return {
    envMap: renderTarget.texture,
    dispose: () => {
      renderTarget.dispose()
    },
  }
}

export interface AdaptiveCottonColors {
  bodyHex: string
  collarHex: string
  innerLiningHex: string
  neckTapeHex: string
  sheenHex: string
  sheenStrength: number
  sheenRoughness: number
  stitchHex: string
}

/**
 * Derive physically plausible cotton fabric material parameters from any user hex color.
 * Keeps optic white sculptural without highlight blowout and gives jet black soft velvety
 * microfiber grazing sheen so shoulders, sleeves, and drape folds stay clearly legible.
 */
export function computeAdaptiveCottonPalette(garmentColorHex: string): AdaptiveCottonColors {
  const base = new THREE.Color(garmentColorHex)
  const hsl = { h: 0, s: 0, l: 0 }
  base.getHSL(hsl)

  // Clamp extreme optic white slightly in albedo so studio softboxes reveal crisp fold modeling
  const body = base.clone()
  if (hsl.l > 0.92) {
    body.setHSL(hsl.h, hsl.s * 0.6, 0.915)
  }

  // Ribbed collar sits marginally deeper in tone than the jersey body (like real 1x1 cotton rib)
  const collar = body.clone()
  collar.setHSL(hsl.h, hsl.s, THREE.MathUtils.clamp(hsl.l * 0.95, 0.025, 0.88))

  // Interior lining base matches the same cotton jersey closely (~92% lightness) because
  // thin-shell cavity AO vertex colors provide smooth realistic shadow transitions around
  // the folded hem, sleeve openings, and back neckline without double-darkening.
  const inner = body.clone()
  const innerLightness = THREE.MathUtils.clamp(hsl.l * 0.92, 0.03, 0.86)
  inner.setHSL(hsl.h, hsl.s * 0.92, innerLightness)

  // Woven cotton back-neck seam tape: subtly contrasting soft neutral derived from garment shade
  const neckTape = body.clone()
  neckTape.setHSL(
    hsl.h,
    hsl.s * 0.75,
    hsl.l > 0.5 ? Math.max(0.76, hsl.l - 0.13) : Math.min(0.20, hsl.l + 0.055),
  )

  // Subtle tonal stitching shade
  const stitch = body.clone()
  stitch.setHSL(
    hsl.h,
    hsl.s * 0.9,
    hsl.l > 0.5 ? hsl.l * 0.87 : Math.min(0.22, hsl.l + 0.045),
  )

  // Subtle physically accurate cotton microfiber sheen: preserves rich true Jet Black and Crimson
  // while adding gentle grazing velvet definition along shoulders, sleeves, and folds
  const darkness = 1 - THREE.MathUtils.clamp(hsl.l, 0, 1)
  const sheen = body.clone()
  sheen.setHSL(
    hsl.h,
    hsl.s * 0.55,
    THREE.MathUtils.clamp(hsl.l + 0.09 + darkness * 0.08, 0.14, 0.94),
  )
  const sheenStrength = THREE.MathUtils.lerp(0.16, 0.34, Math.pow(darkness, 0.9))
  const sheenRoughness = THREE.MathUtils.lerp(0.84, 0.74, darkness)

  return {
    bodyHex: `#${body.getHexString()}`,
    collarHex: `#${collar.getHexString()}`,
    innerLiningHex: `#${inner.getHexString()}`,
    neckTapeHex: `#${neckTape.getHexString()}`,
    sheenHex: `#${sheen.getHexString()}`,
    sheenStrength,
    sheenRoughness,
    stitchHex: `#${stitch.getHexString()}`,
  }
}
