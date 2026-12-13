/**
 * Real artwork upload control for the active garment surface (FR02, FR03).
 *
 * Supports static PNG, JPEG, and WebP, preserves original uploads immutably,
 * shows upload status/errors/retry, displays active artwork variant metadata,
 * and binds UploadContext so switching active surfaces during upload never
 * misroutes the uploaded image.
 */

import { useRef, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { uploadArtworkForSurface } from '../services/projectWorkflow.ts'
import { SURFACE_LABELS } from '../types/design.ts'

export default function ArtworkUploader() {
  const activeSurface = useDesignStore((s) => s.activeSurface)
  const placement = useDesignStore((s) => s.surfaces[s.activeSurface])
  const uploadState = useDesignStore((s) => s.uploads[s.activeSurface])
  const clearSurfaceArtwork = useDesignStore((s) => s.clearSurfaceArtwork)
  const clearSurfaceUploadError = useDesignStore((s) => s.clearSurfaceUploadError)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const [lastSelectedFile, setLastSelectedFile] = useState<File | null>(null)
  const [isDraggingOver, setIsDraggingOver] = useState(false)

  const handleFile = async (file: File) => {
    setLastSelectedFile(file)
    // Capture originating surface at trigger time so surface switches remain safe.
    const originatingSurface = activeSurface
    await uploadArtworkForSurface(originatingSurface, file)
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

  const isUploading = uploadState.status === 'uploading'

  return (
    <section
      data-testid="artwork-uploader"
      aria-label={`Artwork upload for ${SURFACE_LABELS[activeSurface]}`}
      className="flex flex-col gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
          Artwork · {SURFACE_LABELS[activeSurface]}
        </h2>
        {placement && (
          <button
            type="button"
            data-testid="clear-surface-button"
            disabled={placement.isLocked}
            onClick={() => clearSurfaceArtwork(activeSurface)}
            className="cursor-pointer text-[11px] font-medium text-rose-300 transition hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear Surface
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
        className={`flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center transition ${
          isDraggingOver
            ? 'border-emerald-400 bg-emerald-500/10'
            : 'border-slate-600 bg-slate-950/60'
        }`}
      >
        <p className="text-xs text-slate-300">
          {isUploading
            ? `Uploading ${uploadState.lastFileName ?? 'artwork'}…`
            : placement
              ? `Replace artwork on ${SURFACE_LABELS[activeSurface]}`
              : `Upload PNG, JPEG, or WebP for ${SURFACE_LABELS[activeSurface]}`}
        </p>

        <button
          type="button"
          data-testid="upload-artwork-button"
          disabled={isUploading}
          onClick={() => inputRef.current?.click()}
          className="cursor-pointer rounded-md bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white ring-1 ring-slate-600 transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isUploading ? 'Uploading…' : placement ? 'Choose Replacement' : 'Choose Artwork File'}
        </button>

        <p className="text-[11px] text-slate-500">
          Static PNG, JPEG, WebP · Original files preserved immutably
        </p>
      </div>

      {uploadState.status === 'error' && uploadState.errorMessage && (
        <div
          data-testid="upload-error-banner"
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-rose-500/50 bg-rose-950/50 p-2.5 text-xs text-rose-200"
        >
          <p>{uploadState.errorMessage}</p>
          <div className="flex items-center gap-2">
            {lastSelectedFile && (
              <button
                type="button"
                data-testid="retry-upload-button"
                onClick={() => void handleFile(lastSelectedFile)}
                className="cursor-pointer rounded bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-rose-500"
              >
                Retry Upload
              </button>
            )}
            <button
              type="button"
              onClick={() => clearSurfaceUploadError(activeSurface)}
              className="cursor-pointer text-[11px] text-rose-300 underline hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {placement && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-[11px] text-slate-300">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Active Variant</span>
            <span
              data-testid="artwork-variant-badge"
              className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-slate-200 uppercase"
            >
              {placement.activeVariantType === 'original'
                ? 'Original'
                : placement.activeVariantType === 'background_removed'
                  ? 'BG Removed'
                  : 'AI Enhanced'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Source Pixels</span>
            <span data-testid="artwork-pixel-dimensions" className="font-mono text-white">
              {placement.pixelWidth} × {placement.pixelHeight} px
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Transparency</span>
            <span
              data-testid="artwork-transparency-badge"
              className={`font-medium ${
                placement.hasTransparency ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {placement.hasTransparency ? 'Transparent PNG/WebP' : 'Opaque Background'}
            </span>
          </div>

          {!placement.hasTransparency && (
            <p
              data-testid="opaque-artwork-notice"
              className="mt-1 rounded border border-amber-500/35 bg-amber-950/35 p-2 text-[11px] leading-relaxed text-amber-200"
            >
              This image has an opaque background. Use AI Background Removal below to
              generate a transparent PNG while keeping your original upload preserved.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
