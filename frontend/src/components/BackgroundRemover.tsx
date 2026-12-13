/**
 * AI Background Removal control for the active garment surface (FR08).
 *
 * Uses backend rembg CPU inference, preserves original uploads immutably,
 * keeps other studio controls non-blocking during inference, and routes results
 * cleanly via AIOperationContext into before/after Accept/Reject review.
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import { runBackgroundRemovalForSurface } from '../services/projectWorkflow.ts'
import { SURFACE_LABELS } from '../types/design.ts'

export default function BackgroundRemover() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const aiOp = useDesignStore((s) => s.aiOperations[s.activeSurface])
  const clearSurfaceAIError = useDesignStore((s) => s.clearSurfaceAIError)

  if (!placement) {
    return null
  }

  const isProcessingAny = aiOp.status === 'processing'
  const isRemovingBg = isProcessingAny && aiOp.kind === 'remove_background'
  const isEligible = placement.activeVariantType === 'original'
  const showBgError = aiOp.status === 'error' && aiOp.kind === 'remove_background'

  const handleRemoveBackground = () => {
    const originatingSurface = activeSurface
    void runBackgroundRemovalForSurface(originatingSurface)
  }

  return (
    <section
      data-testid="background-remover"
      aria-label={`AI background removal for ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          AI Background Removal
        </h2>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
          rembg · u2net
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-400">
        Generate a transparent PNG variant for {SURFACE_LABELS[activeSurface]}. Your
        original uploaded image is preserved and never overwritten.
      </p>

      <button
        type="button"
        data-testid="remove-background-button"
        disabled={!isEligible || isProcessingAny}
        onClick={handleRemoveBackground}
        className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md bg-sky-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-400"
      >
        {isRemovingBg ? (
          <>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            <span>Removing background…</span>
          </>
        ) : (
          <span>Remove Background</span>
        )}
      </button>

      {!isEligible && !isProcessingAny && (
        <p data-testid="bg-remove-eligibility-hint" className="text-[11px] text-slate-400">
          {placement.activeVariantType === 'background_removed'
            ? 'Background removal is already applied to this surface. Use Undo to revert to the original.'
            : 'Background removal runs on original uploads only. Use Undo or upload a new image to re-run.'}
        </p>
      )}

      {showBgError && aiOp.errorMessage && (
        <div
          data-testid="bg-remove-error"
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-rose-500/50 bg-rose-950/50 p-2.5 text-xs text-rose-200"
        >
          <p>{aiOp.errorMessage}</p>
          <div className="flex items-center gap-2">
            {isEligible && (
              <button
                type="button"
                data-testid="retry-bg-remove-button"
                onClick={handleRemoveBackground}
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
