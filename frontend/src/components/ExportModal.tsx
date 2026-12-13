/**
 * Design Export modal (FR12, docs/API.md §2.8).
 *
 * Clearly distinguishes transparent per-surface Print Surface Pack (ZIP) output
 * from the visual 2D Mockup Sheet (PNG), surfaces print quality/boundary warnings
 * and provisional calibration notices, and exports the live design snapshot without
 * mutating persisted project records.
 */

import { useEffect, useMemo, useState } from 'react'
import { ApiClientError } from '../services/apiClient.ts'
import { exportCurrentDesign } from '../services/projectWorkflow.ts'
import { useDesignStore } from '../store/useDesignStore.ts'
import type { ExportDpi, ExportFormat } from '../types/api.ts'
import { SURFACE_LABELS, SURFACE_ORDER } from '../types/design.ts'
import { evaluateSurfaceValidation } from '../utils/printValidation.ts'

interface ExportModalProps {
  onClose: () => void
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export default function ExportModal({ onClose }: ExportModalProps) {
  const projectName = useDesignStore((s) => s.projectName)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const surfaces = useDesignStore((s) => s.surfaces)

  const [format, setFormat] = useState<ExportFormat>('print_bundle_zip')
  const [dpi, setDpi] = useState<ExportDpi>(150)
  const [exporting, setExporting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [lastDownload, setLastDownload] = useState<{
    filename: string
    byteSize: number
    mediaType: string
  } | null>(null)
  const calibrationStatus = garment?.surface_config.calibration_status ?? 'uncalibrated'

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !exporting) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, exporting])

  const surfaceSummary = useMemo(() => {
    return SURFACE_ORDER.map((surface) => {
      const placement = surfaces[surface]
      if (!placement) {
        return { surface, placement: null, validation: null }
      }
      return {
        surface,
        placement,
        validation: evaluateSurfaceValidation(placement, surface, garment?.surface_config),
      }
    })
  }, [surfaces, garment?.surface_config])

  const configuredSurfaces = surfaceSummary.filter((item) => item.placement !== null)
  const activeWarnings = surfaceSummary.flatMap((item) => {
    if (!item.placement || !item.validation) {
      return []
    }
    const msgs: string[] = []
    if (item.validation.lowResolutionWarning === true) {
      msgs.push(
        `${SURFACE_LABELS[item.surface]}: Low source resolution (${item.validation.effectiveDpi.toFixed(2)} DPI).`,
      )
    }
    if (
      item.validation.outOfBoundsPercentage !== null &&
      item.validation.outOfBoundsPercentage > 0
    ) {
      msgs.push(
        `${SURFACE_LABELS[item.surface]}: ${item.validation.outOfBoundsPercentage.toFixed(2)}% extends outside the printable area and will be clipped at print borders.`,
      )
    }
    return msgs
  })

  const handleExport = async () => {
    if (exporting) {
      return
    }
    setExporting(true)
    setErrorMessage(null)
    try {
      const downloaded = await exportCurrentDesign({ format, dpi })
      setLastDownload(downloaded)
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Unable to export design due to a network or server error.',
      )
    } finally {
      setExporting(false)
    }
  }

  return (
    <div
      data-testid="export-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h2 id="export-modal-title" className="text-base font-semibold text-white">
              Export Customized Design
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Exports your current live design snapshot directly from backend-verified artwork
              files without modifying or saving your project.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-export-modal"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        {/* Format selection clearly distinguishing Print Surface Pack vs Visual Mockup */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            data-testid="export-format-print_bundle_zip"
            aria-pressed={format === 'print_bundle_zip'}
            onClick={() => setFormat('print_bundle_zip')}
            className={`flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
              format === 'print_bundle_zip'
                ? 'border-emerald-400 bg-emerald-500/10 ring-1 ring-emerald-400/50'
                : 'border-slate-700 bg-slate-950/60 hover:border-slate-500'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                Print Surface Pack (ZIP)
              </span>
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-200">
                Print Artwork
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">
              Transparent RGBA PNG per configured surface sized to provisional size M
              printable boundaries with rotation, embedded DPI metadata,{' '}
              <span className="font-mono">manifest.json</span>, and visual spec sheet.
            </p>
          </button>

          <button
            type="button"
            data-testid="export-format-mockup_sheet_png"
            aria-pressed={format === 'mockup_sheet_png'}
            onClick={() => setFormat('mockup_sheet_png')}
            className={`flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3.5 text-left transition ${
              format === 'mockup_sheet_png'
                ? 'border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/50'
                : 'border-slate-700 bg-slate-950/60 hover:border-slate-500'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">
                Visual Mockup Sheet (PNG)
              </span>
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200">
                Visual Preview
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-300">
              Single 4-panel 2D garment visual review sheet over your selected garment colour
              with dimensions and DPI readouts. Not a calibrated production print file.
            </p>
          </button>
        </div>

        {/* Print bundle resolution selector */}
        {format === 'print_bundle_zip' && (
          <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-medium text-white">Surface PNG Output Resolution</p>
              <p className="text-[11px] text-slate-400">
                150 DPI is lightweight (~1772×2362 px torso); 300 DPI yields higher-density
                print canvases (~3543×4724 px torso).
              </p>
            </div>
            <div className="inline-flex shrink-0 rounded-md border border-slate-700 bg-slate-900 p-0.5">
              {([150, 300] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  data-testid={`export-dpi-${val}`}
                  aria-pressed={dpi === val}
                  disabled={exporting}
                  onClick={() => setDpi(val)}
                  className={`cursor-pointer rounded px-2.5 py-1 font-mono text-xs font-semibold transition ${
                    dpi === val
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {val} DPI
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live design summary */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-slate-200">
              Exporting · {projectName.trim() || 'Untitled Project'}
            </span>
            {hasUnsavedChanges && (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                Includes unsaved live edits
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
            <span>
              Colour:{' '}
              <strong className="font-mono text-white">{garmentColor}</strong>
            </span>
            <span>
              Configured Surfaces:{' '}
              <strong className="text-white">
                {configuredSurfaces.length > 0
                  ? configuredSurfaces.map((s) => SURFACE_LABELS[s.surface]).join(', ')
                  : 'Blank garment (0 surfaces)'}
              </strong>
            </span>
          </div>

          {activeWarnings.length > 0 && (
            <div
              data-testid="export-print-warnings"
              className="mt-1 rounded-lg border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200"
            >
              <p className="font-semibold">Print Quality & Boundary Warnings:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {activeWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <p className="rounded-lg border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
          {calibrationStatus === 'uncalibrated' ? (
            <>
              <strong>Uncalibrated Garment Notice:</strong> Garment physical calibration is
              currently unavailable ({garment?.name ?? 'Garment'} v
              {garment?.calibration_version ?? 1}). Exported surface canvases use fallback
              prototype bounding boxes and are not verified for commercial manufacturing.
            </>
          ) : (
            <>
              <strong>Provisional Calibration Notice:</strong> Exported surface dimensions use
              provisional size M prototype calibration ({garment?.name ?? 'Classic Crew-Neck T-Shirt'}{' '}
              v{garment?.calibration_version ?? 1}) and are not verified for commercial garment
              manufacturing without physical template verification.
            </>
          )}
        </p>

        {errorMessage && (
          <div
            data-testid="export-error-banner"
            role="alert"
            className="rounded-lg border border-rose-500/50 bg-rose-950/50 p-3 text-xs text-rose-200"
          >
            {errorMessage}
          </div>
        )}

        {lastDownload && (
          <div
            data-testid="export-success-banner"
            className="rounded-lg border border-emerald-500/40 bg-emerald-950/35 p-3 text-xs text-emerald-200"
          >
            Download initiated:{' '}
            <strong data-testid="export-downloaded-filename" className="font-mono text-white">
              {lastDownload.filename}
            </strong>{' '}
            ({formatByteSize(lastDownload.byteSize)})
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="cursor-pointer rounded-md border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
          >
            Close
          </button>
          <button
            type="button"
            data-testid="submit-export-button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="flex cursor-pointer items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Generating Export…</span>
              </>
            ) : (
              <span>
                {format === 'print_bundle_zip'
                  ? `Export Print Pack (${dpi} DPI ZIP)`
                  : 'Export Visual Mockup (PNG)'}
              </span>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
