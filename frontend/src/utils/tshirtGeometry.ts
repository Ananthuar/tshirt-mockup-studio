/**
 * Original sculpted procedural 3D short-sleeve crew-neck T-shirt geometry builder.
 *
 * Asset Provenance & License:
 * - Authored originally for this project in TypeScript/Three.js (no external or
 *   proprietary assets copied).
 * - Proportions approximate provisional size M (~51cm chest width, ~70cm body length,
 *   ~21cm short sleeves) for interactive prototype visualization only.
 * - Uses a unified watertight anatomical quad control cage (torso + seamlessly extruded
 *   armhole-to-sleeve topology + turned-under hem and cuffs) refined with exact
 *   Catmull-Clark subdivision surfaces so shoulders transition organically into hanging
 *   sleeves with zero cylinder intersections or geometric ridges.
 * - Layered organic fabric draping, subtle asymmetric folds, underarm creases, ribbed
 *   crew-neck collar band, curved interior back-neck lining, coverstitch details, and
 *   baked crevice Ambient Occlusion vertex colors.
 * - Four dedicated, non-overlapping, distortion-free UV print meshes (`front`, `back`,
 *   `left_sleeve`, `right_sleeve`) ray-projected directly onto the sculpted surface so
 *   artwork conforms tightly to chest/sleeve curvature and folds with upright orientation.
 *
 * Coordinate convention (metres, centered near origin):
 * - +Y: up (back collar top ~ +0.344, front collar scoop ~ +0.264, bottom hem ~ -0.355)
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
  overview: { position: [0.54, 0.13, 1.50], target: [0, -0.01, 0] },
  front: { position: [0.0, 0.01, 1.58], target: [0, -0.01, 0] },
  back: { position: [0.0, 0.01, -1.58], target: [0, -0.01, 0] },
  left_sleeve: { position: [1.34, 0.11, 0.24], target: [0.24, 0.10, 0] },
  right_sleeve: { position: [-1.34, 0.11, 0.24], target: [-0.24, 0.10, 0] },
}

type FaceRegion = 'torso' | 'left_sleeve' | 'right_sleeve'

interface QuadMesh {
  vertices: THREE.Vector3[]
  faces: Array<[number, number, number, number]>
  regions: FaceRegion[]
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

function signedPow(v: number, exp: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), exp)
}

/**
 * Exact Catmull-Clark subdivision iteration on a manifold quad mesh.
 * Preserves region tags per quad so torso and sleeves remain 100% seamlessly stitched
 * through subdivision while still cleanly exportable with shared boundary vertices/normals.
 */
function subdivideCatmullClark(mesh: QuadMesh): QuadMesh {
  const { vertices, faces, regions } = mesh
  const numVerts = vertices.length
  const numFaces = faces.length

  // 1. Face points = average of each quad's 4 vertices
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

  // 2. Build edge adjacency map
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

  // 3. Assemble subdivided vertex array: [updated original verts, face points, edge points]
  const nextVerts: THREE.Vector3[] = new Array(numVerts + numFaces + edgeList.length)

  // 3a. Update original vertices (Catmull-Clark interior rule + smooth boundary rule)
  for (let vi = 0; vi < numVerts; vi += 1) {
    const adjEdges = vertAdjacentEdges[vi]
    const boundaryEdges = adjEdges.filter((e) => e.faces.length === 1)

    if (boundaryEdges.length >= 2) {
      // Smooth Catmull-Clark boundary curve: (6*P + Q1 + Q2) / 8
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

      // Standard Catmull-Clark vertex rule: (F + 2R + (n - 3)P) / n
      nextVerts[vi] = avgF
        .addScaledVector(avgR, 2)
        .addScaledVector(vertices[vi], n - 3)
        .multiplyScalar(1 / n)
    }
  }

  // 3b. Append face points
  const facePointOffset = numVerts
  for (let fi = 0; fi < numFaces; fi += 1) {
    nextVerts[facePointOffset + fi] = facePoints[fi]
  }

  // 3c. Append edge points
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

  // 4. Split each quad into 4 refined quads preserving CCW winding and region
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
 * angle = 0 (+X left), PI/2 (+Z front), PI (-X right), 3PI/2 (-Z back).
 */
function evaluateNecklineContour(angle: number): THREE.Vector3 {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)

  // Natural crew neck: ~17.8cm wide, slightly forward-shifted in Z, deeper scoop in front, higher back
  const rx = 0.089
  const rzFront = 0.075
  const rzBack = 0.056
  const x = rx * signedPow(cosA, 0.94)
  const z = sinA >= 0 ? rzFront * Math.pow(sinA, 0.92) : -rzBack * Math.pow(-sinA, 0.92)

  // Front scoop dips cleanly to ~0.262m; back rises gently to ~0.340m; sides slope at ~0.320m
  const frontScoop = sinA > 0 ? 0.060 * Math.pow(sinA, 1.55) : 0
  const backRise = sinA < 0 ? 0.020 * Math.pow(-sinA, 1.35) : 0
  const y = 0.321 - frontScoop + backRise
  return new THREE.Vector3(x, y, z)
}

/**
 * Evaluate a station on the anatomical torso cross-section for building the base quad cage.
 */
function evaluateTorsoRingPoint(
  angle: number,
  y: number,
  rx: number,
  rzFront: number,
  rzBack: number,
  zShift = 0,
  squareness = 0.86,
): THREE.Vector3 {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  const sx = signedPow(cosA, squareness)
  const sz = signedPow(sinA, squareness)
  const rz = sinA >= 0 ? rzFront : rzBack
  return new THREE.Vector3(sx * rx, y, sz * rz + zShift)
}

/**
 * Build the watertight unified quad control cage for the entire T-shirt shell:
 * - 16-column torso from turned-in bottom hem -> waist -> chest -> sloped shoulders -> neckline
 * - Two 8-edge curved armholes on +/-X from which naturally hanging short sleeves extrude directly
 * - Turned-under sleeve cuffs with recessed interior cuff wall
 */
function buildTShirtControlCage(): {
  cage: QuadMesh
  neckRingIndices: number[]
  hemOuterRingIndices: number[]
  cuffOuterRings: Record<'left' | 'right', number[]>
} {
  const cols = 16
  const vertices: THREE.Vector3[] = []
  const faces: Array<[number, number, number, number]> = []
  const regions: FaceRegion[] = []

  // Angular distribution around torso (slightly clustered near sides so armhole has clean anatomical depth)
  const colAngles: number[] = []
  for (let ic = 0; ic < cols; ic += 1) {
    colAngles.push((ic / cols) * Math.PI * 2)
  }

  // Row specifications (bottom turned-in hem -> bottom edge -> lower torso -> waist -> rib -> armpit -> mid-armhole -> shoulder -> mid-clavicle -> neck seam)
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

  // Row 0: Turned-in bottom hem lip (tucked neatly inside bottom edge for real fabric thickness)
  pushRing((_ic, a) => {
    const p = evaluateTorsoRingPoint(a, -0.343, 0.240, 0.098, 0.093, 0.002, 0.84)
    return p
  })

  // Row 1: Bottom hem outer edge (relaxed drape)
  const hemOuterRing = pushRing((_ic, a) =>
    evaluateTorsoRingPoint(a, -0.356, 0.247, 0.104, 0.099, 0.002, 0.84),
  )

  // Row 2: Lower hip
  pushRing((_ic, a) => evaluateTorsoRingPoint(a, -0.252, 0.243, 0.105, 0.096, 0.003, 0.85))

  // Row 3: Mid-waist (subtle natural athletic taper, slight lower-back curve)
  pushRing((_ic, a) => {
    const sinA = Math.sin(a)
    const lumbar = sinA < 0 ? 0.007 * Math.pow(-sinA, 1.8) : 0
    const p = evaluateTorsoRingPoint(a, -0.128, 0.238, 0.107, 0.095, 0.004, 0.85)
    p.z += lumbar
    return p
  })

  // Row 4: Lower chest / ribcage
  pushRing((_ic, a) => evaluateTorsoRingPoint(a, -0.004, 0.246, 0.116, 0.103, 0.004, 0.84))

  // Row 5: Underarm / Armpit line (y ~ +0.104, chest peak ~ +0.123 in front)
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    // Slight anatomical lift at front/back armpit corners vs exact underarm lowest point
    const isSideCenter = ic === 0 || ic === 8
    const y = isSideCenter ? 0.098 : 0.108
    const p = evaluateTorsoRingPoint(a, y, 0.254, 0.123, 0.112, 0.003, 0.82)
    // Pectoral & shoulder-blade fullness
    if (sinA > 0.35) {
      p.z += 0.004 * Math.pow(sinA, 1.6)
    }
    return p
  })

  // Row 6: Mid-armhole / Upper chest & scapula
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const isSide = ic === 0 || ic === 1 || ic === 15 || ic === 7 || ic === 8 || ic === 9
    const y = isSide ? 0.184 : sinA > 0 ? 0.184 : 0.194
    const p = evaluateTorsoRingPoint(a, y, 0.245, 0.112, 0.110, 0.001, 0.82)
    // Pull front/back armscye edges subtly inward so sleeve transitions over realistic pectoral/deltoid hollow
    if (ic === 1 || ic === 7) {
      p.x *= 0.96
      p.z = 0.074
    } else if (ic === 15 || ic === 9) {
      p.x *= 0.96
      p.z = -0.072
    }
    return p
  })

  // Row 7: Top of armhole / Acromion shoulder ridge -> upper collarbone / upper trapezius
  pushRing((ic, a) => {
    const sinA = Math.sin(a)
    const cosA = Math.cos(a)
    const absCos = Math.abs(cosA)
    // Side shoulder point sits at (x ~ ±0.230, y ~ 0.256), front upper chest ~0.236, upper back ~0.272
    const sideY = 0.256
    const frontY = 0.234
    const backY = 0.274
    let y = sinA >= 0 ? THREE.MathUtils.lerp(sideY, frontY, Math.pow(sinA, 1.3)) : THREE.MathUtils.lerp(sideY, backY, Math.pow(-sinA, 1.25))
    if (ic === 1 || ic === 7 || ic === 15 || ic === 9) {
      y = 0.246
    }
    const rx = 0.228
    const rzF = 0.095
    const rzB = 0.092
    const p = evaluateTorsoRingPoint(a, y, rx, rzF, rzB, 0.001, 0.86)
    if (ic === 1 || ic === 7) {
      p.x = Math.sign(cosA) * 0.214
      p.z = 0.056
    } else if (ic === 15 || ic === 9) {
      p.x = Math.sign(cosA) * 0.212
      p.z = -0.056
    } else if (absCos > 0.95) {
      p.x = Math.sign(cosA) * 0.232
      p.z = -0.002
    }
    return p
  })

  // Row 8: Mid-shoulder slope (smoothly bridges outer shoulder & upper chest/back toward crew neck)
  pushRing((_ic, a) => {
    const neck = evaluateNecklineContour(a)
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    // Interpolate halfway between Row 7 outer shoulder and neckline contour with gentle clavicle arch
    const outerX = signedPow(cosA, 0.88) * 0.226
    const outerZ = sinA >= 0 ? Math.pow(sinA, 0.88) * 0.094 : -Math.pow(-sinA, 0.88) * 0.090
    const outerY =
      sinA >= 0
        ? THREE.MathUtils.lerp(0.256, 0.236, Math.pow(sinA, 1.3))
        : THREE.MathUtils.lerp(0.256, 0.276, Math.pow(-sinA, 1.25))

    const t = 0.52
    const x = THREE.MathUtils.lerp(outerX, neck.x, t)
    const z = THREE.MathUtils.lerp(outerZ, neck.z, t)
    // Gentle organic trapezius/shoulder dome (+0.006m) so shoulders look softly filled, never concave
    const dome = 0.007 * Math.pow(Math.abs(cosA), 1.2)
    const y = THREE.MathUtils.lerp(outerY, neck.y, t) + dome
    return new THREE.Vector3(x, y, z)
  })

  // Row 9: Crew-neck opening seam perimeter
  const neckRing = pushRing((_ic, a) => evaluateNecklineContour(a))

  // Connect torso quads (skipping the 4 quads forming each armhole on rows 5..6, cols {15,0} and {7,8})
  const isArmholeQuad = (row: number, col: number): boolean => {
    if (row !== 5 && row !== 6) {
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
      // Outward CCW winding when viewed from outside (+X -> +Z -> -X -> -Z goes CCW from +Y, so bottom-left -> top-left -> top-right -> bottom-right faces outward!)
      faces.push([a, d, c, b])
      regions.push('torso')
    }
  }

  // Extrude naturally hanging anatomical short sleeves directly from each 8-vertex armhole boundary!
  const cuffOuterRings: Record<'left' | 'right', number[]> = { left: [], right: [] }

  const extrudeSleeve = (side: 1 | -1) => {
    const region: FaceRegion = side === 1 ? 'left_sleeve' : 'right_sleeve'
    // Ordered 8-vertex armhole ring starting at top shoulder cap (theta=0), going toward FRONT (+Z),
    // down to armpit (theta=PI), then toward BACK (-Z) and back to top shoulder.
    const armholeLoop: number[] =
      side === 1
        ? [
            torsoRows[7][0], // 0: top shoulder cap
            torsoRows[7][1], // 1: front-top shoulder
            torsoRows[6][1], // 2: front mid-armscye
            torsoRows[5][1], // 3: front armpit
            torsoRows[5][0], // 4: bottom armpit
            torsoRows[5][15], // 5: back armpit
            torsoRows[6][15], // 6: back mid-armscye
            torsoRows[7][15], // 7: back-top shoulder
          ]
        : [
            torsoRows[7][8], // 0: top shoulder cap
            torsoRows[7][7], // 1: front-top shoulder
            torsoRows[6][7], // 2: front mid-armscye
            torsoRows[5][7], // 3: front armpit
            torsoRows[5][8], // 4: bottom armpit
            torsoRows[5][9], // 5: back armpit
            torsoRows[6][9], // 6: back mid-armscye
            torsoRows[7][9], // 7: back-top shoulder
          ]

    // Natural hanging short sleeve centerline stations (from shoulder cap smoothly curving downward under gravity)
    // Notice the realistic natural drape curve: starts gently sloped over the deltoid, then hangs at ~55-60 deg below horizontal!
    interface SleeveStation {
      cx: number
      cy: number
      cz: number
      axisTiltRad: number // angle of sleeve tangent below horizontal
      radUp: number
      radFront: number
      isCuffOuter?: boolean
      dropUnderarm?: number
    }

    const stations: SleeveStation[] = [
      // S1: Deltoid cap roll (~4.8cm out from armhole — rounds naturally over human shoulder)
      {
        cx: 0.258,
        cy: 0.160,
        cz: 0.002,
        axisTiltRad: 0.72, // ~41°
        radUp: 0.084,
        radFront: 0.077,
        dropUnderarm: 0.005,
      },
      // S2: Upper sleeve / bicep hang (~10.5cm — curves downward under gravity)
      {
        cx: 0.294,
        cy: 0.114,
        cz: 0.005,
        axisTiltRad: 0.94, // ~54°
        radUp: 0.080,
        radFront: 0.076,
        dropUnderarm: 0.004,
      },
      // S3: Mid-lower sleeve (~16.5cm)
      {
        cx: 0.326,
        cy: 0.064,
        cz: 0.007,
        axisTiltRad: 1.02, // ~58°
        radUp: 0.076,
        radFront: 0.074,
        dropUnderarm: 0.002,
      },
      // S4: Sleeve cuff outer hem (~21.5cm — relaxed modern short sleeve)
      {
        cx: 0.352,
        cy: 0.020,
        cz: 0.009,
        axisTiltRad: 1.04, // ~60°
        radUp: 0.074,
        radFront: 0.072,
        isCuffOuter: true,
      },
      // S5: Turned-under cuff hem thickness lip (tucked 4mm inward & 6mm up inside cuff)
      {
        cx: 0.347,
        cy: 0.026,
        cz: 0.009,
        axisTiltRad: 1.04,
        radUp: 0.068,
        radFront: 0.066,
      },
    ]

    const rings: number[][] = [armholeLoop]
    for (const st of stations) {
      const ring: number[] = []
      const tangent = new THREE.Vector3(
        side * Math.cos(st.axisTiltRad),
        -Math.sin(st.axisTiltRad),
        0.03,
      ).normalize()
      const worldFront = new THREE.Vector3(0, 0, 1)
      const upVec = new THREE.Vector3().crossVectors(worldFront, tangent).normalize()
      if (upVec.y < 0) {
        upVec.negate()
      }
      const frontVec = new THREE.Vector3().crossVectors(tangent, upVec).normalize()
      if (frontVec.z < 0) {
        frontVec.negate()
      }

      const center = new THREE.Vector3(side * st.cx, st.cy, st.cz)
      for (let k = 0; k < 8; k += 1) {
        // k=0: +up (outer top), k=2: +front (+Z), k=4: -up (inner underarm), k=6: -front (-Z)
        const theta = (k / 8) * Math.PI * 2
        const cosT = Math.cos(theta)
        const sinT = Math.sin(theta)

        // Subtle organic oval & gravity sag on inner underside of sleeve
        const sag = cosT < 0 ? (st.dropUnderarm ?? 0) * Math.abs(cosT) : 0
        const p = center
          .clone()
          .addScaledVector(upVec, cosT * st.radUp)
          .addScaledVector(frontVec, sinT * st.radFront)
        p.y -= sag

        ring.push(vertices.length)
        vertices.push(p)
      }
      rings.push(ring)
      if (st.isCuffOuter) {
        cuffOuterRings[side === 1 ? 'left' : 'right'] = ring
      }
    }

    // Connect sleeve rings with exact outward CCW winding matching the torso!
    for (let s = 0; s < rings.length - 1; s += 1) {
      const r0 = rings[s]
      const r1 = rings[s + 1]
      for (let k = 0; k < 8; k += 1) {
        const kn = (k + 1) % 8
        const a = r0[k]
        const b = r0[kn]
        const c = r1[kn]
        const d = r1[k]
        // Verify outward winding:
        // On left sleeve (side=+1): k goes +up -> +front (+Z), s goes +X outward.
        // Outward normal at +up is ~(+X, +Y). (d - a) is ~(+X, -Y), (b - a) is ~(+Z).
        // (b - a) x (d - a) = (+Z) x (+X, -Y) = (+Y, +X) -> OUTWARD! So [a, b, c, d] is CCW!
        // On right sleeve (side=-1): k goes +up -> +front (+Z), s goes -X outward.
        // (d - a) x (b - a) = (-X, -Y) x (+Z) = (-Y, +X)? Wait: (-X) x (+Z) = +Y, (-Y) x (+Z) = -X -> (-X, +Y) OUTWARD! So [a, d, c, b] is CCW!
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
    neckRingIndices: neckRing,
    hemOuterRingIndices: hemOuterRing,
    cuffOuterRings,
  }
}

/**
 * Compute smooth vertex normals across all quads of the unified subdivided shell.
 */
function computeQuadMeshVertexNormals(mesh: QuadMesh): THREE.Vector3[] {
  const normals = mesh.vertices.map(() => new THREE.Vector3())
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const fn = new THREE.Vector3()

  for (const [a, b, c, d] of mesh.faces) {
    // Accumulate both triangles of each quad (area-weighted)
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
 * Apply subtle, physically plausible asymmetric cotton draping, underarm tension folds,
 * sleeve hang creases, and delicate set-in seam / coverstitch micro-relief to the
 * Catmull-Clark subdivided garment surface.
 *
 * Returns per-vertex Ambient Occlusion shading factors in [0.68, 1.0].
 */
function applyOrganicFabricDrapeAndAO(mesh: QuadMesh): Float32Array {
  const baseNormals = computeQuadMeshVertexNormals(mesh)
  const aoValues = new Float32Array(mesh.vertices.length)
  aoValues.fill(1.0)

  // Identify boundary seam vertices between torso and sleeves (the curved set-in armscye seam!)
  const vertRegionMask = new Uint8Array(mesh.vertices.length)
  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    const bit = mesh.regions[fi] === 'torso' ? 1 : 2
    const f = mesh.faces[fi]
    vertRegionMask[f[0]] |= bit
    vertRegionMask[f[1]] |= bit
    vertRegionMask[f[2]] |= bit
    vertRegionMask[f[3]] |= bit
  }

  for (let i = 0; i < mesh.vertices.length; i += 1) {
    const p = mesh.vertices[i]
    const n = baseNormals[i]
    const absX = Math.abs(p.x)
    const angle = Math.atan2(p.z, p.x)

    let disp = 0
    let ao = 1.0

    // 1. Natural asymmetric lower-torso gravity drape columns (strongest toward hem, fades cleanly over center chest print zone)
    const lowerWeight = 1 - smoothstep(-0.35, 0.10, p.y)
    const printZoneAtten =
      1 - 0.62 * (1 - smoothstep(0.02, 0.17, absX)) * smoothstep(-0.20, 0.08, p.y)
    const drapeWave =
      0.55 * Math.sin(angle * 3.0 + 0.55 + p.y * 2.2) +
      0.34 * Math.sin(angle * 5.0 - 1.25 - p.y * 3.6) +
      0.24 * Math.cos(angle * 7.0 + 2.15 + p.y * 1.9)
    const torsoMask = 1 - smoothstep(0.23, 0.30, absX)
    const lowerDrape = 0.0062 * lowerWeight * printZoneAtten * torsoMask * drapeWave
    disp += lowerDrape
    // Subtle natural vertical hem undulation (~2.5mm) so bottom edge hangs like real fabric instead of a laser-cut line
    const hemWaveWeight = 1 - smoothstep(-0.36, -0.26, p.y)
    p.y += 0.0028 * hemWaveWeight * torsoMask * (0.6 * Math.sin(angle * 3.0 + 0.8) + 0.4 * Math.cos(angle * 5.0 - 0.7))
    if (lowerDrape < 0) {
      ao -= Math.min(0.095, Math.abs(lowerDrape) * 16)
    }

    // 2. Soft diagonal underarm drape/tension folds radiating gently from both armpits
    for (const side of [1, -1] as const) {
      const dx = p.x - side * 0.232
      const dy = p.y - 0.102
      const dz = p.z - 0.004
      const distArmpit = Math.hypot(dx, dy, dz)

      if (distArmpit < 0.21) {
        const falloff = Math.exp(-Math.pow(distArmpit / 0.115, 2))
        const diagCoord = dx * side * 0.72 + dy * 0.69
        const foldPhase = diagCoord * 46 + dz * side * 14 + (side === 1 ? 0.25 : -0.45)
        const foldWave = Math.sin(foldPhase) * Math.exp(-Math.pow((p.y - 0.065) / 0.125, 2))
        const armpitFold = 0.0044 * falloff * foldWave
        disp += armpitFold

        const creviceAO =
          0.19 *
          Math.exp(-Math.pow(distArmpit / 0.065, 2)) *
          (1 - smoothstep(0.05, 0.13, Math.abs(p.z)))
        ao -= creviceAO
        if (armpitFold < 0) {
          ao -= Math.min(0.085, Math.abs(armpitFold) * 19)
        }
      }
    }

    // 3. Soft natural hanging creases on the inner/lower half of sleeves
    if (absX > 0.24) {
      const sleeveProgress = smoothstep(0.24, 0.35, absX)
      const innerUnderside = smoothstep(0.15, 0.01, p.y)
      const sideSign = Math.sign(p.x)
      const sleeveFold =
        0.0036 *
        sleeveProgress *
        innerUnderside *
        Math.sin((p.z * 36 + p.y * 28) * sideSign + (sideSign > 0 ? 0.6 : -0.3))
      disp += sleeveFold
      if (sleeveFold < 0) {
        ao -= Math.min(0.075, Math.abs(sleeveFold) * 20)
      }
    }

    // 4. Whisper-subtle set-in shoulder/armscye seam groove (real sewn garment tailoring!)
    if (vertRegionMask[i] === 3) {
      disp -= 0.0009
      ao -= 0.045
    }

    // 5. Subtle double-needle coverstitch indentation ~2cm above bottom hem
    if (absX < 0.26 && p.y > -0.342 && p.y < -0.324) {
      const stitchDist = Math.abs(p.y - -0.334)
      const stitchGroove = Math.exp(-Math.pow(stitchDist / 0.0028, 2))
      disp -= 0.0006 * stitchGroove
      ao -= 0.03 * stitchGroove
    }

    // 6. Subtle interior shadow darkening on turned-in bottom hem & turned-in sleeve cuff lip
    if (p.y > -0.352 && p.y < -0.338 && n.y > 0.15 && absX < 0.26) {
      ao -= 0.22
    }
    if (absX > 0.32 && n.x * Math.sign(p.x) < -0.25) {
      ao -= 0.24
    }

    // 7. Gentle collar seam shadow right below the ribbed neckline band
    if (p.y > 0.24 && absX < 0.115) {
      const neckPt = evaluateNecklineContour(angle)
      const distNeck = p.distanceTo(neckPt)
      if (distNeck < 0.024) {
        const collarShade = 0.09 * Math.exp(-Math.pow(distNeck / 0.011, 2))
        ao -= collarShade
      }
    }

    p.addScaledVector(n, disp)
    aoValues[i] = THREE.MathUtils.clamp(ao, 0.58, 1.0)
  }

  return aoValues
}

/**
 * Compute world-proportional seamless cotton weave UVs for a 3D point on the garment
 * so the jersey knit micro-texture stays consistent across torso and sleeves with no stretch.
 */
function computeGarmentWeaveUV(p: THREE.Vector3, region: FaceRegion): [number, number] {
  if (region === 'torso') {
    const angle = Math.atan2(p.z, p.x)
    // Scale u/v roughly in metres (~1.05m circumference, ~0.72m height) so knit pitch is isotropic
    const u = ((angle / (Math.PI * 2)) + 1) * 1.05
    const v = (p.y + 0.36) * 1.45
    return [u, v]
  }
  const side = region === 'left_sleeve' ? 1 : -1
  // Approximate arc along sleeve length & circumference
  const sAlong = (Math.abs(p.x) - 0.22) * 1.35 + (0.24 - p.y) * 1.05
  const sAround = Math.atan2(p.z, (p.y - 0.12) * side) / (Math.PI * 2)
  return [sAround * 0.55 + 0.5, sAlong * 1.1]
}

/**
 * Export one region ('torso', 'left_sleeve', or 'right_sleeve') of the unified subdivided
 * garment shell into a Three.js BufferGeometry, preserving the EXACT shared smooth normals
 * and AO vertex colors across the seamless torso-sleeve boundary.
 */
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

  // Emit per-quad vertices for clean UV continuity (zero atan2 seam wrap distortion across -PI/+PI!)
  for (let fi = 0; fi < mesh.faces.length; fi += 1) {
    if (mesh.regions[fi] !== targetRegion) {
      continue
    }
    const f = mesh.faces[fi]
    const baseIdx = positions.length / 3

    // Compute un-wrapped UVs within this quad so seam wrap never stretches a single quad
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

/**
 * Build a realistic flat 1x1 ribbed crew-neck collar band (rounded ribbon profile, NOT a rubber donut).
 * Hugs the anatomical neckline seamlessly, rising slightly upward & inward toward the neck opening
 * with subtle ribbed knit depth and AO vertex colors.
 */
function buildRibbedCollarGeometry(): THREE.BufferGeometry {
  const ringSegs = 80
  const profilePts: ReadonlyArray<readonly [number, number, number]> = [
    // [outwardOffset, alongCollarUpOffset, aoShade] — closed rounded flat ribbon (~2.1cm wide, ~4mm thick)
    [0.0028, -0.0095, 0.88], // outer bottom seam lip hugging torso
    [0.0034, -0.0040, 0.96], // outer lower rib wall
    [0.0032, 0.0035, 1.00], // outer upper rib wall
    [0.0020, 0.0098, 1.00], // outer top bevel
    [0.0000, 0.0114, 0.99], // crisp rounded top rim
    [-0.0022, 0.0102, 0.92], // inner top bevel
    [-0.0030, 0.0040, 0.82], // inner upper rib wall
    [-0.0030, -0.0045, 0.74], // inner lower wall tucked into neck lining
    [-0.0018, -0.0100, 0.68], // inner bottom seam edge
    [0.0006, -0.0106, 0.80], // bottom seam tuck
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
    const center = evaluateNecklineContour(angle)
    const pNext = evaluateNecklineContour(angle + eps)
    const pPrev = evaluateNecklineContour(angle - eps)
    const tangent = pNext.sub(pPrev).normalize()

    // Outward radial direction perpendicular to neckline tangent
    const radialOut = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle)).normalize()
    // Collar band tilts naturally ~24 deg inward toward the neck as it rises (just like a real crew-neck!)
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
 * Build realistic curved interior back-neck & upper torso shadow lining (visible through
 * the crew-neck opening) plus a clean shadowed bottom hem closure.
 * Uses smooth vertical AO gradient vertex colors so a white T-shirt shows realistic
 * softly shadowed inner white cotton rather than a stark black cutout.
 */
function buildInnerLiningGeometry(): THREE.BufferGeometry {
  const segs = 64
  const depthSteps = 10
  const positions: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  // 1. Curved interior neck & upper back/chest shadow cup seated cleanly inside the ribbed collar
  for (let id = 0; id <= depthSteps; id += 1) {
    const td = id / depthSteps // 0 = collar inner rim, 1 = deep interior shadow (~18cm down)
    for (let ir = 0; ir <= segs; ir += 1) {
      const u = ir / segs
      const angle = u * Math.PI * 2
      const top = evaluateNecklineContour(angle)
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)

      // Expand gently outward inside the upper torso (following inner back & shoulder slope) before tapering into deep shadow
      const flare = 1.0 + 0.45 * Math.sin(td * Math.PI * 0.72)
      const x = top.x * (0.975 * flare)
      const z = top.z * (0.975 * flare) - 0.008 * td
      const y = top.y + 0.004 - td * 0.195

      // Realistic AO gradient: softly lit inner back collar (~0.90) fading smoothly down into deep cavity shadow (~0.24)
      const backVisibilityLift = sinA < 0 ? 0.08 * Math.abs(sinA) : -0.04 * sinA
      const ao = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(0.92, 0.20, Math.pow(td, 0.82)) + backVisibilityLift * (1 - td) + Math.abs(cosA) * 0.02,
        0.18,
        0.96,
      )

      positions.push(x, y, z)
      uvs.push(u, td)
      colors.push(ao, ao, ao)
    }
  }

  const stride = segs + 1
  for (let id = 0; id < depthSteps; id += 1) {
    for (let ir = 0; ir < segs; ir += 1) {
      const a = id * stride + ir
      const b = a + 1
      const c = (id + 1) * stride + ir
      const d = c + 1
      // Inward-facing triangles visible when looking down through the crew-neck opening
      indices.push(a, b, c)
      indices.push(b, d, c)
    }
  }

  // Deep interior dark floor cap closing the bottom of the neck cup so light never leaks through
  const cupBottomBase = positions.length / 3
  positions.push(0, 0.10, -0.01)
  uvs.push(0.5, 0.5)
  colors.push(0.16, 0.16, 0.16)
  const lastRowOffset = depthSteps * stride
  for (let ir = 0; ir < segs; ir += 1) {
    indices.push(cupBottomBase, lastRowOffset + ir, lastRowOffset + ir + 1)
  }

  // 2. Recessed dark bottom hem interior shadow plate (visible only if user tilts camera far underneath)
  const hemBase = positions.length / 3
  positions.push(0, -0.336, 0.002)
  uvs.push(0.5, 0.5)
  colors.push(0.22, 0.22, 0.22)
  for (let ir = 0; ir <= segs; ir += 1) {
    const angle = (ir / segs) * Math.PI * 2
    const p = evaluateTorsoRingPoint(angle, -0.345, 0.240, 0.099, 0.094, 0.002, 0.84)
    positions.push(p.x, p.y, p.z)
    uvs.push(Math.cos(angle) * 0.5 + 0.5, Math.sin(angle) * 0.5 + 0.5)
    colors.push(0.45, 0.45, 0.45)
  }
  for (let ir = 0; ir < segs; ir += 1) {
    indices.push(hemBase, hemBase + 1 + ir, hemBase + 2 + ir)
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
 * Subtle woven cotton back-neck seam tape visible inside the rear crew-neck collar.
 * Adds immediate tailoring realism when viewing the front or 3/4 angles of the T-shirt.
 */
function buildNeckTapeGeometry(): THREE.BufferGeometry {
  const segs = 32
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  // Spans across the back neckline seam (angle from 1.05*PI to 1.95*PI)
  const aStart = Math.PI * 1.06
  const aEnd = Math.PI * 1.94
  for (let i = 0; i <= segs; i += 1) {
    const u = i / segs
    const angle = THREE.MathUtils.lerp(aStart, aEnd, u)
    const pt = evaluateNecklineContour(angle)
    // Seated cleanly flush on the inside wall of the back collar seam (~8mm tall ribbon)
    const inwardX = pt.x * 0.968
    const inwardZ = pt.z * 0.968 + 0.0018
    positions.push(inwardX, pt.y - 0.0085, inwardZ)
    positions.push(inwardX * 1.01, pt.y - 0.0175, inwardZ * 1.005)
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

/**
 * Build recessed dark interior sleeve cuff tubes (tapered ~6.5cm inside each hanging sleeve)
 * so looking into either sleeve opening reveals shadowed cotton depth rather than a flat cap.
 */
function buildSleeveInteriorCapsGeometry(): THREE.BufferGeometry {
  const segs = 32
  const rings = 5
  const positions: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  for (const side of [1, -1] as const) {
    const axisTiltRad = 1.04
    const tangent = new THREE.Vector3(
      side * Math.cos(axisTiltRad),
      -Math.sin(axisTiltRad),
      0.03,
    ).normalize()
    const worldFront = new THREE.Vector3(0, 0, 1)
    const upVec = new THREE.Vector3().crossVectors(worldFront, tangent).normalize()
    if (upVec.y < 0) {
      upVec.negate()
    }
    const frontVec = new THREE.Vector3().crossVectors(tangent, upVec).normalize()
    if (frontVec.z < 0) {
      frontVec.negate()
    }

    const baseOffset = positions.length / 3
    const cuffCenter = new THREE.Vector3(side * 0.348, 0.024, 0.009)

    for (let irg = 0; irg <= rings; irg += 1) {
      const td = irg / rings // 0 = sealed flush inside cuff lip, 1 = 8.5cm up inside sleeve
      const c = cuffCenter.clone().addScaledVector(tangent, -td * 0.085)
      const rUp = THREE.MathUtils.lerp(0.070, 0.056, td)
      const rFront = THREE.MathUtils.lerp(0.068, 0.055, td)
      const ao = THREE.MathUtils.lerp(0.84, 0.24, Math.pow(td, 0.85))

      for (let is = 0; is <= segs; is += 1) {
        const theta = (is / segs) * Math.PI * 2
        const p = c
          .clone()
          .addScaledVector(upVec, Math.cos(theta) * rUp)
          .addScaledVector(frontVec, Math.sin(theta) * rFront)
        positions.push(p.x, p.y, p.z)
        colors.push(ao, ao, ao)
      }
    }

    const stride = segs + 1
    for (let irg = 0; irg < rings; irg += 1) {
      for (let is = 0; is < segs; is += 1) {
        const a = baseOffset + irg * stride + is
        const b = a + 1
        const c = baseOffset + (irg + 1) * stride + is
        const d = c + 1
        if (side === 1) {
          indices.push(a, c, b)
          indices.push(b, c, d)
        } else {
          indices.push(a, b, c)
          indices.push(b, d, c)
        }
      }
    }

    // Inner dark cap sealing the deep end of the sleeve tube
    const deepCapCenter = positions.length / 3
    const deepC = cuffCenter.clone().addScaledVector(tangent, -0.068)
    positions.push(deepC.x, deepC.y, deepC.z)
    colors.push(0.14, 0.14, 0.14)
    const deepRow = baseOffset + rings * stride
    for (let is = 0; is < segs; is += 1) {
      if (side === 1) {
        indices.push(deepCapCenter, deepRow + is, deepRow + is + 1)
      } else {
        indices.push(deepCapCenter, deepRow + is + 1, deepRow + is)
      }
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

/**
 * Build subtle double-needle tonal coverstitch lines along the collar seam, bottom hem,
 * and both sleeve cuffs (tiny ~0.8mm flush stitched threads — NEVER bulbous rubber rings!).
 */
function buildCoverstitchTrimGeometry(
  subdividedMesh: QuadMesh,
  sharedNormals: THREE.Vector3[],
): THREE.BufferGeometry {
  const positions: number[] = []
  const indices: number[] = []

  // Helper to project a smooth ring of points onto the subdivided shell and extrude a hairline double-stitch bead
  const appendFlushStitchBand = (
    samplePoint: (u: number) => THREE.Vector3,
    sampleNormal: (u: number) => THREE.Vector3,
    sampleBitangent: (u: number) => THREE.Vector3,
    segs: number,
    halfWidth: number,
    lift: number,
  ) => {
    const baseOffset = positions.length / 3
    for (let i = 0; i <= segs; i += 1) {
      const u = i / segs
      const p = samplePoint(u)
      const n = sampleNormal(u)
      const bt = sampleBitangent(u)
      const p1 = p.clone().addScaledVector(n, lift).addScaledVector(bt, -halfWidth)
      const p2 = p.clone().addScaledVector(n, lift).addScaledVector(bt, halfWidth)
      positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z)
    }
    for (let i = 0; i < segs; i += 1) {
      const a = baseOffset + i * 2
      const b = a + 1
      const c = (i + 1) * 2 + baseOffset
      const d = c + 1
      indices.push(a, c, b)
      indices.push(b, c, d)
    }
  }

  // Build quick triangle ray-caster on the subdivided shell so stitch bands sit flush to the draped cloth
  const caster = createSurfaceProjector(subdividedMesh, sharedNormals, new Float32Array(subdividedMesh.vertices.length).fill(1))

  // 1. Twin coverstitch lines ~1.9cm above bottom hem
  for (const yRow of [-0.335, -0.339]) {
    appendFlushStitchBand(
      (u) => {
        const a = u * Math.PI * 2
        const origin = new THREE.Vector3(Math.cos(a) * 0.42, yRow, Math.sin(a) * 0.30)
        const dir = new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a)).normalize()
        const hit = caster.raycast(origin, dir, 'torso')
        return hit ? hit.point : evaluateTorsoRingPoint(a, yRow, 0.246, 0.104, 0.098, 0.002, 0.84)
      },
      (u) => {
        const a = u * Math.PI * 2
        return new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).normalize()
      },
      () => new THREE.Vector3(0, 1, 0),
      72,
      0.00075,
      0.00055,
    )
  }

  // 2. Twin coverstitch lines ~1.6cm above each sleeve cuff
  for (const side of [1, -1] as const) {
    const region: FaceRegion = side === 1 ? 'left_sleeve' : 'right_sleeve'
    const axisTiltRad = 1.04
    const tangent = new THREE.Vector3(
      side * Math.cos(axisTiltRad),
      -Math.sin(axisTiltRad),
      0.03,
    ).normalize()
    const worldFront = new THREE.Vector3(0, 0, 1)
    const upVec = new THREE.Vector3().crossVectors(worldFront, tangent).normalize()
    if (upVec.y < 0) {
      upVec.negate()
    }
    const frontVec = new THREE.Vector3().crossVectors(tangent, upVec).normalize()
    if (frontVec.z < 0) {
      frontVec.negate()
    }

    for (const backOffset of [0.015, 0.019]) {
      const center = new THREE.Vector3(side * 0.352, 0.020, 0.009).addScaledVector(
        tangent,
        -backOffset,
      )
      appendFlushStitchBand(
        (u) => {
          const theta = u * Math.PI * 2
          const outDir = new THREE.Vector3()
            .addScaledVector(upVec, Math.cos(theta))
            .addScaledVector(frontVec, Math.sin(theta))
            .normalize()
          const origin = center.clone().addScaledVector(outDir, 0.16)
          const hit = caster.raycast(origin, outDir.clone().negate(), region)
          return hit ? hit.point : center.clone().addScaledVector(outDir, 0.074)
        },
        (u) => {
          const theta = u * Math.PI * 2
          return new THREE.Vector3()
            .addScaledVector(upVec, Math.cos(theta))
            .addScaledVector(frontVec, Math.sin(theta))
            .normalize()
        },
        () => tangent,
        40,
        0.0007,
        0.0005,
      )
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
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
  minX: number
  maxX: number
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

/**
 * Lightweight Möller–Trumbore ray-triangle surface projector over the subdivided T-shirt
 * triangles so all 4 UV print meshes and coverstitch bands hug the sculpted cloth curvature
 * and folds with sub-millimeter precision.
 */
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
      minX: Math.min(a.x, b.x, c.x),
      maxX: Math.max(a.x, b.x, c.x),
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

      // Fast Y-range rejection when ray is nearly horizontal
      if (Math.abs(dir.y) < 0.05 && (origin.y < tri.minY - 0.005 || origin.y > tri.maxY + 0.005)) {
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

/**
 * Build a distortion-free, cloth-conforming UV print mesh for Front or Back.
 * Matches provisional size M 30cm x 40cm printable rectangle, projected onto the exact
 * sculpted torso surface so artwork hugs chest/back curvature and soft fabric folds.
 */
function buildTorsoPrintMesh(
  face: 'front' | 'back',
  projector: ReturnType<typeof createSurfaceProjector>,
): THREE.BufferGeometry {
  const segU = 34
  const segV = 42
  const positions: number[] = []
  const normals: number[] = []
  const uvs: number[] = []
  const colors: number[] = []
  const indices: number[] = []

  // Calibrated 40cm vertical span below front (~7cm below collar) / back (~6cm below collar)
  const yMin = face === 'front' ? -0.205 : -0.175
  const yMax = face === 'front' ? 0.195 : 0.225
  // 30cm horizontal width centered on torso spine (-0.15m .. +0.15m)
  const halfWidthM = 0.15
  const zSign: 1 | -1 = face === 'front' ? 1 : -1
  const surfaceOffset = 0.0010

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV
    const y = THREE.MathUtils.lerp(yMin, yMax, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      // Viewer-aligned left-to-right mapping so text/artwork is ALWAYS upright and unmirrored:
      // - Front (+Z viewer): u=0 is -X (viewer-left), u=1 is +X (viewer-right)
      // - Back (-Z viewer):  u=0 is +X (viewer-left), u=1 is -X (viewer-right)
      const xTarget =
        face === 'front'
          ? THREE.MathUtils.lerp(-halfWidthM, halfWidthM, u)
          : THREE.MathUtils.lerp(halfWidthM, -halfWidthM, u)

      // Shoot slightly angled rays from exterior camera side toward the torso core
      const origin = new THREE.Vector3(xTarget * 1.15, y, zSign * 0.45)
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
        pt = new THREE.Vector3(xTarget, y, zSign * 0.115)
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
      // Outward CCW winding when facing the print surface (+u right, +v up)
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
 * Build a distortion-free, cloth-conforming UV print mesh for Left or Right Sleeve.
 * Matches provisional size M 10cm x 10cm outer sleeve printable square, projected onto
 * the exact sculpted hanging sleeve surface.
 */
function buildSleevePrintMesh(
  side: 1 | -1,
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

  // Sleeve centerline segment spanning the 10cm outer print zone (~5cm below shoulder to ~3cm above cuff)
  const topCenter = new THREE.Vector3(side * 0.278, 0.138, 0.004)
  const bottomCenter = new THREE.Vector3(side * 0.334, 0.052, 0.008)
  const sleeveAxis = bottomCenter.clone().sub(topCenter).normalize()
  const worldFront = new THREE.Vector3(0, 0, 1)
  const outerUp = new THREE.Vector3().crossVectors(worldFront, sleeveAxis).normalize()
  if (outerUp.y < 0) {
    outerUp.negate()
  }
  const frontVec = new THREE.Vector3().crossVectors(sleeveAxis, outerUp).normalize()
  if (frontVec.z < 0) {
    frontVec.negate()
  }

  // +/-0.64 rad across ~0.078m sleeve radius gives exact ~10cm physical arc width
  const halfTheta = 0.64

  for (let iv = 0; iv <= segV; iv += 1) {
    const v = iv / segV // v=0 near cuff, v=1 near shoulder
    const axisPt = new THREE.Vector3().lerpVectors(bottomCenter, topCenter, v)
    for (let iu = 0; iu <= segU; iu += 1) {
      const u = iu / segU
      // Viewer-aligned left-to-right mapping when facing the outer sleeve:
      // - Left sleeve (+X viewer looking -X): u=0 is +Z (+halfTheta), u=1 is -Z (-halfTheta)
      // - Right sleeve (-X viewer looking +X): u=0 is -Z (-halfTheta), u=1 is +Z (+halfTheta)
      const theta =
        side === 1
          ? THREE.MathUtils.lerp(halfTheta, -halfTheta, u)
          : THREE.MathUtils.lerp(-halfTheta, halfTheta, u)

      const radialDir = new THREE.Vector3()
        .addScaledVector(outerUp, Math.cos(theta))
        .addScaledVector(frontVec, Math.sin(theta))
        .normalize()

      const origin = axisPt.clone().addScaledVector(radialDir, 0.24)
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
        pt = axisPt.clone().addScaledVector(radialDir, 0.078)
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
 * Construct all sculpted procedural T-shirt geometries and four surface-conforming UV
 * print meshes, with explicit disposal for every BufferGeometry.
 */
export function createProceduralTShirtGeometries(): ProceduralTShirtGeometries {
  const { cage } = buildTShirtControlCage()

  // Two exact Catmull-Clark subdivision passes produce a smooth C2 garment (~3,700 quads / 7,400 tris)
  const level1 = subdivideCatmullClark(cage)
  const subdivided = subdivideCatmullClark(level1)

  // Sculpt subtle organic draping, asymmetric folds, underarm creases, and baked crevice AO
  const aoValues = applyOrganicFabricDrapeAndAO(subdivided)
  const sharedNormals = computeQuadMeshVertexNormals(subdivided)

  // Extract unified-normal regions for zero-seam shoulder-to-sleeve continuity
  const torso = extractRegionBufferGeometry(subdivided, sharedNormals, aoValues, 'torso')
  const leftSleeve = extractRegionBufferGeometry(subdivided, sharedNormals, aoValues, 'left_sleeve')
  const rightSleeve = extractRegionBufferGeometry(subdivided, sharedNormals, aoValues, 'right_sleeve')

  const collar = buildRibbedCollarGeometry()
  const innerLining = buildInnerLiningGeometry()
  const neckTape = buildNeckTapeGeometry()
  const sleeveCaps = buildSleeveInteriorCapsGeometry()
  const hemRings = buildCoverstitchTrimGeometry(subdivided, sharedNormals)

  // Project all four calibrated print meshes directly onto the sculpted garment surface
  const projector = createSurfaceProjector(subdivided, sharedNormals, aoValues)
  const printMeshes: Record<SurfaceName, THREE.BufferGeometry> = {
    front: buildTorsoPrintMesh('front', projector),
    back: buildTorsoPrintMesh('back', projector),
    left_sleeve: buildSleevePrintMesh(1, projector),
    right_sleeve: buildSleevePrintMesh(-1, projector),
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
