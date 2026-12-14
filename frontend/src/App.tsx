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
  const projectStatus = useDesignStore((s) => s.projectStatus)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const theme = useDesignStore((s) => s.theme)
  const toast = useDesignStore((s) => s.toast)
  const setGarments = useDesignStore((s) => s.setGarments)
  const resetToNewProject = useDesignStore((s) => s.resetToNewProject)
  const dismissToast = useDesignStore((s) => s.dismissToast)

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

  // Synchronize shared Light/Dark Liquid Glass appearance token root.
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // Auto-dismiss non-blocking glass toast notifications.
  useEffect(() => {
    if (!toast) {
      return
    }
    const timer = window.setTimeout(() => {
      dismissToast()
    }, 3200)
    return () => window.clearTimeout(timer)
  }, [toast, dismissToast])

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
    <div
      data-testid="studio-root"
      data-theme={theme}
      className="studio-shell flex min-h-screen flex-col lg:h-screen lg:overflow-hidden"
    >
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
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--warn-border)] bg-[var(--warn-bg)] px-4 py-1.5 text-xs text-[var(--warn-text)]"
        >
          <span>{bootstrapWarning}</span>
          <button
            type="button"
            data-testid="retry-backend-connection"
            onClick={retryBootstrap}
            className="glass-btn cursor-pointer rounded-full px-3 py-0.5 text-[11px] font-semibold"
          >
            Retry Connection
          </button>
        </div>
      )}

      {projectStatus === 'archived' && (
        <div
          data-testid="project-archived-banner"
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-1.5 text-xs text-[var(--danger-text)]"
        >
          <span>
            This project has been archived and can no longer be edited, saved, or quoted.
            Original artworks and submitted quotations remain preserved.
          </span>
          <button
            type="button"
            data-testid="start-new-after-archive"
            onClick={resetToNewProject}
            className="cursor-pointer rounded-full bg-rose-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
          >
            Start New Project
          </button>
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-[276px_minmax(0,1fr)_328px] lg:overflow-hidden xl:grid-cols-[292px_minmax(0,1fr)_346px]">
        {/* Left Sidebar: Garment & Colour, Segmented Surface Selector, Artwork Upload, AI Studio */}
        <aside className="studio-scroll flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:pr-0.5">
          <ColorPicker />
          <SurfaceSelector />
          <ArtworkUploader />
          <BackgroundRemover />
          <ImageEnhancer />
        </aside>

        {/* Center Stage: Maximum-Space 3D Garment Viewport + Floating Glass Control Bar */}
        <section className="glass-panel order-first relative flex min-h-[460px] flex-col overflow-hidden p-1.5 lg:order-none lg:min-h-0">
          <div className="relative min-h-0 flex-1 overflow-hidden rounded-[18px]">
            <ErrorBoundary
              fallbackTitle="3D Preview Unavailable"
              fallbackMessage="WebGL 3D garment rendering encountered an error. You can continue using the 2D print editor and project controls, or retry the 3D view."
            >
              <GarmentViewer />
            </ErrorBoundary>

            {/* Floating Liquid Glass Viewport Toolbar */}
            <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex justify-center">
              <div className="pointer-events-auto max-w-full">
                <PreviewControls />
              </div>
            </div>
          </div>
        </section>

        {/* Right Sidebar: Always-Visible Print Quality, 2D Print Editor, Design Inspector */}
        <aside className="studio-scroll flex flex-col gap-3 lg:min-h-0 lg:overflow-y-auto lg:pr-0.5">
          <QualityIndicator />
          <DesignEditor />
          <PrintControls />
        </aside>
      </main>

      {/* Non-blocking Floating Glass Toast Notification (positioned cleanly below header) */}
      {toast && (
        <div
          key={toast.id}
          data-testid="studio-toast"
          role="status"
          aria-live="polite"
          className="animate-toast-in glass-modal fixed top-16 left-1/2 z-50 flex items-center gap-2.5 rounded-full px-4 py-2 text-xs font-medium text-[var(--text-primary)]"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              toast.tone === 'warning'
                ? 'bg-amber-500'
                : toast.tone === 'info'
                  ? 'bg-sky-500'
                  : 'bg-emerald-500'
            }`}
          />
          <span>{toast.message}</span>
        </div>
      )}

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
