/**
 * Interactive 2D Artwork Editor for the active garment surface.
 *
 * Consumes the exact same canonical Zustand surface state as GarmentViewer.
 * Supports pointer drag, corner resize (with optional aspect-ratio lock),
 * clockwise rotation handle, placement locking, and single-gesture undo snapshots.
 */

import { useRef } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { resolveBackendAssetUrl } from '../services/apiClient.ts'
import type { SurfaceName } from '../types/api.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getSurfaceCalibration,
  normalizeDimensionCm,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'

type CornerHandle = 'nw' | 'ne' | 'sw' | 'se'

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

  const printableBoxRef = useRef<HTMLDivElement | null>(null)
  const gestureRef = useRef<ActiveGesture | null>(null)

  const cal = getSurfaceCalibration(surfaceConfig, activeSurface)
  const printableW = cal ? cal.printable_width_cm : activeSurface.includes('sleeve') ? 10 : 30
  const printableH = cal ? cal.printable_height_cm : activeSurface.includes('sleeve') ? 10 : 40
  const refLabel = cal?.reference_point
    ? `${cal.reference_point.label} (+${cal.reference_point.origin_offset_y_cm.toFixed(1)} cm)`
    : 'Printable Area Top'

  const validation = evaluateSurfaceValidation(placement, activeSurface, surfaceConfig)
  const isOutOfBounds = (validation?.outOfBoundsPercentage ?? 0) > 0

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
      updateSurfaceTransformLive(activeSurface, {
        x: Number((gesture.startX + dx).toFixed(4)),
        y: Number((gesture.startY + dy).toFixed(4)),
      })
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
      // 0 deg = straight up (-Y), clockwise positive.
      const rad = Math.atan2(dy, dx) + Math.PI / 2
      const deg = (rad * 180) / Math.PI
      const snapped = event.shiftKey ? Math.round(deg / 15) * 15 : Number(deg.toFixed(1))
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
    commitTransformGesture()
  }

  const isSquareSurface = printableW === printableH
  const boxMaxWidth = isSquareSurface ? 240 : 225

  return (
    <section
      data-testid="design-editor"
      aria-label={`2D Design Editor — ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            2D Print Editor · {SURFACE_LABELS[activeSurface]}
          </h2>
          <p className="text-[11px] text-slate-400">
            Printable area: {printableW.toFixed(1)} × {printableH.toFixed(1)} cm
            {!cal
              ? ' (uncalibrated fallback)'
              : surfaceConfig?.calibration_status === 'provisional'
                ? ' (provisional)'
                : ''}
          </p>
        </div>

        {placement?.isLocked && (
          <span
            data-testid="editor-locked-badge"
            className="rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-200"
          >
            Locked
          </span>
        )}
      </div>

      {/* Calibrated 2D stage with subtle outer apron so out-of-bounds artwork stays visible */}
      <div className="relative flex flex-col items-center justify-center overflow-hidden rounded-lg border border-slate-800 bg-slate-950/90 px-4 py-5 select-none">
        {/* Garment reference guide line */}
        <div className="mb-2 flex w-full max-w-[260px] items-center justify-between text-[10px] text-slate-400">
          <span>{refLabel}</span>
          <span>Center X: 0 cm</span>
        </div>

        <div
          ref={printableBoxRef}
          data-testid="printable-area-box"
          className={`relative overflow-visible rounded-sm border-2 border-dashed transition-colors ${
            isOutOfBounds
              ? 'border-amber-400 shadow-[0_0_0_1px_rgba(251,191,36,0.3)]'
              : 'border-sky-400/75'
          }`}
          style={{
            width: `${boxMaxWidth}px`,
            aspectRatio: `${printableW} / ${printableH}`,
            backgroundColor: garmentColor,
            backgroundImage:
              'linear-gradient(45deg, rgba(148,163,184,0.16) 25%, transparent 25%, transparent 75%, rgba(148,163,184,0.16) 75%), linear-gradient(45deg, rgba(148,163,184,0.16) 25%, transparent 25%, transparent 75%, rgba(148,163,184,0.16) 75%)',
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0, 8px 8px',
          }}
        >
          {/* Center crosshairs */}
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-sky-300/25" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-sky-300/25" />

          {!placement && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
              <p className="rounded-md bg-slate-950/75 px-3 py-1.5 text-xs font-medium text-slate-200 backdrop-blur-xs">
                Upload artwork to customize {SURFACE_LABELS[activeSurface].toLowerCase()}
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
              className={`absolute touch-none border ${
                placement.isLocked
                  ? 'cursor-not-allowed border-amber-400/80'
                  : 'cursor-move border-emerald-400 ring-1 ring-emerald-400/40'
              }`}
              style={{
                left: `${placement.x * 100}%`,
                top: `${placement.y * 100}%`,
                width: `${(placement.widthCm / printableW) * 100}%`,
                height: `${(placement.heightCm / printableH) * 100}%`,
                transform: `translate(-50%, -50%) rotate(${placement.rotation}deg)`,
              }}
            >
              <img
                src={resolveBackendAssetUrl(placement.fileUrl)}
                alt={`${SURFACE_LABELS[activeSurface]} artwork preview`}
                draggable={false}
                className="pointer-events-none h-full w-full object-fill select-none"
              />

              {!placement.isLocked && (
                <>
                  {/* Rotation stem & handle */}
                  <div className="pointer-events-none absolute -top-6 left-1/2 h-6 w-px -translate-x-1/2 bg-emerald-400" />
                  <button
                    type="button"
                    data-testid="editor-rotate-handle"
                    aria-label="Rotate artwork"
                    title="Drag to rotate (hold Shift to snap 15°)"
                    onPointerDown={startRotate}
                    onPointerMove={handlePointerMove}
                    onPointerUp={endGesture}
                    onPointerCancel={endGesture}
                    className="absolute -top-8 left-1/2 h-4 w-4 -translate-x-1/2 cursor-grab rounded-full border-2 border-slate-950 bg-emerald-400 shadow active:cursor-grabbing"
                  />

                  {/* Four corner resize handles */}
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
                        data-testid={`editor-resize-${corner}`}
                        aria-label={`Resize artwork (${corner})`}
                        onPointerDown={(e) => startResize(corner, e)}
                        onPointerMove={handlePointerMove}
                        onPointerUp={endGesture}
                        onPointerCancel={endGesture}
                        className={`absolute h-3 w-3 rounded-xs border border-slate-950 bg-white shadow ${posClass}`}
                      />
                    )
                  })}
                </>
              )}
            </div>
          )}
        </div>

        <p className="mt-2.5 text-[11px] text-slate-400">
          {placement
            ? placement.isLocked
              ? 'Unlock placement in Print Controls to drag, resize, or rotate.'
              : 'Drag to position · Corner handles to resize · Top handle to rotate'
            : 'Normalized coordinates (0, 0) top-left → (1, 1) bottom-right'}
        </p>
      </div>
    </section>
  )
}
