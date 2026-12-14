/**
 * Design Export modal in Apple Liquid Glass styling (FR12, docs/API.md §2.8).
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
import { evaluateSurfaceValidation, getSurfaceCalibration } from '../utils/printValidation.ts'
import { CloseIcon, DownloadIcon } from './Icons.tsx'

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
  const showToast = useDesignStore((s) => s.showToast)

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
  const frontCal = getSurfaceCalibration(garment?.surface_config, 'front')
  const sleeveCal = getSurfaceCalibration(garment?.surface_config, 'left_sleeve')
  const torsoW = frontCal?.printable_width_cm ?? 30
  const torsoH = frontCal?.printable_height_cm ?? 40
  const sleeveW = sleeveCal?.printable_width_cm ?? 10
  const sleeveH = sleeveCal?.printable_height_cm ?? 10
  const pxFor = (cm: number, targetDpi: ExportDpi) => Math.round((cm / 2.54) * targetDpi)
  const torso150 = `${pxFor(torsoW, 150)}×${pxFor(torsoH, 150)}`
  const torso300 = `${pxFor(torsoW, 300)}×${pxFor(torsoH, 300)}`
  const sleeve150 = `${pxFor(sleeveW, 150)}×${pxFor(sleeveH, 150)}`
  const sleeve300 = `${pxFor(sleeveW, 300)}×${pxFor(sleeveH, 300)}`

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
      showToast(`Exported ${downloaded.filename}`, 'success')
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
      style={{ background: 'var(--glass-modal-scrim)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
    >
      <div className="glass-modal studio-scroll flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto p-5 text-[var(--text-primary)]">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-border)] pb-3.5">
          <div>
            <h2 id="export-modal-title" className="text-base font-semibold tracking-tight">
              Export Customized Design
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Exports your current live design snapshot directly from backend-verified artwork
              files without modifying or saving your project.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-export-modal"
            onClick={onClose}
            aria-label="Close export dialog"
            className="glass-btn flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <CloseIcon />
          </button>
        </div>

        {/* Format selection clearly distinguishing Print Surface Pack vs Visual Mockup */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button
            type="button"
            data-testid="export-format-print_bundle_zip"
            aria-pressed={format === 'print_bundle_zip'}
            onClick={() => setFormat('print_bundle_zip')}
            className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3.5 text-left transition ${
              format === 'print_bundle_zip'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]'
                : 'border-[var(--glass-border-strong)] bg-[var(--glass-inset)] hover:bg-[var(--glass-inset-hover)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Print Surface Pack (ZIP)
              </span>
              <span className="rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ok-text)]">
                Print Artwork
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Transparent RGBA PNG per configured surface clipped strictly to Size{' '}
              {garment?.size ?? 'M'} calibrated manufacturing print bounds ({Number(torsoW.toFixed(1))}×
              {Number(torsoH.toFixed(1))} cm torso · {Number(sleeveW.toFixed(1))}×
              {Number(sleeveH.toFixed(1))} cm sleeves)
              with rotation, DPI metadata, <span className="font-mono">manifest.json</span>, and
              visual spec sheet.
            </p>
          </button>

          <button
            type="button"
            data-testid="export-format-mockup_sheet_png"
            aria-pressed={format === 'mockup_sheet_png'}
            onClick={() => setFormat('mockup_sheet_png')}
            className={`flex cursor-pointer flex-col gap-1.5 rounded-2xl border p-3.5 text-left transition ${
              format === 'mockup_sheet_png'
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] ring-1 ring-[var(--accent-border)]'
                : 'border-[var(--glass-border-strong)] bg-[var(--glass-inset)] hover:bg-[var(--glass-inset-hover)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Visual Mockup Sheet (PNG)
              </span>
              <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                Visual Preview
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
              Single 4-panel garment-shaped 2D visual review sheet showing extended artwork
              coverage clipped to garment surfaces alongside the recommended print guide. Differs
              from clipped manufacturing ZIP files.
            </p>
          </button>
        </div>

        {/* Print bundle resolution selector */}
        {format === 'print_bundle_zip' && (
          <div className="glass-inset flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5">
            <div>
              <p className="text-xs font-medium text-[var(--text-primary)]">
                Surface PNG Output Resolution
              </p>
              <p data-testid="export-dpi-dimensions-hint" className="text-[11px] text-[var(--text-secondary)]">
                Size {garment?.size ?? 'M'} calibrated canvases: 150 DPI ({torso150} px torso ·{' '}
                {sleeve150} px sleeve); 300 DPI ({torso300} px torso · {sleeve300} px sleeve).
              </p>
            </div>
            <div className="glass-inset inline-flex shrink-0 rounded-xl p-0.5">
              {([150, 300] as const).map((val) => (
                <button
                  key={val}
                  type="button"
                  data-testid={`export-dpi-${val}`}
                  aria-pressed={dpi === val}
                  disabled={exporting}
                  onClick={() => setDpi(val)}
                  className={`cursor-pointer rounded-[9px] px-2.5 py-1 font-mono text-xs font-semibold transition ${
                    dpi === val
                      ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {val} DPI
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Live design summary */}
        <div className="glass-inset flex flex-col gap-2 rounded-2xl p-3.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-[var(--text-primary)]">
              Exporting · {projectName.trim() || 'Untitled Project'}
            </span>
            {hasUnsavedChanges && (
              <span className="rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--warn-text)]">
                Includes unsaved live edits
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
            <span>
              Garment:{' '}
              <strong className="text-[var(--text-primary)]">
                Size {garment?.size ?? 'M'} (Cal v{garment?.calibration_version ?? 1})
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              Colour:
              <span
                className="inline-block h-3 w-3 rounded-full border border-slate-400/40"
                style={{ backgroundColor: garmentColor }}
              />
              <strong className="font-mono text-[var(--text-primary)]">{garmentColor}</strong>
            </span>
            <span>
              Configured Surfaces:{' '}
              <strong className="text-[var(--text-primary)]">
                {configuredSurfaces.length > 0
                  ? configuredSurfaces.map((s) => SURFACE_LABELS[s.surface]).join(', ')
                  : 'Blank garment (0 surfaces)'}
              </strong>
            </span>
          </div>

          {activeWarnings.length > 0 && (
            <div
              data-testid="export-print-warnings"
              className="mt-1 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2.5 text-[11px] text-[var(--warn-text)]"
            >
              <p className="font-semibold">Print Quality &amp; Boundary Warnings:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {activeWarnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <p className="rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3 py-2 text-[11px] leading-relaxed text-[var(--warn-text)]">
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
              provisional Size {garment?.size ?? 'M'} prototype calibration (
              {garment?.name ?? 'Classic Crew-Neck T-Shirt'} v
              {garment?.calibration_version ?? 1}) and are not verified for commercial garment
              manufacturing without physical template verification.
            </>
          )}
        </p>

        {errorMessage && (
          <div
            data-testid="export-error-banner"
            role="alert"
            className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
          >
            {errorMessage}
          </div>
        )}

        {lastDownload && (
          <div
            data-testid="export-success-banner"
            className="rounded-xl border border-[var(--ok-border)] bg-[var(--ok-bg)] p-3 text-xs text-[var(--ok-text)]"
          >
            Download initiated:{' '}
            <strong data-testid="export-downloaded-filename" className="font-mono">
              {lastDownload.filename}
            </strong>{' '}
            ({formatByteSize(lastDownload.byteSize)})
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--glass-border)] pt-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={exporting}
            className="glass-btn cursor-pointer rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50"
          >
            Close
          </button>
          <button
            type="button"
            data-testid="submit-export-button"
            disabled={exporting}
            onClick={() => void handleExport()}
            className="glass-btn-primary flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                <span>Generating Export…</span>
              </>
            ) : (
              <>
                <DownloadIcon />
                <span>
                  {format === 'print_bundle_zip'
                    ? `Export Print Pack (${dpi} DPI ZIP)`
                    : 'Export Visual Mockup (PNG)'}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  )
}
