/**
 * Canonical physical garment calibration, S–XXL provisional size chart, planar garment
 * outlines (in cm), and 3D size-parameter extraction shared across the 2D Precision Editor,
 * Live Physical Measurement engine, and 3D GarmentViewer.
 *
 * All dimensions represent FLAT GARMENT MEASUREMENTS (cm) laid flat on a table
 * (flat chest width pit-to-pit — NOT body chest circumference) and are clearly marked
 * as provisional software-prototyping calibration, not manufacturer-certified specs.
 */

import type { GarmentRecord, GarmentSurfaceConfig, SurfaceName } from '../types/api.ts'
import type { Garment3DSizeParams } from './tshirtGeometry.ts'
import { getSurfaceCalibration } from './printValidation.ts'

export type GarmentSizeCode = 'S' | 'M' | 'L' | 'XL' | 'XXL'

export const GARMENT_SIZE_ORDER: readonly GarmentSizeCode[] = ['S', 'M', 'L', 'XL', 'XXL']

export interface GarmentSizeDimensionsCm {
  size: GarmentSizeCode
  /** Flat garment chest width (pit-to-pit), cm — NOT circumference. */
  chestWidthCm: number
  /** High-point shoulder (HPS) to bottom hem length, cm. */
  bodyLengthCm: number
  /** Outer shoulder seam to outer shoulder seam width, cm. */
  shoulderWidthCm: number
  /** Outer sleeve length from shoulder seam to cuff hem, cm. */
  sleeveLengthCm: number
  /** Flat sleeve cuff opening width, cm. */
  sleeveOpeningWidthCm: number
  /** Crew-neck inner collar opening width, cm. */
  collarWidthCm: number
  /** Front crew-neck collar dip below HPS, cm. */
  frontCollarDipCm: number
  /** Back crew-neck collar dip below HPS, cm. */
  backCollarDipCm: number
  /** Vertical armhole depth from shoulder seam to armpit, cm. */
  armholeDropCm: number
  /** Calibrated front printable box + collar offset, cm. */
  frontPrintable: { widthCm: number; heightCm: number; offsetBelowCollarCm: number }
  /** Calibrated back printable box + collar offset, cm. */
  backPrintable: { widthCm: number; heightCm: number; offsetBelowCollarCm: number }
  /** Calibrated sleeve printable box + shoulder seam offset, cm. */
  sleevePrintable: { widthCm: number; heightCm: number; offsetBelowShoulderCm: number }
}

/**
 * Coherent provisional prototype size chart for Classic Crew-Neck T-Shirt (S–XXL).
 * Size M matches existing v1 calibration (51cm flat chest, 72cm body length, 21cm sleeve,
 * 30x40cm front/back, 10x10cm sleeves) verbatim for full backward compatibility.
 */
export const PROVISIONAL_SIZE_CHART: Record<GarmentSizeCode, GarmentSizeDimensionsCm> = {
  S: {
    size: 'S',
    chestWidthCm: 48.0,
    bodyLengthCm: 69.0,
    shoulderWidthCm: 43.5,
    sleeveLengthCm: 20.0,
    sleeveOpeningWidthCm: 16.5,
    collarWidthCm: 17.0,
    frontCollarDipCm: 7.6,
    backCollarDipCm: 2.1,
    armholeDropCm: 22.0,
    frontPrintable: { widthCm: 28.0, heightCm: 38.0, offsetBelowCollarCm: 6.5 },
    backPrintable: { widthCm: 28.0, heightCm: 38.0, offsetBelowCollarCm: 5.5 },
    sleevePrintable: { widthCm: 9.5, heightCm: 9.5, offsetBelowShoulderCm: 4.5 },
  },
  M: {
    size: 'M',
    chestWidthCm: 51.0,
    bodyLengthCm: 72.0,
    shoulderWidthCm: 46.0,
    sleeveLengthCm: 21.0,
    sleeveOpeningWidthCm: 17.5,
    collarWidthCm: 17.8,
    frontCollarDipCm: 8.0,
    backCollarDipCm: 2.2,
    armholeDropCm: 23.0,
    frontPrintable: { widthCm: 30.0, heightCm: 40.0, offsetBelowCollarCm: 7.0 },
    backPrintable: { widthCm: 30.0, heightCm: 40.0, offsetBelowCollarCm: 6.0 },
    sleevePrintable: { widthCm: 10.0, heightCm: 10.0, offsetBelowShoulderCm: 5.0 },
  },
  L: {
    size: 'L',
    chestWidthCm: 54.0,
    bodyLengthCm: 75.0,
    shoulderWidthCm: 48.5,
    sleeveLengthCm: 22.0,
    sleeveOpeningWidthCm: 18.5,
    collarWidthCm: 18.6,
    frontCollarDipCm: 8.4,
    backCollarDipCm: 2.3,
    armholeDropCm: 24.0,
    frontPrintable: { widthCm: 32.0, heightCm: 42.0, offsetBelowCollarCm: 7.5 },
    backPrintable: { widthCm: 32.0, heightCm: 42.0, offsetBelowCollarCm: 6.5 },
    sleevePrintable: { widthCm: 10.5, heightCm: 10.5, offsetBelowShoulderCm: 5.5 },
  },
  XL: {
    size: 'XL',
    chestWidthCm: 57.0,
    bodyLengthCm: 78.0,
    shoulderWidthCm: 51.0,
    sleeveLengthCm: 23.0,
    sleeveOpeningWidthCm: 19.5,
    collarWidthCm: 19.4,
    frontCollarDipCm: 8.8,
    backCollarDipCm: 2.4,
    armholeDropCm: 25.0,
    frontPrintable: { widthCm: 34.0, heightCm: 44.0, offsetBelowCollarCm: 8.0 },
    backPrintable: { widthCm: 34.0, heightCm: 44.0, offsetBelowCollarCm: 7.0 },
    sleevePrintable: { widthCm: 11.0, heightCm: 11.0, offsetBelowShoulderCm: 5.8 },
  },
  XXL: {
    size: 'XXL',
    chestWidthCm: 60.0,
    bodyLengthCm: 81.0,
    shoulderWidthCm: 53.5,
    sleeveLengthCm: 24.0,
    sleeveOpeningWidthCm: 20.5,
    collarWidthCm: 20.2,
    frontCollarDipCm: 9.2,
    backCollarDipCm: 2.5,
    armholeDropCm: 26.0,
    frontPrintable: { widthCm: 36.0, heightCm: 46.0, offsetBelowCollarCm: 8.5 },
    backPrintable: { widthCm: 36.0, heightCm: 46.0, offsetBelowCollarCm: 7.5 },
    sleevePrintable: { widthCm: 11.5, heightCm: 11.5, offsetBelowShoulderCm: 6.0 },
  },
}

export function normalizeGarmentSizeCode(size: string | null | undefined): GarmentSizeCode {
  const upper = (size ?? 'M').trim().toUpperCase()
  if (upper === 'S' || upper === 'M' || upper === 'L' || upper === 'XL' || upper === 'XXL') {
    return upper
  }
  return 'M'
}

function readNum(obj: Record<string, unknown> | undefined, key: string, fallback: number): number {
  const raw = obj?.[key]
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : fallback
}

export interface ResolvedGarmentPhysicalProfile {
  size: GarmentSizeCode
  calibrationAvailable: boolean
  calibrationStatus: 'uncalibrated' | 'provisional' | 'calibrated'
  dims: GarmentSizeDimensionsCm
}

/**
 * Resolve authoritative physical garment dimensions from a GarmentRecord's surface_config,
 * falling back cleanly to the matching size chart entry only for missing optional sub-fields.
 * Marks `calibrationAvailable: false` honestly when calibration_status === 'uncalibrated'.
 */
export function resolveGarmentPhysicalProfile(
  garment: GarmentRecord | null | undefined,
): ResolvedGarmentPhysicalProfile {
  const size = normalizeGarmentSizeCode(garment?.size)
  const base = PROVISIONAL_SIZE_CHART[size]
  const cfg = garment?.surface_config
  const status = cfg?.calibration_status ?? 'provisional'

  if (cfg && status === 'uncalibrated') {
    return {
      size,
      calibrationAvailable: false,
      calibrationStatus: 'uncalibrated',
      dims: base,
    }
  }

  const ref = (cfg as Record<string, unknown> | undefined)?.garment_reference as
    | Record<string, unknown>
    | undefined

  const frontCal = getSurfaceCalibration(cfg, 'front')
  const backCal = getSurfaceCalibration(cfg, 'back')
  const sleeveCal = getSurfaceCalibration(cfg, 'left_sleeve')

  const dims: GarmentSizeDimensionsCm = {
    size,
    chestWidthCm: readNum(ref, 'chest_width_cm', base.chestWidthCm),
    bodyLengthCm: readNum(ref, 'body_length_cm', base.bodyLengthCm),
    shoulderWidthCm: readNum(ref, 'shoulder_width_cm', base.shoulderWidthCm),
    sleeveLengthCm: readNum(ref, 'sleeve_length_cm', base.sleeveLengthCm),
    sleeveOpeningWidthCm: readNum(ref, 'sleeve_opening_width_cm', base.sleeveOpeningWidthCm),
    collarWidthCm: readNum(ref, 'collar_width_cm', base.collarWidthCm),
    frontCollarDipCm: readNum(ref, 'front_collar_dip_cm', base.frontCollarDipCm),
    backCollarDipCm: readNum(ref, 'back_collar_dip_cm', base.backCollarDipCm),
    armholeDropCm: readNum(ref, 'armhole_drop_cm', base.armholeDropCm),
    frontPrintable: {
      widthCm: frontCal?.printable_width_cm ?? base.frontPrintable.widthCm,
      heightCm: frontCal?.printable_height_cm ?? base.frontPrintable.heightCm,
      offsetBelowCollarCm:
        frontCal?.reference_point?.origin_offset_y_cm ?? base.frontPrintable.offsetBelowCollarCm,
    },
    backPrintable: {
      widthCm: backCal?.printable_width_cm ?? base.backPrintable.widthCm,
      heightCm: backCal?.printable_height_cm ?? base.backPrintable.heightCm,
      offsetBelowCollarCm:
        backCal?.reference_point?.origin_offset_y_cm ?? base.backPrintable.offsetBelowCollarCm,
    },
    sleevePrintable: {
      widthCm: sleeveCal?.printable_width_cm ?? base.sleevePrintable.widthCm,
      heightCm: sleeveCal?.printable_height_cm ?? base.sleevePrintable.heightCm,
      offsetBelowShoulderCm:
        sleeveCal?.reference_point?.origin_offset_y_cm ??
        base.sleevePrintable.offsetBelowShoulderCm,
    },
  }

  return {
    size,
    calibrationAvailable: Boolean(frontCal || backCal || sleeveCal || !cfg),
    calibrationStatus: status === 'calibrated' ? 'calibrated' : 'provisional',
    dims,
  }
}

/**
 * Convert a GarmentRecord into exact size-specific 3D procedural geometry parameters
 * so S–XXL garments build genuinely proportioned 3D meshes (never uniform scaling).
 */
export function extractGarment3DSizeParams(
  garment: GarmentRecord | null | undefined,
): Garment3DSizeParams {
  const { dims } = resolveGarmentPhysicalProfile(garment)
  return {
    size: dims.size,
    chestWidthCm: dims.chestWidthCm,
    bodyLengthCm: dims.bodyLengthCm,
    shoulderWidthCm: dims.shoulderWidthCm,
    sleeveLengthCm: dims.sleeveLengthCm,
    sleeveOpeningWidthCm: dims.sleeveOpeningWidthCm,
    collarWidthCm: dims.collarWidthCm,
    frontCollarDipCm: dims.frontCollarDipCm,
    backCollarDipCm: dims.backCollarDipCm,
    frontPrint: {
      widthCm: dims.frontPrintable.widthCm,
      heightCm: dims.frontPrintable.heightCm,
      offsetBelowCollarCm: dims.frontPrintable.offsetBelowCollarCm,
    },
    backPrint: {
      widthCm: dims.backPrintable.widthCm,
      heightCm: dims.backPrintable.heightCm,
      offsetBelowCollarCm: dims.backPrintable.offsetBelowCollarCm,
    },
    sleevePrint: {
      widthCm: dims.sleevePrintable.widthCm,
      heightCm: dims.sleevePrintable.heightCm,
      offsetBelowShoulderCm: dims.sleevePrintable.offsetBelowShoulderCm,
    },
  }
}

export interface SurfaceVisualCanvasBoundsCm {
  /** Minimum physical X coordinate (cm, centered at 0) covered by the extended visual texture. */
  minXCm: number
  /** Minimum physical Y coordinate (cm, top = 0 at HPS/shoulder seam) covered by the extended visual texture. */
  minYCm: number
  /** Total physical width (cm) spanned by the extended visual texture (u in [0, 1]). */
  widthCm: number
  /** Total physical height (cm) spanned by the extended visual texture (v in [0, 1]). */
  heightCm: number
}

/**
 * Canonical unwrapped 360-degree sleeve circumference (cm) around mid-sleeve / bicep,
 * derived consistently from the flat sleeve opening width (`2 × flatOpening × 1.04`).
 * Shared across the 3D geodesic sleeve unwrap, 2D unwrapped sleeve editor, and visual mockup.
 */
export function getSleeveWrapCircumferenceCm(
  dims: Pick<GarmentSizeDimensionsCm, 'sleeveOpeningWidthCm'>,
): number {
  return Number((dims.sleeveOpeningWidthCm * 2 * 1.04).toFixed(2))
}

/**
 * Physical cm bounds for the full-garment extended visual artwork texture used by 3D
 * `GarmentViewer` and `tshirtGeometry` UV mapping.
 * - Front/Back torso includes a 2cm transparent safety margin on all 4 sides.
 * - Sleeves span the EXACT 360-degree circumference (`[-halfWrapCm, +halfWrapCm]`) horizontally
 *   so `THREE.RepeatWrapping` joins the underarm seam sub-pixel seamlessly, with a 2cm vertical
 *   safety margin above shoulder cap and below sleeve cuff.
 */
export function getSurfaceVisualCanvasBoundsCm(
  surface: SurfaceName,
  dims: Pick<
    GarmentSizeDimensionsCm,
    'chestWidthCm' | 'bodyLengthCm' | 'sleeveLengthCm' | 'sleeveOpeningWidthCm'
  >,
): SurfaceVisualCanvasBoundsCm {
  if (surface === 'front' || surface === 'back') {
    const halfW = dims.chestWidthCm * 0.56 + 2.0
    return {
      minXCm: -halfW,
      minYCm: -2.0,
      widthCm: halfW * 2,
      heightCm: dims.bodyLengthCm + 4.0,
    }
  }
  const wrapCircCm = getSleeveWrapCircumferenceCm(dims)
  const halfWrapCm = wrapCircCm * 0.5
  return {
    minXCm: -halfWrapCm,
    minYCm: -2.0,
    widthCm: wrapCircCm,
    heightCm: dims.sleeveLengthCm + 4.0,
  }
}

export interface SurfacePlanarGeometryCm {
  surface: SurfaceName
  /** SVG viewBox in exact physical cm: [minX, minY, width, height]. */
  viewBox: { minX: number; minY: number; width: number; height: number }
  /** Printable box rectangle in the exact same physical cm frame. */
  printableRect: { left: number; top: number; width: number; height: number }
  /** Top reference datum Y (collar dip for front/back, shoulder seam = 0 for sleeves). */
  topReferenceY: number
  topReferenceLabel: string
  /** Bottom boundary datum Y (hem for front/back, sleeve cuff for sleeves). */
  bottomBoundaryY: number
  bottomBoundaryLabel: string
  /** Full garment silhouette SVG path (exact physical cm). */
  silhouettePath: string
  /** Exact surface clip path (torso panel without sleeves for front/back; full sleeve for sleeves). */
  surfaceClipPath: string
  /** Collar rib / shoulder-cap detail SVG path. */
  collarOrCapPath: string
  /** Subtle seam & coverstitch SVG paths (shoulder/armscye/hem/cuff). */
  detailPaths: string[]
  /** Unwrapped 360-degree sleeve metadata (only defined for left_sleeve / right_sleeve). */
  sleeveUnwrap?: {
    wrapCircumferenceCm: number
    halfWrapCm: number
    underarmDropCm: number
    leftDirectionLabel: string
    centerDirectionLabel: string
    rightDirectionLabel: string
    seamLabel: string
  }
  /**
   * Evaluate exact planar left and right garment side-edge X coordinates (cm) at a given
   * vertical Y position (cm). For torso surfaces, returns the torso side-seam outline
   * (pit-to-hem); for sleeves, returns the unwrapped 360° sleeve boundary (bell cap -> underarm seam).
   */
  getSideEdgesAtY: (yCm: number) => { leftX: number; rightX: number }
}

/**
 * Construct the exact planar physical-cm geometry for Front, Back, Left Sleeve, or Right Sleeve.
 *
 * Coordinate frame:
 * - X = 0 cm is the garment (or sleeve) vertical centerline; -X is viewer-left, +X is viewer-right.
 * - Y = 0 cm is high-point shoulder (torso) or shoulder seam (sleeve); +Y increases downward.
 */
export function buildSurfacePlanarGeometryCm(
  surface: SurfaceName,
  dims: GarmentSizeDimensionsCm,
  surfaceConfig?: GarmentSurfaceConfig | null,
): SurfacePlanarGeometryCm {
  const cal = getSurfaceCalibration(surfaceConfig, surface)

  if (surface === 'front' || surface === 'back') {
    const isFront = surface === 'front'
    const halfChest = dims.chestWidthCm * 0.5
    const halfShoulder = dims.shoulderWidthCm * 0.5
    const halfCollar = dims.collarWidthCm * 0.5
    const bodyLen = dims.bodyLengthCm
    const collarDip = isFront ? dims.frontCollarDipCm : dims.backCollarDipCm
    const shoulderDrop = 4.2 // natural anatomical shoulder slope drop from HPS to acromion
    const armholeY = dims.armholeDropCm

    // Hanging short sleeve outer projection in flat garment cm
    const sleeveOutDx = dims.sleeveLengthCm * 0.64
    const sleeveOutDy = dims.sleeveLengthCm * 0.78
    const outerCuffX = halfShoulder + sleeveOutDx
    const outerCuffY = shoulderDrop + sleeveOutDy
    // Cuff line perpendicular to sleeve slope (~sleeveOpeningWidthCm flat width)
    const cuffLen = dims.sleeveOpeningWidthCm * 0.88
    const innerCuffX = outerCuffX - cuffLen * 0.72
    const innerCuffY = outerCuffY + cuffLen * 0.54

    // Subtle tailored waist curve (~0.7cm ease at mid-waist, relaxing cleanly to bottom hem)
    const waistY = armholeY + (bodyLen - armholeY) * 0.48
    const halfWaist = halfChest - 0.7
    const halfHem = halfChest + 0.2

    const silhouettePath = [
      `M ${(-halfCollar).toFixed(2)} 0`,
      `Q 0 ${(collarDip * 1.48).toFixed(2)} ${halfCollar.toFixed(2)} 0`,
      `L ${halfShoulder.toFixed(2)} ${shoulderDrop.toFixed(2)}`,
      `L ${outerCuffX.toFixed(2)} ${outerCuffY.toFixed(2)}`,
      `L ${innerCuffX.toFixed(2)} ${innerCuffY.toFixed(2)}`,
      `L ${halfChest.toFixed(2)} ${armholeY.toFixed(2)}`,
      `Q ${halfWaist.toFixed(2)} ${waistY.toFixed(2)} ${halfHem.toFixed(2)} ${bodyLen.toFixed(2)}`,
      `Q 0 ${(bodyLen + 0.9).toFixed(2)} ${(-halfHem).toFixed(2)} ${bodyLen.toFixed(2)}`,
      `Q ${(-halfWaist).toFixed(2)} ${waistY.toFixed(2)} ${(-halfChest).toFixed(2)} ${armholeY.toFixed(2)}`,
      `L ${(-innerCuffX).toFixed(2)} ${innerCuffY.toFixed(2)}`,
      `L ${(-outerCuffX).toFixed(2)} ${outerCuffY.toFixed(2)}`,
      `L ${(-halfShoulder).toFixed(2)} ${shoulderDrop.toFixed(2)}`,
      'Z',
    ].join(' ')

    // Exact front/back torso surface clip path bounded by neckline, shoulder seams, set-in armhole
    // seams, side seams, and bottom hem (prevents torso artwork from visually bleeding onto sleeves).
    const surfaceClipPath = [
      `M ${(-halfCollar).toFixed(2)} 0`,
      `Q 0 ${(collarDip * 1.48).toFixed(2)} ${halfCollar.toFixed(2)} 0`,
      `L ${halfShoulder.toFixed(2)} ${shoulderDrop.toFixed(2)}`,
      `Q ${(halfChest - 1.8).toFixed(2)} ${((shoulderDrop + armholeY) * 0.54).toFixed(2)} ${halfChest.toFixed(2)} ${armholeY.toFixed(2)}`,
      `Q ${halfWaist.toFixed(2)} ${waistY.toFixed(2)} ${halfHem.toFixed(2)} ${bodyLen.toFixed(2)}`,
      `Q 0 ${(bodyLen + 0.9).toFixed(2)} ${(-halfHem).toFixed(2)} ${bodyLen.toFixed(2)}`,
      `Q ${(-halfWaist).toFixed(2)} ${waistY.toFixed(2)} ${(-halfChest).toFixed(2)} ${armholeY.toFixed(2)}`,
      `Q ${(-halfChest + 1.8).toFixed(2)} ${((shoulderDrop + armholeY) * 0.54).toFixed(2)} ${(-halfShoulder).toFixed(2)} ${shoulderDrop.toFixed(2)}`,
      'Z',
    ].join(' ')

    // Ribbed crew-neck collar band outline (~2.1cm wide)
    const ribOuterHalf = halfCollar + 1.1
    const ribOuterDip = collarDip + 2.1
    const collarOrCapPath = [
      `M ${(-halfCollar).toFixed(2)} 0`,
      `Q 0 ${(collarDip * 1.48).toFixed(2)} ${halfCollar.toFixed(2)} 0`,
      `L ${ribOuterHalf.toFixed(2)} 0.6`,
      `Q 0 ${(ribOuterDip * 1.44).toFixed(2)} ${(-ribOuterHalf).toFixed(2)} 0.6`,
      'Z',
    ].join(' ')

    // Tailored set-in armscye seams, double-needle bottom hem coverstitch, and sleeve cuff coverstitch
    const detailPaths = [
      // Left & right set-in armhole seams
      `M ${(-halfShoulder).toFixed(2)} ${shoulderDrop.toFixed(2)} Q ${(-halfChest + 1.8).toFixed(2)} ${((shoulderDrop + armholeY) * 0.54).toFixed(2)} ${(-halfChest).toFixed(2)} ${armholeY.toFixed(2)}`,
      `M ${halfShoulder.toFixed(2)} ${shoulderDrop.toFixed(2)} Q ${(halfChest - 1.8).toFixed(2)} ${((shoulderDrop + armholeY) * 0.54).toFixed(2)} ${halfChest.toFixed(2)} ${armholeY.toFixed(2)}`,
      // Twin bottom hem coverstitch line (~2cm above bottom hem)
      `M ${(-halfHem + 0.3).toFixed(2)} ${(bodyLen - 2.0).toFixed(2)} Q 0 ${(bodyLen - 1.2).toFixed(2)} ${(halfHem - 0.3).toFixed(2)} ${(bodyLen - 2.0).toFixed(2)}`,
      // Back collar top rim visible inside front neckline
      ...(isFront
        ? [
            `M ${(-halfCollar + 0.6).toFixed(2)} 0.4 Q 0 ${(dims.backCollarDipCm * 1.45).toFixed(2)} ${(halfCollar - 0.6).toFixed(2)} 0.4`,
          ]
        : []),
    ]

    const printW = cal?.printable_width_cm ?? (isFront ? dims.frontPrintable.widthCm : dims.backPrintable.widthCm)
    const printH = cal?.printable_height_cm ?? (isFront ? dims.frontPrintable.heightCm : dims.backPrintable.heightCm)
    const collarOffset =
      cal?.reference_point?.origin_offset_y_cm ??
      (isFront ? dims.frontPrintable.offsetBelowCollarCm : dims.backPrintable.offsetBelowCollarCm)

    const printableRect = {
      left: -printW * 0.5,
      top: collarDip + collarOffset,
      width: printW,
      height: printH,
    }

    // Exact planar horizontal torso side-edge evaluation at any Y in [0, bodyLen].
    // Above the armhole, follows the sloped shoulder line cleanly; below the armhole,
    // evaluates the exact quadratic Bézier side seam curve from armpit -> waist -> hem.
    const getSideEdgesAtY = (yCm: number): { leftX: number; rightX: number } => {
      if (yCm <= shoulderDrop) {
        const t = Math.max(0, Math.min(1, yCm / Math.max(0.1, shoulderDrop)))
        const halfW = halfCollar + (halfShoulder - halfCollar) * t
        return { leftX: -halfW, rightX: halfW }
      }
      if (yCm <= armholeY) {
        const t = (yCm - shoulderDrop) / Math.max(0.1, armholeY - shoulderDrop)
        // Smooth torso chest boundary curving from outer shoulder seam to pit seam
        const halfW = halfShoulder + (halfChest - halfShoulder) * t
        return { leftX: -halfW, rightX: halfW }
      }
      const t = Math.max(0, Math.min(1, (yCm - armholeY) / Math.max(0.1, bodyLen - armholeY)))
      const omt = 1 - t
      const halfW = omt * omt * halfChest + 2 * omt * t * halfWaist + t * t * halfHem
      return { leftX: -halfW, rightX: halfW }
    }

    const padX = 11.0
    const padTop = 7.5
    const padBottom = 10.5
    const minX = -(outerCuffX + padX)
    const width = (outerCuffX + padX) * 2
    const minY = -padTop
    const height = bodyLen + padTop + padBottom

    return {
      surface,
      viewBox: { minX, minY, width, height },
      printableRect,
      topReferenceY: collarDip,
      topReferenceLabel: isFront ? 'Front Collar' : 'Back Collar',
      bottomBoundaryY: bodyLen,
      bottomBoundaryLabel: 'Bottom Hem',
      silhouettePath,
      surfaceClipPath,
      collarOrCapPath,
      detailPaths,
      getSideEdgesAtY,
    }
  }

  // Unwrapped 360-degree tailor's flat set-in sleeve pattern (Left or Right Sleeve)
  // X = 0 is the outer sleeve crest; X = ±halfWrapCm are the matching left & right underarm seam edges
  // that join seamlessly in 3D. Y = 0 is the shoulder cap crest; Y = sleeveLengthCm is the horizontal cuff.
  const sleeveLen = dims.sleeveLengthCm
  const wrapCircCm = getSleeveWrapCircumferenceCm(dims)
  const halfWrapCm = wrapCircCm * 0.5
  const halfCuffCircCm = dims.sleeveOpeningWidthCm // full cuff circumference = 2 * flat sleeveOpeningWidthCm
  const underarmDropCm = Number((sleeveLen * 0.47).toFixed(2))
  const isLeftSleeve = surface === 'left_sleeve'

  // Smooth bell-shaped set-in sleeve cap curve from left underarm seam -> shoulder crest -> right underarm seam
  const silhouettePath = [
    `M ${(-halfWrapCm).toFixed(2)} ${underarmDropCm.toFixed(2)}`,
    `C ${(-halfWrapCm * 0.66).toFixed(2)} ${underarmDropCm.toFixed(2)}, ${(-halfWrapCm * 0.42).toFixed(2)} 0.00, 0.00 0.00`,
    `C ${(halfWrapCm * 0.42).toFixed(2)} 0.00, ${(halfWrapCm * 0.66).toFixed(2)} ${underarmDropCm.toFixed(2)}, ${halfWrapCm.toFixed(2)} ${underarmDropCm.toFixed(2)}`,
    `L ${halfCuffCircCm.toFixed(2)} ${sleeveLen.toFixed(2)}`,
    `L ${(-halfCuffCircCm).toFixed(2)} ${sleeveLen.toFixed(2)}`,
    'Z',
  ].join(' ')

  const collarOrCapPath = [
    `M ${(-halfWrapCm).toFixed(2)} ${underarmDropCm.toFixed(2)}`,
    `C ${(-halfWrapCm * 0.66).toFixed(2)} ${underarmDropCm.toFixed(2)}, ${(-halfWrapCm * 0.42).toFixed(2)} 0.00, 0.00 0.00`,
    `C ${(halfWrapCm * 0.42).toFixed(2)} 0.00, ${(halfWrapCm * 0.66).toFixed(2)} ${underarmDropCm.toFixed(2)}, ${halfWrapCm.toFixed(2)} ${underarmDropCm.toFixed(2)}`,
  ].join(' ')

  const quarterX = halfWrapCm * 0.5
  const quarterCapY = underarmDropCm * 0.5
  const detailPaths = [
    // Subtle front/back circumferential fold-line guides at ±90° (±halfWrap/2)
    `M ${(-quarterX).toFixed(2)} ${quarterCapY.toFixed(2)} L ${(-quarterX * 0.96).toFixed(2)} ${sleeveLen.toFixed(2)}`,
    `M ${quarterX.toFixed(2)} ${quarterCapY.toFixed(2)} L ${(quarterX * 0.96).toFixed(2)} ${sleeveLen.toFixed(2)}`,
    // Subtle twin double-needle cuff coverstitch (~1.8cm above sleeve cuff)
    `M ${(-halfCuffCircCm - 0.1).toFixed(2)} ${(sleeveLen - 1.8).toFixed(2)} L ${(halfCuffCircCm + 0.1).toFixed(2)} ${(sleeveLen - 1.8).toFixed(2)}`,
  ]

  const printW = cal?.printable_width_cm ?? dims.sleevePrintable.widthCm
  const printH = cal?.printable_height_cm ?? dims.sleevePrintable.heightCm
  const shoulderOffset =
    cal?.reference_point?.origin_offset_y_cm ?? dims.sleevePrintable.offsetBelowShoulderCm

  const printableRect = {
    left: -printW * 0.5,
    top: shoulderOffset,
    width: printW,
    height: printH,
  }

  // Exact unwrapped sleeve lateral edge X at vertical Y (bell-cap shoulder slope above underarmDropCm;
  // gently tapered underarm seam edges below underarmDropCm).
  const getSideEdgesAtY = (yCm: number): { leftX: number; rightX: number } => {
    if (yCm <= 0) {
      return { leftX: 0, rightX: 0 }
    }
    if (yCm < underarmDropCm) {
      const frac = Math.max(0, Math.min(1, yCm / Math.max(0.1, underarmDropCm)))
      // Smooth S-curve inverse matching the bell-shaped cubic Bézier shoulder cap
      const halfW = halfWrapCm * Math.pow(frac, 0.52)
      return { leftX: -halfW, rightX: halfW }
    }
    const t = Math.max(
      0,
      Math.min(1, (yCm - underarmDropCm) / Math.max(0.1, sleeveLen - underarmDropCm)),
    )
    const halfW = halfWrapCm + (halfCuffCircCm - halfWrapCm) * t
    return { leftX: -halfW, rightX: halfW }
  }

  const padX = 9.0
  const padTop = 7.0
  const padBottom = 8.5
  const minX = -(halfWrapCm + padX)
  const width = (halfWrapCm + padX) * 2
  const minY = -padTop
  const height = sleeveLen + padTop + padBottom

  return {
    surface,
    viewBox: { minX, minY, width, height },
    printableRect,
    topReferenceY: 0,
    topReferenceLabel: 'Shoulder Seam',
    bottomBoundaryY: sleeveLen,
    bottomBoundaryLabel: 'Sleeve Cuff',
    silhouettePath,
    surfaceClipPath: silhouettePath,
    collarOrCapPath,
    detailPaths,
    sleeveUnwrap: {
      wrapCircumferenceCm: wrapCircCm,
      halfWrapCm,
      underarmDropCm,
      leftDirectionLabel: isLeftSleeve ? '← Front' : '← Back',
      centerDirectionLabel: 'Outer Center',
      rightDirectionLabel: isLeftSleeve ? 'Back →' : 'Front →',
      seamLabel: 'Seam',
    },
    getSideEdgesAtY,
  }
}
