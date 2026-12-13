/**
 * Frontend project lifecycle & artwork upload coordinator.
 *
 * Implements single-flight draft coalescing, serialized per-project saves with
 * `localRevision` stale-save safety, and active-surface-independent upload context checks.
 */

import type {
  ProjectResponseDto,
  ProjectValidationResponseDto,
  SurfaceName,
} from '../types/api.ts'
import type { UploadContext } from '../types/design.ts'
import { useDesignStore } from '../store/useDesignStore.ts'
import {
  ApiClientError,
  archiveProject,
  createDraftProject,
  fetchProject,
  fetchSavedProjects,
  saveProject,
  serializeSurfacesToApi,
  uploadProjectArtwork,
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
  const store = useDesignStore.getState()
  const provisionalOpId = createOperationId()

  let projectId: string
  try {
    projectId = await ensureBackendDraftProject()
  } catch (err: unknown) {
    const message =
      err instanceof ApiClientError
        ? err.message
        : 'Unable to initialize backend project before upload.'
    store.failSurfaceUpload(
      { operationId: provisionalOpId, projectId: '', surface },
      message,
    )
    // Surface failure directly if operationId wasn't registered yet.
    useDesignStore.setState((s) => ({
      uploads: {
        ...s.uploads,
        [surface]: {
          status: 'error',
          operationId: null,
          errorMessage: message,
          lastFileName: file.name,
        },
      },
    }))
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
  useDesignStore.getState().hydrateProject(loaded)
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
  const { surfaces } = useDesignStore.getState()
  return validateProjectOnServer(projectId, surfaces)
}
