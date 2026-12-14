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
  const neckSideY = 0.321 * lenScale
  const frontCollarDipY = neckSideY - 0.060 * (0.65 + 0.35 * lenScale)
  const backCollarTopY = neckSideY + 0.020 * (0.65 + 0.35 * lenScale)
  const shoulderTopY = 0.256 * lenScale
  const armpitY = 0.098 * lenScale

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
  const { vertices, faces, regions } = mesh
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

  for (let fi = 0; fi < numFaces; fi += 1) {
    const [v0, v1, v2, v3] = faces[fi]
    const fp = facePointOffset + fi
    const e01 = edgeMap.get(edgeKey(v0, v1))!.edgePointIndex
    const e12 = edgeMap.get(edgeKey(v1, v2))!.edgePointIndex
    const e23 = edgeMap.get(edgeKey(v2, v3))!.edgePointIndex
    const e30 = edgeMap.get(edgeKey(v3, v0))!.edgePointIndex
    const reg = regions[fi]

    nextFaces.push([v0, e01, fp, e30])
    nextFaces.push([e01, v1, e12, fp])
    nextFaces.push([fp, e12, v2, e23])
    nextFaces.push([e30, fp, e23, v3])
    nextRegions.push(reg, reg, reg, reg)
  }

  return { vertices: nextVerts, faces: nextFaces, regions: nextRegions }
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

  // Row 0: Open bottom hem edge (natural relaxed hang)
  pushRing((_ic, a) =>
    evaluateTorsoRingPoint(a, f.hemY, 0.247 * wScale, 0.104 * dScale, 0.099 * dScale, 0.002, 0.84),
  )

  // Row 1: Lower hip
  pushRing((_ic, a) =>
    evaluateTorsoRingPoint(
      a,
      -0.252 * lScale,
      0.243 * wScale,
      0.105 * dScale,
      0.096 * dScale,
      0.003,
      0.85,
    ),
  )

  // Row 2: Mid-waist (subtle tailored ease + lumbar contour)
  pushRing((_ic, a) => {
    const sinA = Math.sin(a)
    const lumbar = sinA < 0 ? 0.007 * dScale * Math.pow(-sinA, 1.8) : 0
    const p = evaluateTorsoRingPoint(
      a,
      -0.128 * lScale,
      0.238 * wScale,
      0.107 * dScale,
      0.095 * dScale,
      0.004,
      0.85,
    )
    p.z += lumbar
    return p
  })

  // Row 3: Lower chest / ribcage
  pushRing((_ic, a) =>
    evaluateTorsoRingPoint(
      a,
      -0.004 * lScale,
      0.246 * wScale,
      0.116 * dScale,
      0.103 * dScale,
      0.004,
      0.84,
    ),
  )

  // Row 4: Armpit / Underarm line
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const isSideCenter = ic === 0 || ic === 8
    const y = (isSideCenter ? 0.098 : 0.108) * lScale
    const p = evaluateTorsoRingPoint(
      a,
      y,
      f.chestRx,
      0.123 * dScale,
      0.112 * dScale,
      0.003,
      0.82,
    )
    if (sinA > 0.35) {
      p.z += 0.004 * dScale * Math.pow(sinA, 1.6)
    }
    return p
  })

  // Row 5: Mid-armhole / Upper chest & scapula
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const isSide = ic === 0 || ic === 1 || ic === 15 || ic === 7 || ic === 8 || ic === 9
    const y = (isSide ? 0.184 : sinA > 0 ? 0.184 : 0.194) * lScale
    const p = evaluateTorsoRingPoint(
      a,
      y,
      0.245 * wScale,
      0.112 * dScale,
      0.110 * dScale,
      0.001,
      0.82,
    )
    if (ic === 1 || ic === 7) {
      p.x *= 0.96
      p.z = 0.074 * f.sleeveRadScale
    } else if (ic === 15 || ic === 9) {
      p.x *= 0.96
      p.z = -0.072 * f.sleeveRadScale
    }
    return p
  })

  // Row 6: Top of armhole / Acromion shoulder ridge -> upper collarbone / trapezius
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const cosA = Math.cos(a)
    const absCos = Math.abs(cosA)
    const sideY = f.shoulderTopY
    const frontY = 0.234 * lScale
    const backY = 0.274 * lScale
    let y =
      sinA >= 0
        ? THREE.MathUtils.lerp(sideY, frontY, Math.pow(sinA, 1.3))
        : THREE.MathUtils.lerp(sideY, backY, Math.pow(-sinA, 1.25))
    if (ic === 1 || ic === 7 || ic === 15 || ic === 9) {
      y = 0.246 * lScale
    }
    const p = evaluateTorsoRingPoint(
      a,
      y,
      f.shoulderX,
      0.095 * dScale,
      0.092 * dScale,
      0.001,
      0.86,
    )
    if (ic === 1 || ic === 7) {
      p.x = Math.sign(cosA) * (f.shoulderX * 0.93)
      p.z = 0.056 * f.sleeveRadScale
    } else if (ic === 15 || ic === 9) {
      p.x = Math.sign(cosA) * (f.shoulderX * 0.922)
      p.z = -0.056 * f.sleeveRadScale
    } else if (absCos > 0.95) {
      p.x = Math.sign(cosA) * (f.shoulderX * 1.008)
      p.z = -0.002
    }
    return p
  })

  // Row 7: Mid-shoulder slope
  pushRing((_ic, a) => {
    const neck = evaluateNecklineContour(a, f)
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    const outerX = signedPow(cosA, 0.88) * f.shoulderX
    const outerZ =
      sinA >= 0
        ? Math.pow(sinA, 0.88) * 0.094 * dScale
        : -Math.pow(-sinA, 0.88) * 0.090 * dScale
    const outerY =
      sinA >= 0
        ? THREE.MathUtils.lerp(f.shoulderTopY, 0.236 * lScale, Math.pow(sinA, 1.3))
        : THREE.MathUtils.lerp(f.shoulderTopY, 0.276 * lScale, Math.pow(-sinA, 1.25))

    const t = 0.52
    const x = THREE.MathUtils.lerp(outerX, neck.x, t)
    const z = THREE.MathUtils.lerp(outerZ, neck.z, t)
    const dome = 0.007 * lScale * Math.pow(Math.abs(cosA), 1.2)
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
    const armholeCenterX = f.shoulderX + 0.008 * wScale
    const armholeCenterY = 0.178 * lScale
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
    }

    // Smooth 4-ring sleeve extrusion ending strictly at the open cuff rim (no inward fold-back)
    const stations: SleeveStation[] = [
      {
        dx: 0.022 * sLen,
        dy: -0.018 * sLen,
        cz: 0.002,
        axisTiltRad: 0.72,
        radUp: 0.083 * sRad,
        radFront: 0.077 * sRad,
        dropUnderarm: 0.004,
      },
      {
        dx: 0.058 * sLen,
        dy: -0.064 * sLen,
        cz: 0.005,
        axisTiltRad: 0.94,
        radUp: 0.079 * sRad,
        radFront: 0.075 * sRad,
        dropUnderarm: 0.003,
      },
      {
        dx: 0.090 * sLen,
        dy: -0.114 * sLen,
        cz: 0.007,
        axisTiltRad: 1.02,
        radUp: 0.075 * sRad,
        radFront: 0.073 * sRad,
        dropUnderarm: 0.002,
      },
      {
        dx: 0.116 * sLen,
        dy: -0.158 * sLen,
        cz: 0.009,
        axisTiltRad: 1.04,
        radUp: 0.073 * sRad,
        radFront: 0.071 * sRad,
        dropUnderarm: 0.0,
      },
    ]

    const rings: number[][] = [armholeLoop]
    const stationCenters: THREE.Vector3[] = []
    let lastTangent = new THREE.Vector3(side * Math.cos(1.04), -Math.sin(1.04), 0.03).normalize()

    for (const st of stations) {
      const ring: number[] = []
      const tangent = new THREE.Vector3(
        side * Math.cos(st.axisTiltRad),
        -Math.sin(st.axisTiltRad),
        0.03,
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
        const sag = cosT < 0 ? st.dropUnderarm * Math.abs(cosT) : 0
        const p = center
          .clone()
          .addScaledVector(upVec, cosT * st.radUp)
          .addScaledVector(frontVec, sinT * st.radFront)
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

    for (let s = 0; s < rings.length - 1; s += 1) {
      const r0 = rings[s]
      const r1 = rings[s + 1]
      for (let k = 0; k < 8; k += 1) {
        const kn = (k + 1) % 8
        const a = r0[k]
        const b = r0[kn]
        const c = r1[kn]
        const d = r1[k]
        if (side === 1) {
          faces.push([a, b, c, d])
        } else {
          faces.push([a, d, c, b])
        }
        regions.push(region)
      }
    }
  }

  extrudeSleeve(1)
  extrudeSleeve(-1)

  return {
    cage: { vertices, faces, regions },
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

    // 1. Natural asymmetric lower-torso gravity drape columns (fading smoothly over chest print zone)
    const lowerWeight = 1 - smoothstep(-0.35, 0.10, normY)
    const printZoneAtten =
      1 - 0.62 * (1 - smoothstep(0.02, 0.17 * (f.chestRx / 0.254), absX)) * smoothstep(-0.20, 0.08, normY)
    const drapeWave =
      0.54 * Math.sin(angle * 3.0 + 0.55 + normY * 2.2) +
      0.34 * Math.sin(angle * 5.0 - 1.25 - normY * 3.6) +
      0.22 * Math.cos(angle * 7.0 + 2.15 + normY * 1.9)
    const torsoMask = 1 - smoothstep(f.chestRx * 0.92, f.chestRx * 1.18, absX)
    const lowerDrape = 0.0056 * lowerWeight * printZoneAtten * torsoMask * drapeWave
    disp += lowerDrape

    // Gentle asymmetric bottom hem drape wave (~2.2mm) so the open hem hangs organically
    const hemWaveWeight = 1 - smoothstep(-0.36, -0.26, normY)
    p.y +=
      0.0022 *
      hemWaveWeight *
      torsoMask *
      (0.6 * Math.sin(angle * 3.0 + 0.8) + 0.4 * Math.cos(angle * 5.0 - 0.7))

    if (lowerDrape < 0) {
      ao -= Math.min(0.09, Math.abs(lowerDrape) * 16)
    }

    // 2. Soft diagonal underarm drape folds radiating from armpits
    for (const side of [1, -1] as const) {
      const dx = p.x - side * armpitX
      const dy = p.y - f.armpitY
      const dz = p.z - 0.004
      const distArmpit = Math.hypot(dx, dy, dz)

      if (distArmpit < 0.21) {
        const falloff = Math.exp(-Math.pow(distArmpit / 0.115, 2))
        const diagCoord = dx * side * 0.72 + dy * 0.69
        const foldPhase = diagCoord * 46 + dz * side * 14 + (side === 1 ? 0.25 : -0.45)
        const foldWave = Math.sin(foldPhase) * Math.exp(-Math.pow((normY - 0.065) / 0.125, 2))
        const armpitFold = 0.0040 * falloff * foldWave
        disp += armpitFold

        const creviceAO =
          0.18 *
          Math.exp(-Math.pow(distArmpit / 0.065, 2)) *
          (1 - smoothstep(0.05, 0.13, Math.abs(p.z)))
        ao -= creviceAO
        if (armpitFold < 0) {
          ao -= Math.min(0.08, Math.abs(armpitFold) * 18)
        }
      }
    }

    // 3. Soft natural hanging creases along the inner underside of both sleeves
    if (absX > f.chestRx * 0.95) {
      const sleeveProgress = smoothstep(f.chestRx * 0.95, f.chestRx * 1.38, absX)
      const innerUnderside = smoothstep(0.15, 0.01, normY)
      const sideSign = Math.sign(p.x)
      const sleeveFold =
        0.0032 *
        sleeveProgress *
        innerUnderside *
        Math.sin((p.z * 36 + p.y * 28) * sideSign + (sideSign > 0 ? 0.6 : -0.3))
      disp += sleeveFold
      if (sleeveFold < 0) {
        ao -= Math.min(0.07, Math.abs(sleeveFold) * 19)
      }
    }

    // 4. Subtle set-in armscye seam indentation
    if (vertRegionMask[i] === 3) {
      disp -= 0.0008
      ao -= 0.042
    }

    // 5. Subtle double-needle coverstitch indentation ~1.9cm above bottom hem
    if (absX < f.chestRx * 1.05 && p.y > f.hemY + 0.013 && p.y < f.hemY + 0.025) {
      const stitchDist = Math.abs(p.y - (f.hemY + 0.019))
      const stitchGroove = Math.exp(-Math.pow(stitchDist / 0.0026, 2))
      disp -= 0.00055 * stitchGroove
      ao -= 0.028 * stitchGroove
    }

    // 6. Gentle collar seam shadow right beneath ribbed neckline band
    if (p.y > f.frontCollarDipY - 0.025 && absX < 0.12 * f.collarScale) {
      const neckPt = evaluateNecklineContour(angle, f)
      const distNeck = p.distanceTo(neckPt)
      if (distNeck < 0.024) {
        ao -= 0.085 * Math.exp(-Math.pow(distNeck / 0.011, 2))
      }
    }

    p.addScaledVector(n, disp)
    aoValues[i] = THREE.MathUtils.clamp(ao, 0.62, 1.0)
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
} {
  const numVerts = mesh.vertices.length
  const { hemEdges, leftCuffEdges, rightCuffEdges } = findBoundaryEdges(mesh)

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

  // Flush twin double-needle coverstitch lines generated directly from the exact draped boundary loops!
  const hemRings = buildExactLoopCoverstitchGeometry(
    mesh,
    outerNormals,
    hemEdges,
    leftCuffEdges,
    rightCuffEdges,
  )

  return { innerLining, sleeveCaps, hemRings }
}

/**
 * Build flush double-needle tonal coverstitch bands ~1.7cm inset from the exact draped
 * bottom hem and both sleeve cuff boundary loops (zero raycast drift, zero clipping).
 */
function buildExactLoopCoverstitchGeometry(
  mesh: QuadMesh,
  outerNormals: THREE.Vector3[],
  hemEdges: readonly DirectedBoundaryEdge[],
  leftCuffEdges: readonly DirectedBoundaryEdge[],
  rightCuffEdges: readonly DirectedBoundaryEdge[],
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

  // Twin coverstitch lines ~1.6cm and ~1.95cm above bottom hem and sleeve cuffs
  appendStitchAlongEdges(hemEdges, [0.016, 0.0195])
  appendStitchAlongEdges(leftCuffEdges, [0.014, 0.0175])
  appendStitchAlongEdges(rightCuffEdges, [0.014, 0.0175])

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setIndex(indices)
  return geo
}

/**
 * Preserved flat 1x1 ribbed crew-neck collar band wrapping seamlessly over both the
 * exterior and solidified interior neckline perimeter with zero gaps.
 */
function buildRibbedCollarGeometry(f: DerivedScaleFactors): THREE.BufferGeometry {
  const ringSegs = 80
  const profilePts: ReadonlyArray<readonly [number, number, number]> = [
    [0.0028, -0.0098, 0.88],
    [0.0034, -0.0040, 0.96],
    [0.0031, 0.0036, 1.00],
    [0.0019, 0.0098, 1.00],
    [0.0000, 0.0114, 0.99],
    [-0.0024, 0.0102, 0.92],
    [-0.0034, 0.0040, 0.84],
    [-0.0034, -0.0048, 0.78],
    [-0.0024, -0.0105, 0.74],
    [0.0004, -0.0108, 0.82],
  ]

  const numProf = profilePts.length
  const positions: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const eps = 0.01
  for (let ir = 0; ir <= ringSegs; ir += 1) {
    const u = ir / ringSegs
    const angle = u * Math.PI * 2
    const center = evaluateNecklineContour(angle, f)
    const pNext = evaluateNecklineContour(angle + eps, f)
    const pPrev = evaluateNecklineContour(angle - eps, f)
    const tangent = pNext.sub(pPrev).normalize()

    const radialOut = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize()
    const upAxis = new THREE.Vector3(0, 1, 0)
      .addScaledVector(radialOut, -0.34)
      .normalize()
    const outAxis = new THREE.Vector3().crossVectors(tangent, upAxis).normalize()
    if (outAxis.dot(radialOut) < 0) {
      outAxis.negate()
    }
    const bandUp = new THREE.Vector3().crossVectors(outAxis, tangent).normalize()
    if (bandUp.y < 0) {
      bandUp.negate()
    }

    for (let ip = 0; ip <= numProf; ip += 1) {
      const [outOff, upOff, ao] = profilePts[ip % numProf]
      const v = ip / numProf
      const vx = center.x + outAxis.x * outOff + bandUp.x * upOff
      const vy = center.y + outAxis.y * outOff + bandUp.y * upOff
      const vz = center.z + outAxis.z * outOff + bandUp.z * upOff
      positions.push(vx, vy, vz)
      uvs.push(u, v)
      colors.push(ao, ao, ao)
    }
  }

  const stride = numProf + 1
  for (let ir = 0; ir < ringSegs; ir += 1) {
    for (let ip = 0; ip < numProf; ip += 1) {
      const a = ir * stride + ip
      const b = a + 1
      const c = (ir + 1) * stride + ip
      const d = c + 1
      indices.push(a, c, b)
      indices.push(b, c, d)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Subtle woven cotton back-neck seam tape seated cleanly inside the solidified rear collar seam.
 */
function buildNeckTapeGeometry(f: DerivedScaleFactors): THREE.BufferGeometry {
  const segs = 32
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const aStart = Math.PI * 1.07
  const aEnd = Math.PI * 1.93
  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs
    const angle = THREE.MathUtils.lerp(aStart, aEnd, u)
    const pt = evaluateNecklineContour(angle, f)
    const radialIn = new THREE.Vector3(-Math.cos(angle), 0, -Math.sin(angle)).normalize()
    // Seated 3.2mm inside the neckline contour so it sits cleanly flush on the inner cotton wall
    const topP = pt.clone().addScaledVector(radialIn, 0.0034)
    topP.y -= 0.0092
    const botP = pt.clone().addScaledVector(radialIn, 0.0020)
    botP.y -= 0.0178
    positions.push(topP.x, topP.y, topP.z, botP.x, botP.y, botP.z)
    uvs.push(u, 0, u, 1)
  }
  for (let i = 0; i < segs; i += 1) {
    const a = i * 2
    const b = a + 1
    const c = (i + 1) * 2
    const d = c + 1
    indices.push(a, b, c)
    indices.push(b, d, c)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

interface TriRecord {
  a: THREE.Vector3
  b: THREE.Vector3
  c: THREE.Vector3
  na: THREE.Vector3
  nb: THREE.Vector3
  nc: THREE.Vector3
  aoA: number
  aoB: number
  aoC: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  region: FaceRegion
}

interface RayHit {
  point: THREE.Vector3
  normal: THREE.Vector3
  ao: number
}

function createSurfaceProjector(
  mesh: QuadMesh,
  normals: THREE.Vector3[],
  aoValues: Float32Array,
) {
  const byRegion: Record<FaceRegion, TriRecord[]> = {
    torso: [],
    left_sleeve: [],
    right_sleeve: [],
  }

  const pushTri = (i0: number, i1: number, i2: number, region: FaceRegion) => {
    const a = mesh.vertices[i0]
    const b = mesh.vertices[i1]
    const c = mesh.vertices[i2]
    byRegion[region].push({
      a,
      b,
      c,
      na: normals[i0],
      nb: normals[i1],
      nc: normals[i2],
      aoA: aoValues[i0],
      aoB: aoValues[i1],
      aoC: aoValues[i2],
      minY: Math.min(a.y, b.y, c.y),
      maxY: Math.max(a.y, b.y, c.y),
      minZ: Math.min(a.z, b.z, c.z),
      maxZ: Math.max(a.z, b.z, c.z),
      region,
    })
  }

  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    const [v0, v1, v2, v3] = mesh.faces[fi]
    const reg = mesh.regions[fi]
    pushTri(v0, v1, v2, reg)
    pushTri(v0, v2, v3, reg)
  }

  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const h = new THREE.Vector3()
  const s = new THREE.Vector3()
  const q = new THREE.Vector3()

  const raycast = (
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    region: FaceRegion,
    zSignFilter?: 1 | -1,
  ): RayHit | null => {
    const tris = byRegion[region]
    let bestT = Infinity
    let bestHit: RayHit | null = null

    for (let i = 0; i < tris.length; i += 1) {
      const tri = tris[i]
      if (zSignFilter === 1 && tri.maxZ < 0) {
        continue
      }
      if (zSignFilter === -1 && tri.minZ > 0) {
        continue
      }
      if (
        Math.abs(dir.y) < 0.05 &&
        (origin.y < tri.minY - 0.005 || origin.y > tri.maxY + 0.005)
      ) {
        continue
      }

      e1.subVectors(tri.b, tri.a)
      e2.subVectors(tri.c, tri.a)
      h.crossVectors(dir, e2)
      const det = e1.dot(h)
      if (Math.abs(det) < 1e-8) {
        continue
      }
      const invDet = 1 / det
      s.subVectors(origin, tri.a)
      const u = invDet * s.dot(h)
      if (u < -1e-4 || u > 1 + 1e-4) {
        continue
      }
      q.crossVectors(s, e1)
      const v = invDet * dir.dot(q)
      if (v < -1e-4 || u + v > 1 + 1e-4) {
        continue
      }
      const t = invDet * e2.dot(q)
      if (t > 1e-4 && t < bestT) {
        bestT = t
        const w = 1 - u - v
        const point = origin.clone().addScaledVector(dir, t)
        const normal = new THREE.Vector3()
          .addScaledVector(tri.na, w)
          .addScaledVector(tri.nb, u)
          .addScaledVector(tri.nc, v)
          .normalize()
        const ao = tri.aoA * w + tri.aoB * u + tri.aoC * v
        bestHit = { point, normal, ao }
      }
    }

    return bestHit
  }

  return { raycast }
}

function buildTorsoPrintMesh(
  face: 'front' | 'back',
  params: Garment3DSizeParams,
  f: DerivedScaleFactors,
  projector: ReturnType<typeof createSurfaceProjector>,
): THREE.BufferGeometry {
  const segU = 34
  const segV = 42
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const spec = face === 'front' ? params.frontPrint : params.backPrint
  // Convert physical cm printable rectangle directly to metres below the exact collar reference
  const halfWidthM = (spec.widthCm / 100) * 0.5
  const heightM = spec.heightCm / 100
  const collarRefY = face === 'front' ? f.frontCollarDipY : f.backCollarTopY
  const yMax = collarRefY - spec.offsetBelowCollarCm / 100
  const yMin = yMax - heightM

  const zSign: 1 | -1 = face === 'front' ? 1 : -1
  const surfaceOffset = 0.0010

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV
    const y = THREE.MathUtils.lerp(yMin, yMax, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      const xTarget =
        face === 'front'
          ? THREE.MathUtils.lerp(-halfWidthM, halfWidthM, u)
          : THREE.MathUtils.lerp(halfWidthM, -halfWidthM, u)

      const origin = new THREE.Vector3(xTarget * 1.15, y, zSign * 0.55)
      const target = new THREE.Vector3(xTarget * 0.82, y, 0)
      const dir = target.sub(origin).normalize()

      const hit = projector.raycast(origin, dir, 'torso', zSign)
      let pt: THREE.Vector3
      let nm: THREE.Vector3
      let ao: number
      if (hit) {
        pt = hit.point.addScaledVector(hit.normal, surfaceOffset)
        nm = hit.normal
        ao = hit.ao
      } else {
        pt = new THREE.Vector3(xTarget, y, zSign * 0.115 * f.depthScale)
        nm = new THREE.Vector3(0, 0, zSign)
        ao = 1.0
      }

      positions.push(pt.x, pt.y, pt.z)
      normals.push(nm.x, nm.y, nm.z)
      uvs.push(u, v)
      colors.push(ao, ao, ao)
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
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

function buildSleevePrintMesh(
  side: 1 | -1,
  params: Garment3DSizeParams,
  f: DerivedScaleFactors,
  sleeveAxisRef: { topCenter: THREE.Vector3; bottomCenter: THREE.Vector3 },
  projector: ReturnType<typeof createSurfaceProjector>,
): THREE.BufferGeometry {
  const segU = 22
  const segV = 22
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  const region: FaceRegion = side === 1 ? 'left_sleeve' : 'right_sleeve'
  const surfaceOffset = 0.0011

  const axisDir = sleeveAxisRef.bottomCenter
    .clone()
    .sub(sleeveAxisRef.topCenter)
    .normalize()
  const midCenter = sleeveAxisRef.topCenter
    .clone()
    .add(sleeveAxisRef.bottomCenter)
    .multiplyScalar(0.5)
  const printHeightM = params.sleevePrint.heightCm / 100
  const topCenter = midCenter.clone().addScaledVector(axisDir, -printHeightM * 0.5)
  const bottomCenter = midCenter.clone().addScaledVector(axisDir, printHeightM * 0.5)

  const worldFront = new THREE.Vector3(0, 0, 1)
  const outerUp = new THREE.Vector3().crossVectors(worldFront, axisDir).normalize()
  if (outerUp.y < 0) {
    outerUp.negate()
  }
  const frontVec = new THREE.Vector3().crossVectors(axisDir, outerUp).normalize()
  if (frontVec.z < 0) {
    frontVec.negate()
  }

  // Arc half-angle matching calibrated sleeve printable width (cm) across local sleeve radius
  const localRadius = 0.077 * f.sleeveRadScale
  const halfTheta = THREE.MathUtils.clamp((params.sleevePrint.widthCm / 100) / (2 * localRadius), 0.35, 0.85)

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV
    const axisPt = new THREE.Vector3().lerpVectors(bottomCenter, topCenter, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      const theta =
        side === 1
          ? THREE.MathUtils.lerp(halfTheta, -halfTheta, u)
          : THREE.MathUtils.lerp(-halfTheta, halfTheta, u)

      const radialDir = new THREE.Vector3()
        .addScaledVector(outerUp, Math.cos(theta))
        .addScaledVector(frontVec, Math.sin(theta))
        .normalize()

      const origin = axisPt.clone().addScaledVector(radialDir, 0.28)
      const dir = radialDir.clone().negate()

      const hit =
        projector.raycast(origin, dir, region) ?? projector.raycast(origin, dir, 'torso')
      let pt: THREE.Vector3
      let nm: THREE.Vector3
      let ao: number
      if (hit) {
        pt = hit.point.addScaledVector(hit.normal, surfaceOffset)
        nm = hit.normal
        ao = hit.ao
      } else {
        pt = axisPt.clone().addScaledVector(radialDir, localRadius)
        nm = radialDir
        ao = 1.0
      }

      positions.push(pt.x, pt.y, pt.z)
      normals.push(nm.x, nm.y, nm.z)
      uvs.push(u, v)
      colors.push(ao, ao, ao)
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
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  return geo
}

/**
 * Construct all thin-shell solidified procedural T-shirt geometries and four calibrated
 * surface-conforming UV print meshes for the requested size parameters (defaults to Size M).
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

  // True thin-shell solidified hollow interiors + rounded folded bottom hem & sleeve cuff rims
  const { innerLining, sleeveCaps, hemRings } = buildSolidifiedInteriorsAndRims(
    subdivided,
    outerNormals,
    outerAO,
    f,
    sleeveAxisRef,
  )

  const collar = buildRibbedCollarGeometry(f)
  const neckTape = buildNeckTapeGeometry(f)

  // Project all four calibrated print meshes directly onto the sculpted exterior surface
  const projector = createSurfaceProjector(subdivided, outerNormals, outerAO)
  const printMeshes: Record<SurfaceName, THREE.BufferGeometry> = {
    front: buildTorsoPrintMesh('front', sizeParams, f, projector),
    back: buildTorsoPrintMesh('back', sizeParams, f, projector),
    left_sleeve: buildSleevePrintMesh(1, sizeParams, f, sleeveAxisRef[1], projector),
    right_sleeve: buildSleevePrintMesh(-1, sizeParams, f, sleeveAxisRef[-1], projector),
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
