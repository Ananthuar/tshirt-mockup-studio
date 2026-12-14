/**
 * Production Zustand design store (docs/ARCHITECTURE.md §3).
 *
 * Single canonical source of truth for garment customization, four independent
 * surfaces, undo/redo history, viewer preferences (frontend-only), and async
 * upload correlation contexts. Three.js objects are strictly kept out of store.
 */

import { create } from 'zustand'
import type {
  ArtworkMetadataDto,
  ArtworkUploadResponseDto,
  GarmentRecord,
  ProjectResponseDto,
  ProjectStatus,
  ProjectSummaryDto,
  SurfaceName,
  UpscaleScale,
} from '../types/api.ts'
import type {
  AIOperationContext,
  AIOperationKind,
  CameraPreset,
  DesignSnapshot,
  LightingMode,
  PendingAIPreview,
  SaveStatus,
  StudioTheme,
  StudioToast,
  SurfaceAIOperationStatus,
  SurfacePlacementState,
  SurfacesStateMap,
  SurfaceUploadStatus,
  TurntableSpeed,
  UploadContext,
  ViewerPreferences,
} from '../types/design.ts'
import { SURFACE_ORDER } from '../types/design.ts'
import {
  computeInitialPlacementSizeCm,
  getSurfaceCalibration,
  normalizeDimensionCm,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'

const MAX_HISTORY_ENTRIES = 60
export const DEFAULT_GARMENT_COLOR = '#F8FAFC'
export const DEFAULT_PROJECT_NAME = 'Untitled Project'

function createEmptySurfaces(): SurfacesStateMap {
  return {
    front: null,
    back: null,
    left_sleeve: null,
    right_sleeve: null,
  }
}

function createInitialUploadStatuses(): Record<SurfaceName, SurfaceUploadStatus> {
  return {
    front: { status: 'idle', operationId: null, errorMessage: null, lastFileName: null },
    back: { status: 'idle', operationId: null, errorMessage: null, lastFileName: null },
    left_sleeve: { status: 'idle', operationId: null, errorMessage: null, lastFileName: null },
    right_sleeve: { status: 'idle', operationId: null, errorMessage: null, lastFileName: null },
  }
}

function createIdleAIOperationStatus(): SurfaceAIOperationStatus {
  return {
    status: 'idle',
    kind: null,
    operationId: null,
    sourceArtworkId: null,
    scale: null,
    errorMessage: null,
  }
}

function createInitialAIOperationStatuses(): Record<SurfaceName, SurfaceAIOperationStatus> {
  return {
    front: createIdleAIOperationStatus(),
    back: createIdleAIOperationStatus(),
    left_sleeve: createIdleAIOperationStatus(),
    right_sleeve: createIdleAIOperationStatus(),
  }
}

function createInitialAIPreviews(): Record<SurfaceName, PendingAIPreview | null> {
  return {
    front: null,
    back: null,
    left_sleeve: null,
    right_sleeve: null,
  }
}

function pruneStaleAIStateForSurfaces(
  aiOperations: Record<SurfaceName, SurfaceAIOperationStatus>,
  aiPreviews: Record<SurfaceName, PendingAIPreview | null>,
  nextSurfaces: SurfacesStateMap,
): {
  aiOperations: Record<SurfaceName, SurfaceAIOperationStatus>
  aiPreviews: Record<SurfaceName, PendingAIPreview | null>
} {
  const nextOps = { ...aiOperations }
  const nextPreviews = { ...aiPreviews }
  for (const surface of SURFACE_ORDER) {
    const activeId = nextSurfaces[surface]?.activeVariantId ?? null
    const op = nextOps[surface]
    if (op.sourceArtworkId !== null && op.sourceArtworkId !== activeId) {
      nextOps[surface] = createIdleAIOperationStatus()
    }
    const preview = nextPreviews[surface]
    if (preview !== null && preview.context.sourceArtworkId !== activeId) {
      nextPreviews[surface] = null
    }
  }
  return { aiOperations: nextOps, aiPreviews: nextPreviews }
}

function cloneSurfaces(surfaces: SurfacesStateMap): SurfacesStateMap {
  return {
    front: surfaces.front ? { ...surfaces.front } : null,
    back: surfaces.back ? { ...surfaces.back } : null,
    left_sleeve: surfaces.left_sleeve ? { ...surfaces.left_sleeve } : null,
    right_sleeve: surfaces.right_sleeve ? { ...surfaces.right_sleeve } : null,
  }
}

function captureSnapshot(state: {
  garment: GarmentRecord | null
  garmentColor: string
  surfaces: SurfacesStateMap
}): DesignSnapshot {
  return {
    garmentId: state.garment?.id ?? null,
    garmentColor: state.garmentColor,
    surfaces: cloneSurfaces(state.surfaces),
  }
}

function pickDefaultGarment(garments: GarmentRecord[]): GarmentRecord | null {
  return garments.find((g) => g.size.toUpperCase() === 'M') ?? garments[0] ?? null
}

function remapSurfacesForGarmentChange(
  surfaces: SurfacesStateMap,
  prevGarment: GarmentRecord | null,
  nextGarment: GarmentRecord,
): SurfacesStateMap {
  const nextSurfaces = createEmptySurfaces()
  for (const surface of SURFACE_ORDER) {
    const placement = surfaces[surface]
    if (!placement) {
      nextSurfaces[surface] = null
      continue
    }

    const prevCal = getSurfaceCalibration(prevGarment?.surface_config, surface)
    const nextCal = getSurfaceCalibration(nextGarment.surface_config, surface)

    let nextX = placement.x
    let nextY = placement.y

    // Preserve reference-relative placement (horizontal offset from garment center and
    // vertical distance below collar / shoulder seam reference) while keeping physical
    // widthCm, heightCm, rotation, locks, and artwork references strictly unchanged.
    if (prevCal && nextCal) {
      const prevCenterX =
        prevCal.reference_point?.center_x_cm ?? prevCal.printable_width_cm * 0.5
      const nextCenterX =
        nextCal.reference_point?.center_x_cm ?? nextCal.printable_width_cm * 0.5
      const horizOffsetCm = placement.x * prevCal.printable_width_cm - prevCenterX
      nextX = Number(((nextCenterX + horizOffsetCm) / nextCal.printable_width_cm).toFixed(4))

      const prevOriginY = prevCal.reference_point?.origin_offset_y_cm ?? 0
      const nextOriginY = nextCal.reference_point?.origin_offset_y_cm ?? 0
      const centerFromRefCm = prevOriginY + placement.y * prevCal.printable_height_cm
      nextY = Number(((centerFromRefCm - nextOriginY) / nextCal.printable_height_cm).toFixed(4))
    }

    nextSurfaces[surface] = {
      ...placement,
      x: nextX,
      y: nextY,
    }
  }
  return nextSurfaces
}

function snapshotsEqual(a: DesignSnapshot, b: DesignSnapshot): boolean {
  if (a.garmentId !== b.garmentId || a.garmentColor !== b.garmentColor) {
    return false
  }
  for (const surface of SURFACE_ORDER) {
    const sa = a.surfaces[surface]
    const sb = b.surfaces[surface]
    if (sa === null && sb === null) {
      continue
    }
    if (sa === null || sb === null) {
      return false
    }
    if (
      sa.activeVariantId !== sb.activeVariantId ||
      sa.x !== sb.x ||
      sa.y !== sb.y ||
      sa.widthCm !== sb.widthCm ||
      sa.heightCm !== sb.heightCm ||
      sa.rotation !== sb.rotation ||
      sa.isLocked !== sb.isLocked ||
      sa.aspectRatioLocked !== sb.aspectRatioLocked
    ) {
      return false
    }
  }
  return true
}

export interface DesignStoreState {
  // Slice 1: Project & Garment
  projectId: string | null
  projectName: string
  projectStatus: ProjectStatus
  garment: GarmentRecord | null
  garments: GarmentRecord[]
  garmentColor: string
  savedProjects: ProjectSummaryDto[]
  hasUnsavedChanges: boolean
  localRevision: number
  saveStatus: SaveStatus
  saveError: string | null

  // Slice 2: Active Surface & Independent Four-Surface Placements
  activeSurface: SurfaceName
  surfaces: SurfacesStateMap

  // Slice 3: Frontend-Only 3D Viewer & UI Theme Preferences
  viewer: ViewerPreferences
  theme: StudioTheme
  toast: StudioToast | null

  // Slice 4: Undo/Redo History & Async Upload / AI Correlation
  past: DesignSnapshot[]
  future: DesignSnapshot[]
  pendingGestureSnapshot: DesignSnapshot | null
  uploads: Record<SurfaceName, SurfaceUploadStatus>
  aiOperations: Record<SurfaceName, SurfaceAIOperationStatus>
  aiPreviews: Record<SurfaceName, PendingAIPreview | null>

  // Actions — Catalog & Project Lifecycle
  setGarments: (garments: GarmentRecord[]) => void
  selectGarment: (garmentId: string) => void
  switchGarmentSize: (garmentId: string) => void
  setProjectName: (name: string) => void
  attachDraftProject: (project: ProjectResponseDto) => void
  hydrateProject: (project: ProjectResponseDto, garment?: GarmentRecord | null) => void
  resetToNewProject: () => void
  setSavedProjects: (items: ProjectSummaryDto[]) => void
  markSaveStarted: () => number
  markSaveSucceeded: (savedRevision: number, project: ProjectResponseDto) => void
  markSaveFailed: (message: string, uncertain?: boolean) => void
  markProjectArchived: (projectId: string) => void

  // Actions — Surface Selection & Design Mutations (Undoable)
  setActiveSurface: (surface: SurfaceName, focusCamera?: boolean) => void
  setGarmentColor: (hexColor: string) => void
  beginTransformGesture: () => void
  updateSurfaceTransformLive: (
    surface: SurfaceName,
    patch: Partial<Pick<SurfacePlacementState, 'x' | 'y' | 'widthCm' | 'heightCm' | 'rotation'>>,
  ) => void
  commitTransformGesture: () => void
  setSurfaceNumericDimensions: (
    surface: SurfaceName,
    next: { widthCm?: number; heightCm?: number },
  ) => void
  setSurfaceNumericTransform: (
    surface: SurfaceName,
    patch: Partial<Pick<SurfacePlacementState, 'x' | 'y' | 'rotation'>>,
  ) => void
  centerSurfaceArtwork: (surface: SurfaceName) => void
  fitSurfaceArtwork: (surface: SurfaceName) => void
  resetSurfaceRotation: (surface: SurfaceName) => void
  nudgeSurfaceArtwork: (surface: SurfaceName, deltaX: number, deltaY: number) => void
  toggleSurfaceLock: (surface: SurfaceName) => void
  toggleAspectRatioLock: (surface: SurfaceName) => void
  clearSurfaceArtwork: (surface: SurfaceName) => void

  // Actions — Undo / Redo
  undo: () => void
  redo: () => void

  // Actions — Async Upload Context Correlation (Active-Surface Independent)
  startSurfaceUpload: (context: UploadContext, fileName: string) => void
  completeSurfaceUpload: (
    context: UploadContext,
    artwork: ArtworkUploadResponseDto,
  ) => boolean
  failSurfaceUpload: (context: UploadContext, errorMessage: string) => void
  clearSurfaceUploadError: (surface: SurfaceName) => void

  // Actions — Async AI Processing Correlation & Accept/Reject (Active-Surface Independent)
  startSurfaceAIOperation: (
    context: AIOperationContext,
    kind: AIOperationKind,
    scale?: UpscaleScale | null,
  ) => void
  completeSurfaceAIOperation: (
    context: AIOperationContext,
    preview: Omit<PendingAIPreview, 'context'>,
  ) => boolean
  failSurfaceAIOperation: (context: AIOperationContext, errorMessage: string) => void
  clearSurfaceAIError: (surface: SurfaceName) => void
  acceptSurfaceAIPreview: (surface: SurfaceName) => boolean
  rejectSurfaceAIPreview: (surface: SurfaceName) => void

  // Actions — Viewer & UI Theme Preferences (Frontend-Only, Non-Undoable)
  setLightingMode: (mode: LightingMode) => void
  setTurntableSpeed: (speed: TurntableSpeed) => void
  focusCameraPreset: (preset: CameraPreset) => void
  setTheme: (theme: StudioTheme) => void
  toggleTheme: () => void
  showToast: (message: string, tone?: StudioToast['tone']) => void
  dismissToast: () => void
}

function pushHistoryUpdate(
  state: DesignStoreState,
  nextPartial: Partial<Pick<DesignStoreState, 'garment' | 'garmentColor' | 'surfaces'>>,
): Partial<DesignStoreState> {
  const prevSnapshot = captureSnapshot(state)
  const nextGarment = nextPartial.garment !== undefined ? nextPartial.garment : state.garment
  const nextGarmentColor = nextPartial.garmentColor ?? state.garmentColor
  const nextSurfaces = nextPartial.surfaces ?? state.surfaces
  const nextSnapshot: DesignSnapshot = {
    garmentId: nextGarment?.id ?? null,
    garmentColor: nextGarmentColor,
    surfaces: cloneSurfaces(nextSurfaces),
  }
  if (snapshotsEqual(prevSnapshot, nextSnapshot)) {
    return {}
  }
  const nextPast = [...state.past, prevSnapshot].slice(-MAX_HISTORY_ENTRIES)
  return {
    garment: nextGarment,
    garmentColor: nextGarmentColor,
    surfaces: nextSurfaces,
    past: nextPast,
    future: [],
    hasUnsavedChanges: true,
    localRevision: state.localRevision + 1,
    saveStatus: state.saveStatus === 'saved' ? 'idle' : state.saveStatus,
  }
}

export const useDesignStore = create<DesignStoreState>((set, get) => ({
  projectId: null,
  projectName: DEFAULT_PROJECT_NAME,
  projectStatus: 'draft',
  garment: null,
  garments: [],
  garmentColor: DEFAULT_GARMENT_COLOR,
  savedProjects: [],
  hasUnsavedChanges: false,
  localRevision: 0,
  saveStatus: 'idle',
  saveError: null,

  activeSurface: 'front',
  surfaces: createEmptySurfaces(),

  viewer: {
    lightingMode: 'studio',
    turntableSpeed: 'off',
    cameraPreset: 'front',
    cameraFocusNonce: 0,
  },
  theme: 'light',
  toast: null,

  past: [],
  future: [],
  pendingGestureSnapshot: null,
  uploads: createInitialUploadStatuses(),
  aiOperations: createInitialAIOperationStatuses(),
  aiPreviews: createInitialAIPreviews(),

  setGarments: (garments) =>
    set((state) => ({
      garments,
      garment: state.garment ?? pickDefaultGarment(garments),
    })),

  selectGarment: (garmentId) => get().switchGarmentSize(garmentId),

  switchGarmentSize: (garmentId) =>
    set((state) => {
      if (state.projectStatus === 'archived') {
        return {}
      }
      const targetGarment = state.garments.find((g) => g.id === garmentId)
      if (!targetGarment || state.garment?.id === targetGarment.id) {
        return {}
      }
      const nextSurfaces = remapSurfacesForGarmentChange(
        state.surfaces,
        state.garment,
        targetGarment,
      )
      return pushHistoryUpdate(state, {
        garment: targetGarment,
        surfaces: nextSurfaces,
      })
    }),

  setProjectName: (name) =>
    set((state) => ({
      projectName: name,
      hasUnsavedChanges: true,
      localRevision: state.localRevision + 1,
      saveStatus: state.saveStatus === 'saved' ? 'idle' : state.saveStatus,
    })),

  attachDraftProject: (project) =>
    set((state) => ({
      projectId: project.id,
      projectStatus: project.status,
      projectName:
        state.projectName === DEFAULT_PROJECT_NAME ? project.name : state.projectName,
    })),

  hydrateProject: (project, garment) =>
    set((state) => {
      const artworksById = new Map<string, ArtworkMetadataDto>()
      for (const art of project.artworks) {
        artworksById.set(art.id, art)
      }

      const hydratedSurfaces = createEmptySurfaces()
      for (const surface of SURFACE_ORDER) {
        const placement = project.surfaces[surface]
        if (!placement) {
          hydratedSurfaces[surface] = null
          continue
        }
        const art = artworksById.get(placement.artwork_id)
        if (!art) {
          hydratedSurfaces[surface] = null
          continue
        }
        hydratedSurfaces[surface] = {
          activeVariantId: placement.artwork_id,
          originalAssetId: placement.original_artwork_id,
          activeVariantType: art.processing_type,
          fileUrl: art.file_url,
          pixelWidth: art.width_px,
          pixelHeight: art.height_px,
          hasTransparency: art.has_transparency,
          x: placement.position_x,
          y: placement.position_y,
          widthCm: Number(placement.width_cm),
          heightCm: Number(placement.height_cm),
          rotation: placement.rotation,
          aspectRatioLocked: true,
          isLocked: placement.locked,
        }
      }

      const matchedGarment =
        garment ??
        state.garments.find((g) => g.id === project.garment_id) ??
        state.garment

      return {
        projectId: project.id,
        projectName: project.name,
        projectStatus: project.status,
        garment: matchedGarment,
        garmentColor: project.garment_color,
        surfaces: hydratedSurfaces,
        // Loading another project resets undo/redo history and invalidates prior uploads/AI ops.
        past: [],
        future: [],
        pendingGestureSnapshot: null,
        uploads: createInitialUploadStatuses(),
        aiOperations: createInitialAIOperationStatuses(),
        aiPreviews: createInitialAIPreviews(),
        hasUnsavedChanges: false,
        localRevision: state.localRevision + 1,
        saveStatus: project.status === 'saved' ? 'saved' : 'idle',
        saveError: null,
      }
    }),

  resetToNewProject: () =>
    set((state) => ({
      projectId: null,
      projectName: DEFAULT_PROJECT_NAME,
      projectStatus: 'draft',
      garment: pickDefaultGarment(state.garments) ?? state.garment,
      garmentColor: DEFAULT_GARMENT_COLOR,
      activeSurface: 'front',
      surfaces: createEmptySurfaces(),
      past: [],
      future: [],
      pendingGestureSnapshot: null,
      uploads: createInitialUploadStatuses(),
      aiOperations: createInitialAIOperationStatuses(),
      aiPreviews: createInitialAIPreviews(),
      hasUnsavedChanges: false,
      localRevision: state.localRevision + 1,
      saveStatus: 'idle',
      saveError: null,
    })),

  setSavedProjects: (items) => set({ savedProjects: items }),

  markSaveStarted: () => {
    const rev = get().localRevision
    set({ saveStatus: 'saving', saveError: null })
    return rev
  },

  markSaveSucceeded: (savedRevision, project) =>
    set((state) => {
      // Stale-save protection: only clear hasUnsavedChanges if no newer local edits happened.
      const stillClean = state.localRevision === savedRevision
      return {
        projectId: project.id,
        projectStatus: project.status,
        hasUnsavedChanges: stillClean ? false : state.hasUnsavedChanges,
        saveStatus: stillClean ? 'saved' : 'idle',
        saveError: null,
      }
    }),

  markSaveFailed: (message, uncertain = false) =>
    set({
      saveStatus: uncertain ? 'uncertain' : 'error',
      saveError: message,
    }),

  markProjectArchived: (projectId) =>
    set((state) => {
      if (state.projectId !== projectId) {
        return {}
      }
      return {
        projectStatus: 'archived',
        uploads: createInitialUploadStatuses(),
        aiOperations: createInitialAIOperationStatuses(),
        aiPreviews: createInitialAIPreviews(),
      }
    }),

  setActiveSurface: (surface, focusCamera = true) =>
    set((state) => ({
      activeSurface: surface,
      viewer: focusCamera
        ? {
            ...state.viewer,
            cameraPreset: surface,
            cameraFocusNonce: state.viewer.cameraFocusNonce + 1,
          }
        : state.viewer,
    })),

  setGarmentColor: (hexColor) =>
    set((state) => {
      if (!/^#[0-9A-Fa-f]{6}$/.test(hexColor)) {
        return {}
      }
      return pushHistoryUpdate(state, { garmentColor: hexColor.toUpperCase() })
    }),

  beginTransformGesture: () =>
    set((state) => {
      if (state.pendingGestureSnapshot !== null) {
        return {}
      }
      return { pendingGestureSnapshot: captureSnapshot(state) }
    }),

  updateSurfaceTransformLive: (surface, patch) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      const nextPlacement: SurfacePlacementState = { ...current }
      if (patch.x !== undefined && Number.isFinite(patch.x)) {
        nextPlacement.x = patch.x
      }
      if (patch.y !== undefined && Number.isFinite(patch.y)) {
        nextPlacement.y = patch.y
      }
      if (patch.widthCm !== undefined) {
        const normW = normalizeDimensionCm(patch.widthCm)
        if (normW !== null) {
          nextPlacement.widthCm = normW
        }
      }
      if (patch.heightCm !== undefined) {
        const normH = normalizeDimensionCm(patch.heightCm)
        if (normH !== null) {
          nextPlacement.heightCm = normH
        }
      }
      if (patch.rotation !== undefined && Number.isFinite(patch.rotation)) {
        nextPlacement.rotation = normalizeRotationDeg(patch.rotation)
      }

      return {
        surfaces: {
          ...state.surfaces,
          [surface]: nextPlacement,
        },
        hasUnsavedChanges: true,
        localRevision: state.localRevision + 1,
      }
    }),

  commitTransformGesture: () =>
    set((state) => {
      const preGesture = state.pendingGestureSnapshot
      if (!preGesture) {
        return {}
      }
      const currentSnapshot = captureSnapshot(state)
      if (snapshotsEqual(preGesture, currentSnapshot)) {
        return { pendingGestureSnapshot: null }
      }
      return {
        past: [...state.past, preGesture].slice(-MAX_HISTORY_ENTRIES),
        future: [],
        pendingGestureSnapshot: null,
        hasUnsavedChanges: true,
        localRevision: state.localRevision + 1,
        saveStatus: state.saveStatus === 'saved' ? 'idle' : state.saveStatus,
      }
    }),

  setSurfaceNumericDimensions: (surface, next) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      const aspect = current.widthCm / Math.max(0.01, current.heightCm)
      let widthCm = current.widthCm
      let heightCm = current.heightCm

      if (next.widthCm !== undefined) {
        const normW = normalizeDimensionCm(next.widthCm)
        if (normW === null) {
          return {}
        }
        widthCm = normW
        if (current.aspectRatioLocked && next.heightCm === undefined) {
          const linkedH = normalizeDimensionCm(widthCm / aspect)
          if (linkedH !== null) {
            heightCm = linkedH
          }
        }
      }
      if (next.heightCm !== undefined) {
        const normH = normalizeDimensionCm(next.heightCm)
        if (normH === null) {
          return {}
        }
        heightCm = normH
        if (current.aspectRatioLocked && next.widthCm === undefined) {
          const linkedW = normalizeDimensionCm(heightCm * aspect)
          if (linkedW !== null) {
            widthCm = linkedW
          }
        }
      }

      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, widthCm, heightCm },
        },
      })
    }),

  setSurfaceNumericTransform: (surface, patch) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      const nextPlacement: SurfacePlacementState = { ...current }
      if (patch.x !== undefined && Number.isFinite(patch.x)) {
        nextPlacement.x = patch.x
      }
      if (patch.y !== undefined && Number.isFinite(patch.y)) {
        nextPlacement.y = patch.y
      }
      if (patch.rotation !== undefined && Number.isFinite(patch.rotation)) {
        nextPlacement.rotation = normalizeRotationDeg(patch.rotation)
      }
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: nextPlacement,
        },
      })
    }),

  centerSurfaceArtwork: (surface) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, x: 0.5, y: 0.5 },
        },
      })
    }),

  fitSurfaceArtwork: (surface) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      const cal = getSurfaceCalibration(state.garment?.surface_config, surface)
      const printableW = cal ? cal.printable_width_cm : surface.includes('sleeve') ? 10 : 30
      const printableH = cal ? cal.printable_height_cm : surface.includes('sleeve') ? 10 : 40
      const safeW = printableW * 0.88
      const safeH = printableH * 0.88
      const aspect =
        current.pixelWidth > 0 && current.pixelHeight > 0
          ? current.pixelWidth / current.pixelHeight
          : current.widthCm / Math.max(0.01, current.heightCm)
      let targetW = safeW
      let targetH = safeW / aspect
      if (targetH > safeH) {
        targetH = safeH
        targetW = safeH * aspect
      }
      const normW = normalizeDimensionCm(targetW)
      const normH = normalizeDimensionCm(targetH)
      if (normW === null || normH === null) {
        return {}
      }
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: {
            ...current,
            x: 0.5,
            y: 0.5,
            widthCm: normW,
            heightCm: normH,
            rotation: 0,
          },
        },
      })
    }),

  resetSurfaceRotation: (surface) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, rotation: 0 },
        },
      })
    }),

  nudgeSurfaceArtwork: (surface, deltaX, deltaY) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current || current.isLocked) {
        return {}
      }
      const nextX = Number((current.x + deltaX).toFixed(4))
      const nextY = Number((current.y + deltaY).toFixed(4))
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, x: nextX, y: nextY },
        },
      })
    }),

  toggleSurfaceLock: (surface) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current) {
        return {}
      }
      return pushHistoryUpdate(state, {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, isLocked: !current.isLocked },
        },
      })
    }),

  toggleAspectRatioLock: (surface) =>
    set((state) => {
      const current = state.surfaces[surface]
      if (!current) {
        return {}
      }
      return {
        surfaces: {
          ...state.surfaces,
          [surface]: { ...current, aspectRatioLocked: !current.aspectRatioLocked },
        },
      }
    }),

  clearSurfaceArtwork: (surface) =>
    set((state) => {
      if (!state.surfaces[surface]) {
        return {}
      }
      const nextSurfaces = {
        ...state.surfaces,
        [surface]: null,
      }
      const historyPatch = pushHistoryUpdate(state, { surfaces: nextSurfaces })
      const aiPatch = pruneStaleAIStateForSurfaces(
        state.aiOperations,
        state.aiPreviews,
        nextSurfaces,
      )
      return { ...historyPatch, ...aiPatch }
    }),

  undo: () =>
    set((state) => {
      if (state.past.length === 0) {
        return {}
      }
      const previous = state.past[state.past.length - 1]
      const currentSnapshot = captureSnapshot(state)
      const restoredSurfaces = cloneSurfaces(previous.surfaces)
      const aiPatch = pruneStaleAIStateForSurfaces(
        state.aiOperations,
        state.aiPreviews,
        restoredSurfaces,
      )
      const restoredGarment =
        (previous.garmentId
          ? state.garments.find((g) => g.id === previous.garmentId)
          : null) ?? state.garment
      return {
        garment: restoredGarment,
        garmentColor: previous.garmentColor,
        surfaces: restoredSurfaces,
        past: state.past.slice(0, -1),
        future: [currentSnapshot, ...state.future].slice(0, MAX_HISTORY_ENTRIES),
        pendingGestureSnapshot: null,
        ...aiPatch,
        hasUnsavedChanges: true,
        localRevision: state.localRevision + 1,
        saveStatus: state.saveStatus === 'saved' ? 'idle' : state.saveStatus,
      }
    }),

  redo: () =>
    set((state) => {
      if (state.future.length === 0) {
        return {}
      }
      const next = state.future[0]
      const currentSnapshot = captureSnapshot(state)
      const restoredSurfaces = cloneSurfaces(next.surfaces)
      const aiPatch = pruneStaleAIStateForSurfaces(
        state.aiOperations,
        state.aiPreviews,
        restoredSurfaces,
      )
      const restoredGarment =
        (next.garmentId ? state.garments.find((g) => g.id === next.garmentId) : null) ??
        state.garment
      return {
        garment: restoredGarment,
        garmentColor: next.garmentColor,
        surfaces: restoredSurfaces,
        past: [...state.past, currentSnapshot].slice(-MAX_HISTORY_ENTRIES),
        future: state.future.slice(1),
        pendingGestureSnapshot: null,
        ...aiPatch,
        hasUnsavedChanges: true,
        localRevision: state.localRevision + 1,
        saveStatus: state.saveStatus === 'saved' ? 'idle' : state.saveStatus,
      }
    }),

  startSurfaceUpload: (context, fileName) =>
    set((state) => ({
      uploads: {
        ...state.uploads,
        [context.surface]: {
          status: 'uploading',
          operationId: context.operationId,
          errorMessage: null,
          lastFileName: fileName,
        },
      },
    })),

  completeSurfaceUpload: (context, artwork) => {
    const state = get()
    const tracked = state.uploads[context.surface]
    // Active-surface independence: verify projectId, non-archived status, and originating
    // surface operationId — switching `activeSurface` alone NEVER invalidates the upload!
    if (
      state.projectStatus === 'archived' ||
      state.projectId !== context.projectId ||
      tracked.operationId !== context.operationId
    ) {
      return false
    }

    const { widthCm, heightCm } = computeInitialPlacementSizeCm(
      artwork.width_px,
      artwork.height_px,
      context.surface,
      state.garment?.surface_config,
    )

    const placement: SurfacePlacementState = {
      activeVariantId: artwork.id,
      originalAssetId: artwork.original_artwork_id,
      activeVariantType: artwork.processing_type,
      fileUrl: artwork.file_url,
      pixelWidth: artwork.width_px,
      pixelHeight: artwork.height_px,
      hasTransparency: artwork.has_transparency,
      x: 0.5,
      y: 0.45,
      widthCm,
      heightCm,
      rotation: 0,
      aspectRatioLocked: true,
      isLocked: false,
    }

    const nextSurfaces = {
      ...state.surfaces,
      [context.surface]: placement,
    }
    const historyPatch = pushHistoryUpdate(state, {
      surfaces: nextSurfaces,
    })
    const aiPatch = pruneStaleAIStateForSurfaces(
      state.aiOperations,
      state.aiPreviews,
      nextSurfaces,
    )

    set({
      ...historyPatch,
      ...aiPatch,
      uploads: {
        ...state.uploads,
        [context.surface]: {
          status: 'idle',
          operationId: null,
          errorMessage: null,
          lastFileName: tracked.lastFileName,
        },
      },
    })
    return true
  },

  failSurfaceUpload: (context, errorMessage) =>
    set((state) => {
      const tracked = state.uploads[context.surface]
      if (tracked.operationId !== context.operationId) {
        return {}
      }
      return {
        uploads: {
          ...state.uploads,
          [context.surface]: {
            status: 'error',
            operationId: null,
            errorMessage,
            lastFileName: tracked.lastFileName,
          },
        },
      }
    }),

  clearSurfaceUploadError: (surface) =>
    set((state) => ({
      uploads: {
        ...state.uploads,
        [surface]: {
          ...state.uploads[surface],
          status: 'idle',
          errorMessage: null,
        },
      },
    })),

  startSurfaceAIOperation: (context, kind, scale = null) =>
    set((state) => ({
      aiOperations: {
        ...state.aiOperations,
        [context.surface]: {
          status: 'processing',
          kind,
          operationId: context.operationId,
          sourceArtworkId: context.sourceArtworkId,
          scale,
          errorMessage: null,
        },
      },
      aiPreviews: {
        ...state.aiPreviews,
        [context.surface]: null,
      },
    })),

  completeSurfaceAIOperation: (context, preview) => {
    const state = get()
    const tracked = state.aiOperations[context.surface]
    const surfacePlacement = state.surfaces[context.surface]

    // Active-surface independence (ARCHITECTURE.md §5.4-5.5):
    // Switching activeSurface alone NEVER invalidates an otherwise valid AI operation.
    if (
      state.projectStatus === 'archived' ||
      state.projectId !== context.projectId ||
      tracked.operationId !== context.operationId ||
      surfacePlacement === null ||
      surfacePlacement.activeVariantId !== context.sourceArtworkId
    ) {
      return false
    }

    set({
      aiOperations: {
        ...state.aiOperations,
        [context.surface]: createIdleAIOperationStatus(),
      },
      aiPreviews: {
        ...state.aiPreviews,
        [context.surface]: {
          ...preview,
          context,
        },
      },
    })
    return true
  },

  failSurfaceAIOperation: (context, errorMessage) =>
    set((state) => {
      const tracked = state.aiOperations[context.surface]
      if (tracked.operationId !== context.operationId) {
        return {}
      }
      return {
        aiOperations: {
          ...state.aiOperations,
          [context.surface]: {
            status: 'error',
            kind: tracked.kind,
            operationId: null,
            sourceArtworkId: tracked.sourceArtworkId,
            scale: tracked.scale,
            errorMessage,
          },
        },
      }
    }),

  clearSurfaceAIError: (surface) =>
    set((state) => ({
      aiOperations: {
        ...state.aiOperations,
        [surface]: createIdleAIOperationStatus(),
      },
    })),

  acceptSurfaceAIPreview: (surface) => {
    const state = get()
    const preview = state.aiPreviews[surface]
    const current = state.surfaces[surface]
    if (
      !preview ||
      !current ||
      state.projectStatus === 'archived' ||
      state.projectId !== preview.context.projectId ||
      current.activeVariantId !== preview.context.sourceArtworkId
    ) {
      if (preview) {
        set({
          aiPreviews: {
            ...state.aiPreviews,
            [surface]: null,
          },
        })
      }
      return false
    }

    // Preserve physical print dimensions (widthCm/heightCm), position, rotation, and lock
    // unchanged while switching activeVariantId and authoritative pixel metadata (FR08/FR09).
    const updatedPlacement: SurfacePlacementState = {
      ...current,
      activeVariantId: preview.resultArtwork.id,
      originalAssetId: preview.resultArtwork.original_artwork_id,
      activeVariantType: preview.resultArtwork.processing_type,
      fileUrl: preview.resultArtwork.file_url,
      pixelWidth: preview.resultArtwork.width_px,
      pixelHeight: preview.resultArtwork.height_px,
      hasTransparency: preview.resultArtwork.has_transparency,
    }

    const historyPatch = pushHistoryUpdate(state, {
      surfaces: {
        ...state.surfaces,
        [surface]: updatedPlacement,
      },
    })

    set({
      ...historyPatch,
      aiOperations: {
        ...state.aiOperations,
        [surface]: createIdleAIOperationStatus(),
      },
      aiPreviews: {
        ...state.aiPreviews,
        [surface]: null,
      },
    })
    return true
  },

  rejectSurfaceAIPreview: (surface) =>
    set((state) => ({
      aiPreviews: {
        ...state.aiPreviews,
        [surface]: null,
      },
    })),

  setLightingMode: (lightingMode) =>
    set((state) => ({
      viewer: { ...state.viewer, lightingMode },
    })),

  setTurntableSpeed: (turntableSpeed) =>
    set((state) => ({
      viewer: { ...state.viewer, turntableSpeed },
    })),

  focusCameraPreset: (cameraPreset) =>
    set((state) => ({
      viewer: {
        ...state.viewer,
        cameraPreset,
        cameraFocusNonce: state.viewer.cameraFocusNonce + 1,
      },
    })),

  setTheme: (theme) => set({ theme }),

  toggleTheme: () =>
    set((state) => ({
      theme: state.theme === 'light' ? 'dark' : 'light',
    })),

  showToast: (message, tone = 'success') =>
    set({
      toast: { id: Date.now() + Math.random(), message, tone },
    }),

  dismissToast: () => set({ toast: null }),
}))
