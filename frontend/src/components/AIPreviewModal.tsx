/**
 * Interactive Before/After AI Result Review Dialog for Background Removal (FR08) and
 * Image Resolution Enhancement (FR09), styled in Apple Liquid Glass.
 *
 * Features:
 * - Interactive draggable Before/After comparison slider (default) AND Side-by-Side mode
 * - Detail inspection zoom (1×, 2×, 3×) with drag-to-pan inspection
 * - Crisp adaptive transparency checkerboard
 * - Original & processed dimensions, transparency verification, and live DPI comparison
 * - Preserves immutable originals, lineage, async correlation, and AI detail-recovery disclaimer
 */

import { useRef, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { useArtworkAsset } from '../utils/artworkAssetCache.ts'
import type { SurfaceName } from '../types/api.ts'
import type { PendingAIPreview, SurfacePlacementState } from '../types/design.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import { evaluateSurfaceValidation } from '../utils/printValidation.ts'
import { ZoomInIcon } from './Icons.tsx'

type ComparisonMode = 'slider' | 'side-by-side'
type ZoomLevel = 1 | 2 | 3

export default function AIPreviewModal() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const preview = useDesignStore((s) => s.aiPreviews[s.activeSurface])
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])

  if (!preview || !placement) {
    return null
  }

  // Key by operationId so slider/zoom/pan reset cleanly for every new AI result without effect setState.
  return (
    <AIPreviewDialogBody
      key={preview.context.operationId}
      activeSurface={activeSurface}
      preview={preview}
      placement={placement}
    />
  )
}

function AIPreviewDialogBody({
  activeSurface,
  preview,
  placement,
}: {
  activeSurface: SurfaceName
  preview: PendingAIPreview
  placement: SurfacePlacementState
}) {
  const surfaceConfig = useDesignStore((s) => s.garment?.surface_config)
  const acceptSurfaceAIPreview = useDesignStore((s) => s.acceptSurfaceAIPreview)
  const rejectSurfaceAIPreview = useDesignStore((s) => s.rejectSurfaceAIPreview)
  const showToast = useDesignStore((s) => s.showToast)

  const [mode, setMode] = useState<ComparisonMode>('slider')
  const [sliderPct, setSliderPct] = useState(50)
  const [zoom, setZoom] = useState<ZoomLevel>(1)
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)

  const sliderStageRef = useRef<HTMLDivElement | null>(null)
  const draggingSliderRef = useRef(false)
  const panGestureRef = useRef<{
    startX: number
    startY: number
    origX: number
    origY: number
  } | null>(null)

  const isEnhancement = preview.kind === 'upscale'
  const beforeAsset = useArtworkAsset(preview.sourceArtwork.file_url)
  const afterAsset = useArtworkAsset(preview.resultArtwork.file_url)
  const beforeUrl = beforeAsset.objectUrl
  const afterUrl = afterAsset.objectUrl

  // Always compute live effective DPI at the artwork's current physical cm dimensions.
  const beforeValidation = evaluateSurfaceValidation(
    {
      ...placement,
      pixelWidth: preview.sourceArtwork.width_px,
      pixelHeight: preview.sourceArtwork.height_px,
    },
    activeSurface,
    surfaceConfig,
  )
  const afterValidation = evaluateSurfaceValidation(
    {
      ...placement,
      pixelWidth: preview.resultArtwork.width_px,
      pixelHeight: preview.resultArtwork.height_px,
    },
    activeSurface,
    surfaceConfig,
  )

  const beforeDpi =
    beforeValidation?.effectiveDpi ?? preview.dpiComparison?.before_effective_dpi ?? null
  const afterDpi =
    afterValidation?.effectiveDpi ?? preview.dpiComparison?.after_effective_dpi ?? null
  const dpiGain =
    beforeDpi !== null && afterDpi !== null ? Number((afterDpi - beforeDpi).toFixed(2)) : null

  const updateSliderFromClientX = (clientX: number) => {
    const stage = sliderStageRef.current
    if (!stage) {
      return
    }
    const rect = stage.getBoundingClientRect()
    if (rect.width <= 0) {
      return
    }
    const pct = Math.max(2, Math.min(98, ((clientX - rect.left) / rect.width) * 100))
    setSliderPct(Number(pct.toFixed(1)))
  }

  const handleSetZoom = (nextZoom: ZoomLevel) => {
    setZoom(nextZoom)
    if (nextZoom === 1) {
      setPan({ x: 0, y: 0 })
    }
  }

  const startPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || event.button !== 0) {
      return
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsPanning(true)
    panGestureRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      origX: pan.x,
      origY: pan.y,
    }
  }

  const movePan = (event: React.PointerEvent<HTMLDivElement>) => {
    const g = panGestureRef.current
    if (!g) {
      return
    }
    const maxPan = (zoom - 1) * 110
    const nextX = Math.max(-maxPan, Math.min(maxPan, g.origX + (event.clientX - g.startX)))
    const nextY = Math.max(-maxPan, Math.min(maxPan, g.origY + (event.clientY - g.startY)))
    setPan({ x: nextX, y: nextY })
  }

  const endPan = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!panGestureRef.current) {
      return
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    panGestureRef.current = null
    setIsPanning(false)
  }

  const handleAccept = () => {
    const ok = acceptSurfaceAIPreview(activeSurface)
    if (ok) {
      showToast(
        isEnhancement
          ? `Applied ${preview.scale ?? 2}× AI enhancement on ${SURFACE_LABELS[activeSurface]}`
          : `Applied transparent cutout on ${SURFACE_LABELS[activeSurface]}`,
        'success',
      )
    }
  }

  const imageTransformStyle = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
    transformOrigin: 'center center',
    transition: isPanning ? 'none' : 'transform 160ms ease-out',
  }

  return (
    <div
      data-testid="ai-preview-modal"
      role="dialog"
      aria-modal="true"
      aria-label={
        isEnhancement
          ? 'Review AI resolution enhancement result'
          : 'Review AI background removal result'
      }
      style={{ background: 'var(--glass-modal-scrim)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
    >
      <div className="glass-modal studio-scroll flex max-h-[92vh] w-full max-w-4xl flex-col gap-3.5 overflow-y-auto p-5 text-[var(--text-primary)]">
        {/* Header + Mode / Zoom Controls */}
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--glass-border)] pb-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight">
                {isEnhancement
                  ? `AI Resolution Enhancement (${preview.scale ?? 2}×) · ${SURFACE_LABELS[activeSurface]}`
                  : `AI Background Removal · ${SURFACE_LABELS[activeSurface]}`}
              </h2>
              <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                Preview Ready
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Original upload remains preserved immutably. Accepting creates one undoable step.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Comparison Mode Segmented Switch */}
            <div className="glass-inset inline-flex rounded-xl p-0.5 text-[11px]">
              <button
                type="button"
                data-testid="ai-view-slider"
                aria-pressed={mode === 'slider'}
                onClick={() => setMode('slider')}
                className={`cursor-pointer rounded-[9px] px-2.5 py-1 font-semibold transition ${
                  mode === 'slider'
                    ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Split Slider
              </button>
              <button
                type="button"
                data-testid="ai-view-side-by-side"
                aria-pressed={mode === 'side-by-side'}
                onClick={() => setMode('side-by-side')}
                className={`cursor-pointer rounded-[9px] px-2.5 py-1 font-semibold transition ${
                  mode === 'side-by-side'
                    ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                Side by Side
              </button>
            </div>

            {/* Detail Inspection Zoom Pills */}
            <div className="glass-inset inline-flex items-center gap-0.5 rounded-xl p-0.5 text-[11px]">
              <span className="px-1.5 text-[var(--text-muted)]" title="Detail inspection zoom">
                <ZoomInIcon className="h-3.5 w-3.5" />
              </span>
              {([1, 2, 3] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  data-testid={`ai-zoom-${level}`}
                  aria-pressed={zoom === level}
                  onClick={() => handleSetZoom(level)}
                  className={`cursor-pointer rounded-[9px] px-2 py-1 font-mono font-semibold transition ${
                    zoom === level
                      ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {level}×
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Comparison Viewport: Interactive Split Slider OR Side-by-Side */}
        {mode === 'slider' ? (
          <div className="flex flex-col gap-2">
            <div
              ref={sliderStageRef}
              data-testid="ai-slider-stage"
              onPointerDown={startPan}
              onPointerMove={movePan}
              onPointerUp={endPan}
              onPointerCancel={endPan}
              className={`checkerboard-surface relative h-80 w-full overflow-hidden rounded-2xl border border-[var(--glass-border-strong)] select-none ${
                zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
              }`}
            >
              {/* Full-frame AFTER layer (underneath right side) */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                {afterUrl ? (
                  <img
                    src={afterUrl}
                    alt="After AI processing"
                    draggable={false}
                    style={imageTransformStyle}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">
                    {afterAsset.status === 'error' ? 'After preview failed to load' : 'Loading result…'}
                  </span>
                )}
              </div>

              {/* Clipped BEFORE layer (left side up to sliderPct) */}
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center p-4"
                style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
              >
                {beforeUrl ? (
                  <img
                    src={beforeUrl}
                    alt="Before AI processing"
                    draggable={false}
                    style={imageTransformStyle}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">
                    {beforeAsset.status === 'error' ? 'Before preview failed to load' : 'Loading original…'}
                  </span>
                )}
              </div>

              {/* Floating Before / After Labels */}
              <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-full border border-white/25 bg-slate-900/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
                Before · Original
              </div>
              <div className="pointer-events-none absolute top-3 right-3 z-10 rounded-full border border-emerald-400/40 bg-emerald-950/80 px-2.5 py-1 text-[11px] font-semibold text-emerald-200 backdrop-blur-md">
                After · {isEnhancement ? `${preview.scale ?? 2}× Enhanced` : 'BG Removed'}
              </div>

              {/* Draggable Vertical Glass Divider & Handle */}
              <div
                style={{ left: `${sliderPct}%` }}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  e.currentTarget.setPointerCapture(e.pointerId)
                  draggingSliderRef.current = true
                  updateSliderFromClientX(e.clientX)
                }}
                onPointerMove={(e) => {
                  if (!draggingSliderRef.current) {
                    return
                  }
                  e.stopPropagation()
                  updateSliderFromClientX(e.clientX)
                }}
                onPointerUp={(e) => {
                  if (draggingSliderRef.current) {
                    e.stopPropagation()
                    draggingSliderRef.current = false
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId)
                    }
                  }
                }}
                onPointerCancel={() => {
                  draggingSliderRef.current = false
                }}
                className="absolute inset-y-0 z-20 -ml-4 flex w-8 cursor-ew-resize items-center justify-center touch-none"
                title="Drag left or right to compare before and after"
              >
                <div className="h-full w-[2px] bg-white shadow-[0_0_10px_rgba(15,23,42,0.45)]" />
                <div className="absolute flex h-9 w-9 items-center justify-center rounded-full border border-white/80 bg-slate-900/85 text-xs font-bold text-white shadow-lg backdrop-blur-md">
                  ◂▸
                </div>
              </div>
            </div>

            {/* Accessible fine-grained range slider synced to divider */}
            <div className="flex items-center gap-3 px-1 text-[11px] text-[var(--text-muted)]">
              <span>Before</span>
              <input
                data-testid="ai-comparison-slider"
                type="range"
                min={2}
                max={98}
                step={0.5}
                value={sliderPct}
                aria-label="Before and after comparison position"
                onChange={(e) => setSliderPct(Number.parseFloat(e.target.value))}
                className="flex-1 accent-[var(--accent)]"
              />
              <span>After</span>
              {zoom > 1 && (
                <span className="ml-2 text-[10px] text-[var(--accent-text)]">
                  Drag image to pan at {zoom}×
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="glass-inset flex flex-col gap-2 rounded-2xl p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">Before (Current)</span>
                <span className="tabular-nums font-mono text-[11px] text-[var(--text-secondary)]">
                  {preview.sourceArtwork.width_px} × {preview.sourceArtwork.height_px} px
                </span>
              </div>
              <div
                onPointerDown={startPan}
                onPointerMove={movePan}
                onPointerUp={endPan}
                onPointerCancel={endPan}
                className={`checkerboard-surface flex h-64 items-center justify-center overflow-hidden rounded-xl border border-[var(--glass-border-strong)] p-3 ${
                  zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                {beforeUrl ? (
                  <img
                    src={beforeUrl}
                    alt="Before AI processing"
                    draggable={false}
                    style={imageTransformStyle}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">
                    {beforeAsset.status === 'error' ? 'Before preview unavailable' : 'Loading…'}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-2xl border border-[var(--ok-border)] bg-[var(--ok-bg)] p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--ok-text)]">
                  After ({isEnhancement ? `${preview.scale ?? 2}× Enhanced` : 'Background Removed'})
                </span>
                <span className="tabular-nums font-mono text-[11px] text-[var(--ok-text)]">
                  {preview.resultArtwork.width_px} × {preview.resultArtwork.height_px} px
                </span>
              </div>
              <div
                onPointerDown={startPan}
                onPointerMove={movePan}
                onPointerUp={endPan}
                onPointerCancel={endPan}
                className={`checkerboard-surface flex h-64 items-center justify-center overflow-hidden rounded-xl border border-[var(--glass-border-strong)] p-3 ${
                  zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
                }`}
              >
                {afterUrl ? (
                  <img
                    src={afterUrl}
                    alt="After AI processing"
                    draggable={false}
                    style={imageTransformStyle}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[var(--text-muted)]">
                    {afterAsset.status === 'error' ? 'After preview unavailable' : 'Loading…'}
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Dimension, Transparency & Effective DPI Comparison Cards */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="glass-inset rounded-2xl p-3 text-xs">
            <p className="text-[10.5px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
              Before (Current)
            </p>
            <p
              data-testid="ai-preview-before-dims"
              className="tabular-nums mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]"
            >
              {preview.sourceArtwork.width_px} × {preview.sourceArtwork.height_px} px
            </p>
            <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
              <span>
                {preview.sourceArtwork.has_transparency ? 'Transparent PNG' : 'Opaque'}
              </span>
              <span data-testid="ai-preview-before-dpi" className="tabular-nums font-mono">
                {beforeDpi !== null ? `${beforeDpi.toFixed(2)} DPI` : '—'}
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--ok-border)] bg-[var(--ok-bg)] p-3 text-xs">
            <p className="text-[10.5px] font-semibold tracking-wide text-[var(--ok-text)] uppercase">
              After ({isEnhancement ? `${preview.scale ?? 2}× Upscaled` : 'Cutout PNG'})
            </p>
            <p
              data-testid="ai-preview-after-dims"
              className="tabular-nums mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]"
            >
              {preview.resultArtwork.width_px} × {preview.resultArtwork.height_px} px
            </p>
            <div className="mt-1 flex items-center justify-between text-[11px]">
              <span
                data-testid="ai-preview-after-transparency"
                className={
                  preview.resultArtwork.has_transparency
                    ? 'font-medium text-[var(--ok-text)]'
                    : 'font-medium text-[var(--warn-text)]'
                }
              >
                {preview.resultArtwork.has_transparency
                  ? 'Transparent PNG Verified'
                  : 'Opaque PNG'}
              </span>
              <span
                data-testid="ai-preview-after-dpi"
                className="tabular-nums font-mono font-semibold text-[var(--ok-text)]"
              >
                {afterDpi !== null ? `${afterDpi.toFixed(2)} DPI` : '—'}
              </span>
            </div>
          </div>

          <div className="glass-inset rounded-2xl p-3 text-xs">
            <p className="text-[10.5px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
              Physical Print &amp; DPI Delta
            </p>
            <p className="tabular-nums mt-1 font-mono text-sm font-semibold text-[var(--text-primary)]">
              {placement.widthCm.toFixed(2)} × {placement.heightCm.toFixed(2)} cm
            </p>
            <p className="tabular-nums mt-1 text-[11px] text-[var(--text-secondary)]">
              {dpiGain !== null && dpiGain > 0
                ? `+${dpiGain.toFixed(2)} DPI at unchanged print size`
                : 'Physical print size kept unchanged'}
            </p>
          </div>
        </div>

        {/* AI Detail-Recovery Disclaimer (always retained for enhancement or server notice) */}
        {(preview.qualityNotice || isEnhancement) && (
          <p
            data-testid="ai-preview-quality-notice"
            className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3.5 py-2 text-[11px] leading-relaxed text-[var(--warn-text)]"
          >
            {preview.qualityNotice ??
              'AI resolution enhancement increases pixel density only and does not guarantee recovery of lost original detail.'}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-[var(--glass-border)] pt-3.5">
          <button
            type="button"
            data-testid="reject-ai-preview-button"
            onClick={() => rejectSurfaceAIPreview(activeSurface)}
            className="glass-btn cursor-pointer rounded-full px-4 py-2 text-xs font-semibold"
          >
            Reject (Keep Current)
          </button>
          <button
            type="button"
            data-testid="accept-ai-preview-button"
            onClick={handleAccept}
            className="glass-btn-primary cursor-pointer rounded-full px-5 py-2 text-xs font-semibold"
          >
            Accept Result
          </button>
        </div>
      </div>
    </div>
  )
}
