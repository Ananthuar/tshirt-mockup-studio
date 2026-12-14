/**
 * AI Background Removal control for the active garment surface (FR08).
 *
 * Always visible and discoverable in the Liquid Glass studio sidebar; executes real backend
 * rembg CPU inference, preserves original uploads immutably, keeps studio controls
 * non-blocking during inference, and routes results cleanly into before/after review.
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import { runBackgroundRemovalForSurface } from '../services/projectWorkflow.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import { ScissorsIcon } from './Icons.tsx'

export default function BackgroundRemover() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const aiOp = useDesignStore((s) => s.aiOperations[s.activeSurface])
  const clearSurfaceAIError = useDesignStore((s) => s.clearSurfaceAIError)

  const isProcessingAny = aiOp.status === 'processing'
  const isRemovingBg = isProcessingAny && aiOp.kind === 'remove_background'
  const isEligible = placement !== null && placement.activeVariantType === 'original'
  const showBgError = aiOp.status === 'error' && aiOp.kind === 'remove_background'

  const handleRemoveBackground = () => {
    const originatingSurface = activeSurface
    void runBackgroundRemovalForSurface(originatingSurface)
  }

  return (
    <section
      data-testid="background-remover"
      aria-label={`AI background removal for ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-2 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <ScissorsIcon className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-primary)] uppercase">
            Remove Background
          </h2>
        </div>
        <span className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-inset)] px-2 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
          rembg · u2net
        </span>
      </div>

      <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
        {placement
          ? `Cut out the background on ${SURFACE_LABELS[activeSurface]} into a transparent PNG. Original stays preserved.`
          : `Upload artwork on ${SURFACE_LABELS[activeSurface]} to remove opaque backgrounds automatically.`}
      </p>

      <button
        type="button"
        data-testid="remove-background-button"
        disabled={!isEligible || isProcessingAny}
        onClick={handleRemoveBackground}
        className="glass-btn-primary flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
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

      {placement && !isEligible && !isProcessingAny && (
        <p
          data-testid="bg-remove-eligibility-hint"
          className="text-[10px] leading-relaxed text-[var(--text-muted)]"
        >
          {placement.activeVariantType === 'background_removed'
            ? 'Background removal is already applied. Use Undo to revert to the original.'
            : 'Background removal runs on original uploads only. Use Undo or upload a new image.'}
        </p>
      )}

      {showBgError && aiOp.errorMessage && (
        <div
          data-testid="bg-remove-error"
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]"
        >
          <p>{aiOp.errorMessage}</p>
          <div className="flex items-center gap-2">
            {isEligible && (
              <button
                type="button"
                data-testid="retry-bg-remove-button"
                onClick={handleRemoveBackground}
                className="cursor-pointer rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
              >
                Retry
              </button>
            )}
            <button
              type="button"
              onClick={() => clearSurfaceAIError(activeSurface)}
              className="cursor-pointer text-[11px] underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
