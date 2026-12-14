/**
 * Real artwork upload control + original sample artwork presets for the active surface (FR02, FR03).
 *
 * All uploads — including sample presets — run through the real backend multipart upload pipeline
 * (`uploadArtworkForSurface`), preserving original uploads immutably and binding UploadContext so
 * switching active surfaces during upload never misroutes the uploaded image.
 */

import { useRef, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { uploadArtworkForSurface } from '../services/projectWorkflow.ts'
import { SURFACE_LABELS } from '../types/design.ts'
import {
  SAMPLE_ARTWORK_PRESETS,
  generateSampleArtworkFile,
} from '../utils/sampleArtworks.ts'
import { UploadIcon } from './Icons.tsx'

export default function ArtworkUploader() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const uploadState = useDesignStore((s) => s.uploads[s.activeSurface])
  const clearSurfaceArtwork = useDesignStore((s) => s.clearSurfaceArtwork)
  const clearSurfaceUploadError = useDesignStore((s) => s.clearSurfaceUploadError)
  const showToast = useDesignStore((s) => s.showToast)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const [lastSelectedFile, setLastSelectedFile] = useState<File | null>(null)
  const [isDraggingOver, setIsDraggingOver] = useState(false)
  const [loadingSampleId, setLoadingSampleId] = useState<string | null>(null)

  const handleFile = async (file: File) => {
    setLastSelectedFile(file)
    const originatingSurface = activeSurface
    const ok = await uploadArtworkForSurface(originatingSurface, file)
    if (ok) {
      showToast(`Uploaded artwork to ${SURFACE_LABELS[originatingSurface]}`, 'success')
    }
  }

  const handleSamplePreset = async (presetId: string) => {
    if (uploadState.status === 'uploading' || loadingSampleId !== null) {
      return
    }
    setLoadingSampleId(presetId)
    try {
      const file = await generateSampleArtworkFile(presetId)
      await handleFile(file)
    } finally {
      setLoadingSampleId(null)
    }
  }

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file) {
      void handleFile(file)
    }
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDraggingOver(false)
    const file = event.dataTransfer.files?.[0]
    if (file) {
      void handleFile(file)
    }
  }

  const isUploading = uploadState.status === 'uploading' || loadingSampleId !== null

  return (
    <section
      data-testid="artwork-uploader"
      aria-label={`Artwork upload for ${SURFACE_LABELS[activeSurface]}`}
      className="glass-panel flex flex-col gap-2.5 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[11px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          Artwork · {SURFACE_LABELS[activeSurface]}
        </h2>
        {placement && (
          <button
            type="button"
            data-testid="clear-surface-button"
            disabled={placement.isLocked}
            onClick={() => clearSurfaceArtwork(activeSurface)}
            className="cursor-pointer rounded-full px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)] transition hover:bg-[var(--danger-bg)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        data-testid="artwork-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
        onChange={handleInputChange}
        className="hidden"
      />

      <div
        onDragOver={(e) => {
          e.preventDefault()
          setIsDraggingOver(true)
        }}
        onDragLeave={() => setIsDraggingOver(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-3 py-3 text-center transition ${
          isDraggingOver
            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
            : 'border-[var(--glass-border-strong)] bg-[var(--glass-inset)]'
        }`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="upload-artwork-button"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
            className="glass-btn-primary flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            <UploadIcon className="h-3.5 w-3.5" />
            <span>
              {isUploading
                ? 'Uploading…'
                : placement
                  ? 'Replace Artwork'
                  : 'Upload Artwork'}
            </span>
          </button>
        </div>

        <p className="text-[10px] leading-snug text-[var(--text-muted)]">
          {isUploading
            ? `Uploading ${uploadState.lastFileName ?? 'artwork'}…`
            : 'Drop PNG, JPEG, or WebP · Originals preserved immutably'}
        </p>
      </div>

      {/* Original Sample Artwork Presets (routed through real backend upload pipeline) */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] font-semibold tracking-wider text-[var(--text-muted)] uppercase">
          Studio Samples
        </span>
        <div className="grid grid-cols-3 gap-1.5">
          {SAMPLE_ARTWORK_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              data-testid={`sample-artwork-${preset.id}`}
              disabled={isUploading}
              onClick={() => void handleSamplePreset(preset.id)}
              title={`Load original ${preset.label} sample (${preset.subtitle})`}
              className="glass-btn flex cursor-pointer flex-col items-start rounded-xl px-2 py-1.5 text-left disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span className="w-full truncate text-[11px] font-semibold text-[var(--text-primary)]">
                {loadingSampleId === preset.id ? 'Loading…' : preset.label}
              </span>
              <span className="w-full truncate text-[9px] text-[var(--text-muted)]">
                {preset.subtitle}
              </span>
            </button>
          ))}
        </div>
      </div>

      {uploadState.status === 'error' && uploadState.errorMessage && (
        <div
          data-testid="upload-error-banner"
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]"
        >
          <p>{uploadState.errorMessage}</p>
          <div className="flex items-center gap-2">
            {lastSelectedFile && (
              <button
                type="button"
                data-testid="retry-upload-button"
                onClick={() => void handleFile(lastSelectedFile)}
                className="cursor-pointer rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
              >
                Retry Upload
              </button>
            )}
            <button
              type="button"
              onClick={() => clearSurfaceUploadError(activeSurface)}
              className="cursor-pointer text-[11px] underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {placement && (
        <div className="glass-inset flex flex-col gap-1.5 rounded-xl p-2.5 text-[11px]">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Variant</span>
            <span
              data-testid="artwork-variant-badge"
              className="rounded-full border border-[var(--glass-border)] bg-[var(--glass-control-bg)] px-2 py-0.5 text-[10px] font-semibold tracking-wide text-[var(--text-primary)] uppercase"
            >
              {placement.activeVariantType === 'original'
                ? 'Original'
                : placement.activeVariantType === 'background_removed'
                  ? 'BG Removed'
                  : 'AI Enhanced'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Source Pixels</span>
            <span
              data-testid="artwork-pixel-dimensions"
              className="tabular-nums font-mono font-medium text-[var(--text-primary)]"
            >
              {placement.pixelWidth} × {placement.pixelHeight} px
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Transparency</span>
            <span
              data-testid="artwork-transparency-badge"
              className={`font-medium ${
                placement.hasTransparency
                  ? 'text-[var(--ok-text)]'
                  : 'text-[var(--warn-text)]'
              }`}
            >
              {placement.hasTransparency ? 'Transparent Alpha' : 'Opaque Background'}
            </span>
          </div>

          {!placement.hasTransparency && (
            <p
              data-testid="opaque-artwork-notice"
              className="mt-0.5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-bg)] p-2 text-[10px] leading-relaxed text-[var(--warn-text)]"
            >
              Opaque background detected. Run <strong>AI Background Removal</strong> below to
              create a clean transparent PNG while keeping your original file intact.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
