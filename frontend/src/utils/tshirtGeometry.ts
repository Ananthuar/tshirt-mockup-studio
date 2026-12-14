/**
 * Original thin-shell solidified procedural 3D short-sleeve crew-neck T-shirt geometry builder.
 *
 * Asset Provenance & License:
 * - Authored originally for this project in TypeScript/Three.js (no external or
 *   proprietary assets copied).
 * - Parameterized by physical size dimensions (defaulting to provisional Size M:
 *   51cm flat chest width, 72cm body length, 21cm short sleeves) so S–XXL sizes
 *   generate genuinely proportioned garments rather than uniform scaling.
 * - Uses a single open watertight anatomical quad control cage refined with two
 *   exact Catmull-Clark subdivision passes, sculpted with subtle asymmetric fabric
 *   draping, and solidified into a true thin-walled (~2.0–2.8mm) hollow cotton shell
 *   with smooth rounded folded-cloth hem and sleeve cuff rims.
 * - Zero artificial flat bottom discs, zero plugged sleeve caps, zero overlapping
 *   double-layer rims, and strictly oriented FrontSide exterior + inward-facing interior.
 * - Four dedicated, non-overlapping, distortion-free UV print meshes (`front`, `back`,
 *   `left_sleeve`, `right_sleeve`) ray-projected onto the sculpted exterior surface.
 *
 * Coordinate convention (metres, centered near origin):
 * - +Y: up (back collar top ~ +0.34, bottom hem ~ -0.36 for Size M)
 * - +Z: Front (facing camera by default)
 * - -Z: Back
 * - +X: Wearer's Left Sleeve (camera-right when viewing Front)
 * - -X: Wearer's Right Sleeve (camera-left when viewing Front)
 */

import * as THREE from 'three'
import type { SurfaceName } from '../types/api.ts'
import type { CameraPreset } from '../types/design.ts'

export interface Garment3DSizeParams {
  size: string
  /** Flat garment chest width laid flat (pit-to-pit), in cm (NOT circumference). */
  chestWidthCm: number
  /** High-point-shoulder to bottom hem length, in cm. */
  bodyLengthCm: number
  /** Outer shoulder seam to shoulder seam width, in cm. */
  shoulderWidthCm: number
  /** Short sleeve outer length from shoulder seam to cuff, in cm. */
  sleeveLengthCm: number
  /** Flat sleeve cuff opening width, in cm. */
  sleeveOpeningWidthCm: number
  /** Crew-neck collar inner width across neck sides, in cm. */
  collarWidthCm: number
  /** Front crew-neck collar dip below HPS, in cm (optional, defaults to 8.0cm scaled). */
  frontCollarDipCm?: number
  /** Back crew-neck collar dip below HPS, in cm (optional, defaults to 2.2cm scaled). */
  backCollarDipCm?: number
  /** Calibrated front printable box dimensions and top offset below front collar, in cm. */
  frontPrint: { widthCm: number; heightCm: number; offsetBelowCollarCm: number }
  /** Calibrated back printable box dimensions and top offset below back collar, in cm. */
  backPrint: { widthCm: number; heightCm: number; offsetBelowCollarCm: number }
  /** Calibrated sleeve printable box dimensions and offset below shoulder seam, in cm. */
  sleevePrint: { widthCm: number; heightCm: number; offsetBelowShoulderCm: number }
}

/**
 * Default provisional Size M physical parameters matching backend/app/db/seed.py.
 */
export const DEFAULT_SIZE_M_3D_PARAMS: Garment3DSizeParams = {
  size: 'M',
  chestWidthCm: 51.0,
  bodyLengthCm: 72.0,
  shoulderWidthCm: 46.0,
  sleeveLengthCm: 21.0,
  sleeveOpeningWidthCm: 17.5,
  collarWidthCm: 17.8,
  frontCollarDipCm: 8.0,
  backCollarDipCm: 2.2,
  frontPrint: { widthCm: 30.0, heightCm: 40.0, offsetBelowCollarCm: 7.0 },
  backPrint: { widthCm: 30.0, heightCm: 40.0, offsetBelowCollarCm: 6.0 },
  sleevePrint: { widthCm: 10.0, heightCm: 10.0, offsetBelowShoulderCm: 5.0 },
}

export interface ProceduralTShirtGeometries {
  torso: THREE.BufferGeometry
  collar: THREE.BufferGeometry
  innerLining: THREE.BufferGeometry
  neckTape: THREE.BufferGeometry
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
  overview: { position: [0.54, 0.13, 1.54], target: [0, -0.01, 0] },
  front: { position: [0.0, 0.01, 1.62], target: [0, -0.01, 0] },
  back: { position: [0.0, 0.01, -1.62], target: [0, -0.01, 0] },
  left_sleeve: { position: [1.38, 0.11, 0.24], target: [0.24, 0.10, 0] },
  right_sleeve: { position: [-1.38, 0.11, 0.24], target: [-0.24, 0.10, 0] },
}

type FaceRegion = 'torso' | 'left_sleeve' | 'right_sleeve'

interface QuadMesh {
  vertices: THREE.Vector3[]
  faces: Array<[number, number, number, number]>
  regions: FaceRegion[]
  surfaces: SurfaceName[]
  /** Per-quad seam-split parametric (u, v) coordinates for continuous 360° sleeve unwrapping. */
  sleeveUVParams: Array<
    readonly [number, number, number, number, number, number, number, number] | null
  >
}

interface DerivedScaleFactors {
  /** Half-width of flat torso chest in metres (~0.255 for Size M). */
  chestRx: number
  /** Torso front/back half-depth scale relative to Size M. */
  depthScale: number
  /** Vertical body length scale relative to Size M (72cm = 1.0). */
  lenScale: number
  /** Shoulder outer X coordinate in metres (~0.230 for Size M). */
  shoulderX: number
  /** Sleeve length multiplier relative to Size M (21cm = 1.0). */
  sleeveLenScale: number
  /** Sleeve radial multiplier relative to Size M (17.5cm opening = 1.0). */
  sleeveRadScale: number
  /** Collar width multiplier relative to Size M (17.8cm = 1.0). */
  collarScale: number
  /** Exact bottom hem Y in metres. */
  hemY: number
  /** Exact neckline base Y (at side neck) in metres. */
  neckSideY: number
  /** Exact front collar dip Y in metres. */
  frontCollarDipY: number
  /** Exact back collar top Y in metres. */
  backCollarTopY: number
  /** Shoulder top Y in metres. */
  shoulderTopY: number
  /** Armpit center Y in metres. */
  armpitY: number
}

function computeDerivedFactors(params: Garment3DSizeParams): DerivedScaleFactors {
  const widthScale = params.chestWidthCm / 51.0
  const lenScale = params.bodyLengthCm / 72.0
  const depthScale = 1 + (widthScale - 1) * 0.72
  const shoulderScale = params.shoulderWidthCm / 46.0
  const sleeveLenScale = params.sleeveLengthCm / 21.0
  const sleeveRadScale = params.sleeveOpeningWidthCm / 17.5
  const collarScale = params.collarWidthCm / 17.8

  // Center garment vertically near origin: total visible height ~0.70m * lenScale
  const hemY = -0.356 * lenScale
  const neckSideY = 0.318 * lenScale
  const frontCollarDipY = neckSideY - 0.060 * (0.65 + 0.35 * lenScale)
  const backCollarTopY = neckSideY + 0.018 * (0.65 + 0.35 * lenScale)
  // Authentic ~15-deg human shoulder slope from side neck to outer deltoid/acromion
  const shoulderTopY = 0.244 * lenScale
  const armpitY = 0.094 * lenScale

  return {
    chestRx: 0.254 * widthScale,
    depthScale,
    lenScale,
    shoulderX: 0.230 * shoulderScale,
    sleeveLenScale,
    sleeveRadScale,
    collarScale,
    hemY,
    neckSideY,
    frontCollarDipY,
    backCollarTopY,
    shoulderTopY,
    armpitY,
  }
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function signedPow(v: number, exp: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), exp)
}

/**
 * Exact Catmull-Clark subdivision iteration on an open manifold quad mesh.
 * Smooths interior faces with standard Catmull-Clark weights and smooths open boundary
 * loops (bottom hem, sleeve cuffs, neckline) using the cubic B-spline boundary rule.
 */
function subdivideCatmullClark(mesh: QuadMesh): QuadMesh {
  const { vertices, faces, regions, surfaces, sleeveUVParams } = mesh
  const numVerts = vertices.length
  const numFaces = faces.length

  const facePoints: THREE.Vector3[] = new Array(numFaces)
  for (let fi = 0; fi < numFaces; fi += 1) {
    const [a, b, c, d] = faces[fi]
    facePoints[fi] = new THREE.Vector3()
      .add(vertices[a])
      .add(vertices[b])
      .add(vertices[c])
      .add(vertices[d])
      .multiplyScalar(0.25)
  }

  interface EdgeInfo {
    v0: number
    v1: number
    faces: number[]
    edgePointIndex: number
    midpoint: THREE.Vector3
  }
  const edgeMap = new Map<string, EdgeInfo>()
  const edgeList: EdgeInfo[] = []
  const edgeKey = (u: number, v: number) => (u < v ? `${u}_${v}` : `${v}_${u}`)

  const vertAdjacentFaces: number[][] = Array.from({ length: numVerts }, () => [])
  const vertAdjacentEdges: EdgeInfo[][] = Array.from({ length: numVerts }, () => [])

  for (let fi = 0; fi < numFaces; fi += 1) {
    const f = faces[fi]
    for (let k = 0; k < 4; k += 1) {
      const v0 = f[k]
      const v1 = f[(k + 1) % 4]
      vertAdjacentFaces[v0].push(fi)
      const key = edgeKey(v0, v1)
      let info = edgeMap.get(key)
      if (!info) {
        info = {
          v0: Math.min(v0, v1),
          v1: Math.max(v0, v1),
          faces: [fi],
          edgePointIndex: -1,
          midpoint: vertices[v0].clone().add(vertices[v1]).multiplyScalar(0.5),
        }
        edgeMap.set(key, info)
        edgeList.push(info)
        vertAdjacentEdges[info.v0].push(info)
        vertAdjacentEdges[info.v1].push(info)
      } else {
        info.faces.push(fi)
      }
    }
  }

  const nextVerts: THREE.Vector3[] = new Array(numVerts + numFaces + edgeList.length)

  for (let vi = 0; vi < numVerts; vi += 1) {
    const adjEdges = vertAdjacentEdges[vi]
    const boundaryEdges = adjEdges.filter((e) => e.faces.length === 1)

    if (boundaryEdges.length >= 2) {
      const p = vertices[vi].clone().multiplyScalar(0.75)
      for (const be of boundaryEdges.slice(0, 2)) {
        const other = be.v0 === vi ? be.v1 : be.v0
        p.addScaledVector(vertices[other], 0.125)
      }
      nextVerts[vi] = p
    } else {
      const adjFaces = vertAdjacentFaces[vi]
      const n = adjFaces.length
      if (n === 0) {
        nextVerts[vi] = vertices[vi].clone()
        continue
      }
      const avgF = new THREE.Vector3()
      for (const fi of adjFaces) {
        avgF.add(facePoints[fi])
      }
      avgF.multiplyScalar(1 / n)

      const avgR = new THREE.Vector3()
      for (const e of adjEdges) {
        avgR.add(e.midpoint)
      }
      avgR.multiplyScalar(1 / Math.max(1, adjEdges.length))

      nextVerts[vi] = avgF
        .addScaledVector(avgR, 2)
        .addScaledVector(vertices[vi], n - 3)
        .multiplyScalar(1 / n)
    }
  }

  const facePointOffset = numVerts
  for (let fi = 0; fi < numFaces; fi += 1) {
    nextVerts[facePointOffset + fi] = facePoints[fi]
  }

  const edgePointOffset = numVerts + numFaces
  for (let ei = 0; ei < edgeList.length; ei += 1) {
    const e = edgeList[ei]
    e.edgePointIndex = edgePointOffset + ei
    if (e.faces.length === 2) {
      nextVerts[e.edgePointIndex] = vertices[e.v0]
        .clone()
        .add(vertices[e.v1])
        .add(facePoints[e.faces[0]])
        .add(facePoints[e.faces[1]])
        .multiplyScalar(0.25)
    } else {
      nextVerts[e.edgePointIndex] = e.midpoint.clone()
    }
  }

  const nextFaces: Array<[number, number, number, number]> = []
  const nextRegions: FaceRegion[] = []
  const nextSurfaces: SurfaceName[] = []
  const nextSleeveUVs: Array<
    readonly [number, number, number, number, number, number, number, number] | null
  > = []

  for (let fi = 0; fi < numFaces; fi += 1) {
    const [v0, v1, v2, v3] = faces[fi]
    const fp = facePointOffset + fi
    const e01 = edgeMap.get(edgeKey(v0, v1))!.edgePointIndex
    const e12 = edgeMap.get(edgeKey(v1, v2))!.edgePointIndex
    const e23 = edgeMap.get(edgeKey(v2, v3))!.edgePointIndex
    const e30 = edgeMap.get(edgeKey(v3, v0))!.edgePointIndex
    const reg = regions[fi]
    const surf = surfaces[fi]

    nextFaces.push([v0, e01, fp, e30])
    nextFaces.push([e01, v1, e12, fp])
    nextFaces.push([fp, e12, v2, e23])
    nextFaces.push([e30, fp, e23, v3])
    nextRegions.push(reg, reg, reg, reg)
    nextSurfaces.push(surf, surf, surf, surf)

    const uvP = sleeveUVParams[fi]
    if (uvP === null) {
      nextSleeveUVs.push(null, null, null, null)
    } else {
      const [u0, v0p, u1, v1p, u2, v2p, u3, v3p] = uvP
      const ue01 = (u0 + u1) * 0.5
      const ve01 = (v0p + v1p) * 0.5
      const ue12 = (u1 + u2) * 0.5
      const ve12 = (v1p + v2p) * 0.5
      const ue23 = (u2 + u3) * 0.5
      const ve23 = (v2p + v3p) * 0.5
      const ue30 = (u3 + u0) * 0.5
      const ve30 = (v3p + v0p) * 0.5
      const ufp = (u0 + u1 + u2 + u3) * 0.25
      const vfp = (v0p + v1p + v2p + v3p) * 0.25
      nextSleeveUVs.push(
        [u0, v0p, ue01, ve01, ufp, vfp, ue30, ve30],
        [ue01, ve01, u1, v1p, ue12, ve12, ufp, vfp],
        [ufp, vfp, ue12, ve12, u2, v2p, ue23, ve23],
        [ue30, ve30, ufp, vfp, ue23, ve23, u3, v3p],
      )
    }
  }

  return {
    vertices: nextVerts,
    faces: nextFaces,
    regions: nextRegions,
    surfaces: nextSurfaces,
    sleeveUVParams: nextSleeveUVs,
  }
}

/**
 * Evaluate the anatomical crew-neck opening contour for angle in [0, 2*PI].
 */
function evaluateNecklineContour(angle: number, f: DerivedScaleFactors): THREE.Vector3 {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  const rx = 0.089 * f.collarScale
  const rzFront = 0.075 * f.collarScale
  const rzBack = 0.056 * f.collarScale
  const x = rx * signedPow(cosA, 0.94)
  const z = sinA >= 0 ? rzFront * Math.pow(sinA, 0.92) : -rzBack * Math.pow(-sinA, 0.92)

  const frontScoop = sinA > 0 ? (f.neckSideY - f.frontCollarDipY) * Math.pow(sinA, 1.55) : 0
  const backRise = sinA < 0 ? (f.backCollarTopY - f.neckSideY) * Math.pow(-sinA, 1.35) : 0
  const y = f.neckSideY - frontScoop + backRise
  return new THREE.Vector3(x, y, z)
}

function evaluateTorsoRingPoint(
  angle: number,
  y: number,
  rx: number,
  rzFront: number,
  rzBack: number,
  zShift = 0,
  squareness = 0.85,
): THREE.Vector3 {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  const sx = signedPow(cosA, squareness)
  const sz = signedPow(sinA, squareness)
  const rz = sinA >= 0 ? rzFront : rzBack
  return new THREE.Vector3(sx * rx, y, sz * rz + zShift)
}

/**
 * Build the clean, open exterior quad control cage (torso + seamlessly extruded hanging sleeves).
 * Boundary loops at the bottom hem and both sleeve cuffs are kept strictly open (no folded-back
 * cage rings) so Catmull-Clark produces crisp, smooth opening contours ready for thin-shell solidification.
 */
function buildTShirtControlCage(f: DerivedScaleFactors): {
  cage: QuadMesh
  sleeveAxisRef: Record<1 | -1, { topCenter: THREE.Vector3; bottomCenter: THREE.Vector3; cuffCenter: THREE.Vector3; cuffTangent: THREE.Vector3 }>
} {
  const cols = 16
  const vertices: THREE.Vector3[] = []
  const faces: Array<[number, number, number, number]> = []
  const regions: FaceRegion[] = []
  const surfaces: SurfaceName[] = []
  const sleeveUVParams: Array<
    readonly [number, number, number, number, number, number, number, number] | null
  > = []

  const colAngles: number[] = []
  for (let ic = 0; ic < cols; ic += 1) {
    colAngles.push((ic / cols) * Math.PI * 2)
  }

  const wScale = f.chestRx / 0.254
  const dScale = f.depthScale
  const lScale = f.lenScale

  const torsoRows: number[][] = []
  const pushRing = (evalFn: (ic: number, angle: number) => THREE.Vector3): number[] => {
    const ring: number[] = []
    for (let ic = 0; ic < cols; ic += 1) {
      ring.push(vertices.length)
      vertices.push(evalFn(ic, colAngles[ic]))
    }
    torsoRows.push(ring)
    return ring
  }

  // Row 0: Open bottom hem edge (natural relaxed hang, wider & flatter than a barrel)
  pushRing((_ic, a) =>
    evaluateTorsoRingPoint(a, f.hemY, 0.251 * wScale, 0.096 * dScale, 0.091 * dScale, 0.005, 0.85),
  )

  // Row 1: Lower hip (soft drape transition from waist ease to hem)
  pushRing((_ic, a) =>
    evaluateTorsoRingPoint(
      a,
      -0.250 * lScale,
      0.242 * wScale,
      0.097 * dScale,
      0.088 * dScale,
      0.004,
      0.84,
    ),
  )

  // Row 2: Mid-waist (subtle natural tailored ease + gentle spine/lumbar hollow)
  pushRing((_ic, a) => {
    const sinA = Math.sin(a)
    const lumbar = sinA < 0 ? 0.010 * dScale * Math.pow(-sinA, 1.9) : 0
    const p = evaluateTorsoRingPoint(
      a,
      -0.126 * lScale,
      0.233 * wScale,
      0.099 * dScale,
      0.087 * dScale,
      0.004,
      0.83,
    )
    p.z += lumbar
    return p
  })

  // Row 3: Lower chest / ribcage (gentle anatomical rib taper)
  pushRing((_ic, a) => {
    const sinA = Math.sin(a)
    const spineHollow = sinA < -0.5 ? 0.005 * dScale * Math.pow(-sinA, 2.2) : 0
    const p = evaluateTorsoRingPoint(
      a,
      -0.006 * lScale,
      0.244 * wScale,
      0.107 * dScale,
      0.094 * dScale,
      0.004,
      0.81,
    )
    p.z += spineHollow
    return p
  })

  // Row 4: Armpit / Underarm line (athletic chest breadth, subtle pectoral fullness)
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const isSideCenter = ic === 0 || ic === 8
    const y = (isSideCenter ? 0.094 : 0.105) * lScale
    const p = evaluateTorsoRingPoint(
      a,
      y,
      f.chestRx,
      0.114 * dScale,
      0.103 * dScale,
      0.003,
      0.79,
    )
    if (sinA > 0.35) {
      p.z += 0.006 * dScale * Math.pow(sinA, 1.5)
    }
    return p
  })

  // Row 5: Mid-armhole / Upper chest & scapula (broader flat chest panel, tucked armscye)
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const isSide = ic === 0 || ic === 1 || ic === 15 || ic === 7 || ic === 8 || ic === 9
    const y = (isSide ? 0.178 : sinA > 0 ? 0.180 : 0.192) * lScale
    const p = evaluateTorsoRingPoint(
      a,
      y,
      0.244 * wScale,
      0.104 * dScale,
      0.102 * dScale,
      0.001,
      0.80,
    )
    if (ic === 1 || ic === 7) {
      p.x *= 0.945
      p.z = 0.068 * f.sleeveRadScale
    } else if (ic === 15 || ic === 9) {
      p.x *= 0.945
      p.z = -0.066 * f.sleeveRadScale
    }
    return p
  })

  // Row 6: Top of armhole / Sloped acromion shoulder -> upper collarbone / trapezius
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const cosA = Math.cos(a)
    const absCos = Math.abs(cosA)
    const sideY = f.shoulderTopY
    const frontY = 0.228 * lScale
    const backY = 0.270 * lScale
    let y =
      sinA >= 0
        ? THREE.MathUtils.lerp(sideY, frontY, Math.pow(sinA, 1.35))
        : THREE.MathUtils.lerp(sideY, backY, Math.pow(-sinA, 1.25))
    if (ic === 1 || ic === 7 || ic === 15 || ic === 9) {
      y = 0.236 * lScale
    }
    const p = evaluateTorsoRingPoint(
      a,
      y,
      f.shoulderX,
      0.088 * dScale,
      0.085 * dScale,
      0.001,
      0.84,
    )
    if (ic === 1 || ic === 7) {
      p.x = Math.sign(cosA) * (f.shoulderX * 0.925)
      p.z = 0.052 * f.sleeveRadScale
    } else if (ic === 15 || ic === 9) {
      p.x = Math.sign(cosA) * (f.shoulderX * 0.918)
      p.z = -0.052 * f.sleeveRadScale
    } else if (absCos > 0.95) {
      p.x = Math.sign(cosA) * (f.shoulderX * 1.012)
      p.z = -0.003
    }
    return p
  })

  // Row 7: Mid-shoulder slope (smooth anatomical trapezius-to-deltoid slope)
  pushRing((_ic, a) => {
    const neck = evaluateNecklineContour(a, f)
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    const outerX = signedPow(cosA, 0.86) * f.shoulderX
    const outerZ =
      sinA >= 0
        ? Math.pow(sinA, 0.86) * 0.087 * dScale
        : -Math.pow(-sinA, 0.86) * 0.084 * dScale
    const outerY =
      sinA >= 0
        ? THREE.MathUtils.lerp(f.shoulderTopY, 0.230 * lScale, Math.pow(sinA, 1.35))
        : THREE.MathUtils.lerp(f.shoulderTopY, 0.272 * lScale, Math.pow(-sinA, 1.25))

    const t = 0.50
    const x = THREE.MathUtils.lerp(outerX, neck.x, t)
    const z = THREE.MathUtils.lerp(outerZ, neck.z, t)
    const dome = 0.004 * lScale * Math.pow(Math.abs(cosA), 1.3)
    const y = THREE.MathUtils.lerp(outerY, neck.y, t) + dome
    return new THREE.Vector3(x, y, z)
  })

  // Row 8: Crew-neck opening seam perimeter
  pushRing((_ic, a) => evaluateNecklineContour(a, f))

  // Connect torso quads (leaving open 8-edge armholes at rows 4..5, cols {15,0} and {7,8})
  const isArmholeQuad = (row: number, col: number): boolean => {
    if (row !== 4 && row !== 5) {
      return false
    }
    return col === 15 || col === 0 || col === 7 || col === 8
  }

  for (let r = 0; r < torsoRows.length - 1; r += 1) {
    for (let ic = 0; ic < cols; ic += 1) {
      if (isArmholeQuad(r, ic)) {
        continue
      }
      const nextCol = (ic + 1) % cols
      const a = torsoRows[r][ic]
      const b = torsoRows[r][nextCol]
      const c = torsoRows[r + 1][nextCol]
      const d = torsoRows[r + 1][ic]
      faces.push([a, d, c, b])
      regions.push('torso')
      // Columns 0..7 span angle [0, PI] (+Z front torso); columns 8..15 span [PI, 2*PI] (-Z back torso)
      surfaces.push(ic < 8 ? 'front' : 'back')
      sleeveUVParams.push(null)
    }
  }

  const sleeveAxisRef = {} as Record<
    1 | -1,
    {
      topCenter: THREE.Vector3
      bottomCenter: THREE.Vector3
      cuffCenter: THREE.Vector3
      cuffTangent: THREE.Vector3
    }
  >

  const extrudeSleeve = (side: 1 | -1) => {
    const region: FaceRegion = side === 1 ? 'left_sleeve' : 'right_sleeve'
    const armholeLoop: number[] =
      side === 1
        ? [
            torsoRows[6][0],
            torsoRows[6][1],
            torsoRows[5][1],
            torsoRows[4][1],
            torsoRows[4][0],
            torsoRows[4][15],
            torsoRows[5][15],
            torsoRows[6][15],
          ]
        : [
            torsoRows[6][8],
            torsoRows[6][7],
            torsoRows[5][7],
            torsoRows[4][7],
            torsoRows[4][8],
            torsoRows[4][9],
            torsoRows[5][9],
            torsoRows[6][9],
          ]

    // Anchor sleeve smoothly off the actual size-specific armhole centroid
    const armholeCenterX = f.shoulderX + 0.005 * wScale
    const armholeCenterY = 0.171 * lScale
    const sLen = f.sleeveLenScale
    const sRad = f.sleeveRadScale

    interface SleeveStation {
      dx: number
      dy: number
      cz: number
      axisTiltRad: number
      radUp: number
      radFront: number
      dropUnderarm: number
      ovalPinch: number
      cuffBevel: number
    }

    // Relaxed non-circular hanging cotton sleeve: curves progressively downward under gravity,
    // flattens gently front-to-back into an anatomical almond/oval cross-section (eliminating
    // artificial tube-like cylinders), and softens slightly at the draped cuff opening.
    const stations: SleeveStation[] = [
      {
        dx: 0.022 * sLen,
        dy: -0.020 * sLen,
        cz: 0.001,
        axisTiltRad: 0.80,
        radUp: 0.085 * sRad,
        radFront: 0.068 * sRad,
        dropUnderarm: 0.006,
        ovalPinch: 0.07,
        cuffBevel: 0.0,
      },
      {
        dx: 0.054 * sLen,
        dy: -0.068 * sLen,
        cz: 0.003,
        axisTiltRad: 1.03,
        radUp: 0.081 * sRad,
        radFront: 0.064 * sRad,
        dropUnderarm: 0.006,
        ovalPinch: 0.11,
        cuffBevel: 0.003,
      },
      {
        dx: 0.081 * sLen,
        dy: -0.120 * sLen,
        cz: 0.004,
        axisTiltRad: 1.14,
        radUp: 0.077 * sRad,
        radFront: 0.060 * sRad,
        dropUnderarm: 0.005,
        ovalPinch: 0.14,
        cuffBevel: 0.006,
      },
      {
        dx: 0.101 * sLen,
        dy: -0.166 * sLen,
        cz: 0.005,
        axisTiltRad: 1.19,
        radUp: 0.076 * sRad,
        radFront: 0.058 * sRad,
        dropUnderarm: 0.004,
        ovalPinch: 0.16,
        cuffBevel: 0.009,
      },
    ]

    const rings: number[][] = [armholeLoop]
    const stationCenters: THREE.Vector3[] = []
    let lastTangent = new THREE.Vector3(side * Math.cos(1.19), -Math.sin(1.19), 0.02).normalize()

    for (const st of stations) {
      const ring: number[] = []
      const tangent = new THREE.Vector3(
        side * Math.cos(st.axisTiltRad),
        -Math.sin(st.axisTiltRad),
        0.02,
      ).normalize()
      lastTangent = tangent
      const worldFront = new THREE.Vector3(0, 0, 1)
      const upVec = new THREE.Vector3().crossVectors(worldFront, tangent).normalize()
      if (upVec.y < 0) {
        upVec.negate()
      }
      const frontVec = new THREE.Vector3().crossVectors(tangent, upVec).normalize()
      if (frontVec.z < 0) {
        frontVec.negate()
      }

      const center = new THREE.Vector3(
        side * (armholeCenterX + st.dx),
        armholeCenterY + st.dy,
        st.cz,
      )
      stationCenters.push(center)

      for (let k = 0; k < 8; k += 1) {
        const theta = (k / 8) * Math.PI * 2
        const cosT = Math.cos(theta)
        const sinT = Math.sin(theta)
        // Almond / relaxed-oval shaping: broader soft outer shoulder edge, subtly tucked
        // inner underarm edge, flatter front/back cloth panels, and subtle gravity bevel at cuff
        const upperSoftness = cosT > 0 ? 1.0 + 0.04 * cosT : 1.0 - st.ovalPinch * Math.abs(cosT)
        const frontFlatten = 1.0 - st.ovalPinch * 0.45 * sinT * sinT
        const sag = cosT < 0 ? st.dropUnderarm * Math.abs(cosT) : 0
        // Slight asymmetric cotton hang so left and right openings look organically draped
        const asymRipple = 0.0022 * Math.sin(theta * 2 + (side === 1 ? 0.5 : -0.7))
        const p = center
          .clone()
          .addScaledVector(upVec, cosT * st.radUp * upperSoftness + asymRipple)
          .addScaledVector(frontVec, sinT * st.radFront * frontFlatten)
          .addScaledVector(tangent, -cosT * st.cuffBevel)
        p.y -= sag

        ring.push(vertices.length)
        vertices.push(p)
      }
      rings.push(ring)
    }

    sleeveAxisRef[side] = {
      topCenter: stationCenters[0].clone().lerp(stationCenters[1], 0.45),
      bottomCenter: stationCenters[2].clone().lerp(stationCenters[3], 0.45),
      cuffCenter: stationCenters[3].clone(),
      cuffTangent: lastTangent,
    }

    const numSegments = rings.length - 1
    // Seam-split circumferential parametric mapping around k = 4 (exact underarm seam):
    // k = 0 (outer crest) maps to u = 0.5; k = 4 splits cleanly at u = 0.0 and u = 1.0 so
    // NO quad ever straddles the 360-degree seam and text reads upright left-to-right on both sleeves.
    const leftU: ReadonlyArray<readonly [number, number]> = [
      [0.5, 0.375],
      [0.375, 0.25],
      [0.25, 0.125],
      [0.125, 0.0],
      [1.0, 0.875],
      [0.875, 0.75],
      [0.75, 0.625],
      [0.625, 0.5],
    ]
    const rightU: ReadonlyArray<readonly [number, number]> = [
      [0.5, 0.625],
      [0.625, 0.75],
      [0.75, 0.875],
      [0.875, 1.0],
      [0.0, 0.125],
      [0.125, 0.25],
      [0.25, 0.375],
      [0.375, 0.5],
    ]

    for (let s = 0; s < numSegments; s += 1) {
      const r0 = rings[s]
      const r1 = rings[s + 1]
      const v0 = s / numSegments
      const v1 = (s + 1) / numSegments
      for (let k = 0; k < 8; k += 1) {
        const kn = (k + 1) % 8
        const a = r0[k]
        const b = r0[kn]
        const c = r1[kn]
        const d = r1[k]
        if (side === 1) {
          const [uA, uB] = leftU[k]
          faces.push([a, b, c, d])
          sleeveUVParams.push([uA, v0, uB, v0, uB, v1, uA, v1])
        } else {
          const [uA, uB] = rightU[k]
          faces.push([a, d, c, b])
          sleeveUVParams.push([uA, v0, uA, v1, uB, v1, uB, v0])
        }
        regions.push(region)
        surfaces.push(region)
      }
    }
  }

  extrudeSleeve(1)
  extrudeSleeve(-1)

  return {
    cage: { vertices, faces, regions, surfaces, sleeveUVParams },
    sleeveAxisRef,
  }
}

function computeQuadMeshVertexNormals(mesh: QuadMesh): THREE.Vector3[] {
  const normals = mesh.vertices.map(() => new THREE.Vector3())
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const fn = new THREE.Vector3()

  for (const [a, b, c, d] of mesh.faces) {
    e1.subVectors(mesh.vertices[b], mesh.vertices[a])
    e2.subVectors(mesh.vertices[c], mesh.vertices[a])
    fn.crossVectors(e1, e2)
    normals[a].add(fn)
    normals[b].add(fn)
    normals[c].add(fn)

    e1.subVectors(mesh.vertices[c], mesh.vertices[a])
    e2.subVectors(mesh.vertices[d], mesh.vertices[a])
    fn.crossVectors(e1, e2)
    normals[a].add(fn)
    normals[c].add(fn)
    normals[d].add(fn)
  }

  for (const n of normals) {
    if (n.lengthSq() > 1e-12) {
      n.normalize()
    } else {
      n.set(0, 1, 0)
    }
  }
  return normals
}

/**
 * Apply subtle asymmetric cotton draping, underarm folds, sleeve hang creases,
 * natural bottom hem undulation, and baked exterior crevice AO.
 */
function applyOrganicFabricDrapeAndAO(
  mesh: QuadMesh,
  f: DerivedScaleFactors,
): Float32Array {
  const baseNormals = computeQuadMeshVertexNormals(mesh)
  const aoValues = new Float32Array(mesh.vertices.length)
  aoValues.fill(1.0)

  const vertRegionMask = new Uint8Array(mesh.vertices.length)
  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    const bit = mesh.regions[fi] === 'torso' ? 1 : 2
    const face = mesh.faces[fi]
    vertRegionMask[face[0]] |= bit
    vertRegionMask[face[1]] |= bit
    vertRegionMask[face[2]] |= bit
    vertRegionMask[face[3]] |= bit
  }

  const lScale = f.lenScale
  const armpitX = f.chestRx * 0.915

  for (let i = 0; i < mesh.vertices.length; i += 1) {
    const p = mesh.vertices[i]
    const n = baseNormals[i]
    const absX = Math.abs(p.x)
    const angle = Math.atan2(p.z, p.x)
    const normY = p.y / Math.max(0.5, lScale)

    let disp = 0
    let ao = 1.0

    // 1. Natural asymmetric lower-torso vertical cotton drape columns (subtle across chest print zone,
    //    richer organic hanging folds toward side seams and bottom hem)
    const lowerWeight = 1 - smoothstep(-0.36, 0.14, normY)
    const printZoneAtten =
      1 - 0.50 * (1 - smoothstep(0.02, 0.18 * (f.chestRx / 0.254), absX)) * smoothstep(-0.22, 0.08, normY)
    const drapeWave =
      0.52 * Math.sin(angle * 3.0 + 0.62 + normY * 2.4) +
      0.36 * Math.sin(angle * 5.0 - 1.35 - normY * 3.4) +
      0.24 * Math.cos(angle * 7.0 + 2.05 + normY * 1.8) +
      0.14 * Math.sin(angle * 9.0 - 0.5 + normY * 1.2)
    const torsoMask = 1 - smoothstep(f.chestRx * 0.90, f.chestRx * 1.14, absX)
    const lowerDrape = 0.0082 * lowerWeight * printZoneAtten * torsoMask * drapeWave
    disp += lowerDrape

    // Natural asymmetric bottom hem draping wave (~4.0mm vertical undulation + subtle outward flare)
    const hemWaveWeight = 1 - smoothstep(-0.36, -0.23, normY)
    const hemAsym =
      0.55 * Math.sin(angle * 3.0 + 0.85) +
      0.35 * Math.cos(angle * 5.0 - 0.65) +
      0.18 * Math.sin(angle * 2.0 + 1.9)
    p.y += 0.0038 * hemWaveWeight * torsoMask * hemAsym
    disp += 0.0026 * hemWaveWeight * torsoMask * Math.cos(angle * 4.0 - 0.4)

    if (lowerDrape < 0) {
      ao -= Math.min(0.12, Math.abs(lowerDrape) * 16)
    }

    // 2. Natural diagonal underarm tension creases radiating from armpits toward chest, scapula & ribs
    for (const side of [1, -1] as const) {
      const dx = p.x - side * armpitX
      const dy = p.y - f.armpitY
      const dz = p.z - 0.003
      const distArmpit = Math.hypot(dx, dy, dz)

      if (distArmpit < 0.23) {
        const falloff = Math.exp(-Math.pow(distArmpit / 0.125, 2))
        const diagCoord = dx * side * 0.70 + dy * 0.71
        const foldPhase = diagCoord * 44 + dz * side * 16 + (side === 1 ? 0.35 : -0.55)
        const foldWave = Math.sin(foldPhase) * Math.exp(-Math.pow((normY - 0.06) / 0.14, 2))
        const armpitFold = 0.0056 * falloff * foldWave
        disp += armpitFold

        const creviceAO =
          0.22 *
          Math.exp(-Math.pow(distArmpit / 0.070, 2)) *
          (1 - smoothstep(0.05, 0.13, Math.abs(p.z)))
        ao -= creviceAO
        if (armpitFold < 0) {
          ao -= Math.min(0.10, Math.abs(armpitFold) * 18)
        }
      }
    }

    // 2b. Subtle clavicle / upper-shoulder fabric tension ripples
    if (normY > 0.16 && normY < 0.29 && absX > 0.075 * f.collarScale && absX < f.shoulderX * 0.98) {
      const shoulderTension =
        0.0022 *
        Math.sin((absX * 34 + normY * 22) * (p.x >= 0 ? 1 : -1) + (p.z >= 0 ? 0.4 : -0.5)) *
        smoothstep(0.16, 0.22, normY) *
        (1 - smoothstep(0.26, 0.31, normY))
      disp += shoulderTension
      if (shoulderTension < 0) {
        ao -= Math.min(0.05, Math.abs(shoulderTension) * 18)
      }
    }

    // 3. Soft natural hanging creases & oval cuff relaxation along both sleeves
    if (absX > f.chestRx * 0.92) {
      const sleeveProgress = smoothstep(f.chestRx * 0.92, f.chestRx * 1.36, absX)
      const innerUnderside = smoothstep(0.17, 0.00, normY)
      const sideSign = Math.sign(p.x)
      const sleeveFold =
        0.0048 *
        sleeveProgress *
        innerUnderside *
        (0.7 * Math.sin((p.z * 38 + p.y * 30) * sideSign + (sideSign > 0 ? 0.6 : -0.35)) +
          0.3 * Math.cos((p.z * 22 - p.y * 24) * sideSign))
      disp += sleeveFold
      if (sleeveFold < 0) {
        ao -= Math.min(0.10, Math.abs(sleeveFold) * 20)
      }
    }

    // 4. Subtle set-in armscye seam indentation
    if (vertRegionMask[i] === 3) {
      disp -= 0.0010
      ao -= 0.052
    }

    // 5. Subtle double-needle coverstitch indentation ~1.9cm above bottom hem
    if (absX < f.chestRx * 1.05 && p.y > f.hemY + 0.013 && p.y < f.hemY + 0.025) {
      const stitchDist = Math.abs(p.y - (f.hemY + 0.019))
      const stitchGroove = Math.exp(-Math.pow(stitchDist / 0.0026, 2))
      disp -= 0.0006 * stitchGroove
      ao -= 0.032 * stitchGroove
    }

    // 6. Gentle collar seam shadow right beneath welded ribbed neckline band
    if (p.y > f.frontCollarDipY - 0.028 && absX < 0.13 * f.collarScale) {
      const neckPt = evaluateNecklineContour(angle, f)
      const distNeck = p.distanceTo(neckPt)
      if (distNeck < 0.026) {
        ao -= 0.095 * Math.exp(-Math.pow(distNeck / 0.012, 2))
      }
    }

    p.addScaledVector(n, disp)
    aoValues[i] = THREE.MathUtils.clamp(ao, 0.56, 1.0)
  }

  return aoValues
}

function computeGarmentWeaveUV(p: THREE.Vector3, region: FaceRegion): [number, number] {
  if (region === 'torso') {
    const angle = Math.atan2(p.z, p.x)
    const u = (angle / (Math.PI * 2) + 1) * 1.05
    const v = (p.y + 0.36) * 1.45
    return [u, v]
  }
  const side = region === 'left_sleeve' ? 1 : -1
  const sAlong = (Math.abs(p.x) - 0.22) * 1.35 + (0.24 - p.y) * 1.05
  const sAround = Math.atan2(p.z, (p.y - 0.12) * side) / (Math.PI * 2)
  return [sAround * 0.55 + 0.5, sAlong * 1.1]
}

function extractRegionBufferGeometry(
  mesh: QuadMesh,
  sharedNormals: THREE.Vector3[],
  aoValues: Float32Array,
  targetRegion: FaceRegion,
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    if (mesh.regions[fi] !== targetRegion) {
      continue
    }
    const f = mesh.faces[fi]
    const baseIdx = positions.length / 3

    const quadUvs: Array<[number, number]> = f.map((vi) =>
      computeGarmentWeaveUV(mesh.vertices[vi], targetRegion),
    )
    const refU = quadUvs[0][0]
    for (let k = 1; k < 4; k += 1) {
      if (quadUvs[k][0] - refU > 0.52) {
        quadUvs[k][0] -= 1.05
      } else if (quadUvs[k][0] - refU < -0.52) {
        quadUvs[k][0] += 1.05
      }
    }

    for (let k = 0; k < 4; k += 1) {
      const vi = f[k]
      const pt = mesh.vertices[vi]
      const nm = sharedNormals[vi]
      const ao = aoValues[vi]
      positions.push(pt.x, pt.y, pt.z)
      normals.push(nm.x, nm.y, nm.z)
      uvs.push(quadUvs[k][0], quadUvs[k][1])
      colors.push(ao, ao, ao)
    }

    indices.push(baseIdx, baseIdx + 1, baseIdx + 2)
    indices.push(baseIdx, baseIdx + 2, baseIdx + 3)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

interface DirectedBoundaryEdge {
  u: number
  v: number
  region: FaceRegion
}

/**
 * Detect every open boundary half-edge of the subdivided garment shell, classifying
 * hem, left cuff, right cuff, and neckline openings automatically.
 */
function findBoundaryEdges(mesh: QuadMesh): {
  hemEdges: DirectedBoundaryEdge[]
  leftCuffEdges: DirectedBoundaryEdge[]
  rightCuffEdges: DirectedBoundaryEdge[]
  neckEdges: DirectedBoundaryEdge[]
} {
  const halfEdgeCounts = new Map<string, { u: number; v: number; region: FaceRegion }>()
  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    const face = mesh.faces[fi]
    const reg = mesh.regions[fi]
    for (let k = 0; k < 4; k += 1) {
      const u = face[k]
      const v = face[(k + 1) % 4]
      halfEdgeCounts.set(`${u}_${v}`, { u, v, region: reg })
    }
  }

  const hemEdges: DirectedBoundaryEdge[] = []
  const leftCuffEdges: DirectedBoundaryEdge[] = []
  const rightCuffEdges: DirectedBoundaryEdge[] = []
  const neckEdges: DirectedBoundaryEdge[] = []

  for (const edge of halfEdgeCounts.values()) {
    // Interior half-edges have a matching opposite half-edge v -> u.
    if (halfEdgeCounts.has(`${edge.v}_${edge.u}`)) {
      continue
    }
    if (edge.region === 'left_sleeve') {
      leftCuffEdges.push(edge)
    } else if (edge.region === 'right_sleeve') {
      rightCuffEdges.push(edge)
    } else {
      const midY = (mesh.vertices[edge.u].y + mesh.vertices[edge.v].y) * 0.5
      if (midY < 0) {
        hemEdges.push(edge)
      } else {
        neckEdges.push(edge)
      }
    }
  }

  return { hemEdges, leftCuffEdges, rightCuffEdges, neckEdges }
}

/**
 * True thin-shell garment solidification:
 * - Generates a continuous, strictly inward-facing inner cotton fabric surface offset
 *   2.0mm (body/sleeves) to 2.7mm (folded hem/cuff bands) inside the draped outer shell.
 * - Bridges the open bottom hem and both sleeve cuffs with smooth 4-segment rounded
 *   folded-cloth rims whose normals wrap C1-continuously from exterior to interior.
 * - Computes physically believable interior cavity ambient occlusion so studio light
 *   naturally illuminates the back neckline, open bottom hem, and open sleeve interiors
 *   while softly shadowing the deep torso cavity — ZERO flat cap discs or plugged tubes!
 */
function buildSolidifiedInteriorsAndRims(
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  outerAO: Float32Array,
  f: DerivedScaleFactors,
  sleeveAxisRef: Record<1 | -1, { cuffCenter: THREE.Vector3; cuffTangent: THREE.Vector3 }>,
): {
  innerLining: THREE.BufferGeometry
  sleeveCaps: THREE.BufferGeometry
  hemRings: THREE.BufferGeometry
  collar: THREE.BufferGeometry
  neckTape: THREE.BufferGeometry
} {
  const numVerts = mesh.vertices.length
  const { hemEdges, leftCuffEdges, rightCuffEdges, neckEdges } = findBoundaryEdges(mesh)

  const innerVerts: THREE.Vector3[] = new Array(numVerts)
  const innerNormals: THREE.Vector3[] = new Array(numVerts)
  const innerAO = new Float32Array(numVerts)
  const thicknesses = new Float32Array(numVerts)

  for (let i = 0; i < numVerts; i += 1) {
    const p = mesh.vertices[i]
    const n = outerNormals[i]
    const side: 1 | -1 = p.x >= 0 ? 1 : -1

    // Distance along sleeve cuff opening and above bottom hem
    const distFromHem = Math.max(0, p.y - f.hemY)
    const cuffDist = p.distanceTo(sleeveAxisRef[side].cuffCenter)
    const distFromCuffRim = Math.max(
      0,
      sleeveAxisRef[side].cuffCenter.clone().sub(p).dot(sleeveAxisRef[side].cuffTangent),
    )

    // Thin realistic cotton jersey (~2.0mm) transitioning gently to double-layer folded hem/cuff (~2.7mm)
    const hemBand = 1 - smoothstep(0.0, 0.024, distFromHem)
    const cuffBand =
      Math.abs(p.x) > f.chestRx * 0.95 ? 1 - smoothstep(0.0, 0.022, distFromCuffRim) : 0
    const thickness = 0.0020 + 0.0007 * Math.max(hemBand, cuffBand)
    thicknesses[i] = thickness

    innerVerts[i] = p.clone().addScaledVector(n, -thickness)
    innerNormals[i] = n.clone().negate()

    // Realistic hollow interior cavity ambient occlusion:
    // ambient studio light enters cleanly through the open neckline, open bottom hem, and open cuffs
    const neckAngle = Math.atan2(p.z, p.x)
    const neckPt = evaluateNecklineContour(neckAngle, f)
    const distNeck = p.distanceTo(neckPt)
    // Back inner neck gets clear soft light (visible through front scoop), front inner chest stays shadowed
    const backBias = p.z < 0 ? 1.0 : 0.72
    const neckLight = backBias * (1 - smoothstep(0.0, 0.21 * f.lenScale, distNeck))
    const hemLight = 1 - smoothstep(0.0, 0.16 * f.lenScale, distFromHem)
    const sleeveCuffLight =
      Math.abs(p.x) > f.chestRx * 0.88
        ? (1 - smoothstep(0.0, 0.115 * f.sleeveLenScale, distFromCuffRim)) *
          (1 - smoothstep(0.09, 0.17, cuffDist))
        : 0

    const cavityLight = Math.max(neckLight * 0.96, hemLight * 0.88, sleeveCuffLight * 0.90)
    // Blend from deep interior shadow (0.34) up to naturally lit opening cloth (0.90)
    const aoVal = THREE.MathUtils.lerp(0.34, 0.90, Math.pow(cavityLight, 0.78))
    // Modulate slightly by exterior fold AO so interior wrinkles catch believable self-shadowing
    innerAO[i] = THREE.MathUtils.clamp(aoVal * (0.78 + 0.22 * outerAO[i]), 0.28, 0.93)
  }

  // Helper to emit inward-facing solidified faces + smooth rounded folded-cloth boundary rims
  const buildSolidRegion = (
    regionsToInclude: readonly FaceRegion[],
    rimEdges: readonly DirectedBoundaryEdge[],
  ): THREE.BufferGeometry => {
    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const colors: number[] = []
    const indices: number[] = []

    const regionSet = new Set(regionsToInclude)

    // 1. Continuous inward-facing interior cotton surface (reversed winding -> strict FrontSide inward normals)
    for (let fi = 0; fi < mesh.faces.length; fi += 1) {
      const reg = mesh.regions[fi]
      if (!regionSet.has(reg)) {
        continue
      }
      const [a, b, c, d] = mesh.faces[fi]
      const rev: [number, number, number, number] = [d, c, b, a]
      const baseIdx = positions.length / 3

      const quadUvs: Array<[number, number]> = rev.map((vi) =>
        computeGarmentWeaveUV(mesh.vertices[vi], reg),
      )
      const refU = quadUvs[0][0]
      for (let k = 1; k < 4; k += 1) {
        if (quadUvs[k][0] - refU > 0.52) {
          quadUvs[k][0] -= 1.05
        } else if (quadUvs[k][0] - refU < -0.52) {
          quadUvs[k][0] += 1.05
        }
      }

      for (let k = 0; k < 4; k += 1) {
        const vi = rev[k]
        const pt = innerVerts[vi]
        const nm = innerNormals[vi]
        const ao = innerAO[vi]
        positions.push(pt.x, pt.y, pt.z)
        normals.push(nm.x, nm.y, nm.z)
        uvs.push(quadUvs[k][0], quadUvs[k][1])
        colors.push(ao, ao, ao)
      }

      indices.push(baseIdx, baseIdx + 1, baseIdx + 2)
      indices.push(baseIdx, baseIdx + 2, baseIdx + 3)
    }

    // 2. Smooth 4-segment rounded folded-cotton rim bridging outer boundary edge -> inner boundary edge
    // Compute smoothed edge-outward directions per boundary vertex so adjacent rim strips join C1 cleanly!
    const vertEdgeOut = new Map<number, THREE.Vector3>()
    for (const edge of rimEdges) {
      const tVec = mesh.vertices[edge.v].clone().sub(mesh.vertices[edge.u])
      if (tVec.lengthSq() < 1e-12) {
        continue
      }
      tVec.normalize()
      // (v - u) x N_out points strictly outward past the open boundary edge for all CCW quads
      const outU = new THREE.Vector3().crossVectors(tVec, outerNormals[edge.u]).normalize()
      const outV = new THREE.Vector3().crossVectors(tVec, outerNormals[edge.v]).normalize()

      const accU = vertEdgeOut.get(edge.u) ?? new THREE.Vector3()
      accU.add(outU)
      vertEdgeOut.set(edge.u, accU)

      const accV = vertEdgeOut.get(edge.v) ?? new THREE.Vector3()
      accV.add(outV)
      vertEdgeOut.set(edge.v, accV)
    }
    for (const vec of vertEdgeOut.values()) {
      if (vec.lengthSq() > 1e-12) {
        vec.normalize()
      }
    }

    const rimSteps = 4
    for (const edge of rimEdges) {
      const eOutU = vertEdgeOut.get(edge.u)
      const eOutV = vertEdgeOut.get(edge.v)
      if (!eOutU || !eOutV) {
        continue
      }

      const pOutU = mesh.vertices[edge.u]
      const pInU = innerVerts[edge.u]
      const nOutU = outerNormals[edge.u]
      const centerU = pOutU.clone().add(pInU).multiplyScalar(0.5)
      const halfTU = thicknesses[edge.u] * 0.5

      const pOutV = mesh.vertices[edge.v]
      const pInV = innerVerts[edge.v]
      const nOutV = outerNormals[edge.v]
      const centerV = pOutV.clone().add(pInV).multiplyScalar(0.5)
      const halfTV = thicknesses[edge.v] * 0.5

      const [uvU0, uvU1] = computeGarmentWeaveUV(pOutU, edge.region)
      const [uvV0, uvV1] = computeGarmentWeaveUV(pOutV, edge.region)

      const baseIdx = positions.length / 3
      for (let k = 0; k <= rimSteps; k += 1) {
        const frac = k / rimSteps
        const phi = frac * Math.PI
        const cosP = Math.cos(phi)
        const sinP = Math.sin(phi)

        const posU = centerU
          .clone()
          .addScaledVector(nOutU, cosP * halfTU)
          .addScaledVector(eOutU, sinP * halfTU * 0.9)
        const normU = nOutU
          .clone()
          .multiplyScalar(cosP)
          .addScaledVector(eOutU, sinP)
          .normalize()
        const aoU = THREE.MathUtils.lerp(outerAO[edge.u], innerAO[edge.u], frac)

        const posV = centerV
          .clone()
          .addScaledVector(nOutV, cosP * halfTV)
          .addScaledVector(eOutV, sinP * halfTV * 0.9)
        const normV = nOutV
          .clone()
          .multiplyScalar(cosP)
          .addScaledVector(eOutV, sinP)
          .normalize()
        const aoV = THREE.MathUtils.lerp(outerAO[edge.v], innerAO[edge.v], frac)

        positions.push(posU.x, posU.y, posU.z, posV.x, posV.y, posV.z)
        normals.push(normU.x, normU.y, normU.z, normV.x, normV.y, normV.z)
        uvs.push(uvU0, uvU1 + frac * 0.01, uvV0, uvV1 + frac * 0.01)
        colors.push(aoU, aoU, aoU, aoV, aoV, aoV)
      }

      for (let k = 0; k < rimSteps; k += 1) {
        const u0 = baseIdx + k * 2
        const v0 = u0 + 1
        const u1 = u0 + 2
        const v1 = u0 + 3
        // Verified CCW outward winding: (u1 - u0) x (v0 - u0) = E_dir x T = +N_out
        indices.push(u0, u1, v1)
        indices.push(u0, v1, v0)
      }
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.setIndex(indices)
    return geo
  }

  // Torso interior + folded bottom hem rim (no flat bottom disc!)
  const innerLining = buildSolidRegion(['torso'], hemEdges)
  // Both hollow sleeve interiors + folded cuff rims (no flat cap discs, no overlapping layers!)
  const sleeveCaps = buildSolidRegion(
    ['left_sleeve', 'right_sleeve'],
    [...leftCuffEdges, ...rightCuffEdges],
  )

  // Flush twin double-needle coverstitch lines at hem, sleeve cuffs, and single neckline topstitch!
  const hemRings = buildExactLoopCoverstitchGeometry(
    mesh,
    outerNormals,
    hemEdges,
    leftCuffEdges,
    rightCuffEdges,
    neckEdges,
  )

  // Single continuous ribbed crew-neck collar welded seamlessly onto the EXACT subdivided
  // exterior + interior neckline boundary loops (eliminating overlapping bands, strips, or gaps!)
  const { collar, neckTape } = buildWeldedCollarAndNeckTape(
    mesh,
    outerNormals,
    innerVerts,
    innerNormals,
    outerAO,
    innerAO,
    neckEdges,
  )

  return { innerLining, sleeveCaps, hemRings, collar, neckTape }
}

/**
 * Build flush double-needle tonal coverstitch bands inset from the exact draped bottom hem,
 * both sleeve cuffs, and subtle single-needle neckline seam stitching (zero clipping).
 */
function buildExactLoopCoverstitchGeometry(
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  hemEdges: readonly DirectedBoundaryEdge[],
  leftCuffEdges: readonly DirectedBoundaryEdge[],
  rightCuffEdges: readonly DirectedBoundaryEdge[],
  neckEdges: readonly DirectedBoundaryEdge[],
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const indices: number[] = []

  // Build vertex -> inward neighbor map along the exterior cloth surface so each boundary edge
  // shifts cleanly along the exact draped garment geometry (~1.6–1.9cm inward from hem/cuff rim).
  const appendStitchAlongEdges = (
    edges: readonly DirectedBoundaryEdge[],
    insetDistances: readonly number[],
  ) => {
    const vertInwardDir = new Map<number, THREE.Vector3>()
    for (const edge of edges) {
      const tVec = mesh.vertices[edge.v].clone().sub(mesh.vertices[edge.u])
      if (tVec.lengthSq() < 1e-12) {
        continue
      }
      tVec.normalize()
      // Opposite of outward rim direction points straight back up the cloth surface!
      const inU = new THREE.Vector3().crossVectors(outerNormals[edge.u], tVec).normalize()
      const inV = new THREE.Vector3().crossVectors(outerNormals[edge.v], tVec).normalize()

      const accU = vertInwardDir.get(edge.u) ?? new THREE.Vector3()
      accU.add(inU)
      vertInwardDir.set(edge.u, accU)

      const accV = vertInwardDir.get(edge.v) ?? new THREE.Vector3()
      accV.add(inV)
      vertInwardDir.set(edge.v, accV)
    }
    for (const vec of vertInwardDir.values()) {
      if (vec.lengthSq() > 1e-12) {
        vec.normalize()
      }
    }

    const halfWidth = 0.00055
    const lift = 0.0005

    for (const inset of insetDistances) {
      for (const edge of edges) {
        const dirU = vertInwardDir.get(edge.u)
        const dirV = vertInwardDir.get(edge.v)
        if (!dirU || !dirV) {
          continue
        }
        const nU = outerNormals[edge.u]
        const nV = outerNormals[edge.v]

        const cU = mesh.vertices[edge.u]
          .clone()
          .addScaledVector(dirU, inset)
          .addScaledVector(nU, lift)
        const cV = mesh.vertices[edge.v]
          .clone()
          .addScaledVector(dirV, inset)
          .addScaledVector(nV, lift)

        const uA = cU.clone().addScaledVector(dirU, -halfWidth)
        const uB = cU.clone().addScaledVector(dirU, halfWidth)
        const vA = cV.clone().addScaledVector(dirV, -halfWidth)
        const vB = cV.clone().addScaledVector(dirV, halfWidth)

        const base = positions.length / 3
        positions.push(
          uA.x, uA.y, uA.z,
          vA.x, vA.y, vA.z,
          vB.x, vB.y, vB.z,
          uB.x, uB.y, uB.z,
        )
        normals.push(
          nU.x, nU.y, nU.z,
          nV.x, nV.y, nV.z,
          nV.x, nV.y, nV.z,
          nU.x, nU.y, nU.z,
        )
        indices.push(base, base + 1, base + 2)
        indices.push(base, base + 2, base + 3)
      }
    }
  }

  // Twin coverstitch lines ~1.6cm and ~1.95cm above bottom hem and sleeve cuffs + neckline topstitch
  appendStitchAlongEdges(hemEdges, [0.016, 0.0195])
  appendStitchAlongEdges(leftCuffEdges, [0.014, 0.0175])
  appendStitchAlongEdges(rightCuffEdges, [0.014, 0.0175])
  appendStitchAlongEdges(neckEdges, [0.0028])

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setIndex(indices)
  return geo
}

/**
 * Walk a closed chain of directed boundary half-edges into an exact ordered vertex loop.
 */
function extractOrderedBoundaryLoop(edges: readonly DirectedBoundaryEdge[]): number[] {
  if (edges.length === 0) {
    return []
  }
  const nextByVert = new Map<number, number>()
  for (const edge of edges) {
    nextByVert.set(edge.u, edge.v)
  }
  const loop: number[] = []
  const visited = new Set<number>()
  let curr: number | undefined = edges[0].u
  while (curr !== undefined && !visited.has(curr)) {
    visited.add(curr)
    loop.push(curr)
    curr = nextByVert.get(curr)
  }
  return loop
}

/**
 * Build a SINGLE continuous 1x1 ribbed crew-neck collar band welded directly onto the EXACT
 * subdivided exterior torso neckline (`mesh.vertices`) and solidified interior neckline
 * (`innerVerts`), plus a flush woven cotton back-neck twill tape seated cleanly on the interior
 * rear wall below the collar seam.
 *
 * Eliminates every source of multiple overlapping bands, floating rims, or interior gaps because
 * the collar's start and end loops coincide mathematically with the exterior and interior shell edges.
 */
function buildWeldedCollarAndNeckTape(
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  innerVerts: THREE.Vector3[],
  innerNormals: THREE.Vector3[],
  outerAO: Float32Array,
  innerAO: Float32Array,
  neckEdges: readonly DirectedBoundaryEdge[],
): { collar: THREE.BufferGeometry; neckTape: THREE.BufferGeometry } {
  const loop = extractOrderedBoundaryLoop(neckEdges)
  const nLoop = loop.length
  if (nLoop < 4) {
    return { collar: new THREE.BufferGeometry(), neckTape: new THREE.BufferGeometry() }
  }

  // Compute smoothed tangent, natural collar upward-inward rise direction, and perpendicular
  // outward direction at every vertex of the exact subdivided neckline loop.
  const tangents: THREE.Vector3[] = new Array(nLoop)
  const collarUpDirs: THREE.Vector3[] = new Array(nLoop)
  const collarOutDirs: THREE.Vector3[] = new Array(nLoop)
  const loopArcU: number[] = new Array(nLoop + 1)
  loopArcU[0] = 0

  for (let i = 0; i < nLoop; i += 1) {
    const pPrev = mesh.vertices[loop[(i - 1 + nLoop) % nLoop]]
    const pCurr = mesh.vertices[loop[i]]
    const pNext = mesh.vertices[loop[(i + 1) % nLoop]]

    const tan = pNext.clone().sub(pPrev)
    if (tan.lengthSq() < 1e-12) {
      tan.set(1, 0, 0)
    } else {
      tan.normalize()
    }
    tangents[i] = tan

    const nOut = outerNormals[loop[i]]
    // For CCW torso quads, T x N_out points cleanly upward-inward out of the neckline opening!
    const rawUp = new THREE.Vector3().crossVectors(tan, nOut)
    if (rawUp.y < 0) {
      rawUp.negate()
    }
    // Gently blend slightly toward vertical (+Y) and slightly inward toward neck center so the
    // ribbed crew-neck band hugs the natural neck silhouette cleanly from front scoop to back nape
    const radialIn = new THREE.Vector3(-pCurr.x, 0, -pCurr.z)
    if (radialIn.lengthSq() > 1e-10) {
      radialIn.normalize()
    }
    const bandUp = rawUp
      .normalize()
      .multiplyScalar(0.68)
      .addScaledVector(new THREE.Vector3(0, 1, 0), 0.24)
      .addScaledVector(radialIn, 0.14)
      .normalize()
    collarUpDirs[i] = bandUp

    // Orthogonal outward axis perpendicular to both tangent and bandUp
    const outAxis = new THREE.Vector3().crossVectors(bandUp, tan).normalize()
    if (outAxis.dot(nOut) < 0) {
      outAxis.negate()
    }
    collarOutDirs[i] = outAxis

    loopArcU[i + 1] = loopArcU[i] + pCurr.distanceTo(pNext)
  }

  const totalArc = Math.max(1e-5, loopArcU[nLoop])

  // Single continuous folded 1x1 ribbed crew-neck cross-section:
  // Station 0 is welded EXACTLY at pOut (exterior seam); Station 9 is welded EXACTLY at pIn (interior seam).
  // Natural ~18.5mm rib band height and ~3.4mm folded double-layer thickness (no chunky rubber ring!).
  const profileSpec: ReadonlyArray<{
    kind: 'pOut' | 'pIn' | 'offset'
    outExtra: number
    upM: number
    aoFactor: number
  }> = [
    { kind: 'pOut', outExtra: 0, upM: 0, aoFactor: 0.86 },
    { kind: 'offset', outExtra: 0.0011, upM: 0.0022, aoFactor: 0.95 },
    { kind: 'offset', outExtra: 0.0014, upM: 0.0080, aoFactor: 1.00 },
    { kind: 'offset', outExtra: 0.0011, upM: 0.0142, aoFactor: 1.00 },
    { kind: 'offset', outExtra: 0.0003, upM: 0.0176, aoFactor: 0.99 },
    { kind: 'offset', outExtra: -0.0009, upM: 0.0185, aoFactor: 0.96 },
    { kind: 'offset', outExtra: -0.0021, upM: 0.0172, aoFactor: 0.90 },
    { kind: 'offset', outExtra: -0.0028, upM: 0.0125, aoFactor: 0.84 },
    { kind: 'offset', outExtra: -0.0027, upM: 0.0055, aoFactor: 0.78 },
    { kind: 'pIn', outExtra: 0, upM: 0, aoFactor: 0.75 },
  ]

  const numProf = profileSpec.length
  const positions: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  for (let ir = 0; ir <= nLoop; ir += 1) {
    const idx = ir % nLoop
    const vi = loop[idx]
    const pOut = mesh.vertices[vi]
    const pIn = innerVerts[vi]
    const seamMid = pOut.clone().add(pIn).multiplyScalar(0.5)
    const halfT = pOut.distanceTo(pIn) * 0.5
    const bandUp = collarUpDirs[idx]
    const outAxis = collarOutDirs[idx]
    const u = loopArcU[ir] / totalArc

    for (let ip = 0; ip < numProf; ip += 1) {
      const spec = profileSpec[ip]
      const v = ip / (numProf - 1)
      let pt: THREE.Vector3
      if (spec.kind === 'pOut') {
        pt = pOut
      } else if (spec.kind === 'pIn') {
        pt = pIn
      } else {
        const outCoord = spec.outExtra >= 0 ? halfT + spec.outExtra : spec.outExtra
        pt = seamMid
          .clone()
          .addScaledVector(outAxis, outCoord)
          .addScaledVector(bandUp, spec.upM)
      }
      const baseAo = THREE.MathUtils.lerp(outerAO[vi], innerAO[vi], v)
      const ao = THREE.MathUtils.clamp(baseAo * spec.aoFactor, 0.35, 1.0)
      positions.push(pt.x, pt.y, pt.z)
      uvs.push(u, v)
      colors.push(ao, ao, ao)
    }
  }

  for (let ir = 0; ir < nLoop; ir += 1) {
    for (let ip = 0; ip < numProf - 1; ip += 1) {
      const a = ir * numProf + ip
      const b = a + 1
      const c = (ir + 1) * numProf + ip
      const d = c + 1
      // Verified outward FrontSide winding: (b - a) x (c - a) = (+bandUp) x (+T) = +outAxis on exterior,
      // +bandUp on top lip, and -outAxis (+inward) on interior face!
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  const collar = new THREE.BufferGeometry()
  collar.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  collar.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  collar.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  collar.setIndex(indices)
  collar.computeVertexNormals()

  // Subtle woven cotton back-neck seam tape seated cleanly flush (+0.45mm) on the rear interior wall
  // strictly below the welded collar seam (never clipping exterior cloth or floating as an extra ring).
  const tapePositions: number[] = []
  const tapeNormals: number[] = []
  const tapeUvs: number[] = []
  const tapeIndices: number[] = []

  // Collect contiguous rear arc indices where z < -0.008 (shoulder-to-shoulder back nape)
  const rearIdxOrder: number[] = []
  // Rotate loop start so rear arc is contiguous without wraparound
  let frontStart = 0
  let maxZ = -Infinity
  for (let i = 0; i < nLoop; i += 1) {
    if (mesh.vertices[loop[i]].z > maxZ) {
      maxZ = mesh.vertices[loop[i]].z
      frontStart = i
    }
  }
  for (let step = 0; step < nLoop; step += 1) {
    const idx = (frontStart + step) % nLoop
    if (mesh.vertices[loop[idx]].z < -0.008) {
      rearIdxOrder.push(idx)
    }
  }

  const nTape = rearIdxOrder.length
  if (nTape >= 2) {
    for (let k = 0; k < nTape; k += 1) {
      const idx = rearIdxOrder[k]
      const vi = loop[idx]
      const pIn = innerVerts[vi]
      const nIn = innerNormals[vi]
      const downDir = collarUpDirs[idx].clone().negate()
      const u = k / (nTape - 1)

      const topP = pIn
        .clone()
        .addScaledVector(downDir, 0.0018)
        .addScaledVector(nIn, 0.00055)
      const botP = pIn
        .clone()
        .addScaledVector(downDir, 0.0102)
        .addScaledVector(nIn, 0.00055)

      tapePositions.push(topP.x, topP.y, topP.z, botP.x, botP.y, botP.z)
      tapeNormals.push(nIn.x, nIn.y, nIn.z, nIn.x, nIn.y, nIn.z)
      tapeUvs.push(u, 0, u, 1)
    }
    for (let k = 0; k < nTape - 1; k += 1) {
      const a = k * 2
      const b = a + 1
      const c = (k + 1) * 2
      const d = c + 1
      // Verified FrontSide winding: (b - a) x (c - a) = downDir x (+T) = +nIn (pointing into neck cavity)
      tapeIndices.push(a, b, c)
      tapeIndices.push(b, d, c)
    }
  }

  const neckTape = new THREE.BufferGeometry()
  neckTape.setAttribute('position', new THREE.Float32BufferAttribute(tapePositions, 3))
  neckTape.setAttribute('normal', new THREE.Float32BufferAttribute(tapeNormals, 3))
  neckTape.setAttribute('uv', new THREE.Float32BufferAttribute(tapeUvs, 2))
  neckTape.setIndex(tapeIndices)

  return { collar, neckTape }
}

/**
 * Build a full-surface, garment-shaped cloth-conforming print overlay directly from the actual
 * subdivided exterior Front or Back torso mesh.
 *
 * - Extends artwork freely beyond the recommended rectangular manufacturing print box across
 *   the entire selected torso panel (collar, shoulders, chest/back, side seams, bottom hem).
 * - Clips seamlessly along exact manifold garment seams (never wraps onto back, inside fabric,
 *   ribbed collar, or unrelated sleeve surfaces).
 * - Maps UVs in exact physical centimetres matching the 2D Precision Editor and `GarmentViewer`
 *   extended CanvasTexture frame (with 2cm transparent safety border to prevent edge clamping).
 */
function buildExtendedTorsoPrintMesh(
  face: 'front' | 'back',
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  outerAO: Float32Array,
  params: Garment3DSizeParams,
  f: DerivedScaleFactors,
): THREE.BufferGeometry {
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const halfCanvasW = params.chestWidthCm * 0.56 + 2.0
  const canvasMinX = -halfCanvasW
  const canvasW = halfCanvasW * 2
  const canvasMinY = -2.0
  const canvasH = params.bodyLengthCm + 4.0

  const collarDipCm =
    face === 'front'
      ? (params.frontCollarDipCm ?? 8.0 * f.lenScale)
      : (params.backCollarDipCm ?? 2.2 * f.lenScale)
  const collarRefY = face === 'front' ? f.frontCollarDipY : f.backCollarTopY
  const ySpanM = Math.max(0.1, collarRefY - f.hemY)
  const ySpanCm = Math.max(10, params.bodyLengthCm - collarDipCm)
  const halfChestCm = params.chestWidthCm * 0.5
  const surfaceOffset = 0.00085

  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    if (mesh.surfaces[fi] !== face) {
      continue
    }
    const quad = mesh.faces[fi]
    const baseIdx = positions.length / 3

    for (let k = 0; k < 4; k += 1) {
      const vi = quad[k]
      const v = mesh.vertices[vi]
      const nm = outerNormals[vi]
      const ao = outerAO[vi]

      const pt = v.clone().addScaledVector(nm, surfaceOffset)
      // Viewer-left -> viewer-right physical cm: Front looks from +Z (+X right), Back looks from -Z (-X right)
      const xCm = (face === 'front' ? 1 : -1) * (v.x / f.chestRx) * halfChestCm
      const yCm = collarDipCm + ((collarRefY - v.y) / ySpanM) * ySpanCm

      const u = THREE.MathUtils.clamp((xCm - canvasMinX) / canvasW, 0.002, 0.998)
      const uvV = THREE.MathUtils.clamp(1 - (yCm - canvasMinY) / canvasH, 0.002, 0.998)

      positions.push(pt.x, pt.y, pt.z)
      normals.push(nm.x, nm.y, nm.z)
      uvs.push(u, uvV)
      colors.push(ao, ao, ao)
    }

    indices.push(baseIdx, baseIdx + 1, baseIdx + 2)
    indices.push(baseIdx, baseIdx + 2, baseIdx + 3)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

/**
 * Build a continuous 360-degree seam-aware geodesic sleeve print overlay covering EVERY
 * exterior quad of the sleeve (outer crest, front face, rear face, and full underside)
 * from the exact armhole/shoulder seam down to the folded sleeve cuff.
 *
 * Unwrapping method (Tailor's Flat-Sleeve Geodesic Parameterization):
 * - Control-cage sleeve quads are split cleanly along the real sewn underarm seam (k = 4)
 *   and subdivided twice into a manifold 16x32 exterior quad grid (512 quads, zero skipped
 *   faces, zero quads straddling u = 0 <-> 1).
 * - Vertical coordinate `yCm` is integrated by actual 3D geodesic arc-length UPWARD from the
 *   horizontal sleeve cuff (`yCm = sleeveLengthCm`), anchored so the outer shoulder cap crest
 *   reaches `yCm = 0` while the shorter armpit seam stops naturally at its true physical height
 *   (~10cm) — eliminating texture compression/stretching near the shoulder and armpit!
 * - Circumferential coordinate `u` is integrated by actual 3D geodesic arc-length outward from
 *   the outer sleeve centerline (`u = 0.5`) to the left (`u = 0.0`) and right (`u = 1.0`)
 *   underarm seam edges, pairing with `THREE.RepeatWrapping` on S for seamless 360° wrapping.
 */
function buildExtendedSleevePrintMesh(
  side: 1 | -1,
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  outerAO: Float32Array,
  params: Garment3DSizeParams,
): THREE.BufferGeometry {
  const targetSurface: SurfaceName = side === 1 ? 'left_sleeve' : 'right_sleeve'
  const surfaceOffset = 0.00088
  const NU = 32
  const NV = 16
  const HALF_U = NU / 2

  // 1. Reconstruct the exact 17 x 33 subdivided exterior sleeve vertex grid (seam split at iu=0 & iu=32)
  const gridPos: Array<Array<THREE.Vector3 | null>> = Array.from({ length: NV + 1 }, () =>
    new Array<THREE.Vector3 | null>(NU + 1).fill(null),
  )

  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    if (mesh.surfaces[fi] !== targetSurface) {
      continue
    }
    const uvP = mesh.sleeveUVParams[fi]
    if (!uvP) {
      continue
    }
    const quad = mesh.faces[fi]
    for (let k = 0; k < 4; k += 1) {
      const iu = Math.max(0, Math.min(NU, Math.round(uvP[k * 2] * NU)))
      const iv = Math.max(0, Math.min(NV, Math.round(uvP[k * 2 + 1] * NV)))
      gridPos[iv][iu] = mesh.vertices[quad[k]]
    }
  }

  // Measure outer sleeve crest (iu = 16) geodesic arc length from shoulder cap (iv = 0) to cuff (iv = 16)
  let outerCrestLenM = 0
  for (let iv = 0; iv < NV; iv += 1) {
    const p0 = gridPos[iv][HALF_U]
    const p1 = gridPos[iv + 1][HALF_U]
    if (p0 && p1) {
      outerCrestLenM += p0.distanceTo(p1)
    }
  }
  const cmPerMetreY = params.sleeveLengthCm / Math.max(0.05, outerCrestLenM)

  // 2. Integrate physical longitudinal yCm upward from horizontal cuff (iv = NV -> yCm = sleeveLengthCm)
  const yCmGrid: number[][] = Array.from({ length: NV + 1 }, () =>
    new Array<number>(NU + 1).fill(params.sleeveLengthCm),
  )
  for (let iu = 0; iu <= NU; iu += 1) {
    yCmGrid[NV][iu] = params.sleeveLengthCm
    for (let iv = NV - 1; iv >= 0; iv -= 1) {
      const pTop = gridPos[iv][iu]
      const pBot = gridPos[iv + 1][iu]
      const segM = pTop && pBot ? pTop.distanceTo(pBot) : 0
      yCmGrid[iv][iu] = yCmGrid[iv + 1][iu] - segM * cmPerMetreY
    }
  }

  // 3. Integrate physical circumferential u in [0, 1] by exact 3D geodesic arc-length along every row
  //    (iu = 0 -> u = 0.0 underarm seam, iu = 16 -> u = 0.5 outer crest, iu = 32 -> u = 1.0 underarm seam)
  const uGrid: number[][] = Array.from({ length: NV + 1 }, () =>
    new Array<number>(NU + 1).fill(0.5),
  )
  for (let iv = 0; iv <= NV; iv += 1) {
    const leftCum = new Array<number>(HALF_U + 1).fill(0)
    for (let step = 1; step <= HALF_U; step += 1) {
      const a = gridPos[iv][HALF_U - step + 1]
      const b = gridPos[iv][HALF_U - step]
      leftCum[step] = leftCum[step - 1] + (a && b ? a.distanceTo(b) : 0)
    }
    const leftTotal = Math.max(1e-5, leftCum[HALF_U])
    for (let step = 0; step <= HALF_U; step += 1) {
      uGrid[iv][HALF_U - step] = 0.5 - (leftCum[step] / leftTotal) * 0.5
    }

    const rightCum = new Array<number>(HALF_U + 1).fill(0)
    for (let step = 1; step <= HALF_U; step += 1) {
      const a = gridPos[iv][HALF_U + step - 1]
      const b = gridPos[iv][HALF_U + step]
      rightCum[step] = rightCum[step - 1] + (a && b ? a.distanceTo(b) : 0)
    }
    const rightTotal = Math.max(1e-5, rightCum[HALF_U])
    for (let step = 0; step <= HALF_U; step += 1) {
      uGrid[iv][HALF_U + step] = 0.5 + (rightCum[step] / rightTotal) * 0.5
    }
  }

  // 4. Emit EVERY exterior sleeve quad (512 quads -> 100% 360-degree coverage, zero missing faces!)
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const canvasMinY = -2.0
  const canvasH = params.sleeveLengthCm + 4.0

  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    if (mesh.surfaces[fi] !== targetSurface) {
      continue
    }
    const uvP = mesh.sleeveUVParams[fi]
    if (!uvP) {
      continue
    }
    const quad = mesh.faces[fi]
    const baseIdx = positions.length / 3

    for (let k = 0; k < 4; k += 1) {
      const vi = quad[k]
      const v = mesh.vertices[vi]
      const nm = outerNormals[vi]
      const ao = outerAO[vi]

      const iu = Math.max(0, Math.min(NU, Math.round(uvP[k * 2] * NU)))
      const iv = Math.max(0, Math.min(NV, Math.round(uvP[k * 2 + 1] * NV)))
      const u = uGrid[iv][iu]
      const uvV = THREE.MathUtils.clamp(1 - (yCmGrid[iv][iu] - canvasMinY) / canvasH, 0.002, 0.998)

      const pt = v.clone().addScaledVector(nm, surfaceOffset)
      positions.push(pt.x, pt.y, pt.z)
      normals.push(nm.x, nm.y, nm.z)
      uvs.push(u, uvV)
      colors.push(ao, ao, ao)
    }

    indices.push(baseIdx, baseIdx + 1, baseIdx + 2)
    indices.push(baseIdx, baseIdx + 2, baseIdx + 3)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

/**
 * Construct all thin-shell solidified procedural T-shirt geometries and four full-surface
 * garment-shaped UV print meshes for the requested size parameters (defaults to Size M).
 */
export function createProceduralTShirtGeometries(
  sizeParams: Garment3DSizeParams = DEFAULT_SIZE_M_3D_PARAMS,
): ProceduralTShirtGeometries {
  const f = computeDerivedFactors(sizeParams)
  const { cage, sleeveAxisRef } = buildTShirtControlCage(f)

  // Two exact Catmull-Clark passes produce a smooth C2 exterior shell (~2,944 quads)
  const level1 = subdivideCatmullClark(cage)
  const subdivided = subdivideCatmullClark(level1)

  // Sculpt organic cotton draping, subtle asymmetric folds, underarm creases, and exterior AO
  const outerAO = applyOrganicFabricDrapeAndAO(subdivided, f)
  const outerNormals = computeQuadMeshVertexNormals(subdivided)

  // Exterior regions with shared smooth boundary normals
  const torso = extractRegionBufferGeometry(subdivided, outerNormals, outerAO, 'torso')
  const leftSleeve = extractRegionBufferGeometry(subdivided, outerNormals, outerAO, 'left_sleeve')
  const rightSleeve = extractRegionBufferGeometry(subdivided, outerNormals, outerAO, 'right_sleeve')

  // True thin-shell solidified hollow interiors, rounded folded rims, single welded collar, and flush neck tape
  const { innerLining, sleeveCaps, hemRings, collar, neckTape } = buildSolidifiedInteriorsAndRims(
    subdivided,
    outerNormals,
    outerAO,
    f,
    sleeveAxisRef,
  )

  // Full-surface garment-shaped cloth-conforming print overlays clipped strictly to each surface
  const printMeshes: Record<SurfaceName, THREE.BufferGeometry> = {
    front: buildExtendedTorsoPrintMesh('front', subdivided, outerNormals, outerAO, sizeParams, f),
    back: buildExtendedTorsoPrintMesh('back', subdivided, outerNormals, outerAO, sizeParams, f),
    left_sleeve: buildExtendedSleevePrintMesh(1, subdivided, outerNormals, outerAO, sizeParams),
    right_sleeve: buildExtendedSleevePrintMesh(-1, subdivided, outerNormals, outerAO, sizeParams),
  }

  return {
    torso,
    collar,
    innerLining,
    neckTape,
    leftSleeve,
    rightSleeve,
    sleeveCaps,
    hemRings,
    printMeshes,
    dispose: () => {
      torso.dispose()
      collar.dispose()
      innerLining.dispose()
      neckTape.dispose()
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
