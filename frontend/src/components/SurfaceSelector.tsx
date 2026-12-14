/**
 * Segmented four-surface selector (Front, Back, Left Sleeve, Right Sleeve)
 * styled as an Apple-inspired frosted glass segmented control.
 */

import { useDesignStore } from '../store/useDesignStore.ts'
import type { SurfaceName } from '../types/api.ts'
import { SURFACE_LABELS, SURFACE_ORDER } from '../types/design.ts'

const COMPACT_SURFACE_LABELS: Record<SurfaceName, string> = {
  front: 'Front',
  back: 'Back',
  left_sleeve: 'L Sleeve',
  right_sleeve: 'R Sleeve',
}

export default function SurfaceSelector() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const surfaces = useDesignStore((s) => s.surfaces)
  const uploads = useDesignStore((s) => s.uploads)
  const aiOperations = useDesignStore((s) => s.aiOperations)
  const aiPreviews = useDesignStore((s) => s.aiPreviews)
  const setActiveSurface = useDesignStore((s) => s.setActiveSurface)

  const configuredCount = SURFACE_ORDER.filter((s) => surfaces[s] !== null).length

  return (
    <section
      data-testid="surface-selector"
      aria-label="Garment surface selection"
      className="glass-panel flex flex-col gap-2 p-3.5"
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          Editing Surface
        </h2>
        <span className="tabular-nums text-[11px] font-medium text-[var(--text-secondary)]">
          {configuredCount}/4 placed
        </span>
      </div>

      <div
        role="group"
        aria-label="Garment print surfaces"
        className="glass-inset grid grid-cols-4 gap-1 rounded-[14px] p-1"
      >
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
              title={`Edit ${SURFACE_LABELS[surface]} surface and focus 3D camera`}
              onClick={() => setActiveSurface(surface, true)}
              className={`relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[10px] px-1.5 py-2 text-[11px] font-medium transition duration-150 ${
                isActive
                  ? 'bg-[var(--glass-control-hover)] text-[var(--text-primary)] shadow-[0_2px_8px_rgba(15,23,42,0.10)] ring-1 ring-[var(--accent-border)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--glass-inset-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="truncate font-semibold">{COMPACT_SURFACE_LABELS[surface]}</span>
              {isUploading || isAIProcessing ? (
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500"
                  title={isAIProcessing ? 'AI processing' : 'Uploading'}
                />
              ) : hasAIPreview ? (
                <span
                  className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500"
                  title="AI preview ready"
                />
              ) : hasArtwork ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                  title="Artwork placed"
                />
              ) : (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--glass-border-strong)]"
                  title="Empty"
                />
              )}
            </button>
          )
        })}
      </div>
    </section>
  )
}
