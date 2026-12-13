/**
 * Before/After AI Result Review Dialog for Background Removal (FR08) and
 * Image Resolution Enhancement (FR09).
 *
 * Displays side-by-side comparison over a transparency checkerboard, pixel
 * dimensions, recalculated conservative effective DPI at unchanged physical cm,
 * resolution-vs-detail notice, and explicit Accept / Reject controls.
 */

import { resolveBackendAssetUrl } from '../services/apiClient.ts'
import { useDesignStore } from '../store/useDesignStore.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import { evaluateSurfaceValidation } from '../utils/printValidation.ts'

export default function AIPreviewModal() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const preview = useDesignStore((s) => s.aiPreviews[s.activeSurface])
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const surfaceConfig = useDesignStore((s) => s.garment?.surface_config)
  const acceptSurfaceAIPreview = useDesignStore((s) => s.acceptSurfaceAIPreview)
  const rejectSurfaceAIPreview = useDesignStore((s) => s.rejectSurfaceAIPreview)

  if (!preview || !placement) {
    return null
  }

  const isEnhancement = preview.kind === 'upscale'
  const beforeUrl = resolveBackendAssetUrl(preview.sourceArtwork.file_url)
  const afterUrl = resolveBackendAssetUrl(preview.resultArtwork.file_url)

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              {isEnhancement
                ? `Review AI Resolution Enhancement (${preview.scale ?? 2}×) · ${SURFACE_LABELS[activeSurface]}`
                : `Review AI Background Removal · ${SURFACE_LABELS[activeSurface]}`}
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Original upload remains preserved immutably. Accepting updates the canvas and
              3D preview with one undoable history entry (persisted when you Save Project).
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-200">
            Preview Ready
          </span>
        </div>

        {/* Side-by-side Before / After comparison over transparency checkerboard */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Before (Current)</span>
              <span
                data-testid="ai-preview-before-dims"
                className="font-mono text-[11px] text-slate-300"
              >
                {preview.sourceArtwork.width_px} × {preview.sourceArtwork.height_px} px
              </span>
            </div>

            <div className="flex h-56 items-center justify-center overflow-hidden rounded-lg border border-slate-700/80 bg-[linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b),linear-gradient(45deg,#1e293b_25%,#0f172a_25%,#0f172a_75%,#1e293b_75%,#1e293b)] bg-[length:20px_20px] bg-[position:0_0,10px_10px] p-2">
              <img
                src={beforeUrl}
                alt="Before AI processing"
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>
                {preview.sourceArtwork.has_transparency
                  ? 'Transparent PNG'
                  : 'Opaque Background'}
              </span>
              <span data-testid="ai-preview-before-dpi" className="font-mono text-slate-200">
                {beforeDpi !== null ? `${beforeDpi.toFixed(2)} DPI` : '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-xl border border-emerald-500/40 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-emerald-300">
                After ({isEnhancement ? `${preview.scale ?? 2}× Enhanced` : 'Background Removed'})
              </span>
              <span
                data-testid="ai-preview-after-dims"
                className="font-mono text-[11px] text-emerald-200"
              >
                {preview.resultArtwork.width_px} × {preview.resultArtwork.height_px} px
              </span>
            </div>

            <div className="flex h-56 items-center justify-center overflow-hidden rounded-lg border border-slate-700/80 bg-[linear-gradient(45deg,#1e293b_25%,transparent_25%,transparent_75%,#1e293b_75%,#1e293b),linear-gradient(45deg,#1e293b_25%,#0f172a_25%,#0f172a_75%,#1e293b_75%,#1e293b)] bg-[length:20px_20px] bg-[position:0_0,10px_10px] p-2">
              <img
                src={afterUrl}
                alt="After AI processing"
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span
                data-testid="ai-preview-after-transparency"
                className={
                  preview.resultArtwork.has_transparency ? 'text-emerald-300' : 'text-amber-300'
                }
              >
                {preview.resultArtwork.has_transparency
                  ? 'Transparent PNG Verified'
                  : 'Opaque PNG'}
              </span>
              <span data-testid="ai-preview-after-dpi" className="font-mono text-emerald-200">
                {afterDpi !== null ? `${afterDpi.toFixed(2)} DPI` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Summary strip: physical print size & DPI change */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 text-xs text-slate-300">
          <span>
            Print size kept unchanged:{' '}
            <strong className="font-mono text-white">
              {placement.widthCm.toFixed(2)} × {placement.heightCm.toFixed(2)} cm
            </strong>
          </span>
          <span>
            Effective DPI:{' '}
            <strong className="font-mono text-slate-200">
              {beforeDpi !== null ? beforeDpi.toFixed(2) : '—'}
            </strong>{' '}
            →{' '}
            <strong className="font-mono text-emerald-300">
              {afterDpi !== null ? afterDpi.toFixed(2) : '—'}
            </strong>
          </span>
        </div>

        {preview.qualityNotice && (
          <p
            data-testid="ai-preview-quality-notice"
            className="rounded-lg border border-amber-500/35 bg-amber-950/35 px-3 py-2 text-[11px] leading-relaxed text-amber-200"
          >
            {preview.qualityNotice}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 pt-3">
          <button
            type="button"
            data-testid="reject-ai-preview-button"
            onClick={() => rejectSurfaceAIPreview(activeSurface)}
            className="cursor-pointer rounded-md border border-slate-600 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            Reject (Keep Current)
          </button>
          <button
            type="button"
            data-testid="accept-ai-preview-button"
            onClick={() => acceptSurfaceAIPreview(activeSurface)}
            className="cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
          >
            Accept Result
          </button>
        </div>
      </div>
    </div>
  )
}
