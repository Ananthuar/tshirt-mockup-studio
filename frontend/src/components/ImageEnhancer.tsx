/**
 * AI Image Resolution Enhancement control for the active garment surface (FR09, C5).
 *
 * Uses backend Real-ESRGAN v3 CPU inference (2x or 4x), supports both original uploads
 * and unsaved accepted background_removed variants, preserves alpha transparency, and
 * presents before/after DPI comparison with explicit Accept/Reject controls.
 */

import { useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { runImageEnhancementForSurface } from '../services/projectWorkflow.ts'
import type { UpscaleScale } from '../types/api.ts'
import { SURFACE_LABELS } from '../types/design.ts'

export default function ImageEnhancer() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const aiOp = useDesignStore((s) => s.aiOperations[s.activeSurface])
  const clearSurfaceAIError = useDesignStore((s) => s.clearSurfaceAIError)

  const [selectedScale, setSelectedScale] = useState<UpscaleScale>(2)

  if (!placement) {
    return null
  }

  const isProcessingAny = aiOp.status === 'processing'
  const isEnhancing = isProcessingAny && aiOp.kind === 'upscale'
  const isEligible =
    placement.activeVariantType === 'original' ||
    placement.activeVariantType === 'background_removed'
  const showEnhanceError = aiOp.status === 'error' && aiOp.kind === 'upscale'

  const targetWidthPx = placement.pixelWidth * selectedScale
  const targetHeightPx = placement.pixelHeight * selectedScale

  const handleEnhance = () => {
    const originatingSurface = activeSurface
    void runImageEnhancementForSurface(originatingSurface, selectedScale)
  }

  return (
    <section
      data-testid="image-enhancer"
      aria-label={`AI resolution enhancement for ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          AI Resolution Enhance
        </h2>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
          Real-ESRGAN v3
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400">
        Upscale pixel resolution while preserving transparency and physical print size.
        Increases pixel density only; does not guarantee recovery of lost original detail.
      </p>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">Scale Factor</span>
        <div className="inline-flex rounded-md border border-slate-700 bg-slate-950 p-0.5">
          {([2, 4] as const).map((scale) => (
            <button
              key={scale}
              type="button"
              data-testid={`upscale-scale-${scale}`}
              aria-pressed={selectedScale === scale}
              disabled={isProcessingAny}
              onClick={() => setSelectedScale(scale)}
              className={`cursor-pointer rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                selectedScale === scale
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {scale}×
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between text-[11px] text-slate-400">
        <span>Target Output</span>
        <span data-testid="enhance-target-dims" className="font-mono text-slate-200">
          {targetWidthPx} × {targetHeightPx} px
        </span>
      </div>

      <button
        type="button"
        data-testid="enhance-resolution-button"
        disabled={!isEligible || isProcessingAny}
        onClick={handleEnhance}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
      >
        {isEnhancing ? (
          <>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            <span>Enhancing ({aiOp.scale ?? selectedScale}×)…</span>
          </>
        ) : (
          <span>Enhance Resolution ({selectedScale}×)</span>
        )}
      </button>

      {!isEligible && !isProcessingAny && (
        <p data-testid="enhance-eligibility-hint" className="text-[11px] text-slate-400">
          This surface is already using an AI-enhanced variant. Use Undo to revert if you
          want to run enhancement again.
        </p>
      )}

      {showEnhanceError && aiOp.errorMessage && (
        <div
          data-testid="enhance-error"
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-rose-500/50 bg-rose-950/50 p-2.5 text-xs text-rose-200"
        >
          <p>{aiOp.errorMessage}</p>
          <div className="flex items-center gap-2">
            {isEligible && (
              <button
                type="button"
                data-testid="retry-enhance-button"
                onClick={handleEnhance}
                className="cursor-pointer rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => clearSurfaceAIError(activeSurface)}
              className="cursor-pointer text-[11px] text-rose-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
