/**
 * AI Image Resolution Enhancement control for the active garment surface (FR09, C5).
 *
 * Always discoverable in the Liquid Glass sidebar; invokes real backend Real-ESRGAN v3
 * CPU inference (2x or 4x) on original or accepted background_removed variants, preserves
 * transparency and physical print cm, and retains the detail-recovery disclaimer.
 */

import { useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { runImageEnhancementForSurface } from '../services/projectWorkflow.ts'
import type { UpscaleScale } from '../types/api.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import { SparklesIcon } from './Icons.tsx'

export default function ImageEnhancer() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const aiOp = useDesignStore((s) => s.aiOperations[s.activeSurface])
  const clearSurfaceAIError = useDesignStore((s) => s.clearSurfaceAIError)

  const [selectedScale, setSelectedScale] = useState<UpscaleScale>(2)

  const isProcessingAny = aiOp.status === 'processing'
  const isEnhancing = isProcessingAny && aiOp.kind === 'upscale'
  const isEligible =
    placement !== null &&
    (placement.activeVariantType === 'original' ||
      placement.activeVariantType === 'background_removed')
  const showEnhanceError = aiOp.status === 'error' && aiOp.kind === 'upscale'

  const targetWidthPx = placement ? placement.pixelWidth * selectedScale : null
  const targetHeightPx = placement ? placement.pixelHeight * selectedScale : null

  const handleEnhance = () => {
    const originatingSurface = activeSurface
    void runImageEnhancementForSurface(originatingSurface, selectedScale)
  }

  return (
    <section
      data-testid="image-enhancer"
      aria-label={`AI resolution enhancement for ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-2 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SparklesIcon className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-primary)] uppercase">
            AI Enhance
          </h2>
        </div>
        <span className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-inset)] px-2 py-0.5 font-mono text-[9px] text-[var(--text-muted)]">
          Real-ESRGAN v3
        </span>
      </div>

      <p className="text-[10.5px] leading-relaxed text-[var(--text-secondary)]">
        Upscale pixel resolution while preserving transparency and physical cm size. Increases
        pixel density only; does not guarantee recovery of lost original detail.
      </p>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[var(--text-secondary)]">Scale</span>
        <div className="glass-inset inline-flex rounded-xl p-0.5">
          {([2, 4] as const).map((scale) => (
            <button
              key={scale}
              type="button"
              data-testid={`upscale-scale-${scale}`}
              aria-pressed={selectedScale === scale}
              disabled={isProcessingAny}
              onClick={() => setSelectedScale(scale)}
              className={`cursor-pointer rounded-[9px] px-2.5 py-1 text-[11px] font-semibold transition ${
                selectedScale === scale
                  ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              } disabled:cursor-not-allowed disabled:opacity-50`}
            >
              {scale}×
            </button>
          ))}
        </div>
      </div>

      {targetWidthPx !== null && targetHeightPx !== null && (
        <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>Target Output</span>
          <span
            data-testid="enhance-target-dims"
            className="tabular-nums font-mono font-medium text-[var(--text-primary)]"
          >
            {targetWidthPx} × {targetHeightPx} px
          </span>
        </div>
      )}

      <button
        type="button"
        data-testid="enhance-resolution-button"
        disabled={!isEligible || isProcessingAny}
        onClick={handleEnhance}
        className="glass-btn-ink flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45"
      >
        {isEnhancing ? (
          <>
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-current/30 border-t-current" />
            <span>Enhancing ({aiOp.scale ?? selectedScale}×)…</span>
          </>
        ) : (
          <span>Enhance Resolution ({selectedScale}×)</span>
        )}
      </button>

      {placement && !isEligible && !isProcessingAny && (
        <p
          data-testid="enhance-eligibility-hint"
          className="text-[10px] leading-relaxed text-[var(--text-muted)]"
        >
          This surface already uses an AI-enhanced variant. Use Undo to revert if needed.
        </p>
      )}

      {showEnhanceError && aiOp.errorMessage && (
        <div
          data-testid="enhance-error"
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]"
        >
          <p>{aiOp.errorMessage}</p>
          <div className="flex items-center gap-2">
            {isEligible && (
              <button
                type="button"
                data-testid="retry-enhance-button"
                onClick={handleEnhance}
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
