/**
 * Interactive 2D Artwork Editor for the active garment surface in Apple Liquid Glass styling.
 *
 * Features:
 * - Subtle surface-matched garment silhouette behind the calibrated printable region
 * - Crisp transparency checkerboard + garment color preview
 * - Pointer drag with magnetic center snapping & dynamic vertical/horizontal alignment guides
 * - High-contrast selection frame, corner resize handles (with aspect-ratio lock), and rotation handle
 * - Quick actions: Fit to Safe Area, Center, Reset Rotation (all undoable & lock-aware)
 * - Keyboard Arrow nudging (Shift+Arrow for larger steps) when stage is focused
 * - Shares exact canonical Zustand state with GarmentViewer, PrintControls, Quote, and Export
 */

import { useRef, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { useArtworkAsset } from '../utils/artworkAssetCache.ts'
import type { SurfaceName } from '../types/api.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getSurfaceCalibration,
  normalizeDimensionCm,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'
import { CenterIcon, FitIcon, LockIcon, RotateResetIcon } from './Icons.tsx'

type CornerHandle = 'nw' | 'ne' | 'sw' | 'se'

const CENTER_SNAP_THRESHOLD = 0.025
const NUDGE_STEP = 0.005
const NUDGE_STEP_LARGE = 0.025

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

function GarmentSilhouetteBackdrop({
  surface,
  garmentColor,
}: {
  surface: SurfaceName
  garmentColor: string
}) {
  const isSleeve = surface === 'left_sleeve' || surface === 'right_sleeve'
  const isBack = surface === 'back'

  if (isSleeve) {
    return (
      <svg
        aria-hidden="true"
        data-testid="editor-garment-silhouette"
        viewBox="0 0 240 240"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-55"
      >
        <path
          d={
            surface === 'left_sleeve'
              ? 'M 42 26 C 95 16, 152 24, 198 54 L 222 198 C 170 218, 92 218, 34 196 L 26 62 C 26 42, 32 30, 42 26 Z'
              : 'M 198 26 C 145 16, 88 24, 42 54 L 18 198 C 70 218, 148 218, 206 196 L 214 62 C 214 42, 208 30, 198 26 Z'
          }
          fill={garmentColor}
          fillOpacity="0.28"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="1.5"
        />
        <line
          x1="34"
          y1="184"
          x2="212"
          y2="184"
          stroke="currentColor"
          strokeOpacity="0.16"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
      </svg>
    )
  }

  return (
    <svg
      aria-hidden="true"
      data-testid="editor-garment-silhouette"
      viewBox="0 0 320 360"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-60"
    >
      {/* Tailored crew-neck T-shirt front or back silhouette framing the printable box */}
      <path
        d={
          isBack
            ? 'M 122 18 Q 160 30 198 18 L 252 38 L 308 118 L 268 144 L 244 106 L 244 344 Q 160 352 76 344 L 76 106 L 52 144 L 12 118 L 68 38 Z'
            : 'M 120 18 Q 160 54 200 18 L 252 38 L 308 118 L 268 144 L 244 106 L 244 344 Q 160 352 76 344 L 76 106 L 52 144 L 12 118 L 68 38 Z'
        }
        fill={garmentColor}
        fillOpacity="0.26"
        stroke="currentColor"
        strokeOpacity="0.24"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {/* Subtle ribbed collar inner outline */}
      <path
        d={isBack ? 'M 124 23 Q 160 35 196 23' : 'M 123 23 Q 160 60 197 23'}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.24"
        strokeWidth="1.4"
      />
    </svg>
  )
}

export default function DesignEditor() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const surfaceConfig = useDesignStore((s) => s.garment?.surface_config)
  const beginTransformGesture = useDesignStore((s) => s.beginTransformGesture)
  const updateSurfaceTransformLive = useDesignStore(
    (s) => s.updateSurfaceTransformLive,
  )
  const commitTransformGesture = useDesignStore((s) => s.commitTransformGesture)
  const centerSurfaceArtwork = useDesignStore((s) => s.centerSurfaceArtwork)
  const fitSurfaceArtwork = useDesignStore((s) => s.fitSurfaceArtwork)
  const resetSurfaceRotation = useDesignStore((s) => s.resetSurfaceRotation)
  const nudgeSurfaceArtwork = useDesignStore((s) => s.nudgeSurfaceArtwork)

  const printableBoxRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<ActiveGesture | null>(null)
  const [snapXActive, setSnapXActive] = useState(false)
  const [snapYActive, setSnapYActive] = useState(false)
  const [isRotating, setIsRotating] = useState(false)

  const cal = getSurfaceCalibration(surfaceConfig, activeSurface)
  const printableW = cal ? cal.printable_width_cm : activeSurface.includes('sleeve') ? 10 : 30
  const printableH = cal ? cal.printable_height_cm : activeSurface.includes('sleeve') ? 10 : 40
  const refLabel = cal?.reference_point
    ? `${cal.reference_point.label} (+${cal.reference_point.origin_offset_y_cm.toFixed(1)} cm)`
    : 'Printable Area Top'

  const validation = evaluateSurfaceValidation(placement, activeSurface, surfaceConfig)
  const isOutOfBounds = (validation?.outOfBoundsPercentage ?? 0) > 0
  const artworkAsset = useArtworkAsset(placement?.fileUrl ?? null)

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

      // Magnetic center snapping (hold Alt to temporarily bypass snap)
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
          updateSurfaceTransformLive(activeSurface, {
            widthCm: nextW,
            heightCm: nextH,
          })
        }
      } else {
        const nextW = normalizeDimensionCm(rawW)
        const nextH = normalizeDimensionCm(rawH)
        if (nextW !== null && nextH !== null) {
          updateSurfaceTransformLive(activeSurface, {
            widthCm: nextW,
            heightCm: nextH,
          })
        }
      }
      return
    }

    if (gesture.kind === 'rotate') {
      const dx = event.clientX - gesture.centerClientX
      const dy = event.clientY - gesture.centerClientY
      const rad = Math.atan2(dy, dx) + Math.PI / 2
      const deg = (rad * 180) / Math.PI
      // Snap to 15° with Shift, or lightly magnetically snap within 2° of upright 0°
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

  const isSquareSurface = printableW === printableH
  const boxMaxWidth = isSquareSurface ? 204 : 186
  const isCenteredX = placement !== null && Math.abs(placement.x - 0.5) < 0.001
  const isCenteredY = placement !== null && Math.abs(placement.y - 0.5) < 0.001

  return (
    <section
      data-testid="design-editor"
      aria-label={`2D Design Editor — ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-2.5 p-3.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            2D Editor · {SURFACE_LABELS[activeSurface]}
          </h2>
          <p className="tabular-nums text-[11px] text-[var(--text-secondary)]">
            {printableW.toFixed(1)} × {printableH.toFixed(1)} cm
            {!cal
              ? ' (uncalibrated)'
              : surfaceConfig?.calibration_status === 'provisional'
                ? ' · provisional'
                : ''}
          </p>
        </div>

        {placement?.isLocked && (
          <span
            data-testid="editor-locked-badge"
            className="inline-flex items-center gap-1 rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--warn-text)]"
          >
            <LockIcon className="h-3 w-3" />
            <span>Locked</span>
          </span>
        )}
      </div>

      {/* Quick Action Bar: Fit, Center, Reset Rotation */}
      {placement && (
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid="fit-artwork-button"
            disabled={placement.isLocked}
            onClick={() => fitSurfaceArtwork(activeSurface)}
            title="Fit artwork proportionally inside the safe printable zone"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <FitIcon className="h-3 w-3" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            data-testid="editor-center-button"
            disabled={placement.isLocked}
            onClick={() => centerSurfaceArtwork(activeSurface)}
            title="Center artwork horizontally and vertically"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <CenterIcon className="h-3 w-3" />
            <span>Center</span>
          </button>
          <button
            type="button"
            data-testid="reset-rotation-button"
            disabled={placement.isLocked || placement.rotation === 0}
            onClick={() => resetSurfaceRotation(activeSurface)}
            title="Reset artwork rotation to 0°"
            className="glass-btn flex cursor-pointer items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RotateResetIcon className="h-3 w-3" />
            <span>0°</span>
          </button>
        </div>
      )}

      {/* Calibrated 2D stage with subtle garment silhouette behind the printable region */}
      <div
        data-testid="design-editor-stage"
        tabIndex={0}
        onKeyDown={handleStageKeyDown}
        aria-label={`2D print stage for ${SURFACE_LABELS[activeSurface]}. Use arrow keys to nudge artwork when focused.`}
        className="glass-inset relative flex flex-col items-center justify-center overflow-hidden rounded-2xl px-4 py-4 text-[var(--text-secondary)] select-none focus:ring-2 focus:ring-[var(--accent)] focus:outline-none"
      >
        <GarmentSilhouetteBackdrop surface={activeSurface} garmentColor={garmentColor} />

        {/* Garment reference guide strip */}
        <div className="relative z-10 mb-2 flex w-full max-w-[244px] items-center justify-between text-[10px] font-medium text-[var(--text-muted)]">
          <span>{refLabel}</span>
          <span>Center X: 0 cm</span>
        </div>

        <div
          ref={printableBoxRef}
          data-testid="printable-area-box"
          className={`checkerboard-surface relative z-10 overflow-visible rounded-md border-[1.5px] border-dashed transition-colors ${
            isOutOfBounds
              ? 'border-amber-500 shadow-[0_0_0_2px_rgba(245,158,11,0.22)]'
              : 'border-[var(--accent)]/75 shadow-[0_4px_16px_rgba(15,23,42,0.08)]'
          }`}
          style={{
            width: `${boxMaxWidth}px`,
            aspectRatio: `${printableW} / ${printableH}`,
          }}
        >
          {/* Subtle garment color tint layered over checkerboard so both fabric color & alpha stay clear */}
          <div
            className="pointer-events-none absolute inset-0 rounded-[4px]"
            style={{ backgroundColor: garmentColor, opacity: 0.42 }}
          />

          {/* Center alignment guides — illuminate sharply when magnetically snapped or centered */}
          <div
            data-testid="snap-guide-vertical"
            className={`pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 transition-all duration-100 ${
              snapXActive
                ? 'w-[1.5px] bg-[var(--accent)] shadow-[0_0_6px_rgba(0,113,227,0.65)]'
                : isCenteredX
                  ? 'w-px bg-[var(--accent)]/45'
                  : 'w-px bg-[var(--text-muted)]/22'
            }`}
          />
          <div
            data-testid="snap-guide-horizontal"
            className={`pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 transition-all duration-100 ${
              snapYActive
                ? 'h-[1.5px] bg-[var(--accent)] shadow-[0_0_6px_rgba(0,113,227,0.65)]'
                : isCenteredY
                  ? 'h-px bg-[var(--accent)]/45'
                  : 'h-px bg-[var(--text-muted)]/22'
            }`}
          />

          {!placement && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
              <p className="glass-panel rounded-full px-3 py-1.5 text-[11px] font-medium text-[var(--text-primary)]">
                Upload artwork for {SURFACE_LABELS[activeSurface].toLowerCase()}
              </p>
            </div>
          )}

          {placement && (
            <div
              data-testid="editor-artwork-box"
              onPointerDown={startDrag}
              onPointerMove={handlePointerMove}
              onPointerUp={endGesture}
              onPointerCancel={endGesture}
              className={`absolute touch-none border-[1.5px] ${
                placement.isLocked
                  ? 'cursor-not-allowed border-amber-500/90'
                  : 'cursor-move border-[var(--accent)] shadow-[0_0_0_1px_rgba(255,255,255,0.6)]'
              }`}
              style={{
                left: `${placement.x * 100}%`,
                top: `${placement.y * 100}%`,
                width: `${(placement.widthCm / printableW) * 100}%`,
                height: `${(placement.heightCm / printableH) * 100}%`,
                transform: `translate(-50%, -50%) rotate(${placement.rotation}deg)`,
              }}
            >
              {artworkAsset.status === 'ready' && artworkAsset.objectUrl ? (
                <img
                  data-testid="editor-artwork-image"
                  src={artworkAsset.objectUrl}
                  alt={`${SURFACE_LABELS[activeSurface]} artwork preview`}
                  draggable={false}
                  className="pointer-events-none h-full w-full object-fill select-none"
                />
              ) : artworkAsset.status === 'error' ? (
                <div
                  data-testid="editor-artwork-error"
                  className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[var(--danger-bg)] p-2 text-center text-[10px] text-[var(--danger-text)]"
                >
                  <span className="font-semibold">Preview unavailable</span>
                  <button
                    type="button"
                    data-testid="artwork-preview-retry"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      artworkAsset.retry()
                    }}
                    className="glass-btn cursor-pointer rounded-full px-2 py-0.5 text-[10px] font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <div
                  data-testid="editor-artwork-loading"
                  className="flex h-full w-full animate-pulse items-center justify-center bg-[var(--glass-inset)] text-[10px] font-medium text-[var(--text-muted)]"
                >
                  Loading…
                </div>
              )}

              {!placement.isLocked && (
                <>
                  {/* Rotation stem & tactile circular handle */}
                  <div className="pointer-events-none absolute -top-5 left-1/2 h-5 w-[1.5px] -translate-x-1/2 bg-[var(--accent)]" />
                  <button
                    type="button"
                    data-testid="editor-rotate-handle"
                    aria-label="Rotate artwork"
                    title="Drag to rotate (hold Shift for 15° steps)"
                    onPointerDown={startRotate}
                    onPointerMove={handlePointerMove}
                    onPointerUp={endGesture}
                    onPointerCancel={endGesture}
                    className="absolute -top-8 left-1/2 flex h-4 w-4 -translate-x-1/2 cursor-grab items-center justify-center rounded-full border-2 border-[var(--accent)] bg-white shadow-md transition hover:scale-110 active:cursor-grabbing"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                  </button>

                  {isRotating && (
                    <span className="pointer-events-none tabular-nums absolute -top-13 left-1/2 -translate-x-1/2 rounded-full bg-slate-900/90 px-2 py-0.5 font-mono text-[10px] font-semibold text-white shadow">
                      {placement.rotation.toFixed(0)}°
                    </span>
                  )}

                  {/* Four crisp circular corner resize handles */}
                  {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                    const posClass =
                      corner === 'nw'
                        ? '-top-2 -left-2 cursor-nwse-resize'
                        : corner === 'ne'
                          ? '-top-2 -right-2 cursor-nesw-resize'
                          : corner === 'sw'
                            ? '-bottom-2 -left-2 cursor-nesw-resize'
                            : '-bottom-2 -right-2 cursor-nwse-resize'
                    return (
                      <button
                        key={corner}
                        type="button"
                        data-testid={`editor-resize-${corner}`}
                        aria-label={`Resize artwork (${corner})`}
                        onPointerDown={(e) => startResize(corner, e)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={endGesture}
                        onPointerCancel={endGesture}
                        className={`absolute h-3.5 w-3.5 rounded-full border-2 border-[var(--accent)] bg-white shadow-sm transition hover:scale-125 ${posClass}`}
                      />
                    )
                  })}
                </>
              )}
            </div>
          )}
        </div>

        <p className="relative z-10 mt-2.5 text-center text-[10px] text-[var(--text-muted)]">
          {placement
            ? placement.isLocked
              ? 'Unlock placement below to drag, resize, rotate, or nudge.'
              : 'Drag to snap center · Arrow keys nudge (Shift = 5×) · Alt skips snap'
            : 'Normalized coordinates (0, 0) top-left → (1, 1) bottom-right'}
        </p>
      </div>
    </section>
  )
}
