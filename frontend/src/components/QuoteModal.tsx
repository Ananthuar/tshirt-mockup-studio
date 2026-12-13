/**
 * Customer Quotation Request modal (FR13, docs/API.md §2.9).
 *
 * Submits an immutable backend design snapshot of the live current studio design
 * (including unsaved changes) with durable Idempotency-Key deduplication, without
 * modifying persisted project or surface state, calculating automatic commercial
 * pricing, or claiming emails have been sent.
 */

import { useEffect, useMemo, useState } from 'react'
import { ApiClientError } from '../services/apiClient.ts'
import {
  createClientIdempotencyKey,
  submitQuoteForCurrentDesign,
} from '../services/projectWorkflow.ts'
import { useDesignStore } from '../store/useDesignStore.ts'
import type { QuoteResponseDto } from '../types/api.ts'
import { SURFACE_LABELS, SURFACE_ORDER } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getLowResolutionDpiThreshold,
} from '../utils/printValidation.ts'

interface QuoteModalProps {
  onClose: () => void
}

export default function QuoteModal({ onClose }: QuoteModalProps) {
  const projectName = useDesignStore((s) => s.projectName)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const surfaces = useDesignStore((s) => s.surfaces)

  const [customerName, setCustomerName] = useState('')
  const [email, setEmail] = useState('')
  const [quantityText, setQuantityText] = useState('25')
  const [notes, setNotes] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    createClientIdempotencyKey('quote'),
  )
  const [submitting, setSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [errorDetails, setErrorDetails] = useState<string[]>([])
  const [submittedQuote, setSubmittedQuote] = useState<QuoteResponseDto | null>(null)
  const dpiThreshold = getLowResolutionDpiThreshold(garment?.surface_config)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, submitting])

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
        `${SURFACE_LABELS[item.surface]}: Low resolution (${item.validation.effectiveDpi.toFixed(2)} DPI, below provisional ${dpiThreshold ?? 150} DPI threshold).`,
      )
    }
    if (
      item.validation.outOfBoundsPercentage !== null &&
      item.validation.outOfBoundsPercentage > 0
    ) {
      msgs.push(
        `${SURFACE_LABELS[item.surface]}: ${item.validation.outOfBoundsPercentage.toFixed(2)}% of artwork extends outside the printable boundary.`,
      )
    }
    return msgs
  })

  // Any input modification creates a fresh logical submission key so intentional edits
  // never conflict with a previous key while rapid retries reuse the exact same key.
  const invalidateIdempotencyKey = () => {
    setIdempotencyKey(createClientIdempotencyKey('quote'))
  }

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submitting) {
      return
    }

    const trimmedName = customerName.trim()
    const trimmedEmail = email.trim()
    const parsedQty = Number.parseInt(quantityText, 10)
    const trimmedNotes = notes.trim()

    if (!trimmedName) {
      setErrorMessage('Please enter your name before submitting a quotation request.')
      setErrorDetails([])
      return
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(trimmedEmail)) {
      setErrorMessage('Please enter a valid contact email address.')
      setErrorDetails([])
      return
    }
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      setErrorMessage('Quantity must be a positive whole number (at least 1).')
      setErrorDetails([])
      return
    }

    setSubmitting(true)
    setErrorMessage(null)
    setErrorDetails([])

    try {
      const response = await submitQuoteForCurrentDesign({
        customerName: trimmedName,
        email: trimmedEmail,
        quantity: parsedQty,
        notes: trimmedNotes ? trimmedNotes : null,
        idempotencyKey,
      })
      setSubmittedQuote(response)
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message)
        setErrorDetails(err.details.map((d) => `${d.field}: ${d.message}`))
      } else {
        setErrorMessage(
          'Unable to submit quotation request due to a network error. Retrying with the same details is deduplicated automatically.',
        )
        setErrorDetails([])
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      data-testid="quote-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quote-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3">
          <div>
            <h2 id="quote-modal-title" className="text-base font-semibold text-white">
              Request Production Quotation
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Submits an immutable server-validated snapshot of your current live design
              without modifying or auto-saving your project.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-quote-modal"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        {submittedQuote ? (
          <div
            data-testid="quote-confirmation"
            className="flex flex-col gap-3.5 rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-emerald-200">
                Quotation Request Recorded
              </h3>
              <span
                data-testid="quote-confirmation-status"
                className="rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-200 uppercase"
              >
                {submittedQuote.status}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-slate-400">Quotation Reference ID</span>
                <p
                  data-testid="quote-reference-id"
                  className="mt-0.5 font-mono text-[11px] break-all text-white"
                >
                  {submittedQuote.id}
                </p>
              </div>
              <div>
                <span className="text-slate-400">Submitted At (UTC)</span>
                <p className="mt-0.5 font-mono text-[11px] text-slate-200">
                  {submittedQuote.created_at}
                </p>
              </div>
              <div>
                <span className="text-slate-400">Customer</span>
                <p className="mt-0.5 text-slate-200">
                  {submittedQuote.customer_name} ({submittedQuote.email})
                </p>
              </div>
              <div>
                <span className="text-slate-400">Requested Quantity</span>
                <p className="mt-0.5 font-mono text-white">{submittedQuote.quantity} units</p>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-slate-300">
              An immutable snapshot of your garment calibration, colour, surfaces, artwork
              lineage, and authoritative print validation has been stored in PostgreSQL. Later
              edits to your project will not alter this quotation snapshot. No automatic price
              estimate was calculated and no outbound email was sent by this local prototype.
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                data-testid="quote-done-button"
                onClick={onClose}
                className="cursor-pointer rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                Return to Studio
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            {/* Current live design summary */}
            <div className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/75 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">
                  Design Summary · {projectName.trim() || 'Untitled Project'}
                </span>
                {hasUnsavedChanges && (
                  <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-medium text-amber-200">
                    Includes unsaved live edits (project stays unsaved)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
                <span>
                  Garment:{' '}
                  <strong className="text-white">
                    {garment
                      ? `${garment.name} (Size ${garment.size}, Cal v${garment.calibration_version} ${garment.surface_config.calibration_status ?? 'provisional'})`
                      : 'Classic Crew-Neck T-Shirt (Size M)'}
                  </strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  Colour:
                  <span
                    className="inline-block h-3 w-3 rounded-full border border-white/30"
                    style={{ backgroundColor: garmentColor }}
                  />
                  <strong className="font-mono text-white">{garmentColor}</strong>
                </span>
              </div>

              {configuredSurfaces.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  Surfaces: Blank garment (provisional blank-garment quotation with all four
                  surfaces empty).
                </p>
              ) : (
                <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {configuredSurfaces.map(({ surface, placement, validation }) => (
                    <li
                      key={surface}
                      className="rounded border border-slate-800 bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-300"
                    >
                      <span className="font-semibold text-white">{SURFACE_LABELS[surface]}:</span>{' '}
                      {placement!.widthCm.toFixed(2)}×{placement!.heightCm.toFixed(2)} cm ·{' '}
                      {placement!.pixelWidth}×{placement!.pixelHeight} px ·{' '}
                      {validation ? `${validation.effectiveDpi.toFixed(1)} DPI` : '—'}
                    </li>
                  ))}
                </ul>
              )}

              {activeWarnings.length > 0 && (
                <div
                  data-testid="quote-print-warnings"
                  className="mt-1 rounded-lg border border-amber-500/40 bg-amber-950/35 p-2.5 text-[11px] text-amber-200"
                >
                  <p className="font-semibold">Print Quality & Boundary Notices:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {activeWarnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Customer quotation fields */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-slate-300">
                <span>
                  Customer Name <span className="text-rose-400">*</span>
                </span>
                <input
                  data-testid="quote-customer-name"
                  type="text"
                  required
                  maxLength={160}
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value)
                    invalidateIdempotencyKey()
                  }}
                  placeholder="Alex Rivera"
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-slate-300">
                <span>
                  Contact Email <span className="text-rose-400">*</span>
                </span>
                <input
                  data-testid="quote-email"
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    invalidateIdempotencyKey()
                  }}
                  placeholder="alex@example.com"
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs text-slate-300">
                <span>
                  Quantity (Units) <span className="text-rose-400">*</span>
                </span>
                <input
                  data-testid="quote-quantity"
                  type="number"
                  min={1}
                  max={1000000}
                  step={1}
                  required
                  value={quantityText}
                  onChange={(e) => {
                    setQuantityText(e.target.value)
                    invalidateIdempotencyKey()
                  }}
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-emerald-400 focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-slate-300 sm:col-span-2">
                <span>Additional Notes (Optional)</span>
                <textarea
                  data-testid="quote-notes"
                  rows={2}
                  maxLength={4000}
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value)
                    invalidateIdempotencyKey()
                  }}
                  placeholder="Print method preferences, target delivery date, or garment notes…"
                  className="rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
                />
              </label>
            </div>

            {errorMessage && (
              <div
                data-testid="quote-error-banner"
                role="alert"
                className="rounded-lg border border-rose-500/50 bg-rose-950/50 p-3 text-xs text-rose-200"
              >
                <p className="font-medium">{errorMessage}</p>
                {errorDetails.length > 0 && (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px]">
                    {errorDetails.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <p className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-[11px] leading-relaxed text-slate-400">
              Submitting records an immutable quotation request snapshot for review. This
              prototype does not calculate automatic commercial pricing or send outbound
              confirmation emails. Duplicate retries are protected via server-side{' '}
              <span className="font-mono text-slate-300">Idempotency-Key</span>.
            </p>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="cursor-pointer rounded-md border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="submit-quote-button"
                disabled={submitting}
                className="flex cursor-pointer items-center gap-2 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                    <span>Submitting Quote…</span>
                  </>
                ) : (
                  <span>Submit Quotation Request</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
