/**
 * Compact Garment Baseline, Multi-Size Selector (S–XXL), and Fabric Colour Swatches
 * card in Apple Liquid Glass styling (FR05, Task 24C).
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import {
  GARMENT_SIZE_ORDER,
  resolveGarmentPhysicalProfile,
} from '../utils/garmentCalibration.ts'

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
  const projectStatus = useDesignStore((s) => s.projectStatus)
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const setGarmentColor = useDesignStore((s) => s.setGarmentColor)
  const switchGarmentSize = useDesignStore((s) => s.switchGarmentSize)
  const showToast = useDesignStore((s) => s.showToast)

  const activeSwatch = GARMENT_SWATCHES.find(
    (s) => s.hex.toUpperCase() === garmentColor.toUpperCase(),
  )
  const profile = resolveGarmentPhysicalProfile(garment)

  // Order available garments into canonical S -> XXL apparel order for the segmented selector.
  const orderedSizeGarments = GARMENT_SIZE_ORDER.map((sizeCode) =>
    garments.find((g) => g.size.toUpperCase() === sizeCode),
  ).filter((item): item is NonNullable<typeof item> => item !== undefined)

  const handleSizeSwitch = (targetId: string, targetSize: string) => {
    if (garment?.id === targetId || projectStatus === 'archived') {
      return
    }
    switchGarmentSize(targetId)
    showToast(`Switched to Size ${targetSize} · artwork physical size preserved`, 'info')
  }

  return (
    <section
      data-testid="color-picker"
      aria-label="Garment size and colour selection"
      className="glass-panel flex flex-col gap-3 p-3.5"
    >
      {/* Compact Garment Baseline Header */}
      <div className="flex flex-col gap-2 border-b border-[var(--glass-border)] pb-2.5">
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

        <p
          data-testid="active-garment-label"
          className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]"
        >
          {garment
            ? `${garment.name} · Size ${garment.size}`
            : 'Classic Crew-Neck T-Shirt · Size M'}
        </p>

        {/* Accessible Segmented Multi-Size Selector (S, M, L, XL, XXL) */}
        {orderedSizeGarments.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Size
              </span>
              <span
                data-testid="active-size-dimensions"
                className="tabular-nums font-mono text-[10px] text-[var(--text-secondary)]"
                title="Provisional flat garment chest width (pit-to-pit, not circumference) × body length"
              >
                Flat {profile.dims.chestWidthCm.toFixed(0)} × {profile.dims.bodyLengthCm.toFixed(0)} cm
              </span>
            </div>

            <div
              data-testid="size-selector"
              role="radiogroup"
              aria-label="Select garment size"
              className="glass-inset grid grid-cols-5 gap-1 rounded-xl p-1"
            >
              {orderedSizeGarments.map((item) => {
                const isSelected = garment?.id === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    data-testid={`size-option-${item.size}`}
                    disabled={projectStatus === 'archived'}
                    onClick={() => handleSizeSwitch(item.id, item.size)}
                    title={`Size ${item.size} (provisional flat-garment calibration)`}
                    className={`cursor-pointer rounded-[9px] py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      isSelected
                        ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-xs ring-1 ring-[var(--accent-border)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.size}
                  </button>
                )
              })}
            </div>
          </div>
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
