import { useCallback, useEffect, useState } from 'react'
import AIPreviewModal from './components/AIPreviewModal.tsx'
import ArtworkUploader from './components/ArtworkUploader.tsx'
import BackgroundRemover from './components/BackgroundRemover.tsx'
import ColorPicker from './components/ColorPicker.tsx'
import DesignEditor from './components/DesignEditor.tsx'
import ErrorBoundary from './components/ErrorBoundary.tsx'
import ExportModal from './components/ExportModal.tsx'
import GarmentViewer from './components/GarmentViewer.tsx'
import Header from './components/Header.tsx'
import ImageEnhancer from './components/ImageEnhancer.tsx'
import PreviewControls from './components/PreviewControls.tsx'
import PrintControls from './components/PrintControls.tsx'
import ProjectsModal from './components/ProjectsModal.tsx'
import QualityIndicator from './components/QualityIndicator.tsx'
import QuoteModal from './components/QuoteModal.tsx'
import SurfaceSelector from './components/SurfaceSelector.tsx'
import {
  ApiClientError,
  fetchBackendHealth,
  fetchGarments,
} from './services/apiClient.ts'
import { useDesignStore } from './store/useDesignStore.ts'

export default function App() {
  const garment = useDesignStore((s) => s.garment)
  const garments = useDesignStore((s) => s.garments)
  const projectId = useDesignStore((s) => s.projectId)
  const projectStatus = useDesignStore((s) => s.projectStatus)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const setGarments = useDesignStore((s) => s.setGarments)
  const selectGarment = useDesignStore((s) => s.selectGarment)
  const resetToNewProject = useDesignStore((s) => s.resetToNewProject)

  const [backendReady, setBackendReady] = useState<boolean | null>(null)
  const [bootstrapWarning, setBootstrapWarning] = useState<string | null>(null)
  const [bootstrapNonce, setBootstrapNonce] = useState(0)
  const [projectsModalOpen, setProjectsModalOpen] = useState(false)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [quoteModalOpen, setQuoteModalOpen] = useState(false)

  const retryBootstrap = useCallback(() => {
    setBackendReady(null)
    setBootstrapNonce((n) => n + 1)
  }, [])

  // Warn before accidental browser refresh/tab close when unsaved studio edits exist.
  useEffect(() => {
    if (!hasUnsavedChanges) {
      return
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedChanges])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    Promise.all([
      fetchBackendHealth(controller.signal),
      fetchGarments(controller.signal),
    ])
      .then(([_health, loadedGarments]) => {
        if (!active) {
          return
        }
        setBackendReady(true)
        setGarments(loadedGarments)
        if (loadedGarments.length === 0) {
          setBootstrapWarning(
            'No garment calibration record is seeded in the backend catalog yet. Run the garment seed command to enable project creation.',
          )
        } else {
          setBootstrapWarning(null)
        }
      })
      .catch((err: unknown) => {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) {
          return
        }
        setBackendReady(false)
        setBootstrapWarning(
          err instanceof ApiClientError
            ? `Backend error (${err.code}): ${err.message}`
            : 'Unable to reach backend API. Ensure PostgreSQL and FastAPI are running on loopback.',
        )
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [setGarments, bootstrapNonce])

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100 lg:h-screen lg:overflow-hidden">
      <Header
        backendReady={backendReady}
        onOpenProjectsModal={() => setProjectsModalOpen(true)}
        onOpenExportModal={() => setExportModalOpen(true)}
        onOpenQuoteModal={() => setQuoteModalOpen(true)}
      />

      {bootstrapWarning && (
        <div
          data-testid="studio-bootstrap-warning"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/40 bg-amber-950/60 px-5 py-2 text-xs text-amber-200"
        >
          <span>{bootstrapWarning}</span>
          <button
            type="button"
            data-testid="retry-backend-connection"
            onClick={retryBootstrap}
            className="cursor-pointer rounded border border-amber-400/50 bg-amber-900/60 px-2.5 py-0.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-800/70"
          >
            Retry Connection
          </button>
        </div>
      )}

      {projectStatus === 'archived' && (
        <div
          data-testid="project-archived-banner"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-500/40 bg-rose-950/60 px-5 py-2 text-xs text-rose-200"
        >
          <span>
            This project has been archived and can no longer be edited, saved, or quoted.
            Original artworks and submitted quotations remain preserved.
          </span>
          <button
            type="button"
            data-testid="start-new-after-archive"
            onClick={resetToNewProject}
            className="cursor-pointer rounded bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            Start New Project
          </button>
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 gap-4 p-4 lg:min-h-0 lg:grid-cols-[288px_minmax(0,1fr)_336px] lg:overflow-hidden">
        {/* Left Sidebar: Garment, Colour, Surface Selector, Artwork Upload */}
        <aside className="flex flex-col gap-3.5 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          <section className="flex flex-col gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5">
            <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              Garment Baseline
            </h2>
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
                className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {garments.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} (Size {item.size} · v{item.calibration_version})
                  </option>
                ))}
              </select>
            ) : (
              <p data-testid="active-garment-label" className="text-sm font-medium text-white">
                {garment ? `${garment.name} (Size ${garment.size})` : 'Classic Crew-Neck T-Shirt (Size M)'}
              </p>
            )}
            <p className="text-[11px] text-slate-400">
              {garment
                ? `Calibration v${garment.calibration_version} · ${garment.surface_config.calibration_status ?? 'uncalibrated'}`
                : 'Procedural 3D prototype garment'}
            </p>
          </section>

          <ColorPicker />
          <SurfaceSelector />
          <ArtworkUploader />
          <BackgroundRemover />
          <ImageEnhancer />
        </aside>

        {/* Center Stage: Interactive 3D Garment Viewer + Viewport Controls */}
        <section className="flex min-h-[500px] flex-col gap-3 lg:min-h-0">
          <div className="min-h-0 flex-1">
            <ErrorBoundary
              fallbackTitle="3D Preview Unavailable"
              fallbackMessage="WebGL 3D garment rendering encountered an error. You can continue using the 2D print editor and project controls, or retry the 3D view."
            >
              <GarmentViewer />
            </ErrorBoundary>
          </div>
          <PreviewControls />
        </section>

        {/* Right Sidebar: Interactive 2D Design Editor, Numeric Print Controls, Print Validation */}
        <aside className="flex flex-col gap-3.5 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          <DesignEditor />
          <PrintControls />
          <QualityIndicator />
        </aside>
      </main>

      {projectsModalOpen && (
        <ProjectsModal onClose={() => setProjectsModalOpen(false)} />
      )}
      {exportModalOpen && (
        <ExportModal onClose={() => setExportModalOpen(false)} />
      )}
      {quoteModalOpen && (
        <QuoteModal onClose={() => setQuoteModalOpen(false)} />
      )}
      <AIPreviewModal />
    </div>
  )
}
