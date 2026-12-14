/**
 * Live planar physical measurement engine for the Garment-Shaped Precision 2D Editor.
 *
 * Computes real-time centimetre distances directly in the garment's shared physical
 * coordinate frame (zero viewport-pixel heuristics, zero backend calls during drag):
 * - Intrinsic artwork width & height (cm)
 * - Exact rotated artwork bounding box (cm) when rotation != 0
 * - Top clearance from defined collar reference (Front/Back) or shoulder seam (Sleeves)
 * - Left & right horizontal clearances to planar garment side-seam outlines at artwork center Y
 * - Bottom clearance to bottom hem (Front/Back) or sleeve cuff (Sleeves)
 * - Signed horizontal center offset from garment/sleeve centerline (cm)
 * - Printable-region edge clearances (negative indicates printable-area overflow)
 *
 * Clearly distinguished as planar flat-garment measurements (not curved 3D geodesic distances).
 * Honestly returns `null` when garment calibration is unavailable.
 */

import type { GarmentRecord, SurfaceName } from '../types/api.ts'
import type { SurfacePlacementState } from '../types/design.ts'
import {
  buildSurfacePlanarGeometryCm,
  resolveGarmentPhysicalProfile,
} from './garmentCalibration.ts'
import type { SurfacePlanarGeometryCm } from './garmentCalibration.ts'

export interface PlanarArtworkMeasurements {
  surface: SurfaceName
  size: string
  calibrationStatus: 'provisional' | 'calibrated'
  /** Intrinsic unrotated artwork size (cm). */
  intrinsicWidthCm: number
  intrinsicHeightCm: number
  /** Clockwise rotation in [0, 360). */
  rotationDeg: number
  isRotated: boolean
  /** Exact center of artwork in garment planar cm frame (X=0 centerline, Y=0 HPS/shoulder). */
  centerXCm: number
  centerYCm: number
  /** Exact axis-aligned bounding box of the (possibly rotated) artwork in garment planar cm. */
  bbox: {
    left: number
    right: number
    top: number
    bottom: number
    width: number
    height: number
  }
  /** Garment side-seam X coordinates evaluated at `centerYCm` (planar horizontal projection). */
  garmentLeftEdgeAtCenterX: number
  garmentRightEdgeAtCenterX: number
  /** Planar clearances to garment references/edges (negative = extends past garment edge). */
  fromTopReferenceCm: number
  topReferenceLabel: string
  fromLeftEdgeCm: number
  fromRightEdgeCm: number
  fromBottomBoundaryCm: number
  bottomBoundaryLabel: string
  /** Signed horizontal offset from garment/sleeve centerline (+ right, - left). */
  horizontalCenterOffsetCm: number
  /** Planar clearances to the calibrated printable box edges (negative = outside printable zone). */
  printableClearance: {
    top: number
    bottom: number
    left: number
    right: number
  }
  /** Precomputed planar garment geometry used for exact SVG annotation rendering. */
  planarGeometry: SurfacePlanarGeometryCm
}

function round1(val: number): number {
  return Number(val.toFixed(1))
}

/**
 * Compute live physical measurements for an artwork placement on a calibrated garment surface.
 * Returns `null` if no placement exists or if garment calibration is unavailable (`uncalibrated`).
 */
export function computePlanarArtworkMeasurements(
  placement: SurfacePlacementState | null,
  surface: SurfaceName,
  garment: GarmentRecord | null | undefined,
): PlanarArtworkMeasurements | null {
  if (!placement) {
    return null
  }
  const profile = resolveGarmentPhysicalProfile(garment)
  if (!profile.calibrationAvailable || profile.calibrationStatus === 'uncalibrated') {
    return null
  }

  const planar = buildSurfacePlanarGeometryCm(surface, profile.dims, garment?.surface_config)
  const { printableRect } = planar

  // Artwork center in shared garment planar cm coordinates
  const centerXCm = printableRect.left + placement.x * printableRect.width
  const centerYCm = printableRect.top + placement.y * printableRect.height

  const halfW = placement.widthCm * 0.5
  const halfH = placement.heightCm * 0.5
  const rad = (placement.rotation * Math.PI) / 180
  const cosA = Math.abs(Math.cos(rad))
  const sinA = Math.abs(Math.sin(rad))

  // Exact projected half-extents of the rotated rectangle
  const rotHalfW = halfW * cosA + halfH * sinA
  const rotHalfH = halfW * sinA + halfH * cosA

  const bbox = {
    left: centerXCm - rotHalfW,
    right: centerXCm + rotHalfW,
    top: centerYCm - rotHalfH,
    bottom: centerYCm + rotHalfH,
    width: rotHalfW * 2,
    height: rotHalfH * 2,
  }

  // Evaluate garment side edges at the artwork's vertical center (projected horizontal clearance)
  const sideEdges = planar.getSideEdgesAtY(centerYCm)

  const fromTopReferenceCm = bbox.top - planar.topReferenceY
  const fromLeftEdgeCm = bbox.left - sideEdges.leftX
  const fromRightEdgeCm = sideEdges.rightX - bbox.right
  const fromBottomBoundaryCm = planar.bottomBoundaryY - bbox.bottom

  const printableClearance = {
    top: bbox.top - printableRect.top,
    bottom: printableRect.top + printableRect.height - bbox.bottom,
    left: bbox.left - printableRect.left,
    right: printableRect.left + printableRect.width - bbox.right,
  }

  const isRotated = Math.abs(placement.rotation) > 0.05 && Math.abs(placement.rotation - 360) > 0.05

  return {
    surface,
    size: profile.size,
    calibrationStatus: profile.calibrationStatus,
    intrinsicWidthCm: round1(placement.widthCm),
    intrinsicHeightCm: round1(placement.heightCm),
    rotationDeg: round1(placement.rotation),
    isRotated,
    centerXCm: round1(centerXCm),
    centerYCm: round1(centerYCm),
    bbox: {
      left: round1(bbox.left),
      right: round1(bbox.right),
      top: round1(bbox.top),
      bottom: round1(bbox.bottom),
      width: round1(bbox.width),
      height: round1(bbox.height),
    },
    garmentLeftEdgeAtCenterX: round1(sideEdges.leftX),
    garmentRightEdgeAtCenterX: round1(sideEdges.rightX),
    fromTopReferenceCm: round1(fromTopReferenceCm),
    topReferenceLabel: planar.topReferenceLabel,
    fromLeftEdgeCm: round1(fromLeftEdgeCm),
    fromRightEdgeCm: round1(fromRightEdgeCm),
    fromBottomBoundaryCm: round1(fromBottomBoundaryCm),
    bottomBoundaryLabel: planar.bottomBoundaryLabel,
    horizontalCenterOffsetCm: round1(centerXCm),
    printableClearance: {
      top: round1(printableClearance.top),
      bottom: round1(printableClearance.bottom),
      left: round1(printableClearance.left),
      right: round1(printableClearance.right),
    },
    planarGeometry: planar,
  }
}
