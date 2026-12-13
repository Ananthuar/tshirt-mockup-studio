/**
 * Independent four-surface selector (Front, Back, Left Sleeve, Right Sleeve).
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import { SURFACE_LABELS, SURFACE_ORDER } from '../types/design.ts'

export default function SurfaceSelector() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const surfaces = useDesignStore((s) => s.surfaces)
  const uploads = useDesignStore((s) => s.uploads)
  const aiOperations = useDesignStore((s) => s.aiOperations)
  const aiPreviews = useDesignStore((s) => s.aiPreviews)
  const setActiveSurface = useDesignStore((s) => s.setActiveSurface)

  return (
    <section
      data-testid="surface-selector"
      aria-label="Garment surface selection"
      className="flex flex-col gap-2 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          Garment Surface
        </h2>
        <span className="text-[11px] text-slate-400">Independent 4-surface design</span>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        {SURFACE_ORDER.map((surface) => {
          const isActive = activeSurface === surface
          const hasArtwork = surfaces[surface] !== null
          const isUploading = uploads[surface].status === 'uploading'
          const isAIProcessing = aiOperations[surface].status === 'processing'
          const hasAIPreview = aiPreviews[surface] !== null

          return (
            <button
              key={surface}
              type="button"
              data-testid={`surface-tab-${surface}`}
              aria-pressed={isActive}
              onClick={() => setActiveSurface(surface, true)}
              className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition ${
                isActive
                  ? 'border-emerald-400 bg-emerald-600/25 text-white'
                  : 'border-slate-700 bg-slate-800/80 text-slate-300 hover:border-slate-500 hover:bg-slate-800'
              }`}
            >
              <span>{SURFACE_LABELS[surface]}</span>
              {isUploading || isAIProcessing ? (
                <span
                  className="h-2 w-2 animate-pulse rounded-full bg-amber-400"
                  title={isAIProcessing ? 'AI processing' : 'Uploading'}
                />
              ) : hasAIPreview ? (
                <span
                  className="h-2 w-2 animate-pulse rounded-full bg-sky-400"
                  title="AI preview ready"
                />
              ) : hasArtwork ? (
                <span className="h-2 w-2 rounded-full bg-emerald-400" title="Artwork placed" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-slate-600" title="Empty" />
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
