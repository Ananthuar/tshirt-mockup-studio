/**
 * Compact Garment Baseline + Fabric Colour Swatches card in Apple Liquid Glass styling (FR05).
 */

import { useDesignStore } from '../store/useDesignStore.ts'

interface ColorSwatch {
  id: string
  label: string
  hex: string
}

const GARMENT_SWATCHES: readonly ColorSwatch[] = [
  { id: 'white', label: 'Optic White', hex: '#F8FAFC' },
  { id: 'sand', label: 'Warm Sand', hex: '#D6C7B2' },
  { id: 'charcoal', label: 'Charcoal', hex: '#1E293B' },
  { id: 'black', label: 'Jet Black', hex: '#111827' },
  { id: 'navy', label: 'Navy', hex: '#1D3557' },
  { id: 'royal', label: 'Royal Blue', hex: '#1D4ED8' },
  { id: 'forest', label: 'Forest', hex: '#14532D' },
  { id: 'crimson', label: 'Crimson', hex: '#991B1B' },
]

export default function ColorPicker() {
  const garment = useDesignStore((s) => s.garment)
  const garments = useDesignStore((s) => s.garments)
  const projectId = useDesignStore((s) => s.projectId)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const setGarmentColor = useDesignStore((s) => s.setGarmentColor)
  const selectGarment = useDesignStore((s) => s.selectGarment)

  const activeSwatch = GARMENT_SWATCHES.find(
    (s) => s.hex.toUpperCase() === garmentColor.toUpperCase(),
  )

  return (
    <section
      data-testid="color-picker"
      aria-label="Garment baseline and colour selection"
      className="glass-panel flex flex-col gap-3 p-3.5"
    >
      {/* Compact Garment Baseline Header */}
      <div className="flex flex-col gap-1 border-b border-[var(--glass-border)] pb-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            Garment
          </h2>
          <span className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-inset)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
            {garment
              ? `Cal v${garment.calibration_version} · ${garment.surface_config.calibration_status ?? 'uncalibrated'}`
              : 'Prototype'}
          </span>
        </div>

        {garments.length > 1 ? (
          <select
            data-testid="garment-selector"
            aria-label="Select garment baseline"
            disabled={projectId !== null}
            value={garment?.id ?? ''}
            onChange={(e) => selectGarment(e.target.value)}
            title={
              projectId !== null
                ? 'Garment calibration is anchored to this project. Click New to choose another garment.'
                : 'Choose garment baseline'
            }
            className="glass-input mt-0.5 rounded-xl px-2.5 py-1.5 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-55"
          >
            {garments.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name} (Size {item.size} · v{item.calibration_version})
              </option>
            ))}
          </select>
        ) : (
          <p
            data-testid="active-garment-label"
            className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]"
          >
            {garment
              ? `${garment.name} · Size ${garment.size}`
              : 'Classic Crew-Neck T-Shirt · Size M'}
          </p>
        )}
      </div>

      {/* Compact Circular Fabric Colour Swatches */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
            Colour
          </span>
          <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
            <span className="truncate font-medium text-[var(--text-secondary)]">
              {activeSwatch ? activeSwatch.label : 'Custom'}
            </span>
            <span
              data-testid="selected-garment-color"
              className="tabular-nums shrink-0 font-mono text-[10px] text-[var(--text-muted)]"
            >
              {garmentColor}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5">
          {GARMENT_SWATCHES.map((swatch) => {
            const isSelected = garmentColor.toUpperCase() === swatch.hex.toUpperCase()
            const isLightSwatch = swatch.id === 'white' || swatch.id === 'sand'
            return (
              <button
                key={swatch.id}
                type="button"
                data-testid={`swatch-${swatch.id}`}
                aria-label={`Select ${swatch.label} (${swatch.hex})`}
                aria-pressed={isSelected}
                title={`${swatch.label} (${swatch.hex})`}
                onClick={() => setGarmentColor(swatch.hex)}
                className={`group relative flex h-7 w-7 cursor-pointer items-center justify-center rounded-full transition duration-150 ${
                  isSelected
                    ? 'scale-105 ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-[var(--glass-bg-fallback)]'
                    : 'hover:scale-110'
                }`}
              >
                <span
                  className={`h-6 w-6 rounded-full shadow-inner ${
                    isLightSwatch
                      ? 'border border-slate-400/50'
                      : 'border border-white/25'
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              </button>
            )
          })}

          {/* Custom hex swatch wheel */}
          <label
            title="Pick custom garment hex colour"
            className="glass-btn relative flex h-7 w-7 cursor-pointer items-center justify-center overflow-hidden rounded-full"
          >
            <span className="sr-only">Custom Colour</span>
            <span
              className="h-5 w-5 rounded-full"
              style={{
                background:
                  'conic-gradient(from 0deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6, #ec4899, #ef4444)',
              }}
            />
            <input
              data-testid="custom-color-input"
              type="color"
              value={garmentColor}
              onChange={(e) => setGarmentColor(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        </div>
      </div>
    </section>
  )
}
