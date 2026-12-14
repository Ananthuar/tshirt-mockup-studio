/**
 * Customer Quotation Request modal in Apple Liquid Glass styling (FR13, docs/API.md §2.9).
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
import { CloseIcon } from './Icons.tsx'

interface QuoteModalProps {
  onClose: () => void
}

export default function QuoteModal({ onClose }: QuoteModalProps) {
  const projectName = useDesignStore((s) => s.projectName)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const garment = useDesignStore((s) => s.garment)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const surfaces = useDesignStore((s) => s.surfaces)
  const showToast = useDesignStore((s) => s.showToast)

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
      showToast('Quotation request recorded.', 'success')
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
      style={{ background: 'var(--glass-modal-scrim)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
    >
      <div className="glass-modal studio-scroll flex max-h-[90vh] w-full max-w-2xl flex-col gap-4 overflow-y-auto p-5 text-[var(--text-primary)]">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-border)] pb-3.5">
          <div>
            <h2 id="quote-modal-title" className="text-base font-semibold tracking-tight">
              Request Production Quotation
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Submits an immutable server-validated snapshot of your current live design
              without modifying or auto-saving your project.
            </p>
          </div>
          <button
            type="button"
            data-testid="close-quote-modal"
            onClick={onClose}
            aria-label="Close quotation dialog"
            className="glass-btn flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <CloseIcon />
          </button>
        </div>

        {submittedQuote ? (
          <div
            data-testid="quote-confirmation"
            className="flex flex-col gap-3.5 rounded-2xl border border-[var(--ok-border)] bg-[var(--ok-bg)] p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[var(--ok-text)]">
                Quotation Request Recorded
              </h3>
              <span
                data-testid="quote-confirmation-status"
                className="rounded-full border border-[var(--ok-border)] bg-[var(--glass-control-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ok-text)] uppercase"
              >
                {submittedQuote.status}
              </span>
            </div>

            <div className="glass-inset grid grid-cols-1 gap-2 rounded-xl p-3 text-xs sm:grid-cols-2">
              <div>
                <span className="text-[var(--text-muted)]">Quotation Reference ID</span>
                <p
                  data-testid="quote-reference-id"
                  className="mt-0.5 font-mono text-[11px] break-all text-[var(--text-primary)]"
                >
                  {submittedQuote.id}
                </p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Submitted At (UTC)</span>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--text-primary)]">
                  {submittedQuote.created_at}
                </p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Customer</span>
                <p className="mt-0.5 text-[var(--text-primary)]">
                  {submittedQuote.customer_name} ({submittedQuote.email})
                </p>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Requested Quantity</span>
                <p className="tabular-nums mt-0.5 font-mono text-[var(--text-primary)]">
                  {submittedQuote.quantity} units
                </p>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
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
                className="glass-btn-primary cursor-pointer rounded-full px-4 py-2 text-xs font-semibold"
              >
                Return to Studio
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4" noValidate>
            {/* Current live design summary */}
            <div className="glass-inset flex flex-col gap-2 rounded-2xl p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  Design Summary · {projectName.trim() || 'Untitled Project'}
                </span>
                {hasUnsavedChanges && (
                  <span className="rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--warn-text)]">
                    Includes unsaved live edits (project stays unsaved)
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-secondary)]">
                <span>
                  Garment:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {garment
                      ? `${garment.name} (Size ${garment.size}, Cal v${garment.calibration_version} ${garment.surface_config.calibration_status ?? 'provisional'})`
                      : 'Classic Crew-Neck T-Shirt (Size M)'}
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
              </div>

              {configuredSurfaces.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Surfaces: Blank garment (provisional blank-garment quotation with all four
                  surfaces empty).
                </p>
              ) : (
                <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {configuredSurfaces.map(({ surface, placement, validation }) => (
                    <li
                      key={surface}
                      className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-control-bg)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]"
                    >
                      <span className="font-semibold text-[var(--text-primary)]">
                        {SURFACE_LABELS[surface]}:
                      </span>{' '}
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
                  className="mt-1 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2.5 text-[11px] text-[var(--warn-text)]"
                >
                  <p className="font-semibold">Print Quality &amp; Boundary Notices:</p>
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
              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                <span className="font-medium">
                  Customer Name <span className="text-rose-500">*</span>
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
                  className="glass-input rounded-xl px-3 py-2 text-xs"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                <span className="font-medium">
                  Contact Email <span className="text-rose-500">*</span>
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
                  className="glass-input rounded-xl px-3 py-2 text-xs"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">
                <span className="font-medium">
                  Quantity (Units) <span className="text-rose-500">*</span>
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
                  className="glass-input tabular-nums rounded-xl px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)] sm:col-span-2">
                <span className="font-medium">Additional Notes (Optional)</span>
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
                  className="glass-input rounded-xl px-3 py-2 text-xs"
                />
              </label>
            </div>

            {errorMessage && (
              <div
                data-testid="quote-error-banner"
                role="alert"
                className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-3 text-xs text-[var(--danger-text)]"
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

            <p className="glass-inset rounded-xl px-3 py-2 text-[11px] leading-relaxed text-[var(--text-muted)]">
              Submitting records an immutable quotation request snapshot for review. This
              prototype does not calculate automatic commercial pricing or send outbound
              confirmation emails. Duplicate retries are protected via server-side{' '}
              <span className="font-mono text-[var(--text-secondary)]">Idempotency-Key</span>.
            </p>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--glass-border)] pt-3.5">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="glass-btn cursor-pointer rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="submit-quote-button"
                disabled={submitting}
                className="glass-btn-primary flex cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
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
