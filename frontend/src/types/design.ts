import type {
  ArtworkMetadataDto,
  DpiComparisonDto,
  GarmentRecord,
  ProcessingType,
  ProjectStatus,
  ProjectSummaryDto,
  SurfaceName,
  UpscaleScale,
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
export type StudioTheme = 'light' | 'dark'

export interface StudioToast {
  id: number
  message: string
  tone: 'success' | 'info' | 'warning'
}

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
  garmentId: string | null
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

export type AIOperationKind = 'remove_background' | 'upscale'

export interface AIOperationContext {
  operationId: string
  projectId: string
  surface: SurfaceName
  sourceArtworkId: string
}

export interface SurfaceAIOperationStatus {
  status: 'idle' | 'processing' | 'error'
  kind: AIOperationKind | null
  operationId: string | null
  sourceArtworkId: string | null
  scale: UpscaleScale | null
  errorMessage: string | null
}

export interface PendingAIPreview {
  kind: AIOperationKind
  context: AIOperationContext
  sourceArtwork: ArtworkMetadataDto
  resultArtwork: ArtworkMetadataDto
  scale: UpscaleScale | null
  dpiComparison: DpiComparisonDto | null
  qualityNotice: string | null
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
