import { useEffect, useState } from 'react'
import AIPreviewModal from './components/AIPreviewModal.tsx'
import ArtworkUploader from './components/ArtworkUploader.tsx'
import BackgroundRemover from './components/BackgroundRemover.tsx'
import ColorPicker from './components/ColorPicker.tsx'
import DesignEditor from './components/DesignEditor.tsx'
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
  const setGarments = useDesignStore((s) => s.setGarments)

  const [backendReady, setBackendReady] = useState<boolean | null>(null)
  const [bootstrapWarning, setBootstrapWarning] = useState<string | null>(null)
  const [projectsModalOpen, setProjectsModalOpen] = useState(false)
  const [exportModalOpen, setExportModalOpen] = useState(false)
  const [quoteModalOpen, setQuoteModalOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    Promise.all([
      fetchBackendHealth(controller.signal),
      fetchGarments(controller.signal),
    ])
      .then(([_health, garments]) => {
        if (!active) {
          return
        }
        setBackendReady(true)
        setGarments(garments)
        if (garments.length === 0) {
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
  }, [setGarments])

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
          className="border-b border-amber-500/40 bg-amber-950/60 px-5 py-2 text-xs text-amber-200"
        >
          {bootstrapWarning}
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 gap-4 p-4 lg:min-h-0 lg:grid-cols-[288px_minmax(0,1fr)_336px] lg:overflow-hidden">
        {/* Left Sidebar: Garment, Colour, Surface Selector, Artwork Upload */}
        <aside className="flex flex-col gap-3.5 lg:min-h-0 lg:overflow-y-auto lg:pr-1">
          <section className="flex flex-col gap-1 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5">
            <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              Garment Baseline
            </h2>
            <p data-testid="active-garment-label" className="text-sm font-medium text-white">
              {garment ? `${garment.name} (Size ${garment.size})` : 'Classic Crew-Neck T-Shirt (Size M)'}
            </p>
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
            <GarmentViewer />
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
