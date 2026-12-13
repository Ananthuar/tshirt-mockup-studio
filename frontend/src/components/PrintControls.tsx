/**
 * Precise numeric placement controls for the active garment surface (FR04, FR06).
 *
 * Bidirectionally synchronized with DesignEditor and GarmentViewer via useDesignStore.
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  evaluateSurfaceValidation,
  getSurfaceCalibration,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'

export default function PrintControls() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const surfaceConfig = useDesignStore((s) => s.garment?.surface_config)
  const setSurfaceNumericDimensions = useDesignStore(
    (s) => s.setSurfaceNumericDimensions,
  )
  const setSurfaceNumericTransform = useDesignStore(
    (s) => s.setSurfaceNumericTransform,
  )
  const centerSurfaceArtwork = useDesignStore((s) => s.centerSurfaceArtwork)
  const toggleSurfaceLock = useDesignStore((s) => s.toggleSurfaceLock)
  const toggleAspectRatioLock = useDesignStore((s) => s.toggleAspectRatioLock)

  const cal = getSurfaceCalibration(surfaceConfig, activeSurface)
  const validation = evaluateSurfaceValidation(placement, activeSurface, surfaceConfig)

  return (
    <section
      data-testid="print-controls"
      aria-label={`Print Controls — ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-3 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          Print Dimensions & Placement
        </h2>
        {placement && (
          <button
            type="button"
            data-testid="toggle-placement-lock"
            aria-pressed={placement.isLocked}
            onClick={() => toggleSurfaceLock(activeSurface)}
            className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-medium transition ${
              placement.isLocked
                ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-300 hover:border-slate-500'
            }`}
          >
            {placement.isLocked ? 'Unlock' : 'Lock Placement'}
          </button>
        )}
      </div>

      {!placement ? (
        <p className="text-xs text-slate-400">
          Select or upload artwork on {SURFACE_LABELS[activeSurface]} to adjust physical print
          dimensions, reference offsets, and rotation.
        </p>
      ) : (
        <div className="flex flex-col gap-3 text-xs">
          {/* Physical print width & height in cm */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-slate-300">
              <span className="text-[11px] text-slate-400">Width (cm)</span>
              <input
                data-testid="input-width-cm"
                type="number"
                step="0.1"
                min="0.01"
                max="999.99"
                disabled={placement.isLocked}
                value={placement.widthCm}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericDimensions(activeSurface, { widthCm: val })
                  }
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
              />
            </label>

            <label className="flex flex-col gap-1 text-slate-300">
              <span className="text-[11px] text-slate-400">Height (cm)</span>
              <input
                data-testid="input-height-cm"
                type="number"
                step="0.1"
                min="0.01"
                max="999.99"
                disabled={placement.isLocked}
                value={placement.heightCm}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericDimensions(activeSurface, { heightCm: val })
                  }
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
              <input
                data-testid="toggle-aspect-lock"
                type="checkbox"
                checked={placement.aspectRatioLocked}
                disabled={placement.isLocked}
                onChange={() => toggleAspectRatioLock(activeSurface)}
                className="accent-emerald-500"
              />
              <span>Lock Aspect Ratio</span>
            </label>

            <button
              type="button"
              data-testid="center-artwork-button"
              disabled={placement.isLocked}
              onClick={() => centerSurfaceArtwork(activeSurface)}
              className="cursor-pointer rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-200 hover:border-slate-500 disabled:opacity-40"
            >
              Center
            </button>
          </div>

          {/* Normalized coordinates (unclamped to support out-of-bounds validation) */}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-slate-300">
              <span className="text-[11px] text-slate-400">Center X (0–1)</span>
              <input
                data-testid="input-pos-x"
                type="number"
                step="0.02"
                disabled={placement.isLocked}
                value={Number(placement.x.toFixed(3))}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericTransform(activeSurface, { x: val })
                  }
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
              />
            </label>

            <label className="flex flex-col gap-1 text-slate-300">
              <span className="text-[11px] text-slate-400">Center Y (0–1)</span>
              <input
                data-testid="input-pos-y"
                type="number"
                step="0.02"
                disabled={placement.isLocked}
                value={Number(placement.y.toFixed(3))}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericTransform(activeSurface, { y: val })
                  }
                }}
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white disabled:opacity-50"
              />
            </label>
          </div>

          {/* Clockwise Rotation [0, 360) */}
          <label className="flex flex-col gap-1 text-slate-300">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Rotation (Clockwise °)</span>
              <span data-testid="rotation-readout" className="font-mono text-white">
                {placement.rotation.toFixed(1)}°
              </span>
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
                className="flex-1 accent-emerald-500"
              />
              <input
                data-testid="input-rotation-number"
                type="number"
                step="1"
                disabled={placement.isLocked}
                value={Number(placement.rotation.toFixed(1))}
                onChange={(e) => {
                  const val = Number.parseFloat(e.target.value)
                  if (Number.isFinite(val)) {
                    setSurfaceNumericTransform(activeSurface, {
                      rotation: normalizeRotationDeg(val),
                    })
                  }
                }}
                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white disabled:opacity-50"
              />
            </div>
          </label>

          {/* Reference Point Placement Offsets (Size M Provisional Calibration) */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px]">
            <p className="mb-1.5 font-medium text-slate-300">
              Garment Reference Measurements (Size M)
            </p>
            {validation?.referenceOffsetsCm ? (
              <div className="flex flex-col gap-1 text-slate-400">
                <div className="flex justify-between">
                  <span>Top Edge ({validation.referenceOffsetsCm.referenceLabel})</span>
                  <span data-testid="offset-top-cm" className="font-mono text-white">
                    {validation.referenceOffsetsCm.topFromReferenceCm.toFixed(2)} cm
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Center Horizontal Offset</span>
                  <span data-testid="offset-horizontal-cm" className="font-mono text-white">
                    {validation.referenceOffsetsCm.horizontalFromCenterCm >= 0 ? '+' : ''}
                    {validation.referenceOffsetsCm.horizontalFromCenterCm.toFixed(2)} cm
                  </span>
                </div>
              </div>
            ) : (
              <p className="text-slate-500">
                {cal ? 'Reference offsets unavailable' : 'Calibration unavailable (null)'}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
