/**
 * Full Garment-Shaped Precision 2D Editor with Live Physical Centimetre Measurements.
 *
 * - Renders the full proportionally calibrated garment silhouette (Front, Back, Left Sleeve,
 *   Right Sleeve) in exact physical cm coordinates using the selected garment colour and size.
 * - Artwork renders directly on the garment via the shared CORS-safe `useArtworkAsset` cache
 *   with crisp loading shimmer and error/retry recovery (never a broken-image placeholder).
 * - Displays live architectural CAD-style dimension lines, arrowheads, extension ticks, and
 *   readable cm pill labels around the artwork continuously during drag, resize, rotation,
 *   numeric edits, Fit/Center, keyboard nudging, size switching, and undo/redo.
 * - Includes display toggles (Measurements, Print Area, Guides), editor zoom (75%–240% + Fit),
 *   and an Expand Editor modal for high-precision full-workspace customization.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import type { SurfaceName } from '../types/api.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import { useArtworkAsset } from '../utils/artworkAssetCache.ts'
import {
  buildSurfacePlanarGeometryCm,
  resolveGarmentPhysicalProfile,
} from '../utils/garmentCalibration.ts'
import { computePlanarArtworkMeasurements } from '../utils/garmentMeasurements.ts'
import type { PlanarArtworkMeasurements } from '../utils/garmentMeasurements.ts'
import {
  evaluateSurfaceValidation,
  normalizeDimensionCm,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'
import {
  CenterIcon,
  CloseIcon,
  FitIcon,
  LockIcon,
  RotateResetIcon,
  ZoomInIcon,
} from './Icons.tsx'

type CornerHandle = 'nw' | 'ne' | 'sw' | 'se'

const CENTER_SNAP_THRESHOLD = 0.025
const NUDGE_STEP = 0.005
const NUDGE_STEP_LARGE = 0.025
const MIN_ZOOM = 0.8
const MAX_ZOOM = 2.4

type ActiveGesture =
  | {
      kind: 'drag'
      surface: SurfaceName
      startClientX: number
      startClientY: number
      startX: number
      startY: number
    }
  | {
      kind: 'resize'
      surface: SurfaceName
      corner: CornerHandle
      startClientX: number
      startClientY: number
      startWidthCm: number
      startHeightCm: number
      aspectRatioLocked: boolean
    }
  | {
      kind: 'rotate'
      surface: SurfaceName
      centerClientX: number
      centerClientY: number
    }

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) {
    return false
  }
  const r = Number.parseInt(clean.slice(0, 2), 16)
  const g = Number.parseInt(clean.slice(2, 4), 16)
  const b = Number.parseInt(clean.slice(4, 6), 16)
  return (r * 0.299 + g * 0.587 + b * 0.114) < 128
}

interface DimensionOverlayProps {
  measurements: PlanarArtworkMeasurements
  isExpanded: boolean
  markerPrefix: string
}

/**
 * Architectural SVG physical measurement annotations rendered directly in the exact same
 * physical-cm viewBox as the garment outline and artwork.
 */
function LiveMeasurementOverlay({
  measurements,
  isExpanded,
  markerPrefix,
}: DimensionOverlayProps) {
  const { bbox, planarGeometry } = measurements
  const isSleeve = measurements.surface.includes('sleeve')
  const scaleUnit = isSleeve ? 0.64 : 1.0
  const fontSize = (isExpanded ? 2.05 : 2.35) * scaleUnit
  const strokeW = (isExpanded ? 0.21 : 0.25) * scaleUnit
  const pillH = fontSize * 1.52
  const pillPadX = fontSize * 0.62

  const estimatePillW = (text: string) => text.length * fontSize * 0.60 + pillPadX * 2

  const renderDimensionLine = (params: {
    key: string
    testId: string
    x1: number
    y1: number
    x2: number
    y2: number
    label: string
    negative?: boolean
    pillX?: number
    pillY?: number
  }) => {
    const color = params.negative ? '#e11d48' : '#0284c7'
    const midX = (params.x1 + params.x2) * 0.5
    const midY = (params.y1 + params.y2) * 0.5
    const labelX = params.pillX ?? midX
    const labelY = params.pillY ?? midY
    const estWidth = estimatePillW(params.label)
    const markerId = params.negative ? `${markerPrefix}-arrow-warn` : `${markerPrefix}-arrow-ok`
    const dist = Math.hypot(params.x2 - params.x1, params.y2 - params.y1)
    const showArrows = dist > fontSize * 1.5
    const shifted = Math.hypot(labelX - midX, labelY - midY) > pillH * 0.85

    return (
      <g key={params.key} data-testid={params.testId}>
        <line
          x1={params.x1}
          y1={params.y1}
          x2={params.x2}
          y2={params.y2}
          stroke={color}
          strokeWidth={strokeW}
          strokeDasharray={params.negative ? `${strokeW * 3} ${strokeW * 2}` : undefined}
          markerStart={showArrows ? `url(#${markerId})` : undefined}
          markerEnd={showArrows ? `url(#${markerId})` : undefined}
        />
        {shifted && (
          <line
            x1={midX}
            y1={midY}
            x2={labelX}
            y2={labelY}
            stroke={color}
            strokeOpacity="0.65"
            strokeWidth={strokeW * 0.75}
            strokeDasharray={`${strokeW * 2} ${strokeW * 1.6}`}
          />
        )}
        <rect
          x={labelX - estWidth * 0.5}
          y={labelY - pillH * 0.5}
          width={estWidth}
          height={pillH}
          rx={pillH * 0.45}
          fill={params.negative ? '#be123c' : '#0f172a'}
          fillOpacity="0.92"
          stroke="#ffffff"
          strokeOpacity="0.58"
          strokeWidth={strokeW * 0.6}
        />
        <text
          x={labelX}
          y={labelY}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#ffffff"
          fontSize={fontSize}
          fontWeight="600"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {params.label}
        </text>
      </g>
    )
  }

  const topRefY = planarGeometry.topReferenceY
  const bottomY = planarGeometry.bottomBoundaryY
  const leftEdgeX = measurements.garmentLeftEdgeAtCenterX
  const rightEdgeX = measurements.garmentRightEdgeAtCenterX

  const topGuideX = measurements.centerXCm
  const sideGuideY = measurements.centerYCm
  const extTick = 1.35 * scaleUnit

  // Collision-aware label placement across small, normal, oversized, and rotated artwork:
  // 1. Top collar/shoulder label: shift cleanly above/beside datum when clearance is tight or negative
  const topLabel = `${measurements.fromTopReferenceCm.toFixed(1)} cm`
  const topLabelW = estimatePillW(topLabel)
  const topTight = measurements.fromTopReferenceCm < pillH * 2.1
  const topPillX = topTight
    ? topGuideX + (topGuideX > 0 ? -(topLabelW * 0.5 + 1.8 * scaleUnit) : topLabelW * 0.5 + 1.8 * scaleUnit)
    : topGuideX
  const topPillY = topTight
    ? Math.min(topRefY, bbox.top) - pillH * 0.85
    : (topRefY + bbox.top) * 0.5

  // 2. Left & right side-edge labels: push outside garment margin whenever clearance is tight or negative,
  //    clamped strictly inside the SVG viewBox so labels never clip off the edges when crossing the sleeve seam
  const viewMinX = planarGeometry.viewBox.minX
  const viewMaxX = planarGeometry.viewBox.minX + planarGeometry.viewBox.width
  const leftLabel = `${measurements.fromLeftEdgeCm.toFixed(1)}`
  const leftLabelW = estimatePillW(leftLabel)
  const leftTight = measurements.fromLeftEdgeCm < leftLabelW + 2.0 * scaleUnit
  const rawLeftPillX = leftTight
    ? Math.min(leftEdgeX, bbox.left) - leftLabelW * 0.5 - 1.4 * scaleUnit
    : (leftEdgeX + bbox.left) * 0.5
  const leftPillX = Math.max(
    viewMinX + leftLabelW * 0.5 + 0.8 * scaleUnit,
    Math.min(viewMaxX - leftLabelW * 0.5 - 0.8 * scaleUnit, rawLeftPillX),
  )

  const rightLabel = `${measurements.fromRightEdgeCm.toFixed(1)}`
  const rightLabelW = estimatePillW(rightLabel)
  const rightTight = measurements.fromRightEdgeCm < rightLabelW + 2.0 * scaleUnit
  const rawRightPillX = rightTight
    ? Math.max(rightEdgeX, bbox.right) + rightLabelW * 0.5 + 1.4 * scaleUnit
    : (bbox.right + rightEdgeX) * 0.5
  const rightPillX = Math.max(
    viewMinX + rightLabelW * 0.5 + 0.8 * scaleUnit,
    Math.min(viewMaxX - rightLabelW * 0.5 - 0.8 * scaleUnit, rawRightPillX),
  )

  // 3. Artwork physical W × H pill + Bottom hem/cuff pill: guarantee vertical separation so pills never collide
  const sizeBadgeText = measurements.isRotated
    ? isExpanded
      ? `${measurements.intrinsicWidthCm.toFixed(1)}×${measurements.intrinsicHeightCm.toFixed(1)} cm (box ${bbox.width.toFixed(1)}×${bbox.height.toFixed(1)})`
      : `${measurements.intrinsicWidthCm.toFixed(1)}×${measurements.intrinsicHeightCm.toFixed(1)} · box ${bbox.width.toFixed(1)}×${bbox.height.toFixed(1)}`
    : `${measurements.intrinsicWidthCm.toFixed(1)} × ${measurements.intrinsicHeightCm.toFixed(1)} cm`
  const sizeBadgeW = sizeBadgeText.length * fontSize * 0.55 + pillPadX * 2.0

  const bottomLabel = `${measurements.fromBottomBoundaryCm.toFixed(1)} cm`
  const bottomLabelW = estimatePillW(bottomLabel)
  const bottomRoom = bottomY - bbox.bottom
  const bottomTight = bottomRoom < pillH * 2.9

  const sizeBadgeY = bottomTight
    ? Math.max(bottomY, bbox.bottom) + (isSleeve ? pillH * 2.15 : pillH * 1.05)
    : bbox.bottom + pillH * 0.82

  const bottomPillX = bottomTight
    ? topGuideX + (topGuideX > 0 ? -(bottomLabelW * 0.5 + 1.8 * scaleUnit) : bottomLabelW * 0.5 + 1.8 * scaleUnit)
    : topGuideX
  const bottomPillY = bottomTight
    ? bottomY - pillH * 0.72
    : Math.max((bbox.bottom + bottomY) * 0.5, sizeBadgeY + pillH * 1.28)

  // Clamp blue size badge X within the SVG viewBox so wide rotated labels never clip off the edges
  const minBadgeX = viewMinX + sizeBadgeW * 0.5 + 0.8 * scaleUnit
  const maxBadgeX = viewMaxX - sizeBadgeW * 0.5 - 0.8 * scaleUnit
  const sizeBadgeX = Math.max(minBadgeX, Math.min(maxBadgeX, measurements.centerXCm))

  return (
    <g data-testid="live-measurements-overlay" className="pointer-events-none select-none">
      <defs>
        <marker
          id={`${markerPrefix}-arrow-ok`}
          viewBox="0 0 8 8"
          refX="4"
          refY="4"
          markerWidth="4.2"
          markerHeight="4.2"
          orient="auto-start-reverse"
        >
          <path d="M 1 1.5 L 7 4 L 1 6.5 z" fill="#0284c7" />
        </marker>
        <marker
          id={`${markerPrefix}-arrow-warn`}
          viewBox="0 0 8 8"
          refX="4"
          refY="4"
          markerWidth="4.2"
          markerHeight="4.2"
          orient="auto-start-reverse"
        >
          <path d="M 1 1.5 L 7 4 L 1 6.5 z" fill="#e11d48" />
        </marker>
      </defs>

      {/* Collar / Shoulder Seam Reference Datum Line */}
      <line
        x1={leftEdgeX * 0.55}
        y1={topRefY}
        x2={rightEdgeX * 0.55}
        y2={topRefY}
        stroke="#0284c7"
        strokeOpacity="0.45"
        strokeWidth={strokeW * 0.8}
        strokeDasharray={`${strokeW * 3} ${strokeW * 2.5}`}
      />

      {/* Extension ticks at top reference & bbox edges */}
      <line
        x1={topGuideX - extTick}
        y1={topRefY}
        x2={topGuideX + extTick}
        y2={topRefY}
        stroke="#0284c7"
        strokeWidth={strokeW}
      />
      <line
        x1={leftEdgeX}
        y1={sideGuideY - extTick}
        x2={leftEdgeX}
        y2={sideGuideY + extTick}
        stroke="#0284c7"
        strokeWidth={strokeW}
      />
      <line
        x1={rightEdgeX}
        y1={sideGuideY - extTick}
        x2={rightEdgeX}
        y2={sideGuideY + extTick}
        stroke="#0284c7"
        strokeWidth={strokeW}
      />

      {/* Rotated outer bounding box dashed indicator when artwork is rotated */}
      {measurements.isRotated && (
        <rect
          data-testid="rotated-artwork-bbox"
          x={bbox.left}
          y={bbox.top}
          width={bbox.width}
          height={bbox.height}
          fill="none"
          stroke="#0284c7"
          strokeOpacity="0.55"
          strokeWidth={strokeW * 0.85}
          strokeDasharray={`${strokeW * 3.5} ${strokeW * 2.5}`}
        />
      )}

      {/* 1. Top Reference (Collar / Shoulder) -> Artwork Top */}
      {renderDimensionLine({
        key: 'top-ref',
        testId: 'measure-top-ref',
        x1: topGuideX,
        y1: topRefY,
        x2: topGuideX,
        y2: bbox.top,
        label: topLabel,
        negative: measurements.fromTopReferenceCm < 0,
        pillX: topPillX,
        pillY: topPillY,
      })}

      {/* 2. Left Garment Edge -> Artwork Left */}
      {renderDimensionLine({
        key: 'left-edge',
        testId: 'measure-left-edge',
        x1: leftEdgeX,
        y1: sideGuideY,
        x2: bbox.left,
        y2: sideGuideY,
        label: leftLabel,
        negative: measurements.fromLeftEdgeCm < 0,
        pillX: leftPillX,
        pillY: sideGuideY,
      })}

      {/* 3. Artwork Right -> Right Garment Edge */}
      {renderDimensionLine({
        key: 'right-edge',
        testId: 'measure-right-edge',
        x1: bbox.right,
        y1: sideGuideY,
        x2: rightEdgeX,
        y2: sideGuideY,
        label: rightLabel,
        negative: measurements.fromRightEdgeCm < 0,
        pillX: rightPillX,
        pillY: sideGuideY,
      })}

      {/* 4. Artwork Bottom -> Bottom Hem / Sleeve Cuff */}
      {renderDimensionLine({
        key: 'bottom-edge',
        testId: 'measure-bottom-edge',
        x1: topGuideX,
        y1: bbox.bottom,
        x2: topGuideX,
        y2: bottomY,
        label: bottomLabel,
        negative: measurements.fromBottomBoundaryCm < 0,
        pillX: bottomPillX,
        pillY: bottomPillY,
      })}

      {/* 5. Physical Artwork Dimensions Pill (Intrinsic W × H + Rotated BBox when rotated) */}
      <g data-testid="measure-artwork-size">
        <rect
          x={sizeBadgeX - sizeBadgeW * 0.5}
          y={sizeBadgeY - pillH * 0.5}
          width={sizeBadgeW}
          height={pillH}
          rx={pillH * 0.45}
          fill="#0071e3"
          fillOpacity="0.93"
          stroke="#ffffff"
          strokeOpacity="0.6"
          strokeWidth={strokeW * 0.6}
        />
        <text
          x={sizeBadgeX}
          y={sizeBadgeY}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#ffffff"
          fontSize={fontSize * 0.90}
          fontWeight="600"
          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
        >
          {sizeBadgeText}
        </text>
      </g>
    </g>
  )
}

interface PrecisionGarmentCanvasProps {
  isExpanded: boolean
  zoom: number
  showMeasurements: boolean
  showPrintableArea: boolean
  showGuides: boolean
  onZoomChange: (nextZoom: number) => void
}

function PrecisionGarmentCanvas({
  isExpanded,
  zoom,
  showMeasurements,
  showPrintableArea,
  showGuides,
  onZoomChange,
}: PrecisionGarmentCanvasProps) {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const beginTransformGesture = useDesignStore((s) => s.beginTransformGesture)
  const updateSurfaceTransformLive = useDesignStore((s) => s.updateSurfaceTransformLive)
  const commitTransformGesture = useDesignStore((s) => s.commitTransformGesture)
  const nudgeSurfaceArtwork = useDesignStore((s) => s.nudgeSurfaceArtwork)

  const printableBoxRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<ActiveGesture | null>(null)
  const [snapXActive, setSnapXActive] = useState(false)
  const [snapYActive, setSnapYActive] = useState(false)
  const [isRotating, setIsRotating] = useState(false)
  const markerPrefix = useId().replace(/:/g, '')

  const profile = useMemo(() => resolveGarmentPhysicalProfile(garment), [garment])
  const planar = useMemo(
    () => buildSurfacePlanarGeometryCm(activeSurface, profile.dims, garment?.surface_config),
    [activeSurface, garment?.surface_config, profile.dims],
  )
  const measurements = useMemo(
    () => computePlanarArtworkMeasurements(placement, activeSurface, garment),
    [activeSurface, garment, placement],
  )

  const validation = evaluateSurfaceValidation(placement, activeSurface, garment?.surface_config)
  const isOutOfBounds = (validation?.outOfBoundsPercentage ?? 0) > 0
  const artworkAsset = useArtworkAsset(placement?.fileUrl ?? null)

  const { viewBox, printableRect } = planar
  const printableW = printableRect.width
  const printableH = printableRect.height

  // Percentage placement of the calibrated printable rectangle inside the full garment SVG viewBox
  const printLeftPct = ((printableRect.left - viewBox.minX) / viewBox.width) * 100
  const printTopPct = ((printableRect.top - viewBox.minY) / viewBox.height) * 100
  const printWidthPct = (printableRect.width / viewBox.width) * 100
  const printHeightPct = (printableRect.height / viewBox.height) * 100

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!placement || placement.isLocked || event.button !== 0) {
      return
    }
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    beginTransformGesture()
    gestureRef.current = {
      kind: 'drag',
      surface: activeSurface,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startX: placement.x,
      startY: placement.y,
    }
  }

  const startResize = (
    corner: CornerHandle,
    event: React.PointerEvent<HTMLButtonElement>,
  ) => {
    if (!placement || placement.isLocked || event.button !== 0) {
      return
    }
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    beginTransformGesture()
    gestureRef.current = {
      kind: 'resize',
      surface: activeSurface,
      corner,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startWidthCm: placement.widthCm,
      startHeightCm: placement.heightCm,
      aspectRatioLocked: placement.aspectRatioLocked,
    }
  }

  const startRotate = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!placement || placement.isLocked || event.button !== 0 || !printableBoxRef.current) {
      return
    }
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = printableBoxRef.current.getBoundingClientRect()
    beginTransformGesture()
    setIsRotating(true)
    gestureRef.current = {
      kind: 'rotate',
      surface: activeSurface,
      centerClientX: rect.left + placement.x * rect.width,
      centerClientY: rect.top + placement.y * rect.height,
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current
    const box = printableBoxRef.current
    if (!gesture || !box || !placement || placement.isLocked || gesture.surface !== activeSurface) {
      return
    }
    const rect = box.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      return
    }

    if (gesture.kind === 'drag') {
      const dx = (event.clientX - gesture.startClientX) / rect.width
      const dy = (event.clientY - gesture.startClientY) / rect.height
      let nextX = Number((gesture.startX + dx).toFixed(4))
      let nextY = Number((gesture.startY + dy).toFixed(4))

      if (!event.altKey && Math.abs(nextX - 0.5) <= CENTER_SNAP_THRESHOLD) {
        nextX = 0.5
        setSnapXActive(true)
      } else {
        setSnapXActive(false)
      }
      if (!event.altKey && Math.abs(nextY - 0.5) <= CENTER_SNAP_THRESHOLD) {
        nextY = 0.5
        setSnapYActive(true)
      } else {
        setSnapYActive(false)
      }

      updateSurfaceTransformLive(activeSurface, { x: nextX, y: nextY })
      return
    }

    if (gesture.kind === 'resize') {
      const signX = gesture.corner === 'ne' || gesture.corner === 'se' ? 1 : -1
      const signY = gesture.corner === 'sw' || gesture.corner === 'se' ? 1 : -1
      const deltaCmX =
        ((event.clientX - gesture.startClientX) / rect.width) * printableW * 2 * signX
      const deltaCmY =
        ((event.clientY - gesture.startClientY) / rect.height) * printableH * 2 * signY

      const rawW = Math.max(0.5, gesture.startWidthCm + deltaCmX)
      const rawH = Math.max(0.5, gesture.startHeightCm + deltaCmY)

      if (gesture.aspectRatioLocked) {
        const aspect = gesture.startWidthCm / Math.max(0.01, gesture.startHeightCm)
        const scaleW = rawW / gesture.startWidthCm
        const scaleH = rawH / gesture.startHeightCm
        const scale = Math.abs(scaleW - 1) >= Math.abs(scaleH - 1) ? scaleW : scaleH
        const nextW = normalizeDimensionCm(Math.max(0.5, gesture.startWidthCm * scale))
        const nextH = nextW ? normalizeDimensionCm(nextW / aspect) : null
        if (nextW !== null && nextH !== null) {
          updateSurfaceTransformLive(activeSurface, { widthCm: nextW, heightCm: nextH })
        }
      } else {
        const nextW = normalizeDimensionCm(rawW)
        const nextH = normalizeDimensionCm(rawH)
        if (nextW !== null && nextH !== null) {
          updateSurfaceTransformLive(activeSurface, { widthCm: nextW, heightCm: nextH })
        }
      }
      return
    }

    if (gesture.kind === 'rotate') {
      const dx = event.clientX - gesture.centerClientX
      const dy = event.clientY - gesture.centerClientY
      const rad = Math.atan2(dy, dx) + Math.PI / 2
      const deg = (rad * 180) / Math.PI
      let snapped = event.shiftKey ? Math.round(deg / 15) * 15 : Number(deg.toFixed(1))
      const norm = normalizeRotationDeg(snapped)
      if (!event.shiftKey && (norm < 2 || norm > 358)) {
        snapped = 0
      }
      updateSurfaceTransformLive(activeSurface, {
        rotation: normalizeRotationDeg(snapped),
      })
    }
  }

  const endGesture = (event: React.PointerEvent<HTMLElement>) => {
    if (!gestureRef.current) {
      return
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    gestureRef.current = null
    setSnapXActive(false)
    setSnapYActive(false)
    setIsRotating(false)
    commitTransformGesture()
  }

  const handleStageKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!placement || placement.isLocked) {
      return
    }
    const step = event.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      nudgeSurfaceArtwork(activeSurface, -step, 0)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      nudgeSurfaceArtwork(activeSurface, step, 0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      nudgeSurfaceArtwork(activeSurface, 0, -step)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      nudgeSurfaceArtwork(activeSurface, 0, step)
    }
  }

  const handleWheelZoom = (event: React.WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) {
      return
    }
    event.preventDefault()
    const delta = event.deltaY < 0 ? 0.15 : -0.15
    onZoomChange(Number(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom + delta)).toFixed(2)))
  }

  const darkFabric = isDarkHex(garmentColor)
  const garmentStroke = darkFabric ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.24)'
  const detailStroke = darkFabric ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.16)'
  const isCenteredX = placement !== null && Math.abs(placement.x - 0.5) < 0.001
  const isCenteredY = placement !== null && Math.abs(placement.y - 0.5) < 0.001
  const aspectRatioCss = `${viewBox.width} / ${viewBox.height}`

  return (
    <div
      data-testid={isExpanded ? 'design-editor-stage-expanded' : 'design-editor-stage'}
      tabIndex={0}
      onKeyDown={handleStageKeyDown}
      onWheel={handleWheelZoom}
      aria-label={`Full garment 2D precision editor for ${SURFACE_LABELS[activeSurface]}. Use arrow keys to nudge artwork when focused.`}
      className={`glass-inset studio-scroll relative flex flex-col items-center justify-center overflow-auto rounded-2xl p-2 select-none focus:ring-2 focus:ring-[var(--accent)] focus:outline-none ${
        isExpanded ? 'h-[66vh] min-h-[460px] w-full' : 'min-h-[300px] w-full'
      }`}
    >
      {/* Zoomed Physical-Coordinate Full Garment Canvas */}
      <div
        className="relative shrink-0 transition-[width] duration-150 ease-out"
        style={{
          width: isExpanded ? `${Math.round(520 * zoom)}px` : `${Math.round(286 * zoom)}px`,
          aspectRatio: aspectRatioCss,
        }}
      >
        {/* Full Garment Silhouette SVG (exact physical cm coordinate frame) */}
        <svg
          data-testid="editor-garment-silhouette"
          viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
          className="absolute inset-0 h-full w-full overflow-visible"
        >
          <defs>
            <linearGradient id={`${markerPrefix}-fabric-shade`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity={darkFabric ? '0.09' : '0.18'} />
              <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
              <stop offset="100%" stopColor="#0f172a" stopOpacity={darkFabric ? '0.24' : '0.08'} />
            </linearGradient>
            <filter id={`${markerPrefix}-garment-shadow`} x="-10%" y="-10%" width="120%" height="120%">
              <feDropShadow
                dx="0"
                dy="0.9"
                stdDeviation="1.35"
                floodColor="#0f172a"
                floodOpacity={darkFabric ? '0.28' : '0.14'}
              />
            </filter>
            {/* Exact garment surface clip path: allows artwork beyond the rectangular print box
                while clipping cleanly at collar, armhole seams, side seams, and bottom hem/cuff. */}
            <clipPath id={`${markerPrefix}-surface-clip`}>
              <path d={planar.surfaceClipPath} />
            </clipPath>
            <pattern
              id={`${markerPrefix}-checker`}
              width={activeSurface.includes('sleeve') ? 1.2 : 2.2}
              height={activeSurface.includes('sleeve') ? 1.2 : 2.2}
              patternUnits="userSpaceOnUse"
            >
              <rect
                width={activeSurface.includes('sleeve') ? 1.2 : 2.2}
                height={activeSurface.includes('sleeve') ? 1.2 : 2.2}
                fill="#ffffff"
                fillOpacity="0.16"
              />
              <rect
                width={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                height={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                fill="#64748b"
                fillOpacity="0.20"
              />
              <rect
                x={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                y={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                width={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                height={activeSurface.includes('sleeve') ? 0.6 : 1.1}
                fill="#64748b"
                fillOpacity="0.20"
              />
            </pattern>
          </defs>

          {/* Main garment body silhouette rendered in exact selected garment colour */}
          <path
            d={planar.silhouettePath}
            fill={garmentColor}
            stroke={garmentStroke}
            strokeWidth={activeSurface.includes('sleeve') ? 0.24 : 0.42}
            strokeLinejoin="round"
            filter={`url(#${markerPrefix}-garment-shadow)`}
          />
          {/* Subtle studio lighting gradient over the garment body */}
          <path
            d={planar.silhouettePath}
            fill={`url(#${markerPrefix}-fabric-shade)`}
            pointerEvents="none"
          />

          {/* Garment-clipped artwork rendered directly in physical cm space (matches 3D extended mapping 1:1) */}
          {placement && artworkAsset.status === 'ready' && artworkAsset.objectUrl && (
            <g
              data-testid={
                isExpanded
                  ? 'editor-garment-clipped-artwork-expanded'
                  : 'editor-garment-clipped-artwork'
              }
              clipPath={`url(#${markerPrefix}-surface-clip)`}
              pointerEvents="none"
            >
              {(() => {
                const cx = printableRect.left + placement.x * printableW
                const cy = printableRect.top + placement.y * printableH
                const sleeveWrap = planar.sleeveUnwrap

                // For 360-degree unwrapped sleeves, render seamless periodic wrap-around across
                // the left/right underarm seams when artwork crosses ±halfWrapCm (matching 3D 1:1)
                // without duplicating smaller artwork or overlapping itself when wider than C.
                if (sleeveWrap) {
                  const C = sleeveWrap.wrapCircumferenceCm
                  const halfC = sleeveWrap.halfWrapCm
                  const wrappedCx = ((((cx + halfC) % C) + C) % C) - halfC
                  const shifts = [0, -C, C]
                  return shifts.map((shift, idx) => {
                    const scx = wrappedCx + shift
                    const left = scx - placement.widthCm * 0.5
                    const top = cy - placement.heightCm * 0.5
                    const winLeft = scx - halfC
                    const winRight = scx + halfC
                    if (winRight <= -halfC - 0.1 || winLeft >= halfC + 0.1) {
                      return null
                    }
                    const winClipId = `${markerPrefix}-sleeve-win-${idx}`
                    return (
                      <g key={shift}>
                        <defs>
                          <clipPath id={winClipId}>
                            <rect
                              x={winLeft}
                              y={viewBox.minY}
                              width={C}
                              height={viewBox.height}
                            />
                          </clipPath>
                        </defs>
                        <g clipPath={`url(#${winClipId})`}>
                          <g transform={`rotate(${placement.rotation} ${scx} ${cy})`}>
                            {placement.hasTransparency && (
                              <rect
                                x={left}
                                y={top}
                                width={placement.widthCm}
                                height={placement.heightCm}
                                fill={`url(#${markerPrefix}-checker)`}
                              />
                            )}
                            <image
                              data-testid={
                                idx === 0
                                  ? isExpanded
                                    ? 'editor-artwork-image-expanded'
                                    : 'editor-artwork-image'
                                  : undefined
                              }
                              href={artworkAsset.objectUrl ?? undefined}
                              x={left}
                              y={top}
                              width={placement.widthCm}
                              height={placement.heightCm}
                              preserveAspectRatio="none"
                            />
                          </g>
                        </g>
                      </g>
                    )
                  })
                }

                const left = cx - placement.widthCm * 0.5
                const top = cy - placement.heightCm * 0.5
                const rotAttr = `rotate(${placement.rotation} ${cx} ${cy})`
                return (
                  <g transform={rotAttr}>
                    {placement.hasTransparency && (
                      <rect
                        x={left}
                        y={top}
                        width={placement.widthCm}
                        height={placement.heightCm}
                        fill={`url(#${markerPrefix}-checker)`}
                      />
                    )}
                    <image
                      data-testid={
                        isExpanded ? 'editor-artwork-image-expanded' : 'editor-artwork-image'
                      }
                      href={artworkAsset.objectUrl}
                      x={left}
                      y={top}
                      width={placement.widthCm}
                      height={placement.heightCm}
                      preserveAspectRatio="none"
                    />
                  </g>
                )
              })()}
            </g>
          )}

          {/* Ribbed crew-neck collar or sleeve shoulder cap */}
          <path
            d={planar.collarOrCapPath}
            fill={activeSurface.includes('sleeve') ? 'none' : garmentColor}
            fillOpacity={activeSurface.includes('sleeve') ? 0 : 0.92}
            stroke={garmentStroke}
            strokeWidth={activeSurface.includes('sleeve') ? 0.34 : 0.36}
          />
          {/* Armhole seams, sleeve circumferential guides & coverstitch hem/cuff lines */}
          {planar.detailPaths.map((d, idx) => (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke={detailStroke}
              strokeWidth={activeSurface.includes('sleeve') ? 0.24 : 0.28}
              strokeDasharray={
                activeSurface.includes('sleeve')
                  ? idx < 2
                    ? '0.7 0.7'
                    : '0.9 0.6'
                  : idx >= 2
                    ? '0.9 0.7'
                    : undefined
              }
            />
          ))}

          {/* Unwrapped 360° sleeve directional & underarm seam indicators */}
          {planar.sleeveUnwrap && (
            <g
              data-testid={isExpanded ? 'sleeve-unwrap-guides-expanded' : 'sleeve-unwrap-guides'}
              className="pointer-events-none select-none"
            >
              <text
                x={-planar.sleeveUnwrap.halfWrapCm}
                y={planar.bottomBoundaryY + 2.2}
                textAnchor="start"
                fill={darkFabric ? '#cbd5e1' : '#475569'}
                fontSize={isExpanded ? 1.45 : 1.5}
                fontWeight="600"
              >
                {planar.sleeveUnwrap.leftDirectionLabel}
              </text>
              <text
                x={0}
                y={planar.bottomBoundaryY + 2.2}
                textAnchor="middle"
                fill={darkFabric ? '#94a3b8' : '#64748b'}
                fontSize={isExpanded ? 1.38 : 1.38}
                fontWeight="500"
              >
                {isExpanded
                  ? `${planar.sleeveUnwrap.centerDirectionLabel} · ${planar.sleeveUnwrap.wrapCircumferenceCm.toFixed(0)} cm 360°`
                  : `Outer · ${planar.sleeveUnwrap.wrapCircumferenceCm.toFixed(0)} cm 360°`}
              </text>
              <text
                x={planar.sleeveUnwrap.halfWrapCm}
                y={planar.bottomBoundaryY + 2.2}
                textAnchor="end"
                fill={darkFabric ? '#cbd5e1' : '#475569'}
                fontSize={isExpanded ? 1.45 : 1.5}
                fontWeight="600"
              >
                {planar.sleeveUnwrap.rightDirectionLabel}
              </text>
              {/* Underarm seam edge ticks */}
              <text
                x={-planar.sleeveUnwrap.halfWrapCm - 1.2}
                y={(planar.sleeveUnwrap.underarmDropCm + planar.bottomBoundaryY) * 0.5}
                textAnchor="end"
                dominantBaseline="central"
                fill={darkFabric ? '#94a3b8' : '#64748b'}
                fontSize={isExpanded ? 1.35 : 1.6}
                fontWeight="600"
              >
                {planar.sleeveUnwrap.seamLabel}
              </text>
              <text
                x={planar.sleeveUnwrap.halfWrapCm + 1.2}
                y={(planar.sleeveUnwrap.underarmDropCm + planar.bottomBoundaryY) * 0.5}
                textAnchor="start"
                dominantBaseline="central"
                fill={darkFabric ? '#94a3b8' : '#64748b'}
                fontSize={isExpanded ? 1.35 : 1.6}
                fontWeight="600"
              >
                {planar.sleeveUnwrap.seamLabel}
              </text>
            </g>
          )}

          {/* Garment centerline alignment guide spanning full garment height */}
          {showGuides && (
            <line
              x1="0"
              y1={planar.topReferenceY}
              x2="0"
              y2={planar.bottomBoundaryY}
              stroke={snapXActive ? '#0071e3' : detailStroke}
              strokeWidth={snapXActive ? (activeSurface.includes('sleeve') ? 0.22 : 0.4) : (activeSurface.includes('sleeve') ? 0.14 : 0.24)}
              strokeDasharray={snapXActive ? undefined : '1.1 1.1'}
            />
          )}
        </svg>

        {/* Calibrated Printable Region Layer (positioned at exact physical cm percentage inside garment) */}
        <div
          ref={printableBoxRef}
          data-testid={isExpanded ? 'printable-area-box-expanded' : 'printable-area-box'}
          style={{
            left: `${printLeftPct}%`,
            top: `${printTopPct}%`,
            width: `${printWidthPct}%`,
            height: `${printHeightPct}%`,
          }}
          className={`absolute overflow-visible rounded-[3px] transition-colors ${
            showPrintableArea
              ? isOutOfBounds
                ? 'border-[1.5px] border-dashed border-amber-500 shadow-[0_0_0_2px_rgba(245,158,11,0.20)]'
                : darkFabric
                  ? 'border border-dashed border-sky-300/75'
                  : 'border border-dashed border-sky-600/65'
              : 'border border-transparent'
          }`}
        >
          {/* Recommended printable-zone label tucked cleanly in bottom-right corner away from collar leader */}
          {showPrintableArea && (
            <span
              data-testid={isExpanded ? 'print-zone-label-expanded' : 'print-zone-label'}
              className={`pointer-events-none absolute right-0.5 bottom-0.5 rounded px-1 py-0.25 font-mono text-[8px] font-medium ${
                darkFabric
                  ? 'bg-slate-950/75 text-sky-200'
                  : 'bg-white/85 text-slate-600'
              }`}
            >
              Rec. {printableW.toFixed(0)}×{printableH.toFixed(0)} cm
            </span>
          )}

          {/* Magnetic Center Guides inside printable area */}
          {showGuides && (
            <>
              <div
                data-testid={isExpanded ? 'snap-guide-vertical-expanded' : 'snap-guide-vertical'}
                className={`pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 transition-all duration-100 ${
                  snapXActive
                    ? 'w-[1.5px] bg-[var(--accent)] shadow-[0_0_6px_rgba(0,113,227,0.65)]'
                    : isCenteredX
                      ? 'w-px bg-[var(--accent)]/45'
                      : 'w-px bg-transparent'
                }`}
              />
              <div
                data-testid={isExpanded ? 'snap-guide-horizontal-expanded' : 'snap-guide-horizontal'}
                className={`pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 transition-all duration-100 ${
                  snapYActive
                    ? 'h-[1.5px] bg-[var(--accent)] shadow-[0_0_6px_rgba(0,113,227,0.65)]'
                    : isCenteredY
                      ? 'h-px bg-[var(--accent)]/45'
                      : 'h-px bg-transparent'
                }`}
              />
            </>
          )}

          {!placement && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-2 text-center">
              <span className="glass-panel rounded-full px-2.5 py-1 text-[10px] font-medium text-[var(--text-primary)]">
                Upload artwork
              </span>
            </div>
          )}

          {/* Interactive Artwork Box rendered directly on the garment */}
          {placement && (
            <div
              data-testid={isExpanded ? 'editor-artwork-box-expanded' : 'editor-artwork-box'}
              onPointerDown={startDrag}
              onPointerMove={handlePointerMove}
              onPointerUp={endGesture}
              onPointerCancel={endGesture}
              className={`absolute touch-none border-[1.5px] ${
                placement.isLocked
                  ? 'cursor-not-allowed border-amber-500/90'
                  : 'cursor-move border-[var(--accent)] shadow-[0_0_0_1px_rgba(255,255,255,0.55)]'
              }`}
              style={{
                left: `${placement.x * 100}%`,
                top: `${placement.y * 100}%`,
                width: `${(placement.widthCm / printableW) * 100}%`,
                height: `${(placement.heightCm / printableH) * 100}%`,
                transform: `translate(-50%, -50%) rotate(${placement.rotation}deg)`,
              }}
            >
              {/* Artwork image is rendered inside the garment-clipped SVG layer above so oversized
                  artwork clips accurately to the garment shape while handles remain freely accessible. */}
              {artworkAsset.status === 'error' ? (
                <div
                  data-testid="editor-artwork-error"
                  className="relative z-[1] flex h-full w-full flex-col items-center justify-center gap-1 bg-[var(--danger-bg)] p-1.5 text-center text-[9.5px] text-[var(--danger-text)]"
                >
                  <span className="font-semibold">Preview failed</span>
                  <button
                    type="button"
                    data-testid="artwork-preview-retry"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      artworkAsset.retry()
                    }}
                    className="glass-btn cursor-pointer rounded-full px-2 py-0.5 text-[9.5px] font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : artworkAsset.status !== 'ready' ? (
                <div
                  data-testid="editor-artwork-loading"
                  className="relative z-[1] flex h-full w-full animate-pulse items-center justify-center bg-[var(--glass-inset)] text-[9.5px] font-medium text-[var(--text-muted)]"
                >
                  Loading…
                </div>
              ) : null}

              {!placement.isLocked && (
                <>
                  {/* Rotation stem & handle */}
                  <div className="pointer-events-none absolute -top-5 left-1/2 z-20 h-5 w-[1.5px] -translate-x-1/2 bg-[var(--accent)]" />
                  <button
                    type="button"
                    data-testid={isExpanded ? 'editor-rotate-handle-expanded' : 'editor-rotate-handle'}
                    aria-label="Rotate artwork"
                    title="Drag to rotate (Shift = 15° snap)"
                    onPointerDown={startRotate}
                    onPointerMove={handlePointerMove}
                    onPointerUp={endGesture}
                    onPointerCancel={endGesture}
                    className="absolute -top-7.5 left-1/2 z-20 flex h-3.5 w-3.5 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border-2 border-[var(--accent)] bg-white shadow transition hover:scale-115 active:cursor-grabbing"
                  >
                    <span className="h-1 w-1 rounded-full bg-[var(--accent)]" />
                  </button>

                  {isRotating && (
                    <span className="pointer-events-none tabular-nums absolute -top-12 left-1/2 z-30 -translate-x-1/2 rounded-full bg-slate-900/92 px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow">
                      {placement.rotation.toFixed(0)}°
                    </span>
                  )}

                  {/* Four crisp corner resize handles */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const posClass =
                      corner === 'nw'
                        ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                            : '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                    return (
                      <button
                        key={corner}
                        type="button"
                        data-testid={
                          isExpanded ? `editor-resize-${corner}-expanded` : `editor-resize-${corner}`
                        }
                        aria-label={`Resize artwork (${corner})`}
                        onPointerDown={(e) => startResize(corner, e)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={endGesture}
                        onPointerCancel={endGesture}
                        className={`absolute z-20 h-3 w-3 rounded-full border-2 border-[var(--accent)] bg-white shadow-sm transition hover:scale-125 ${posClass}`}
                      />
                    )
                  })}
                </>
              )}
            </div>
          )}
        </div>

        {/* Live Physical Measurement Dimension Lines Overlay (rendered cleanly above garment & artwork) */}
        {showMeasurements && measurements && (
          <svg
            viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
            className="pointer-events-none absolute inset-0 z-10 h-full w-full overflow-visible"
          >
            <LiveMeasurementOverlay
              measurements={measurements}
              isExpanded={isExpanded}
              markerPrefix={markerPrefix}
            />
          </svg>
        )}
      </div>
    </div>
  )
}

export default function DesignEditor() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const garment = useDesignStore((s) => s.garment)
  const centerSurfaceArtwork = useDesignStore((s) => s.centerSurfaceArtwork)
  const fitSurfaceArtwork = useDesignStore((s) => s.fitSurfaceArtwork)
  const resetSurfaceRotation = useDesignStore((s) => s.resetSurfaceRotation)

  const [showMeasurements, setShowMeasurements] = useState(true)
  const [showPrintableArea, setShowPrintableArea] = useState(true)
  const [showGuides, setShowGuides] = useState(true)
  const [zoom, setZoom] = useState(1.0)
  const [expanded, setExpanded] = useState(false)

  const profile = useMemo(() => resolveGarmentPhysicalProfile(garment), [garment])
  const measurements = useMemo(
    () => computePlanarArtworkMeasurements(placement, activeSurface, garment),
    [activeSurface, garment, placement],
  )

  useEffect(() => {
    if (!expanded) {
      return
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [expanded])

  const adjustZoom = (delta: number) => {
    setZoom((z) => Number(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z + delta)).toFixed(2)))
  }

  const renderToolbarAndToggles = (forModal: boolean) => (
    <div className="flex flex-col gap-2">
      {/* Display Toggles & Zoom Controls */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="glass-inset inline-flex items-center gap-0.5 rounded-xl p-0.5 text-[10px]">
          <button
            type="button"
            data-testid={forModal ? 'toggle-measurements-expanded' : 'toggle-measurements'}
            aria-pressed={showMeasurements}
            onClick={() => setShowMeasurements((v) => !v)}
            className={`cursor-pointer rounded-[8px] px-2 py-1 font-semibold transition ${
              showMeasurements
                ? 'bg-[var(--glass-control-hover)] text-[var(--accent-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Ruler
          </button>
          <button
            type="button"
            data-testid={forModal ? 'toggle-printable-area-expanded' : 'toggle-printable-area'}
            aria-pressed={showPrintableArea}
            onClick={() => setShowPrintableArea((v) => !v)}
            className={`cursor-pointer rounded-[8px] px-2 py-1 font-semibold transition ${
              showPrintableArea
                ? 'bg-[var(--glass-control-hover)] text-[var(--accent-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Print Box
          </button>
          <button
            type="button"
            data-testid={forModal ? 'toggle-alignment-guides-expanded' : 'toggle-alignment-guides'}
            aria-pressed={showGuides}
            onClick={() => setShowGuides((v) => !v)}
            className={`cursor-pointer rounded-[8px] px-2 py-1 font-semibold transition ${
              showGuides
                ? 'bg-[var(--glass-control-hover)] text-[var(--accent-text)] shadow-xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            Guides
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="glass-inset inline-flex items-center gap-0.5 rounded-xl p-0.5 text-[10px]">
          <button
            type="button"
            data-testid={forModal ? 'editor-zoom-out-expanded' : 'editor-zoom-out'}
            onClick={() => adjustZoom(-0.2)}
            disabled={zoom <= MIN_ZOOM}
            title="Zoom out 2D canvas"
            className="cursor-pointer rounded-[8px] px-1.5 py-0.5 font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--glass-control-bg)] disabled:opacity-35"
          >
            −
          </button>
          <button
            type="button"
            data-testid={forModal ? 'editor-zoom-fit-expanded' : 'editor-zoom-fit'}
            onClick={() => setZoom(1.0)}
            title="Reset zoom to fit garment (100%)"
            className="tabular-nums cursor-pointer rounded-[8px] px-1.5 py-0.5 font-mono font-semibold text-[var(--text-secondary)] hover:bg-[var(--glass-control-bg)]"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            data-testid={forModal ? 'editor-zoom-in-expanded' : 'editor-zoom-in'}
            onClick={() => adjustZoom(0.2)}
            disabled={zoom >= MAX_ZOOM}
            title="Zoom in 2D canvas"
            className="cursor-pointer rounded-[8px] px-1.5 py-0.5 font-mono font-bold text-[var(--text-primary)] hover:bg-[var(--glass-control-bg)] disabled:opacity-35"
          >
            +
          </button>
        </div>
      </div>

      {/* Quick Action Bar: Fit, Center, Reset Rotation */}
      {placement && (
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid={forModal ? 'fit-artwork-button-expanded' : 'fit-artwork-button'}
            disabled={placement.isLocked}
            onClick={() => fitSurfaceArtwork(activeSurface)}
            title="Fit artwork proportionally inside the safe printable zone"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FitIcon className="h-3 w-3" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            data-testid={forModal ? 'editor-center-button-expanded' : 'editor-center-button'}
            disabled={placement.isLocked}
            onClick={() => centerSurfaceArtwork(activeSurface)}
            title="Center artwork horizontally and vertically"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CenterIcon className="h-3 w-3" />
            <span>Center</span>
          </button>
          <button
            type="button"
            data-testid={forModal ? 'reset-rotation-button-expanded' : 'reset-rotation-button'}
            disabled={placement.isLocked || placement.rotation === 0}
            onClick={() => resetSurfaceRotation(activeSurface)}
            title="Reset artwork rotation to 0°"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateResetIcon className="h-3 w-3" />
            <span>0°</span>
          </button>
        </div>
      )}
    </div>
  )

  return (
    <>
      <section
        data-testid="design-editor"
        aria-label={`2D Precision Garment Editor — ${SURFACE_LABELS[activeSurface]}`}
        className="glass-panel flex flex-col gap-2.5 p-3.5"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
              2D Garment Editor · {SURFACE_LABELS[activeSurface]}
            </h2>
            <p className="tabular-nums text-[10.5px] text-[var(--text-secondary)]">
              Size {profile.size} ({profile.dims.chestWidthCm.toFixed(0)}×
              {profile.dims.bodyLengthCm.toFixed(0)} cm flat)
              {!profile.calibrationAvailable ? ' · uncalibrated' : ' · planar cm'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {placement?.isLocked && (
              <span
                data-testid="editor-locked-badge"
                className="inline-flex items-center gap-1 rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-text)]"
              >
                <LockIcon className="h-3 w-3" />
                <span>Locked</span>
              </span>
            )}
            <button
              type="button"
              data-testid="editor-expand-button"
              onClick={() => setExpanded(true)}
              title="Open expanded precision 2D workspace"
              className="glass-btn flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
            >
              <ZoomInIcon className="h-3 w-3" />
              <span>Expand</span>
            </button>
          </div>
        </div>

        {renderToolbarAndToggles(false)}

        <PrecisionGarmentCanvas
          isExpanded={false}
          zoom={zoom}
          showMeasurements={showMeasurements}
          showPrintableArea={showPrintableArea}
          showGuides={showGuides}
          onZoomChange={setZoom}
        />

        {/* Compact Live Physical Clearance Summary Strip */}
        {measurements ? (
          <div
            data-testid="editor-measurement-summary"
            className="glass-inset grid grid-cols-3 gap-1.5 rounded-xl px-2.5 py-1.5 text-[10px]"
          >
            <div>
              <span className="text-[var(--text-muted)]">{measurements.topReferenceLabel}</span>
              <p
                data-testid="summary-top-clearance"
                className={`tabular-nums font-mono font-semibold ${
                  measurements.fromTopReferenceCm < 0
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {measurements.fromTopReferenceCm.toFixed(1)} cm
              </p>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">L / R Edges</span>
              <p
                data-testid="summary-side-clearances"
                className={`tabular-nums font-mono font-semibold ${
                  measurements.fromLeftEdgeCm < 0 || measurements.fromRightEdgeCm < 0
                    ? 'text-[var(--danger-text)]'
                    : 'text-[var(--text-primary)]'
                }`}
              >
                {measurements.fromLeftEdgeCm.toFixed(1)} / {measurements.fromRightEdgeCm.toFixed(1)}
              </p>
            </div>
            <div>
              <span className="text-[var(--text-muted)]">Center ΔX</span>
              <p
                data-testid="summary-center-offset"
                className="tabular-nums font-mono font-semibold text-[var(--text-primary)]"
              >
                {measurements.horizontalCenterOffsetCm >= 0 ? '+' : ''}
                {measurements.horizontalCenterOffsetCm.toFixed(1)} cm
              </p>
            </div>
          </div>
        ) : (
          <p className="text-center text-[10px] text-[var(--text-muted)]">
            {placement
              ? 'Planar measurements unavailable (uncalibrated garment).'
              : 'Drag, resize, rotate, or use Arrow keys (Shift = 5×) once artwork is placed.'}
          </p>
        )}
      </section>

      {/* Expanded Precision 2D Editor Modal for detailed alignment & measurement inspection */}
      {expanded && (
        <div
          data-testid="expanded-design-editor-modal"
          role="dialog"
          aria-modal="true"
          aria-label={`Expanded 2D Precision Editor — ${SURFACE_LABELS[activeSurface]}`}
          style={{ background: 'var(--glass-modal-scrim)' }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
        >
          <div className="glass-modal flex max-h-[92vh] w-full max-w-4xl flex-col gap-3 p-5 text-[var(--text-primary)]">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--glass-border)] pb-3">
              <div>
                <h2 className="text-base font-semibold tracking-tight">
                  Precision 2D Garment Editor · {SURFACE_LABELS[activeSurface]} (Size {profile.size})
                </h2>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Flat garment {profile.dims.chestWidthCm.toFixed(1)} cm chest ×{' '}
                  {profile.dims.bodyLengthCm.toFixed(1)} cm length · Planar provisional measurements
                  (updates 3D preview live).
                </p>
              </div>
              <button
                type="button"
                data-testid="close-expanded-editor"
                onClick={() => setExpanded(false)}
                aria-label="Close expanded precision editor"
                className="glass-btn flex h-7 w-7 cursor-pointer items-center justify-center rounded-full"
              >
                <CloseIcon />
              </button>
            </div>

            {renderToolbarAndToggles(true)}

            <PrecisionGarmentCanvas
              isExpanded={true}
              zoom={zoom}
              showMeasurements={showMeasurements}
              showPrintableArea={showPrintableArea}
              showGuides={showGuides}
              onZoomChange={setZoom}
            />

            {measurements && (
              <div className="glass-inset grid grid-cols-2 gap-2 rounded-2xl px-3.5 py-2.5 text-xs sm:grid-cols-5">
                <div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {measurements.topReferenceLabel}
                  </span>
                  <p className="tabular-nums font-mono font-semibold">
                    {measurements.fromTopReferenceCm.toFixed(1)} cm
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)]">Left Edge</span>
                  <p className="tabular-nums font-mono font-semibold">
                    {measurements.fromLeftEdgeCm.toFixed(1)} cm
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)]">Right Edge</span>
                  <p className="tabular-nums font-mono font-semibold">
                    {measurements.fromRightEdgeCm.toFixed(1)} cm
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {measurements.bottomBoundaryLabel}
                  </span>
                  <p className="tabular-nums font-mono font-semibold">
                    {measurements.fromBottomBoundaryCm.toFixed(1)} cm
                  </p>
                </div>
                <div>
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {measurements.isRotated ? 'Intrinsic / Rot Box' : 'Artwork W × H'}
                  </span>
                  <p className="tabular-nums font-mono font-semibold">
                    {measurements.intrinsicWidthCm.toFixed(1)}×
                    {measurements.intrinsicHeightCm.toFixed(1)} cm
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
