/**
 * Always-visible Print Quality & Boundary Validation card pinned at top of right inspector
 * (FR06, FR07, NFR-U2).
 *
 * Derives live metrics via pure shared selectors matching backend PrintValidationService
 * and offers optional authoritative server verification via POST /api/v1/projects/{id}/validate.
 */

import { useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { runServerPrintValidation } from '../services/projectWorkflow.ts'
import { ApiClientError } from '../services/apiClient.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getLowResolutionDpiThreshold,
} from '../utils/printValidation.ts'

export default function QualityIndicator() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const garment = useDesignStore((s) => s.garment)
  const surfaceConfig = garment?.surface_config

  const [serverVerifyNote, setServerVerifyNote] = useState<string | null>(null)
  const [verifying, setVerifying] = useState(false)

  const validation = evaluateSurfaceValidation(placement, activeSurface, surfaceConfig)
  const dpiThreshold = getLowResolutionDpiThreshold(surfaceConfig)

  const handleServerVerify = async () => {
    setVerifying(true)
    setServerVerifyNote(null)
    try {
      const response = await runServerPrintValidation()
      const surfaceResult = response.surfaces[activeSurface]
      if (!surfaceResult) {
        setServerVerifyNote('Server verified: no artwork placed on this surface.')
      } else {
        const oobText =
          surfaceResult.out_of_bounds_percentage === null
            ? 'N/A'
            : `${surfaceResult.out_of_bounds_percentage.toFixed(2)}%`
        setServerVerifyNote(
          `Server verified: ${surfaceResult.effective_dpi.toFixed(2)} DPI · Outside: ${oobText}`,
        )
      }
    } catch (err: unknown) {
      setServerVerifyNote(
        err instanceof ApiClientError
          ? `Validation error: ${err.message}`
          : 'Unable to reach backend validation endpoint.',
      )
    } finally {
      setVerifying(false)
    }
  }

  const hasLowDpi = validation?.lowResolutionWarning === true
  const hasOob =
    validation !== null &&
    validation.outOfBoundsPercentage !== null &&
    validation.outOfBoundsPercentage > 0

  const statusPill = !validation
    ? { label: 'Ready', bg: 'var(--glass-inset)', border: 'var(--glass-border)', color: 'var(--text-muted)' }
    : hasLowDpi
      ? { label: 'Low DPI', bg: 'var(--danger-bg)', border: 'var(--danger-border)', color: 'var(--danger-text)' }
      : hasOob
        ? { label: 'Clip Risk', bg: 'var(--warn-bg)', border: 'var(--warn-border)', color: 'var(--warn-text)' }
        : { label: 'Print Ready', bg: 'var(--ok-bg)', border: 'var(--ok-border)', color: 'var(--ok-text)' }

  return (
    <section
      data-testid="quality-indicator"
      aria-label={`Print Quality Validation — ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-2 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            Print Quality
          </h2>
          <span
            style={{
              background: statusPill.bg,
              borderColor: statusPill.border,
              color: statusPill.color,
            }}
            className="rounded-full border px-2 py-0.5 text-[10px] font-semibold"
          >
            {statusPill.label}
          </span>
        </div>

        {placement && (
          <button
            type="button"
            data-testid="verify-server-validation"
            disabled={verifying}
            onClick={() => void handleServerVerify()}
            className="glass-btn cursor-pointer rounded-full px-2.5 py-0.5 text-[10px] font-semibold disabled:opacity-50"
          >
            {verifying ? 'Checking…' : 'Verify API'}
          </button>
        )}
      </div>

      {!validation ? (
        <p className="text-[11px] text-[var(--text-secondary)]">
          Upload or select a sample on {SURFACE_LABELS[activeSurface]} to inspect live DPI and
          boundary coverage.
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="glass-inset rounded-xl p-2">
              <p className="text-[10px] font-medium text-[var(--text-muted)]">
                Effective DPI
              </p>
              <p
                data-testid="effective-dpi-value"
                className="tabular-nums mt-0.5 font-mono text-[15px] font-bold"
                style={{
                  color:
                    validation.lowResolutionWarning === true
                      ? 'var(--danger-text)'
                      : validation.lowResolutionWarning === false
                        ? 'var(--ok-text)'
                        : 'var(--text-primary)',
                }}
              >
                {validation.effectiveDpi.toFixed(2)}
              </p>
              <p className="tabular-nums font-mono text-[9.5px] text-[var(--text-muted)]">
                H {validation.horizontalDpi.toFixed(1)} · V {validation.verticalDpi.toFixed(1)}
              </p>
            </div>

            <div className="glass-inset rounded-xl p-2">
              <p className="text-[10px] font-medium text-[var(--text-muted)]">
                Outside Bounds
              </p>
              <p
                data-testid="out-of-bounds-value"
                className="tabular-nums mt-0.5 font-mono text-[15px] font-bold"
                style={{
                  color:
                    validation.outOfBoundsPercentage === null
                      ? 'var(--text-muted)'
                      : validation.outOfBoundsPercentage > 0
                        ? 'var(--warn-text)'
                        : 'var(--ok-text)',
                }}
              >
                {validation.outOfBoundsPercentage === null
                  ? 'N/A'
                  : `${validation.outOfBoundsPercentage.toFixed(2)}%`}
              </p>
              <p className="text-[9.5px] text-[var(--text-muted)]">
                {validation.calibrationAvailable ? 'Includes rotation' : 'Uncalibrated'}
              </p>
            </div>
          </div>

          {hasLowDpi && (
            <div
              data-testid="low-resolution-warning"
              className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-2.5 py-2 text-[11px] leading-snug text-[var(--danger-text)]"
            >
              <strong>Low Resolution:</strong> Below provisional {dpiThreshold ?? 150} DPI
              threshold. Reduce size, upload a higher-res file, or run{' '}
              <strong>AI Enhance</strong> (increases pixel density only; does not guarantee
              recovery of lost detail).
            </div>
          )}

          {hasOob && (
            <div
              data-testid="out-of-bounds-warning"
              className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-2 text-[11px] leading-snug text-[var(--warn-text)]"
            >
              <strong>Manufacturing Print Boundary:</strong>{' '}
              {validation.outOfBoundsPercentage!.toFixed(2)}% extends outside the recommended
              manufacturing print box. Visual preview shows extended garment coverage, but
              production ZIP exports clip at the print boundary and coverage is not guaranteed
              for manufacturing.
            </div>
          )}

          {serverVerifyNote && (
            <p
              data-testid="server-validation-note"
              className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1.5 font-mono text-[10.5px] text-[var(--accent-text)]"
            >
              {serverVerifyNote}
            </p>
          )}
        </div>
      )}

      {surfaceConfig?.calibration_status === 'provisional' && (
        <p
          data-testid="provisional-calibration-notice"
          className="text-[10px] leading-snug text-[var(--text-muted)]"
        >
          Provisional Size {garment?.size ?? 'M'} calibration (unverified for commercial manufacturing).
        </p>
      )}
    </section>
  )
}
