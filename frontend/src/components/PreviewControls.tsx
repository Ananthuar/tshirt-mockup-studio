/**
 * Floating Apple Liquid Glass 3D Viewport Controls Bar.
 *
 * Floats cleanly at the bottom of the central 3D stage with segmented controls for
 * Camera View presets, Studio/Cinematic lighting, and Turntable speed (frontend-only).
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import type {
  CameraPreset,
  LightingMode,
  TurntableSpeed,
} from '../types/design.ts'

const LIGHTING_OPTIONS: readonly { value: LightingMode; label: string }[] = [
  { value: 'studio', label: 'Studio' },
  { value: 'cinematic', label: 'Cinematic' },
]

const TURNTABLE_OPTIONS: readonly { value: TurntableSpeed; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
]

const CAMERA_OPTIONS: readonly { value: CameraPreset; label: string }[] = [
  { value: 'front', label: 'Front' },
  { value: 'back', label: 'Back' },
  { value: 'left_sleeve', label: 'L Sleeve' },
  { value: 'right_sleeve', label: 'R Sleeve' },
  { value: 'overview', label: 'Reset View' },
]

export default function PreviewControls() {
  const lightingMode = useDesignStore((s) => s.viewer.lightingMode)
  const turntableSpeed = useDesignStore((s) => s.viewer.turntableSpeed)
  const cameraPreset = useDesignStore((s) => s.viewer.cameraPreset)
  const setLightingMode = useDesignStore((s) => s.setLightingMode)
  const setTurntableSpeed = useDesignStore((s) => s.setTurntableSpeed)
  const focusCameraPreset = useDesignStore((s) => s.focusCameraPreset)

  const isDarkStage = lightingMode === 'cinematic'
  const dockClass = isDarkStage
    ? 'border-white/15 bg-slate-950/72 text-slate-100 shadow-[0_12px_36px_rgba(0,0,0,0.52)]'
    : 'border-white/80 bg-white/78 text-slate-800 shadow-[0_12px_34px_rgba(15,23,42,0.12)]'
  const trackClass = isDarkStage ? 'bg-white/8' : 'bg-slate-900/6'
  const activeBtnClass = isDarkStage
    ? 'bg-white/18 text-white shadow-sm ring-1 ring-white/25'
    : 'bg-white text-slate-900 shadow-[0_1px_4px_rgba(15,23,42,0.12)] ring-1 ring-slate-900/6'
  const idleBtnClass = isDarkStage
    ? 'text-slate-300 hover:bg-white/10 hover:text-white'
    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
  const labelClass = isDarkStage ? 'text-slate-400' : 'text-slate-500'
  const dividerClass = isDarkStage ? 'bg-white/12' : 'bg-slate-900/10'

  return (
    <div
      data-testid="preview-controls"
      className={`flex max-w-full flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 rounded-2xl border px-3 py-1.5 text-[11px] backdrop-blur-xl transition-colors duration-300 ${dockClass}`}
    >
      {/* Camera View Presets */}
      <div className="flex items-center gap-1.5">
        <span className={`hidden font-semibold tracking-wide uppercase 2xl:inline ${labelClass}`}>
          View
        </span>
        <div
          role="group"
          aria-label="Camera view presets"
          className={`inline-flex items-center gap-0.5 rounded-xl p-0.5 ${trackClass}`}
        >
          {CAMERA_OPTIONS.map((opt) => {
            const active = cameraPreset === opt.value && opt.value !== 'overview'
            return (
              <button
                key={opt.value}
                type="button"
                data-testid={`camera-${opt.value}`}
                onClick={() => focusCameraPreset(opt.value)}
                className={`cursor-pointer rounded-[9px] px-2.5 py-1 font-medium transition ${
                  active ? activeBtnClass : idleBtnClass
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className={`hidden h-4 w-px xl:block ${dividerClass}`} />

      {/* Lighting Mode */}
      <div className="flex items-center gap-1.5">
        <span className={`hidden font-semibold tracking-wide uppercase 2xl:inline ${labelClass}`}>
          Light
        </span>
        <div
          role="group"
          aria-label="Lighting mode"
          className={`inline-flex items-center gap-0.5 rounded-xl p-0.5 ${trackClass}`}
        >
          {LIGHTING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`lighting-${opt.value}`}
              aria-pressed={lightingMode === opt.value}
              onClick={() => setLightingMode(opt.value)}
              className={`cursor-pointer rounded-[9px] px-2.5 py-1 font-medium transition ${
                lightingMode === opt.value ? activeBtnClass : idleBtnClass
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`hidden h-4 w-px xl:block ${dividerClass}`} />

      {/* Turntable Speed */}
      <div className="flex items-center gap-1.5">
        <span className={`hidden font-semibold tracking-wide uppercase 2xl:inline ${labelClass}`}>
          Spin
        </span>
        <div
          role="group"
          aria-label="Turntable speed"
          className={`inline-flex items-center gap-0.5 rounded-xl p-0.5 ${trackClass}`}
        >
          {TURNTABLE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`turntable-${opt.value}`}
              aria-pressed={turntableSpeed === opt.value}
              onClick={() => setTurntableSpeed(opt.value)}
              className={`cursor-pointer rounded-[9px] px-2 py-1 font-medium transition ${
                turntableSpeed === opt.value ? activeBtnClass : idleBtnClass
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
