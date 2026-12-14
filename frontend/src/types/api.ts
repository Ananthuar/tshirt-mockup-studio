export type SurfaceName = 'front' | 'back' | 'left_sleeve' | 'right_sleeve'
export type ProcessingType = 'original' | 'background_removed' | 'enhanced'
export type ProjectStatus = 'draft' | 'saved' | 'archived'
export type UpscaleScale = 2 | 4

export interface HealthResponse {
  status: 'ok'
  database: 'ok'
  storage: 'ok'
  timestamp: string
}

export interface ApiErrorDetail {
  field: string
  message: string
}

export interface ApiErrorBody {
  code: string
  message: string
  details?: ApiErrorDetail[]
}

export interface ApiErrorEnvelope {
  error: ApiErrorBody
}

export interface SurfaceReferencePoint {
  name: string
  label: string
  origin_offset_y_cm: number
  center_x_cm: number
}

export interface SurfaceCalibration {
  label: string
  printable_width_cm: number
  printable_height_cm: number
  reference_point?: SurfaceReferencePoint
}

export interface GarmentSurfaceConfig {
  calibration_status?: 'uncalibrated' | 'provisional' | 'calibrated'
  provisional_notice?: string
  garment_reference?: {
    size: string
    measurement_basis?: string
    chest_width_cm: number
    body_length_cm: number
    shoulder_width_cm?: number
    sleeve_length_cm: number
    sleeve_opening_width_cm?: number
    collar_width_cm?: number
    front_collar_dip_cm?: number
    back_collar_dip_cm?: number
    armhole_drop_cm?: number
  }
  print_validation?: {
    low_resolution_dpi_threshold?: number | null
    recommended_dpi_threshold?: number | null
    threshold_status?: string
  }
  surfaces?: Record<SurfaceName, SurfaceCalibration | null>
}

export interface GarmentRecord {
  id: string
  name: string
  size: string
  calibration_version: number
  model_url: string
  surface_config: GarmentSurfaceConfig
}

export interface GarmentListResponse {
  items: GarmentRecord[]
}

export interface ArtworkMetadataDto {
  id: string
  project_id: string
  parent_artwork_id: string | null
  original_artwork_id: string
  processing_type: ProcessingType
  width_px: number
  height_px: number
  has_transparency: boolean
  file_url: string
  created_at: string
}

export interface UploadContextDto {
  project_id: string
  surface: SurfaceName | null
  operation_id: string | null
}

export interface ArtworkUploadResponseDto extends ArtworkMetadataDto {
  context: UploadContextDto
}

export interface SurfacePlacementInputDto {
  artwork_id: string
  position_x: number
  position_y: number
  width_cm: number
  height_cm: number
  rotation: number
  locked: boolean
}

export type SurfacesMapInputDto = Record<
  SurfaceName,
  SurfacePlacementInputDto | null
>

export interface SurfacePlacementResponseDto {
  id: string
  artwork_id: string
  original_artwork_id: string
  position_x: number
  position_y: number
  width_cm: number | string
  height_cm: number | string
  rotation: number
  locked: boolean
}

export type SurfacesMapResponseDto = Record<
  SurfaceName,
  SurfacePlacementResponseDto | null
>

export interface ProjectResponseDto {
  id: string
  garment_id: string
  calibration_version: number
  name: string
  garment_color: string
  status: ProjectStatus
  surfaces: SurfacesMapResponseDto
  artworks: ArtworkMetadataDto[]
  created_at: string
  updated_at: string
}

export interface ProjectSummaryDto {
  id: string
  garment_id: string
  name: string
  garment_color: string
  status: ProjectStatus
  configured_surfaces: SurfaceName[]
  created_at: string
  updated_at: string
}

export interface ProjectListResponseDto {
  items: ProjectSummaryDto[]
  total: number
  limit: number
  offset: number
}

export interface ProjectSaveRequestDto {
  garment_id?: string
  name: string
  garment_color: string
  surfaces: SurfacesMapInputDto
}

export interface ReferenceOffsetsCmDto {
  reference_name: string
  reference_label: string
  top_from_reference_cm: number
  center_from_reference_cm: number
  horizontal_from_center_cm: number
}

export interface SurfaceValidationResultDto {
  artwork_id: string
  width_px: number
  height_px: number
  width_cm: number
  height_cm: number
  rotation: number
  horizontal_dpi: number
  vertical_dpi: number
  effective_dpi: number
  low_resolution_warning: boolean | null
  out_of_bounds_percentage: number | null
  reference_offsets_cm: ReferenceOffsetsCmDto | null
  warnings: string[]
}

export interface ProjectValidationResponseDto {
  project_id: string
  garment_id: string
  calibration_version: number
  calibration_available: boolean
  surfaces: Record<SurfaceName, SurfaceValidationResultDto | null>
}

export interface AIOperationContextDto {
  project_id: string
  surface: SurfaceName | null
  source_artwork_id: string
  operation_id: string | null
}

export interface RemoveBackgroundResponseDto {
  source_artwork: ArtworkMetadataDto
  result_artwork: ArtworkMetadataDto
  context: AIOperationContextDto
}

export interface DpiComparisonDto {
  before_horizontal_dpi: number
  before_vertical_dpi: number
  before_effective_dpi: number
  after_horizontal_dpi: number
  after_vertical_dpi: number
  after_effective_dpi: number
}

export interface UpscaleResponseDto {
  source_artwork: ArtworkMetadataDto
  result_artwork: ArtworkMetadataDto
  scale: UpscaleScale
  dpi_comparison: DpiComparisonDto | null
  quality_notice: string
  context: AIOperationContextDto
}

export type QuoteStatus = 'submitted' | 'reviewed' | 'quoted' | 'closed'

export interface QuoteDesignInputDto {
  garment_id?: string
  garment_color: string
  surfaces: SurfacesMapInputDto
}

export interface QuoteCreateRequestDto {
  customer_name: string
  email: string
  quantity: number
  notes: string | null
  design: QuoteDesignInputDto
}

export interface QuoteResponseDto {
  id: string
  project_id: string | null
  customer_name: string
  email: string
  quantity: number
  notes: string | null
  status: QuoteStatus
  design_snapshot: Record<string, unknown>
  created_at: string
}

export type ExportFormat = 'print_bundle_zip' | 'mockup_sheet_png'
export type ExportDpi = 150 | 300

export interface ExportOptionsInputDto {
  format: ExportFormat
  dpi: ExportDpi
}

export interface ProjectExportRequestDto {
  design?: QuoteDesignInputDto
  export_options: ExportOptionsInputDto
}
