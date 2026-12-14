/**
 * Precise numeric placement & design inspector for the active garment surface (FR04, FR06).
 *
 * Uses smooth draft-buffered numeric inputs (commits cleanly on Enter/blur/step without
 * jarring cursor jumps while typing decimals), clear Aspect Ratio & Placement lock pill
 * toggles, rotation slider + reset, and Size M reference measurements.
 */

import { useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getSurfaceCalibration,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'
import {
  CenterIcon,
  LinkIcon,
  LockIcon,
  RotateResetIcon,
  UnlockIcon,
} from './Icons.tsx'

interface BufferedNumberInputProps {
  testId: string
  value: number
  decimals: number
  step: number
  min?: number
  max?: number
  disabled: boolean
  onCommit: (val: number) => void
}

function BufferedNumberInput({
  testId,
  value,
  decimals,
  step,
  min,
  max,
  disabled,
  onCommit,
}: BufferedNumberInputProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')

  const formattedValue = Number(value.toFixed(decimals)).toString()

  const commitText = (raw: string) => {
    const parsed = Number.parseFloat(raw)
    if (Number.isFinite(parsed)) {
      if ((min === undefined || parsed >= min) && (max === undefined || parsed <= max)) {
        onCommit(parsed)
      }
    }
  }

  return (
    <input
      data-testid={testId}
      type="number"
      step={step}
      min={min}
      max={max}
      disabled={disabled}
      value={editing ? draft : formattedValue}
      onFocus={() => {
        setEditing(true)
        setDraft(formattedValue)
      }}
      onChange={(e) => {
        const next = e.target.value
        setDraft(next)
        // Live-commit well-formed complete numbers so arrow spinner clicks & tests update immediately
        if (next.trim() !== '' && !next.endsWith('.') && next !== '-') {
          commitText(next)
        }
      }}
      onBlur={() => {
        commitText(draft)
        setEditing(false)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commitText(draft)
          setEditing(false)
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          setEditing(false)
          e.currentTarget.blur()
        }
      }}
      className="glass-input tabular-nums w-full rounded-xl px-2.5 py-1.5 font-mono text-xs disabled:cursor-not-allowed disabled:opacity-45"
    />
  )
}

export default function PrintControls() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const garment = useDesignStore((s) => s.garment)
  const surfaceConfig = garment?.surface_config
  const setSurfaceNumericDimensions = useDesignStore(
    (s) => s.setSurfaceNumericDimensions,
  )
  const setSurfaceNumericTransform = useDesignStore(
    (s) => s.setSurfaceNumericTransform,
  )
  const centerSurfaceArtwork = useDesignStore((s) => s.centerSurfaceArtwork)
  const resetSurfaceRotation = useDesignStore((s) => s.resetSurfaceRotation)
  const toggleSurfaceLock = useDesignStore((s) => s.toggleSurfaceLock)
  const toggleAspectRatioLock = useDesignStore((s) => s.toggleAspectRatioLock)

  const cal = getSurfaceCalibration(surfaceConfig, activeSurface)
  const validation = evaluateSurfaceValidation(placement, activeSurface, surfaceConfig)

  return (
    <section
      data-testid="print-controls"
      aria-label={`Print Controls — ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-3 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          Design Inspector
        </h2>
        {placement && (
          <button
            type="button"
            data-testid="toggle-placement-lock"
            aria-pressed={placement.isLocked}
            onClick={() => toggleSurfaceLock(activeSurface)}
            className={`flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
              placement.isLocked
                ? 'border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn-text)]'
                : 'border-[var(--glass-border-strong)] bg-[var(--glass-control-bg)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {placement.isLocked ? (
              <>
                <LockIcon className="h-3 w-3" />
                <span>Unlock</span>
              </>
            ) : (
              <>
                <UnlockIcon className="h-3 w-3" />
                <span>Lock</span>
              </>
            )}
          </button>
        )}
      </div>

      {!placement ? (
        <p className="text-[11px] text-[var(--text-secondary)]">
          Upload or choose a sample on {SURFACE_LABELS[activeSurface]} to edit physical cm
          dimensions, position, rotation, and reference offsets.
        </p>
      ) : (
        <div className="flex flex-col gap-2.5 text-xs">
          {/* Physical print width & height in cm */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                Width (cm)
              </span>
              <BufferedNumberInput
                testId="input-width-cm"
                value={placement.widthCm}
                decimals={2}
                step={0.1}
                min={0.01}
                max={999.99}
                disabled={placement.isLocked}
                onCommit={(val) =>
                  setSurfaceNumericDimensions(activeSurface, { widthCm: val })
                }
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                Height (cm)
              </span>
              <BufferedNumberInput
                testId="input-height-cm"
                value={placement.heightCm}
                decimals={2}
                step={0.1}
                min={0.01}
                max={999.99}
                disabled={placement.isLocked}
                onCommit={(val) =>
                  setSurfaceNumericDimensions(activeSurface, { heightCm: val })
                }
              />
            </label>
          </div>

          {/* Aspect Ratio Lock toggle + Center shortcut */}
          <div className="flex items-center justify-between gap-2">
            <label
              className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                placement.aspectRatioLocked
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]'
                  : 'border-[var(--glass-border-strong)] bg-[var(--glass-inset)] text-[var(--text-secondary)]'
              } ${placement.isLocked ? 'cursor-not-allowed opacity-45' : ''}`}
            >
              <input
                data-testid="toggle-aspect-lock"
                type="checkbox"
                checked={placement.aspectRatioLocked}
                disabled={placement.isLocked}
                onChange={() => toggleAspectRatioLock(activeSurface)}
                className="sr-only"
              />
              <LinkIcon className="h-3 w-3" />
              <span>{placement.aspectRatioLocked ? 'Aspect Locked' : 'Free Aspect'}</span>
            </label>

            <button
              type="button"
              data-testid="center-artwork-button"
              disabled={placement.isLocked}
              onClick={() => centerSurfaceArtwork(activeSurface)}
              className="glass-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CenterIcon className="h-3 w-3" />
              <span>Center</span>
            </button>
          </div>

          {/* Normalized coordinates (unclamped to support out-of-bounds validation) */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                Center X (0–1)
              </span>
              <BufferedNumberInput
                testId="input-pos-x"
                value={placement.x}
                decimals={3}
                step={0.02}
                disabled={placement.isLocked}
                onCommit={(val) =>
                  setSurfaceNumericTransform(activeSurface, { x: val })
                }
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10.5px] font-medium text-[var(--text-muted)]">
                Center Y (0–1)
              </span>
              <BufferedNumberInput
                testId="input-pos-y"
                value={placement.y}
                decimals={3}
                step={0.02}
                disabled={placement.isLocked}
                onCommit={(val) =>
                  setSurfaceNumericTransform(activeSurface, { y: val })
                }
              />
            </label>
          </div>

          {/* Clockwise Rotation [0, 360) */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10.5px] text-[var(--text-muted)]">
              <span className="font-medium">Rotation (Clockwise °)</span>
              <div className="flex items-center gap-1.5">
                <span
                  data-testid="rotation-readout"
                  className="tabular-nums font-mono font-semibold text-[var(--text-primary)]"
                >
                  {placement.rotation.toFixed(1)}°
                </span>
                {placement.rotation !== 0 && !placement.isLocked && (
                  <button
                    type="button"
                    onClick={() => resetSurfaceRotation(activeSurface)}
                    title="Reset rotation to 0°"
                    className="cursor-pointer rounded-full p-0.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                  >
                    <RotateResetIcon className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                data-testid="input-rotation-slider"
                type="range"
                min="0"
                max="359"
                step="1"
                disabled={placement.isLocked}
                value={Math.round(placement.rotation) % 360}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericTransform(activeSurface, {
                      rotation: normalizeRotationDeg(val),
                    })
                  }
                }}
                className="flex-1 accent-[var(--accent)]"
              />
              <div className="w-20">
                <BufferedNumberInput
                  testId="input-rotation-number"
                  value={placement.rotation}
                  decimals={1}
                  step={1}
                  disabled={placement.isLocked}
                  onCommit={(val) =>
                    setSurfaceNumericTransform(activeSurface, {
                      rotation: normalizeRotationDeg(val),
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* Reference Point Placement Offsets (Active Garment Size Provisional Calibration) */}
          <div className="glass-inset rounded-xl p-2.5 text-[11px]">
            <p className="mb-1.5 text-[10.5px] font-semibold text-[var(--text-secondary)]">
              Reference Measurements (Size {garment?.size ?? 'M'})
            </p>
            {validation?.referenceOffsetsCm ? (
              <div className="flex flex-col gap-1 text-[var(--text-muted)]">
                <div className="flex justify-between gap-2">
                  <span className="truncate">
                    Top ({validation.referenceOffsetsCm.referenceLabel})
                  </span>
                  <span
                    data-testid="offset-top-cm"
                    className="tabular-nums shrink-0 font-mono font-medium text-[var(--text-primary)]"
                  >
                    {validation.referenceOffsetsCm.topFromReferenceCm.toFixed(2)} cm
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>Center Horizontal</span>
                  <span
                    data-testid="offset-horizontal-cm"
                    className="tabular-nums shrink-0 font-mono font-medium text-[var(--text-primary)]"
                  >
                    {validation.referenceOffsetsCm.horizontalFromCenterCm >= 0 ? '+' : ''}
                    {validation.referenceOffsetsCm.horizontalFromCenterCm.toFixed(2)} cm
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-[var(--text-muted)]">
                {cal ? 'Reference offsets unavailable' : 'Calibration unavailable (null)'}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
