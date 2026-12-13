/**
 * Print quality & boundary validation readout (FR06, FR07, NFR-U2).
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
          `Server verified: ${surfaceResult.effective_dpi.toFixed(2)} DPI · Out of bounds: ${oobText}`,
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

  return (
    <section
      data-testid="quality-indicator"
      aria-label={`Print Quality Validation — ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          Print Quality & Bounds
        </h2>
        {placement && (
          <button
            type="button"
            data-testid="verify-server-validation"
            disabled={verifying}
            onClick={() => void handleServerVerify()}
            className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:border-slate-500 disabled:opacity-50"
          >
            {verifying ? 'Checking…' : 'Verify API'}
          </button>
        )}
      </div>

      {!validation ? (
        <p className="text-xs text-slate-400">
          Place artwork on {SURFACE_LABELS[activeSurface]} to inspect live effective DPI and
          printable-area coverage.
        </p>
      ) : (
        <div className="flex flex-col gap-2 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
              <p className="text-[11px] text-slate-400">Effective DPI (min axis)</p>
              <p
                data-testid="effective-dpi-value"
                className={`mt-0.5 font-mono text-base font-bold ${
                  validation.lowResolutionWarning === true
                    ? 'text-rose-400'
                    : validation.lowResolutionWarning === false
                      ? 'text-emerald-400'
                      : 'text-slate-200'
                }`}
              >
                {validation.effectiveDpi.toFixed(2)}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                H: {validation.horizontalDpi.toFixed(2)} · V: {validation.verticalDpi.toFixed(2)}
              </p>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5">
              <p className="text-[11px] text-slate-400">Outside Print Area</p>
              <p
                data-testid="out-of-bounds-value"
                className={`mt-0.5 font-mono text-base font-bold ${
                  validation.outOfBoundsPercentage === null
                    ? 'text-slate-400'
                    : validation.outOfBoundsPercentage > 0
                      ? 'text-amber-400'
                      : 'text-emerald-400'
                }`}
              >
                {validation.outOfBoundsPercentage === null
                  ? 'N/A'
                  : `${validation.outOfBoundsPercentage.toFixed(2)}%`}
              </p>
              <p className="mt-0.5 text-[10px] text-slate-500">
                {validation.calibrationAvailable ? 'Includes rotation' : 'Uncalibrated'}
              </p>
            </div>
          </div>

          {validation.lowResolutionWarning === true && (
            <div
              data-testid="low-resolution-warning"
              className="rounded-lg border border-rose-500/45 bg-rose-950/45 px-2.5 py-2 text-[11px] text-rose-200"
            >
              <strong>Low Resolution Warning:</strong> Effective DPI is below the provisional{' '}
              {dpiThreshold ?? 150} DPI threshold. Reduce physical print size, upload a
              higher-resolution image, or use <strong>AI Resolution Enhance</strong> (increases
              pixel resolution without guaranteeing recovery of lost detail).
            </div>
          )}

          {validation.outOfBoundsPercentage !== null &&
            validation.outOfBoundsPercentage > 0 && (
              <div
                data-testid="out-of-bounds-warning"
                className="rounded-lg border border-amber-500/45 bg-amber-950/45 px-2.5 py-2 text-[11px] text-amber-200"
              >
                <strong>Boundary Warning:</strong>{' '}
                {validation.outOfBoundsPercentage.toFixed(2)}% of the rotated artwork extends
                beyond the calibrated printable area and will clip on print.
              </div>
            )}

          {serverVerifyNote && (
            <p
              data-testid="server-validation-note"
              className="rounded border border-sky-500/35 bg-sky-950/35 px-2.5 py-1.5 font-mono text-[11px] text-sky-200"
            >
              {serverVerifyNote}
            </p>
          )}
        </div>
      )}

      {surfaceConfig?.calibration_status === 'provisional' && (
        <p
          data-testid="provisional-calibration-notice"
          className="rounded-md border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[10px] leading-relaxed text-slate-400"
        >
          Provisional size M prototype calibration (unverified for manufacturing).
        </p>
      )}
    </section>
  )
}
