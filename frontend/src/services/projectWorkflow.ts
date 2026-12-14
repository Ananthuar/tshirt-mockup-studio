/**
 * Frontend project lifecycle & artwork upload coordinator.
 *
 * Implements single-flight draft coalescing, serialized per-project saves with
 * `localRevision` stale-save safety, and active-surface-independent upload context checks.
 */

import type {
  ExportDpi,
  ExportFormat,
  ProjectResponseDto,
  ProjectValidationResponseDto,
  QuoteResponseDto,
  SurfaceName,
  UpscaleScale,
} from '../types/api.ts'
import type { AIOperationContext, UploadContext } from '../types/design.ts'
import { useDesignStore } from '../store/useDesignStore.ts'
import {
  ApiClientError,
  archiveProject,
  createDraftProject,
  exportProjectDesign,
  fetchGarment,
  fetchProject,
  fetchSavedProjects,
  removeArtworkBackground,
  saveProject,
  serializeSurfacesToApi,
  submitProjectQuote,
  uploadProjectArtwork,
  upscaleArtwork,
  validateProjectOnServer,
} from './apiClient.ts'

let inFlightDraftPromise: Promise<string> | null = null
let inFlightSavePromise: Promise<ProjectResponseDto | null> | null = null

function createOperationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Ensure a backend draft project exists before first artwork upload or save,
 * coalescing concurrent triggers into a single POST /api/v1/projects request.
 */
export async function ensureBackendDraftProject(): Promise<string> {
  const existingId = useDesignStore.getState().projectId
  if (existingId) {
    return existingId
  }
  if (inFlightDraftPromise) {
    return inFlightDraftPromise
  }

  inFlightDraftPromise = (async () => {
    const state = useDesignStore.getState()
    const created = await createDraftProject({
      garmentId: state.garment?.id,
      name: state.projectName.trim() || 'Untitled Project',
      garmentColor: state.garmentColor,
      idempotencyKey: `draft-${createOperationId()}`,
    })
    useDesignStore.getState().attachDraftProject(created)
    return created.id
  })()

  try {
    return await inFlightDraftPromise
  } finally {
    inFlightDraftPromise = null
  }
}

/**
 * Upload an original artwork file for the originating surface using explicit UploadContext.
 * Switching `activeSurface` while uploading never invalidates or misroutes the result.
 */
export async function uploadArtworkForSurface(
  surface: SurfaceName,
  file: File,
): Promise<boolean> {
  const provisionalOpId = createOperationId()

  let projectId: string
  try {
    projectId = await ensureBackendDraftProject()
  } catch (err: unknown) {
    const message =
      err instanceof ApiClientError
        ? err.message
        : 'Unable to initialize backend project before upload.'
    useDesignStore.setState((s) => {
      if (s.uploads[surface].status === 'uploading') {
        return {}
      }
      return {
        uploads: {
          ...s.uploads,
          [surface]: {
            status: 'error',
            operationId: null,
            errorMessage: message,
            lastFileName: file.name,
          },
        },
      }
    })
    return false
  }

  const context: UploadContext = {
    operationId: provisionalOpId,
    projectId,
    surface,
  }
  useDesignStore.getState().startSurfaceUpload(context, file.name)

  try {
    const uploaded = await uploadProjectArtwork({
      projectId,
      file,
      surface,
      operationId: context.operationId,
    })
    return useDesignStore.getState().completeSurfaceUpload(context, uploaded)
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'PROJECT_ARCHIVED') {
      useDesignStore.getState().markProjectArchived(projectId)
    }
    const message =
      err instanceof ApiClientError
        ? err.message
        : 'Upload failed due to a network or server error. Please retry.'
    useDesignStore.getState().failSurfaceUpload(context, message)
    return false
  }
}

/**
 * Refresh the saved projects listing (status='saved', excluding archived).
 */
export async function refreshSavedProjects(): Promise<void> {
  const listing = await fetchSavedProjects()
  useDesignStore.getState().setSavedProjects(listing.items)
}

/**
 * Perform a serialized atomic four-surface save (`PUT /api/v1/projects/{project_id}`).
 */
export async function saveActiveProject(): Promise<ProjectResponseDto | null> {
  if (inFlightSavePromise) {
    return inFlightSavePromise
  }

  inFlightSavePromise = (async () => {
    const store = useDesignStore.getState()
    const trimmedName = store.projectName.trim() || 'Untitled Project'
    const saveRevision = store.markSaveStarted()

    try {
      const projectId = await ensureBackendDraftProject()
      const currentState = useDesignStore.getState()
      const saved = await saveProject(projectId, {
        garment_id: currentState.garment?.id,
        name: trimmedName,
        garment_color: currentState.garmentColor,
        surfaces: serializeSurfacesToApi(currentState.surfaces),
      })
      useDesignStore.getState().markSaveSucceeded(saveRevision, saved)
      void refreshSavedProjects().catch(() => {
        // Non-fatal sidebar refresh error; project save already committed.
      })
      return saved
    } catch (err: unknown) {
      if (err instanceof ApiClientError) {
        if (err.code === 'PROJECT_ARCHIVED') {
          const activeId = useDesignStore.getState().projectId
          if (activeId) {
            useDesignStore.getState().markProjectArchived(activeId)
          }
        }
        useDesignStore.getState().markSaveFailed(err.message, false)
      } else {
        // Network/timeout errors have uncertain DB commit outcome per docs/API.md §3.
        useDesignStore
          .getState()
          .markSaveFailed(
            'Save outcome uncertain due to network error. Local changes were preserved—reload project state before retrying.',
            true,
          )
      }
      return null
    }
  })()

  try {
    return await inFlightSavePromise
  } finally {
    inFlightSavePromise = null
  }
}

/**
 * Load an existing saved project into Zustand, resetting undo/redo history cleanly.
 */
export async function loadSavedProject(projectId: string): Promise<ProjectResponseDto> {
  const loaded = await fetchProject(projectId)
  const existingGarment = useDesignStore
    .getState()
    .garments.find((g) => g.id === loaded.garment_id)
  let resolvedGarment = existingGarment ?? null
  if (!resolvedGarment && loaded.garment_id) {
    try {
      resolvedGarment = await fetchGarment(loaded.garment_id)
    } catch {
      resolvedGarment = null
    }
  }
  useDesignStore.getState().hydrateProject(loaded, resolvedGarment)
  return loaded
}

/**
 * Soft-archive a saved project (`DELETE /api/v1/projects/{id}` -> status='archived').
 */
export async function archiveSavedProject(projectId: string): Promise<void> {
  await archiveProject(projectId)
  const state = useDesignStore.getState()
  if (state.projectId === projectId) {
    state.resetToNewProject()
  }
  await refreshSavedProjects()
}

/**
 * Run authoritative backend print validation without modifying persisted project state.
 */
export async function runServerPrintValidation(): Promise<ProjectValidationResponseDto> {
  const projectId = await ensureBackendDraftProject()
  const { surfaces, garment } = useDesignStore.getState()
  return validateProjectOnServer(projectId, surfaces, garment?.id)
}

/**
 * Trigger real AI background removal (rembg) for an original artwork on the given surface.
 * Uses explicit AIOperationContext so switching activeSurface never invalidates or misroutes results.
 */
export async function runBackgroundRemovalForSurface(
  surface: SurfaceName,
): Promise<boolean> {
  const state = useDesignStore.getState()
  const placement = state.surfaces[surface]
  const currentOp = state.aiOperations[surface]
  if (!placement || !state.projectId || currentOp.status === 'processing') {
    return false
  }

  const context: AIOperationContext = {
    operationId: createOperationId(),
    projectId: state.projectId,
    surface,
    sourceArtworkId: placement.activeVariantId,
  }
  state.startSurfaceAIOperation(context, 'remove_background', null)

  try {
    const result = await removeArtworkBackground({
      artworkId: placement.activeVariantId,
      projectId: context.projectId,
      surface,
      operationId: context.operationId,
    })
    return useDesignStore.getState().completeSurfaceAIOperation(context, {
      kind: 'remove_background',
      sourceArtwork: result.source_artwork,
      resultArtwork: result.result_artwork,
      scale: null,
      dpiComparison: null,
      qualityNotice: null,
    })
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'PROJECT_ARCHIVED') {
      useDesignStore.getState().markProjectArchived(context.projectId)
    }
    const message =
      err instanceof ApiClientError
        ? err.message
        : 'Background removal failed due to a network or server error. Please retry.'
    useDesignStore.getState().failSurfaceAIOperation(context, message)
    return false
  }
}

/**
 * Trigger real AI resolution enhancement (Real-ESRGAN v3) for an original or background_removed
 * artwork on the given surface (including unsaved accepted background_removed variants).
 */
export async function runImageEnhancementForSurface(
  surface: SurfaceName,
  scale: UpscaleScale,
): Promise<boolean> {
  const state = useDesignStore.getState()
  const placement = state.surfaces[surface]
  const currentOp = state.aiOperations[surface]
  if (!placement || !state.projectId || currentOp.status === 'processing') {
    return false
  }

  const context: AIOperationContext = {
    operationId: createOperationId(),
    projectId: state.projectId,
    surface,
    sourceArtworkId: placement.activeVariantId,
  }
  state.startSurfaceAIOperation(context, 'upscale', scale)

  try {
    const result = await upscaleArtwork({
      artworkId: placement.activeVariantId,
      projectId: context.projectId,
      surface,
      operationId: context.operationId,
      scale,
      physicalWidthCm: placement.widthCm,
      physicalHeightCm: placement.heightCm,
    })
    return useDesignStore.getState().completeSurfaceAIOperation(context, {
      kind: 'upscale',
      sourceArtwork: result.source_artwork,
      resultArtwork: result.result_artwork,
      scale: result.scale,
      dpiComparison: result.dpi_comparison,
      qualityNotice: result.quality_notice,
    })
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'PROJECT_ARCHIVED') {
      useDesignStore.getState().markProjectArchived(context.projectId)
    }
    const message =
      err instanceof ApiClientError
        ? err.message
        : 'Image enhancement failed due to a network or server error. Please retry.'
    useDesignStore.getState().failSurfaceAIOperation(context, message)
    return false
  }
}

export function createClientIdempotencyKey(prefix = 'idem'): string {
  return `${prefix}-${createOperationId()}`
}

/**
 * Submit a customer quotation request for the live current design (including unsaved edits)
 * without implicitly saving or mutating the backend project or surface_designs.
 */
export async function submitQuoteForCurrentDesign(params: {
  customerName: string
  email: string
  quantity: number
  notes: string | null
  idempotencyKey: string
}): Promise<QuoteResponseDto> {
  const projectId = await ensureBackendDraftProject()
  const { garment, garmentColor, surfaces } = useDesignStore.getState()
  try {
    return await submitProjectQuote(
      projectId,
      {
        customer_name: params.customerName,
        email: params.email,
        quantity: params.quantity,
        notes: params.notes,
        design: {
          garment_id: garment?.id,
          garment_color: garmentColor,
          surfaces: serializeSurfacesToApi(surfaces),
        },
      },
      params.idempotencyKey,
    )
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'PROJECT_ARCHIVED') {
      useDesignStore.getState().markProjectArchived(projectId)
    }
    throw err
  }
}

/**
 * Export the current live design snapshot (without mutating persisted project state)
 * and trigger an immediate browser file download with safe object URL disposal.
 */
export async function exportCurrentDesign(options: {
  format: ExportFormat
  dpi: ExportDpi
}): Promise<{ filename: string; byteSize: number; mediaType: string }> {
  const projectId = await ensureBackendDraftProject()
  const { garment, garmentColor, surfaces } = useDesignStore.getState()
  let result: { blob: Blob; filename: string; mediaType: string }
  try {
    result = await exportProjectDesign(projectId, {
      design: {
        garment_id: garment?.id,
        garment_color: garmentColor,
        surfaces: serializeSurfacesToApi(surfaces),
      },
      export_options: {
        format: options.format,
        dpi: options.dpi,
      },
    })
  } catch (err: unknown) {
    if (err instanceof ApiClientError && err.code === 'PROJECT_ARCHIVED') {
      useDesignStore.getState().markProjectArchived(projectId)
    }
    throw err
  }

  if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
    const objectUrl = URL.createObjectURL(result.blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = result.filename
    link.style.display = 'none'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl)
    }, 1000)
  }

  return {
    filename: result.filename,
    byteSize: result.blob.size,
    mediaType: result.mediaType,
  }
}
