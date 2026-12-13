/**
 * 3D viewport controls: Studio/Cinematic lighting, Turntable speed, and surface camera views.
 * Viewer preferences stay frontend-only (not persisted to PostgreSQL).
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

  return (
    <div
      data-testid="preview-controls"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-400">Lighting:</span>
        <div role="group" aria-label="Lighting mode" className="flex gap-1">
          {LIGHTING_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`lighting-${opt.value}`}
              aria-pressed={lightingMode === opt.value}
              onClick={() => setLightingMode(opt.value)}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                lightingMode === opt.value
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-400">Turntable:</span>
        <div role="group" aria-label="Turntable speed" className="flex gap-1">
          {TURNTABLE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`turntable-${opt.value}`}
              aria-pressed={turntableSpeed === opt.value}
              onClick={() => setTurntableSpeed(opt.value)}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                turntableSpeed === opt.value
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-slate-400">Camera:</span>
        <div role="group" aria-label="Camera view presets" className="flex flex-wrap gap-1">
          {CAMERA_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              data-testid={`camera-${opt.value}`}
              onClick={() => focusCameraPreset(opt.value)}
              className={`cursor-pointer rounded-md px-2.5 py-1 font-medium transition ${
                cameraPreset === opt.value && opt.value !== 'overview'
                  ? 'border border-sky-400/70 bg-sky-500/20 text-sky-200'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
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
