/**
 * Original procedural 3D short-sleeve crew-neck T-shirt geometry builder.
 *
 * Asset Provenance & License:
 * - Authored originally for this project in TypeScript/Three.js (no external or
 *   proprietary assets copied).
 * - Proportions approximate provisional size M (~51cm chest width, ~72cm body length,
 *   ~21cm short sleeves) for interactive prototype visualization only.
 * - Provides four dedicated, non-overlapping, distortion-free surface-conforming
 *   UV print meshes (`front`, `back`, `left_sleeve`, `right_sleeve`) so upright
 *   artwork renders right-side-up and left-to-right from each surface's viewing side.
 *
 * Coordinate convention (metres, centered near origin):
 * - +Y: up (collar top ~ +0.34, bottom hem ~ -0.36)
 * - +Z: Front (facing camera by default)
 * - -Z: Back
 * - +X: Wearer's Left Sleeve (camera-right when viewing Front)
 * - -X: Wearer's Right Sleeve (camera-left when viewing Front)
 */

import * as THREE from 'three'
import type { SurfaceName } from '../types/api.ts'
import type { CameraPreset } from '../types/design.ts'

export interface ProceduralTShirtGeometries {
  torso: THREE.BufferGeometry
  collar: THREE.BufferGeometry
  innerLining: THREE.BufferGeometry
  leftSleeve: THREE.BufferGeometry
  rightSleeve: THREE.BufferGeometry
  sleeveCaps: THREE.BufferGeometry
  hemRings: THREE.BufferGeometry
  printMeshes: Record<SurfaceName, THREE.BufferGeometry>
  dispose: () => void
}

export interface CameraTargetPreset {
  position: readonly [number, number, number]
  target: readonly [number, number, number]
}

export const CAMERA_PRESETS: Record<CameraPreset, CameraTargetPreset> = {
  overview: { position: [0.42, 0.14, 1.66], target: [0, -0.01, 0] },
  front: { position: [0.0, 0.02, 1.62], target: [0, -0.01, 0] },
  back: { position: [0.0, 0.02, -1.62], target: [0, -0.01, 0] },
  left_sleeve: { position: [1.32, 0.12, 0.28], target: [0.22, 0.09, 0] },
  right_sleeve: { position: [-1.32, 0.12, 0.28], target: [-0.22, 0.09, 0] },
}

const HEM_Y = -0.36
const SHOULDER_SPLIT_T = 0.80
const SHOULDER_BASE_Y = 0.232

function signedPow(v: number, exp: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), exp)
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

/**
 * Neckline Y height around the collar perimeter:
 * lower scooped front (+Z, sinA=+1), higher back (-Z, sinA=-1), sloping sides.
 */
function necklineHeight(angle: number): number {
  const sinA = Math.sin(angle)
  const frontScoop = sinA > 0 ? 0.058 * Math.pow(sinA, 1.6) : 0
  const backLift = sinA < 0 ? 0.018 * Math.pow(-sinA, 1.4) : 0
  return 0.324 - frontScoop + backLift
}

/**
 * Evaluate a 3D point on the organic crew-neck T-shirt torso shell.
 * `angle` in [0, 2*PI]: 0 = +X (wearer left), PI/2 = +Z (front), PI = -X (wearer right), 3PI/2 = -Z (back).
 * `tY` in [0, 1]: 0 = bottom hem, 1 = crew-neck opening.
 */
function evaluateTorsoPoint(angle: number, tY: number): THREE.Vector3 {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  // Superellipse cross-section: flat chest/back, smooth rounded sides.
  const sx = signedPow(cosA, 0.84)
  const sz = signedPow(sinA, 0.84)

  // Subtle realistic garment silhouette taper from hem -> waist -> chest.
  const bodyT = Math.min(1, tY / SHOULDER_SPLIT_T)
  const waistEase = -0.008 * Math.sin(bodyT * Math.PI)
  const chestBuild = 0.010 * smoothstep((bodyT - 0.35) / 0.55)
  const baseRx = 0.245 + waistEase + chestBuild
  const baseRz = 0.106 + 0.011 * Math.sin(bodyT * Math.PI)

  let rx = baseRx
  let rz = baseRz
  let y = HEM_Y + (SHOULDER_BASE_Y - HEM_Y) * bodyT

  if (tY > SHOULDER_SPLIT_T) {
    // Natural crew-neck shoulder slope from outer shoulder cap inward to neckline.
    const s = (tY - SHOULDER_SPLIT_T) / (1 - SHOULDER_SPLIT_T)
    const neckRx = 0.084
    const neckRz = 0.068
    const curveIn = Math.pow(s, 0.92)
    rx = THREE.MathUtils.lerp(baseRx, neckRx, curveIn)
    rz = THREE.MathUtils.lerp(baseRz, neckRz, curveIn)

    const topY = necklineHeight(angle)
    const rise = Math.pow(s, 0.82)
    y = THREE.MathUtils.lerp(SHOULDER_BASE_Y, topY, rise)
  }

  // Subtle front chest fullness & soft fabric vertical drape folds near lower torso.
  const frontChestLift =
    sinA > 0
      ? 0.012 * Math.pow(sinA, 1.4) * Math.exp(-Math.pow((tY - 0.62) / 0.24, 2))
      : 0
  const drapeAmp = 0.0022 * (1 - smoothstep((tY - 0.25) / 0.55))
  const drape = drapeAmp * Math.sin(angle * 6 + tY * 2.2)

  const x = sx * (rx + drape)
  const z = sz * (rz + drape) + frontChestLift
  return new THREE.Vector3(x, y, z)
}

function computeTorsoNormal(angle: number, tY: number): THREE.Vector3 {
  const epsA = 0.004
  const epsT = 0.004
  const p = evaluateTorsoPoint(angle, tY)
  const pA = evaluateTorsoPoint(angle + epsA, tY)
  const pT = evaluateTorsoPoint(angle, Math.min(1, tY + epsT))
  const dA = pA.sub(p)
  const dT = pT.sub(p)
  // Outward normal: dT x dA points outward for standard CCW right-handed (x=cos, z=sin) parameterization.
  const n = new THREE.Vector3().crossVectors(dT, dA).normalize()
  // Ensure normal points away from central spine axis.
  if (n.x * Math.cos(angle) + n.z * Math.sin(angle) < 0) {
    n.negate()
  }
  return n
}

function buildTorsoGeometry(): THREE.BufferGeometry {
  const radialSegs = 72
  const heightSegs = 44
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let iy = 0; iy <= heightSegs; iy += 1) {
    const tY = iy / heightSegs
    for (let ir = 0; ir <= radialSegs; ir += 1) {
      const u = ir / radialSegs
      const angle = u * Math.PI * 2
      const pt = evaluateTorsoPoint(angle, tY)
      positions.push(pt.x, pt.y, pt.z)
      uvs.push(u, tY)
    }
  }

  const stride = radialSegs + 1
  for (let iy = 0; iy < heightSegs; iy += 1) {
    for (let ir = 0; ir < radialSegs; ir += 1) {
      const a = iy * stride + ir
      const b = a + 1
      const c = (iy + 1) * stride + ir
      const d = c + 1
      // Outward-facing triangles (verified CCW from exterior).
      indices.push(a, c, b)
      indices.push(b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function buildCollarGeometry(): THREE.BufferGeometry {
  const ringSegs = 64
  const tubeSegs = 14
  const tubeRadius = 0.0095
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let ir = 0; ir <= ringSegs; ir += 1) {
    const u = ir / ringSegs
    const angle = u * Math.PI * 2
    const center = evaluateTorsoPoint(angle, 1.0)
    const outward = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize()
    const up = new THREE.Vector3(0, 1, 0)

    for (let it = 0; it <= tubeSegs; it += 1) {
      const v = it / tubeSegs
      const phi = v * Math.PI * 2
      // Ribbed cotton neckband hugging the neckline edge tightly with no floating corners.
      const offsetOut = Math.cos(phi) * tubeRadius * 0.9
      const offsetUp = Math.sin(phi) * tubeRadius * 1.15 - 0.0015
      const vx = center.x + outward.x * offsetOut + up.x * offsetUp
      const vy = center.y + outward.y * offsetOut + up.y * offsetUp
      const vz = center.z + outward.z * offsetOut + up.z * offsetUp
      positions.push(vx, vy, vz)
      uvs.push(u * 8, v)
    }
  }

  const stride = tubeSegs + 1
  for (let ir = 0; ir < ringSegs; ir += 1) {
    for (let it = 0; it < tubeSegs; it += 1) {
      const a = ir * stride + it
      const b = a + 1
      const c = (ir + 1) * stride + it
      const d = c + 1
      indices.push(a, c, b)
      indices.push(b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function buildInnerLiningGeometry(): THREE.BufferGeometry {
  // Recessed dark interior wall inside the neck opening + bottom hem interior cap.
  const segs = 48
  const positions: number[] = []
  const indices: number[] = []

  // Top collar interior cylinder seated flush inside the ribbed neckband
  for (let ir = 0; ir <= segs; ir += 1) {
    const angle = (ir / segs) * Math.PI * 2
    const top = evaluateTorsoPoint(angle, 1.0)
    positions.push(top.x * 0.985, top.y + 0.001, top.z * 0.985)
    positions.push(top.x * 0.92, top.y - 0.14, top.z * 0.92)
  }
  for (let ir = 0; ir < segs; ir += 1) {
    const a = ir * 2
    const b = a + 1
    const c = (ir + 1) * 2
    const d = c + 1
    // Inward-facing normals so it is visible when peeking down through the collar.
    indices.push(a, b, c)
    indices.push(b, d, c)
  }

  // Bottom hem interior closing cap (facing downward)
  const baseIdx = positions.length / 3
  positions.push(0, HEM_Y + 0.004, 0)
  for (let ir = 0; ir <= segs; ir += 1) {
    const angle = (ir / segs) * Math.PI * 2
    const hem = evaluateTorsoPoint(angle, 0.0)
    positions.push(hem.x * 0.985, HEM_Y + 0.004, hem.z * 0.985)
  }
  for (let ir = 0; ir < segs; ir += 1) {
    indices.push(baseIdx, baseIdx + 1 + ir, baseIdx + 2 + ir)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

interface SleeveFrame {
  center: THREE.Vector3
  tangent: THREE.Vector3
  upVec: THREE.Vector3
  frontVec: THREE.Vector3
  radiusUp: number
  radiusFront: number
}

/**
 * Evaluate the local orthonormal frame along either sleeve.
 * `side = +1` -> wearer's left sleeve (+X).
 * `side = -1` -> wearer's right sleeve (-X).
 * `tS` in [0, 1] runs from shoulder insertion (0) to sleeve cuff (1).
 */
function evaluateSleeveFrame(side: 1 | -1, tS: number): SleeveFrame {
  // Starts cleanly tucked inside the torso armhole (tS=0) and slopes downward naturally
  // from the outer shoulder seam (~tS=0.20) to the hemmed short-sleeve cuff (tS=1).
  const cx = side * (0.172 + 0.195 * tS)
  const cy = 0.190 - 0.148 * tS - 0.012 * tS * tS
  const cz = 0.002 - 0.006 * tS

  const tx = side * 0.195
  const ty = -0.148 - 0.024 * tS
  const tz = -0.006
  const tangent = new THREE.Vector3(tx, ty, tz).normalize()

  const worldFront = new THREE.Vector3(0, 0, 1)
  // Construct upward normal perpendicular to sleeve axis pointing toward upper-outer shoulder.
  const upVec = new THREE.Vector3()
    .crossVectors(worldFront, tangent)
    .normalize()
  if (upVec.y < 0) {
    upVec.negate()
  }
  const frontVec = new THREE.Vector3()
    .crossVectors(tangent, upVec)
    .normalize()
  if (frontVec.z < 0) {
    frontVec.negate()
  }

  // Smooth sleeve taper from tucked armhole opening to neat hemmed cuff.
  const radiusUp = THREE.MathUtils.lerp(0.076, 0.068, Math.pow(tS, 0.85))
  const radiusFront = THREE.MathUtils.lerp(0.072, 0.066, Math.pow(tS, 0.85))

  return {
    center: new THREE.Vector3(cx, cy, cz),
    tangent,
    upVec,
    frontVec,
    radiusUp,
    radiusFront,
  }
}

/**
 * Point on sleeve tube: `theta = 0` is outer-top ridge (+upVec),
 * `theta = +PI/2` is front (+frontVec, +Z), `theta = -PI/2` is back (-frontVec, -Z).
 */
function evaluateSleevePoint(
  side: 1 | -1,
  tS: number,
  theta: number,
  extraOffset = 0,
): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const frame = evaluateSleeveFrame(side, tS)
  const cosT = Math.cos(theta)
  const sinT = Math.sin(theta)

  const localDir = new THREE.Vector3()
    .addScaledVector(frame.upVec, cosT)
    .addScaledVector(frame.frontVec, sinT)
    .normalize()

  const point = frame.center
    .clone()
    .addScaledVector(frame.upVec, cosT * frame.radiusUp)
    .addScaledVector(frame.frontVec, sinT * frame.radiusFront)
    .addScaledVector(localDir, extraOffset)

  return { point, normal: localDir }
}

function buildSleeveGeometry(side: 1 | -1): THREE.BufferGeometry {
  const lengthSegs = 24
  const radialSegs = 40
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let il = 0; il <= lengthSegs; il += 1) {
    const tS = il / lengthSegs
    for (let ir = 0; ir <= radialSegs; ir += 1) {
      const u = ir / radialSegs
      const theta = u * Math.PI * 2
      const { point } = evaluateSleevePoint(side, tS, theta)
      positions.push(point.x, point.y, point.z)
      uvs.push(u, tS)
    }
  }

  const stride = radialSegs + 1
  for (let il = 0; il < lengthSegs; il += 1) {
    for (let ir = 0; ir < radialSegs; ir += 1) {
      const a = il * stride + ir
      const b = a + 1
      const c = (il + 1) * stride + ir
      const d = c + 1
      if (side === 1) {
        indices.push(a, b, c)
        indices.push(b, d, c)
      } else {
        indices.push(a, c, b)
        indices.push(b, c, d)
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function buildSleeveCapsGeometry(): THREE.BufferGeometry {
  // Recessed dark cuff opening caps for both sleeves so openings never look hollow.
  const segs = 32
  const positions: number[] = []
  const indices: number[] = []

  for (const side of [1, -1] as const) {
    const frame = evaluateSleeveFrame(side, 0.96)
    const centerIdx = positions.length / 3
    positions.push(frame.center.x, frame.center.y, frame.center.z)
    for (let ir = 0; ir <= segs; ir += 1) {
      const theta = (ir / segs) * Math.PI * 2
      const { point } = evaluateSleevePoint(side, 0.96, theta, -0.002)
      positions.push(point.x, point.y, point.z)
    }
    for (let ir = 0; ir < segs; ir += 1) {
      // Outward-facing cuff interior cap visible when looking into either sleeve opening.
      if (side === 1) {
        indices.push(centerIdx, centerIdx + 1 + ir, centerIdx + 2 + ir)
      } else {
        indices.push(centerIdx, centerIdx + 2 + ir, centerIdx + 1 + ir)
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function buildHemRingsGeometry(): THREE.BufferGeometry {
  // Subtle stitched hem roll at torso bottom and both sleeve cuffs.
  const positions: number[] = []
  const indices: number[] = []

  const appendRing = (
    sampleCenter: (u: number) => THREE.Vector3,
    sampleOut: (u: number) => THREE.Vector3,
    sampleAxis: (u: number) => THREE.Vector3,
    segs: number,
    radius: number,
  ) => {
    const tubeSegs = 8
    const baseOffset = positions.length / 3
    for (let ir = 0; ir <= segs; ir += 1) {
      const u = ir / segs
      const c = sampleCenter(u)
      const out = sampleOut(u)
      const ax = sampleAxis(u)
      for (let it = 0; it <= tubeSegs; it += 1) {
        const phi = (it / tubeSegs) * Math.PI * 2
        const vx = c.x + out.x * Math.cos(phi) * radius + ax.x * Math.sin(phi) * radius
        const vy = c.y + out.y * Math.cos(phi) * radius + ax.y * Math.sin(phi) * radius
        const vz = c.z + out.z * Math.cos(phi) * radius + ax.z * Math.sin(phi) * radius
        positions.push(vx, vy, vz)
      }
    }
    const stride = tubeSegs + 1
    for (let ir = 0; ir < segs; ir += 1) {
      for (let it = 0; it < tubeSegs; it += 1) {
        const a = baseOffset + ir * stride + it
        const b = a + 1
        const c = baseOffset + (ir + 1) * stride + it
        const d = c + 1
        indices.push(a, c, b)
        indices.push(b, c, d)
      }
    }
  }

  // Bottom torso hem
  appendRing(
    (u) => evaluateTorsoPoint(u * Math.PI * 2, 0),
    (u) => new THREE.Vector3(Math.cos(u * Math.PI * 2), 0, Math.sin(u * Math.PI * 2)),
    () => new THREE.Vector3(0, 1, 0),
    56,
    0.0045,
  )

  // Left and right sleeve cuffs
  for (const side of [1, -1] as const) {
    const frame = evaluateSleeveFrame(side, 1.0)
    appendRing(
      (u) => evaluateSleevePoint(side, 1.0, u * Math.PI * 2).point,
      (u) => evaluateSleevePoint(side, 1.0, u * Math.PI * 2).normal,
      () => frame.tangent,
      32,
      0.004,
    )
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Build a distortion-free surface-conforming UV print mesh for Front or Back.
 * Matches provisional size M 30cm x 40cm printable rectangle.
 */
function buildTorsoPrintMesh(face: 'front' | 'back'): THREE.BufferGeometry {
  const segU = 36
  const segV = 44
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // Normalized torso height band corresponding to 40cm tall printable box.
  const tYMin = face === 'front' ? 0.14 : 0.16
  const tYMax = face === 'front' ? 0.78 : 0.80

  // Angular span across the flat chest/back (~30cm arc width across ~51cm torso width).
  const halfAngle = 0.68
  const centerAngle = face === 'front' ? Math.PI * 0.5 : Math.PI * 1.5
  const surfaceOffset = 0.0028

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV
    const tY = THREE.MathUtils.lerp(tYMin, tYMax, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      // Map u in [0, 1] left-to-right from the viewer facing that surface:
      // - Front (+Z viewer): left is -X (angle = PI/2 + halfAngle), right is +X (PI/2 - halfAngle).
      // - Back (-Z viewer): left is +X (angle = 3PI/2 + halfAngle), right is -X (3PI/2 - halfAngle).
      const angle = centerAngle + halfAngle - 2 * halfAngle * u
      const pt = evaluateTorsoPoint(angle, tY)
      const normal = computeTorsoNormal(angle, tY)
      pt.addScaledVector(normal, surfaceOffset)
      positions.push(pt.x, pt.y, pt.z)
      uvs.push(u, v)
    }
  }

  const stride = segU + 1
  for (let iv = 0; iv < segV; iv += 1) {
    for (let iu = 0; iu < segU; iu += 1) {
      const a = iv * stride + iu
      const b = a + 1
      const c = (iv + 1) * stride + iu
      const d = c + 1
      // Outward CCW winding when looking directly at the surface (+u right, +v up).
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Build a distortion-free surface-conforming UV print mesh for Left or Right Sleeve.
 * Matches provisional size M 10cm x 10cm outer sleeve printable area.
 */
function buildSleevePrintMesh(side: 1 | -1): THREE.BufferGeometry {
  const segU = 24
  const segV = 24
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // Sleeve axis band: v=1 is near upper outer sleeve (tS=0.38), v=0 is near cuff (tS=0.88).
  const tSBottom = 0.88
  const tSTop = 0.38
  const halfTheta = 0.68
  const surfaceOffset = 0.0025

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV
    const tS = THREE.MathUtils.lerp(tSBottom, tSTop, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      // Map u in [0, 1] left-to-right from viewer looking directly at the outer sleeve:
      // - Left sleeve (+X viewer looking toward -X): left is +Z (theta=+halfTheta), right is -Z (theta=-halfTheta).
      // - Right sleeve (-X viewer looking toward +X): left is -Z (theta=-halfTheta), right is +Z (theta=+halfTheta).
      const theta =
        side === 1
          ? THREE.MathUtils.lerp(halfTheta, -halfTheta, u)
          : THREE.MathUtils.lerp(-halfTheta, halfTheta, u)
      const { point } = evaluateSleevePoint(side, tS, theta, surfaceOffset)
      positions.push(point.x, point.y, point.z)
      uvs.push(u, v)
    }
  }

  const stride = segU + 1
  for (let iv = 0; iv < segV; iv += 1) {
    for (let iu = 0; iu < segU; iu += 1) {
      const a = iv * stride + iu
      const b = a + 1
      const c = (iv + 1) * stride + iu
      const d = c + 1
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Construct all procedural T-shirt geometries and four surface print meshes, with explicit disposal.
 */
export function createProceduralTShirtGeometries(): ProceduralTShirtGeometries {
  const torso = buildTorsoGeometry()
  const collar = buildCollarGeometry()
  const innerLining = buildInnerLiningGeometry()
  const leftSleeve = buildSleeveGeometry(1)
  const rightSleeve = buildSleeveGeometry(-1)
  const sleeveCaps = buildSleeveCapsGeometry()
  const hemRings = buildHemRingsGeometry()

  const printMeshes: Record<SurfaceName, THREE.BufferGeometry> = {
    front: buildTorsoPrintMesh('front'),
    back: buildTorsoPrintMesh('back'),
    left_sleeve: buildSleevePrintMesh(1),
    right_sleeve: buildSleevePrintMesh(-1),
  }

  return {
    torso,
    collar,
    innerLining,
    leftSleeve,
    rightSleeve,
    sleeveCaps,
    hemRings,
    printMeshes,
    dispose: () => {
      torso.dispose()
      collar.dispose()
      innerLining.dispose()
      leftSleeve.dispose()
      rightSleeve.dispose()
      sleeveCaps.dispose()
      hemRings.dispose()
      printMeshes.front.dispose()
      printMeshes.back.dispose()
      printMeshes.left_sleeve.dispose()
      printMeshes.right_sleeve.dispose()
    },
  }
}
