/**
 * Garment colour picker supporting preset fabric swatches and custom #RRGGBB hex input (FR05).
 */

import { useDesignStore } from '../store/useDesignStore.ts'

interface ColorSwatch {
  id: string
  label: string
  hex: string
}

const GARMENT_SWATCHES: readonly ColorSwatch[] = [
  { id: 'white', label: 'Optic White', hex: '#F8FAFC' },
  { id: 'charcoal', label: 'Charcoal', hex: '#1E293B' },
  { id: 'black', label: 'Jet Black', hex: '#111827' },
  { id: 'navy', label: 'Navy', hex: '#1D3557' },
  { id: 'forest', label: 'Forest', hex: '#14532D' },
  { id: 'crimson', label: 'Crimson', hex: '#991B1B' },
  { id: 'royal', label: 'Royal Blue', hex: '#1D4ED8' },
  { id: 'sand', label: 'Warm Sand', hex: '#D6C7B2' },
]

export default function ColorPicker() {
  const garmentColor = useDesignStore((s) => s.garmentColor)
  const setGarmentColor = useDesignStore((s) => s.setGarmentColor)

  return (
    <section
      data-testid="color-picker"
      aria-label="Garment colour selection"
      className="flex flex-col gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          Garment Colour
        </h2>
        <span data-testid="selected-garment-color" className="font-mono text-xs text-slate-300">
          {garmentColor}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {GARMENT_SWATCHES.map((swatch) => {
          const isSelected = garmentColor.toUpperCase() === swatch.hex.toUpperCase()
          return (
            <button
              key={swatch.id}
              type="button"
              data-testid={`swatch-${swatch.id}`}
              aria-label={`Select ${swatch.label} (${swatch.hex})`}
              aria-pressed={isSelected}
              title={swatch.label}
              onClick={() => setGarmentColor(swatch.hex)}
              className={`flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                isSelected
                  ? 'border-emerald-400 bg-slate-800 text-white ring-1 ring-emerald-400/50'
                  : 'border-slate-700 bg-slate-950/60 text-slate-300 hover:border-slate-500'
              }`}
            >
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/30"
                style={{ backgroundColor: swatch.hex }}
              />
              <span className="truncate">{swatch.label}</span>
            </button>
          )
        })}
      </div>

      <label className="flex items-center justify-between gap-2 pt-0.5 text-xs text-slate-400">
        <span>Custom Colour</span>
        <input
          data-testid="custom-color-input"
          type="color"
          value={garmentColor}
          onChange={(e) => setGarmentColor(e.target.value)}
          className="h-7 w-12 cursor-pointer rounded border border-slate-600 bg-slate-950 p-0.5"
        />
      </label>
    </section>
  )
}
