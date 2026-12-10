import { useVerificationStore } from '../store/useVerificationStore'

type RotationSpeed = ReturnType<
  typeof useVerificationStore.getState
>['rotationSpeed']

interface ColorOption {
  id: string
  label: string
  value: string
}

interface SpeedOption {
  value: RotationSpeed
  label: string
}

const COLOR_OPTIONS: readonly ColorOption[] = [
  { id: 'emerald', label: 'Emerald', value: '#10b981' },
  { id: 'blue', label: 'Blue', value: '#2563eb' },
  { id: 'red', label: 'Red', value: '#dc2626' },
  { id: 'yellow', label: 'Yellow', value: '#eab308' },
  { id: 'purple', label: 'Purple', value: '#9333ea' },
  { id: 'white', label: 'White', value: '#e5e7eb' },
]

const SPEED_OPTIONS: readonly SpeedOption[] = [
  { value: 'off', label: 'Off' },
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
]

export default function VerificationControls() {
  const color = useVerificationStore((state) => state.color)
  const rotationSpeed = useVerificationStore((state) => state.rotationSpeed)
  const setColor = useVerificationStore((state) => state.setColor)
  const setRotationSpeed = useVerificationStore(
    (state) => state.setRotationSpeed,
  )
  const reset = useVerificationStore((state) => state.reset)

  const activeColorLabel =
    COLOR_OPTIONS.find((option) => option.value === color)?.label ?? 'Custom'

  return (
    <section
      data-testid="verification-controls"
      aria-labelledby="zustand-verification-heading"
      className="w-full px-6 py-6"
    >
      <h2 id="zustand-verification-heading">Zustand State Verification</h2>

      <div className="mt-3 flex w-full flex-col gap-5 rounded-lg border border-gray-700 bg-gray-900 p-4 text-left text-gray-100">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-gray-300">Cube Colour</p>
          <div
            role="group"
            aria-label="Cube colour selection"
            className="flex flex-wrap items-center gap-2"
          >
            {COLOR_OPTIONS.map((option) => {
              const isSelected = color === option.value
              return (
                <button
                  key={option.id}
                  type="button"
                  data-testid={`color-option-${option.id}`}
                  aria-label={`Select ${option.label} colour (${option.value})`}
                  aria-pressed={isSelected}
                  onClick={() => setColor(option.value)}
                  className={
                    isSelected
                      ? 'inline-flex cursor-pointer items-center gap-2 rounded-md border-2 border-emerald-400 bg-gray-700 px-3 py-1.5 text-sm font-semibold text-white ring-2 ring-emerald-400/40 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300'
                      : 'inline-flex cursor-pointer items-center gap-2 rounded-md border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-200 transition-colors hover:border-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300'
                  }
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                    style={{ backgroundColor: option.value }}
                  />
                  <span>{option.label}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-gray-300">Rotation Speed</p>
          <div
            role="group"
            aria-label="Cube rotation speed selection"
            className="flex flex-wrap items-center gap-2"
          >
            {SPEED_OPTIONS.map((option) => {
              const isSelected = rotationSpeed === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  data-testid={`speed-option-${option.value}`}
                  aria-pressed={isSelected}
                  onClick={() => setRotationSpeed(option.value)}
                  className={
                    isSelected
                      ? 'cursor-pointer rounded-md border-2 border-emerald-400 bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white ring-2 ring-emerald-400/40 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300'
                      : 'cursor-pointer rounded-md border border-gray-600 bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-200 transition-colors hover:border-gray-400 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300'
                  }
                >
                  {option.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-700 pt-4">
          <div
            data-testid="store-readout"
            className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-gray-200"
          >
            <span className="inline-flex items-center gap-2">
              <span className="text-gray-400">Current Colour:</span>
              <span
                aria-hidden="true"
                className="inline-block h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                style={{ backgroundColor: color }}
              />
              <span
                data-testid="readout-color"
                className="font-mono font-semibold text-white"
              >
                {activeColorLabel} ({color})
              </span>
            </span>

            <span className="inline-flex items-center gap-2">
              <span className="text-gray-400">Current Speed:</span>
              <span
                data-testid="readout-speed"
                className="font-mono font-semibold text-white"
              >
                {rotationSpeed}
              </span>
            </span>
          </div>

          <button
            type="button"
            data-testid="reset-defaults"
            onClick={reset}
            className="cursor-pointer rounded-md border border-gray-500 bg-gray-800 px-3.5 py-1.5 text-sm font-medium text-gray-100 transition-colors hover:border-gray-300 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            Reset to Defaults
          </button>
        </div>
      </div>
    </section>
  )
}
