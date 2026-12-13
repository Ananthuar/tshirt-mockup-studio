import type {
  GarmentRecord,
  ProcessingType,
  ProjectStatus,
  ProjectSummaryDto,
  SurfaceName,
} from './api.ts'

export const SURFACE_ORDER: readonly SurfaceName[] = [
  'front',
  'back',
  'left_sleeve',
  'right_sleeve',
]

export const SURFACE_LABELS: Record<SurfaceName, string> = {
  front: 'Front',
  back: 'Back',
  left_sleeve: 'Left Sleeve',
  right_sleeve: 'Right Sleeve',
}

export type LightingMode = 'studio' | 'cinematic'
export type TurntableSpeed = 'off' | 'slow' | 'normal' | 'fast'
export type CameraPreset = SurfaceName | 'overview'

export interface SurfacePlacementState {
  activeVariantId: string
  originalAssetId: string
  activeVariantType: ProcessingType
  fileUrl: string
  pixelWidth: number
  pixelHeight: number
  hasTransparency: boolean
  x: number
  y: number
  widthCm: number
  heightCm: number
  rotation: number
  aspectRatioLocked: boolean
  isLocked: boolean
}

export type SurfacesStateMap = Record<SurfaceName, SurfacePlacementState | null>

export interface DesignSnapshot {
  garmentColor: string
  surfaces: SurfacesStateMap
}

export interface UploadContext {
  operationId: string
  projectId: string
  surface: SurfaceName
}

export interface SurfaceUploadStatus {
  status: 'idle' | 'uploading' | 'error'
  operationId: string | null
  errorMessage: string | null
  lastFileName: string | null
}

export interface ReferenceOffsetsCm {
  referenceName: string
  referenceLabel: string
  topFromReferenceCm: number
  centerFromReferenceCm: number
  horizontalFromCenterCm: number
}

export interface DerivedSurfaceValidation {
  horizontalDpi: number
  verticalDpi: number
  effectiveDpi: number
  lowResolutionWarning: boolean | null
  outOfBoundsPercentage: number | null
  referenceOffsetsCm: ReferenceOffsetsCm | null
  warnings: string[]
  calibrationAvailable: boolean
  calibrationStatus: 'uncalibrated' | 'provisional' | 'calibrated'
}

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error' | 'uncertain'

export interface ViewerPreferences {
  lightingMode: LightingMode
  turntableSpeed: TurntableSpeed
  cameraPreset: CameraPreset
  cameraFocusNonce: number
}

export interface StudioProjectMeta {
  projectId: string | null
  projectName: string
  projectStatus: ProjectStatus
  garment: GarmentRecord | null
  garments: GarmentRecord[]
  savedProjects: ProjectSummaryDto[]
  hasUnsavedChanges: boolean
  localRevision: number
  saveStatus: SaveStatus
  saveError: string | null
}
