/**
 * Pure print measurement, DPI, and rotated boundary validation utilities.
 *
 * Implements exact mathematical parity with backend `PrintValidationService`
 * (docs/API.md §6, docs/DATABASE.md §3.6).
 */

import type {
  GarmentSurfaceConfig,
  SurfaceCalibration,
  SurfaceName,
} from '../types/api.ts'
import type {
  DerivedSurfaceValidation,
  ReferenceOffsetsCm,
  SurfacePlacementState,
} from '../types/design.ts'

export const CM_PER_INCH = 2.54
export const MIN_DIMENSION_CM = 0.01
export const MAX_DIMENSION_CM = 999999.99

/**
 * Round a finite number to 2 decimal places using exact decimal ROUND_HALF_UP.
 */
export function roundHalfUp2(value: number): number {
  if (!Number.isFinite(value)) {
    return Number.NaN
  }
  const sign = value < 0 ? -1 : 1
  const absScaled = Math.abs(value) * 100
  // Guard binary float representation dust (e.g. 1.005 * 100 = 100.49999999999999)
  const rounded = Math.floor(absScaled + 0.5 + 1e-11) / 100
  const result = sign * rounded
  return Object.is(result, -0) ? 0 : result
}

/**
 * Round physical cm dimension to 2 decimal places (ROUND_HALF_UP) and validate
 * post-rounding range [0.01, 999999.99]. Returns null when invalid.
 */
export function normalizeDimensionCm(value: number): number | null {
  if (!Number.isFinite(value)) {
    return null
  }
  const rounded = roundHalfUp2(value)
  if (rounded < MIN_DIMENSION_CM || rounded > MAX_DIMENSION_CM) {
    return null
  }
  return rounded
}

/**
 * Normalize clockwise rotation angle in degrees into [0.0, 360.0).
 */
export function normalizeRotationDeg(angle: number): number {
  if (!Number.isFinite(angle)) {
    return 0
  }
  const normalized = ((angle % 360) + 360) % 360
  if (normalized === 0 || normalized >= 360 || Object.is(normalized, -0)) {
    return 0
  }
  return roundHalfUp2(normalized) === 360 ? 0 : normalized
}

type Point2D = readonly [number, number]

function clipPolygonHalfPlane(
  polygon: Point2D[],
  isInside: (p: Point2D) => boolean,
  intersect: (a: Point2D, b: Point2D) => Point2D,
): Point2D[] {
  if (polygon.length === 0) {
    return []
  }
  const output: Point2D[] = []
  let prev = polygon[polygon.length - 1]
  let prevInside = isInside(prev)

  for (const curr of polygon) {
    const currInside = isInside(curr)
    if (currInside) {
      if (!prevInside) {
        output.push(intersect(prev, curr))
      }
      output.push(curr)
    } else if (prevInside) {
      output.push(intersect(prev, curr))
    }
    prev = curr
    prevInside = currInside
  }
  return output
}

function polygonArea(polygon: Point2D[]): number {
  if (polygon.length < 3) {
    return 0
  }
  let acc = 0
  for (let i = 0; i < polygon.length; i += 1) {
    const [x1, y1] = polygon[i]
    const [x2, y2] = polygon[(i + 1) % polygon.length]
    acc += x1 * y2 - x2 * y1
  }
  return Math.abs(acc) * 0.5
}

export function getRotatedRectCornersCm(params: {
  centerXCm: number
  centerYCm: number
  widthCm: number
  heightCm: number
  rotationDeg: number
}): Point2D[] {
  const rad = (params.rotationDeg * Math.PI) / 180
  const cosT = Math.cos(rad)
  const sinT = Math.sin(rad)
  const hw = params.widthCm * 0.5
  const hh = params.heightCm * 0.5

  const localCorners: Point2D[] = [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ]

  return localCorners.map(([lx, ly]) => [
    params.centerXCm + (lx * cosT - ly * sinT),
    params.centerYCm + (lx * sinT + ly * cosT),
  ])
}

/**
 * Compute exact percentage of rotated artwork extending outside [0, printableW] x [0, printableH]
 * using Sutherland-Hodgman polygon clipping, matching backend PrintValidationService.
 */
export function computeRotatedOutOfBoundsPercentage(params: {
  positionX: number
  positionY: number
  widthCm: number
  heightCm: number
  rotationDeg: number
  printableWidthCm: number
  printableHeightCm: number
}): { outOfBoundsPercentage: number; minYCm: number } {
  const centerXCm = params.positionX * params.printableWidthCm
  const centerYCm = params.positionY * params.printableHeightCm
  const corners = getRotatedRectCornersCm({
    centerXCm,
    centerYCm,
    widthCm: params.widthCm,
    heightCm: params.heightCm,
    rotationDeg: params.rotationDeg,
  })
  const minYCm = Math.min(...corners.map((p) => p[1]))

  let poly: Point2D[] = [...corners]
  poly = clipPolygonHalfPlane(
    poly,
    (p) => p[0] >= 0,
    (a, b) => [0, a[1] + (b[1] - a[1]) * ((0 - a[0]) / (b[0] - a[0]))],
  )
  poly = clipPolygonHalfPlane(
    poly,
    (p) => p[0] <= params.printableWidthCm,
    (a, b) => [
      params.printableWidthCm,
      a[1] +
        (b[1] - a[1]) * ((params.printableWidthCm - a[0]) / (b[0] - a[0])),
    ],
  )
  poly = clipPolygonHalfPlane(
    poly,
    (p) => p[1] >= 0,
    (a, b) => [a[0] + (b[0] - a[0]) * ((0 - a[1]) / (b[1] - a[1])), 0],
  )
  poly = clipPolygonHalfPlane(
    poly,
    (p) => p[1] <= params.printableHeightCm,
    (a, b) => [
      a[0] +
        (b[0] - a[0]) * ((params.printableHeightCm - a[1]) / (b[1] - a[1])),
      params.printableHeightCm,
    ],
  )

  const totalArea = params.widthCm * params.heightCm
  if (totalArea <= 0) {
    return { outOfBoundsPercentage: 0, minYCm }
  }
  const insideArea = polygonArea(poly)
  const outsideRatio = Math.max(0, Math.min(1, (totalArea - insideArea) / totalArea))
  let pct = outsideRatio * 100
  if (pct < 1e-6) {
    pct = 0
  } else if (pct > 100 - 1e-6) {
    pct = 100
  }
  return { outOfBoundsPercentage: roundHalfUp2(pct), minYCm }
}

export function getSurfaceCalibration(
  surfaceConfig: GarmentSurfaceConfig | null | undefined,
  surface: SurfaceName,
): SurfaceCalibration | null {
  if (!surfaceConfig || surfaceConfig.calibration_status === 'uncalibrated') {
    return null
  }
  const entry = surfaceConfig.surfaces?.[surface]
  if (
    !entry ||
    typeof entry.printable_width_cm !== 'number' ||
    typeof entry.printable_height_cm !== 'number' ||
    entry.printable_width_cm <= 0 ||
    entry.printable_height_cm <= 0
  ) {
    return null
  }
  return entry
}

export function getLowResolutionDpiThreshold(
  surfaceConfig: GarmentSurfaceConfig | null | undefined,
): number | null {
  const threshold = surfaceConfig?.print_validation?.low_resolution_dpi_threshold
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0) {
    return null
  }
  return threshold
}

/**
 * Pure derived selector computing DPI, low-res warning, out-of-bounds %, and garment offsets.
 */
export function evaluateSurfaceValidation(
  placement: SurfacePlacementState | null,
  surface: SurfaceName,
  surfaceConfig: GarmentSurfaceConfig | null | undefined,
): DerivedSurfaceValidation | null {
  if (!placement) {
    return null
  }

  const normW = normalizeDimensionCm(placement.widthCm) ?? MIN_DIMENSION_CM
  const normH = normalizeDimensionCm(placement.heightCm) ?? MIN_DIMENSION_CM
  const normRot = normalizeRotationDeg(placement.rotation)

  const hDpiUnrounded = (placement.pixelWidth * CM_PER_INCH) / normW
  const vDpiUnrounded = (placement.pixelHeight * CM_PER_INCH) / normH
  const effDpiUnrounded = Math.min(hDpiUnrounded, vDpiUnrounded)

  const warnings: string[] = []
  const threshold = getLowResolutionDpiThreshold(surfaceConfig)
  let lowResolutionWarning: boolean | null = null
  if (threshold === null) {
    warnings.push('DPI_THRESHOLD_UNCONFIGURED')
  } else {
    lowResolutionWarning = effDpiUnrounded < threshold
    if (lowResolutionWarning) {
      warnings.push('LOW_RESOLUTION')
    }
  }

  const cal = getSurfaceCalibration(surfaceConfig, surface)
  const calibrationStatus = surfaceConfig?.calibration_status ?? 'uncalibrated'
  let outOfBoundsPercentage: number | null = null
  let referenceOffsetsCm: ReferenceOffsetsCm | null = null

  if (!cal) {
    warnings.push('CALIBRATION_UNAVAILABLE')
  } else {
    const { outOfBoundsPercentage: oob, minYCm } =
      computeRotatedOutOfBoundsPercentage({
        positionX: placement.x,
        positionY: placement.y,
        widthCm: normW,
        heightCm: normH,
        rotationDeg: normRot,
        printableWidthCm: cal.printable_width_cm,
        printableHeightCm: cal.printable_height_cm,
      })
    outOfBoundsPercentage = oob
    if (oob > 0) {
      warnings.push('OUT_OF_BOUNDS')
    }

    if (cal.reference_point) {
      const originY = cal.reference_point.origin_offset_y_cm
      const centerX = cal.reference_point.center_x_cm
      referenceOffsetsCm = {
        referenceName: cal.reference_point.name,
        referenceLabel: cal.reference_point.label,
        topFromReferenceCm: roundHalfUp2(originY + minYCm),
        centerFromReferenceCm: roundHalfUp2(
          originY + placement.y * cal.printable_height_cm,
        ),
        horizontalFromCenterCm: roundHalfUp2(
          placement.x * cal.printable_width_cm - centerX,
        ),
      }
    }
  }

  return {
    horizontalDpi: roundHalfUp2(hDpiUnrounded),
    verticalDpi: roundHalfUp2(vDpiUnrounded),
    effectiveDpi: roundHalfUp2(effDpiUnrounded),
    lowResolutionWarning,
    outOfBoundsPercentage,
    referenceOffsetsCm,
    warnings,
    calibrationAvailable: cal !== null,
    calibrationStatus,
  }
}

/**
 * Compute sensible default physical dimensions (cm) fitting inside a surface when artwork is first uploaded.
 */
export function computeInitialPlacementSizeCm(
  pixelWidth: number,
  pixelHeight: number,
  surface: SurfaceName,
  surfaceConfig: GarmentSurfaceConfig | null | undefined,
): { widthCm: number; heightCm: number } {
  const cal = getSurfaceCalibration(surfaceConfig, surface)
  const printableW = cal ? cal.printable_width_cm : surface.includes('sleeve') ? 10 : 30
  const printableH = cal ? cal.printable_height_cm : surface.includes('sleeve') ? 10 : 40

  const targetMaxW = printableW * 0.65
  const targetMaxH = printableH * 0.55
  const aspect = pixelWidth / Math.max(1, pixelHeight)

  let widthCm = targetMaxW
  let heightCm = widthCm / aspect
  if (heightCm > targetMaxH) {
    heightCm = targetMaxH
    widthCm = heightCm * aspect
  }

  return {
    widthCm: normalizeDimensionCm(widthCm) ?? 10,
    heightCm: normalizeDimensionCm(heightCm) ?? 10,
  }
}
