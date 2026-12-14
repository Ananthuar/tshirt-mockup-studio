import type {
  ApiErrorDetail,
  ApiErrorEnvelope,
  ArtworkUploadResponseDto,
  GarmentListResponse,
  GarmentRecord,
  HealthResponse,
  ProjectExportRequestDto,
  ProjectListResponseDto,
  ProjectResponseDto,
  ProjectSaveRequestDto,
  ProjectValidationResponseDto,
  QuoteCreateRequestDto,
  QuoteResponseDto,
  RemoveBackgroundResponseDto,
  SurfaceName,
  SurfacesMapInputDto,
  UpscaleResponseDto,
  UpscaleScale,
} from '../types/api.ts'
import type { SurfacesStateMap } from '../types/design.ts'
import { SURFACE_ORDER } from '../types/design.ts'
import {
  normalizeDimensionCm,
  normalizeRotationDeg,
} from '../utils/printValidation.ts'

const DEFAULT_API_BASE_URL = 'http://127.0.0.1:8000/api/v1'

export class ApiClientError extends Error {
  readonly status: number
  readonly code: string
  readonly details: ApiErrorDetail[]

  constructor(
    message: string,
    status: number,
    code: string,
    details: ApiErrorDetail[] = [],
  ) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
    this.details = details
  }
}

export function getApiBaseUrl(): string {
  const configured =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL
      : undefined
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '')
  }
  return DEFAULT_API_BASE_URL
}

/**
 * Resolve a backend-returned relative asset path (e.g. `/api/v1/artworks/{id}/file`)
 * against the configured backend origin without assuming Vite and FastAPI share an origin.
 * Preserves `http://`, `https://`, `blob:`, and `data:` URLs verbatim.
 */
export function resolveBackendAssetUrl(fileUrl: string): string {
  const trimmed = fileUrl.trim()
  if (!trimmed) {
    return ''
  }
  if (/^(https?:|blob:|data:)/i.test(trimmed)) {
    return trimmed
  }
  const base = getApiBaseUrl()
  const normalizedPath = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  if (base.startsWith('/')) {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}${normalizedPath}`
    }
    return normalizedPath
  }
  const originMatch = /^(https?:\/\/[^/]+)/i.exec(base)
  const origin = originMatch ? originMatch[1] : 'http://127.0.0.1:8000'
  return `${origin}${normalizedPath}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isApiErrorDetail(value: unknown): value is ApiErrorDetail {
  return (
    isRecord(value) &&
    typeof value.field === 'string' &&
    typeof value.message === 'string'
  )
}

function isApiErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (!isRecord(value) || !isRecord(value.error)) {
    return false
  }
  const { code, message, details } = value.error
  if (typeof code !== 'string' || typeof message !== 'string') {
    return false
  }
  if (details !== undefined) {
    if (!Array.isArray(details) || !details.every(isApiErrorDetail)) {
      return false
    }
  }
  return true
}

function isHealthResponse(value: unknown): value is HealthResponse {
  return (
    isRecord(value) &&
    value.status === 'ok' &&
    value.database === 'ok' &&
    value.storage === 'ok' &&
    typeof value.timestamp === 'string'
  )
}

async function parseJsonSafe(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`
  const headers = new Headers(init.headers)
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json')
  }

  const response = await fetch(url, { ...init, headers })
  const parsed = await parseJsonSafe(response)

  if (!response.ok) {
    if (isApiErrorEnvelope(parsed)) {
      throw new ApiClientError(
        parsed.error.message,
        response.status,
        parsed.error.code,
        parsed.error.details ?? [],
      )
    }
    throw new ApiClientError(
      `API request failed with HTTP ${response.status}.`,
      response.status,
      'HTTP_ERROR',
    )
  }

  return parsed as T
}

export async function fetchBackendHealth(
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const parsed = await requestJson<unknown>('/health', {
    method: 'GET',
    signal,
  })
  if (!isHealthResponse(parsed)) {
    throw new ApiClientError(
      'Backend returned an unexpected health response shape.',
      500,
      'INVALID_RESPONSE',
    )
  }
  return parsed
}

export async function fetchGarments(
  signal?: AbortSignal,
): Promise<GarmentRecord[]> {
  const data = await requestJson<GarmentListResponse>(
    '/garments?latest_only=true',
    { method: 'GET', signal },
  )
  return data.items
}

export async function fetchGarment(
  garmentId: string,
  signal?: AbortSignal,
): Promise<GarmentRecord> {
  return requestJson<GarmentRecord>(`/garments/${garmentId}`, {
    method: 'GET',
    signal,
  })
}

export async function createDraftProject(params: {
  garmentId?: string
  name?: string
  garmentColor?: string
  idempotencyKey?: string
}): Promise<ProjectResponseDto> {
  const body: Record<string, string> = {}
  if (params.garmentId) {
    body.garment_id = params.garmentId
  }
  if (params.name) {
    body.name = params.name
  }
  if (params.garmentColor) {
    body.garment_color = params.garmentColor
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey
  }
  return requestJson<ProjectResponseDto>('/projects', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

export async function fetchSavedProjects(
  limit = 50,
  offset = 0,
): Promise<ProjectListResponseDto> {
  return requestJson<ProjectListResponseDto>(
    `/projects?status=saved&limit=${limit}&offset=${offset}`,
    { method: 'GET' },
  )
}

export async function fetchProject(
  projectId: string,
): Promise<ProjectResponseDto> {
  return requestJson<ProjectResponseDto>(`/projects/${projectId}`, {
    method: 'GET',
  })
}

export function serializeSurfacesToApi(
  surfaces: SurfacesStateMap,
): SurfacesMapInputDto {
  const result = {} as SurfacesMapInputDto
  for (const surface of SURFACE_ORDER) {
    const placement = surfaces[surface]
    if (!placement) {
      result[surface] = null
    } else {
      result[surface] = {
        artwork_id: placement.activeVariantId,
        position_x: placement.x,
        position_y: placement.y,
        width_cm: normalizeDimensionCm(placement.widthCm) ?? 0.01,
        height_cm: normalizeDimensionCm(placement.heightCm) ?? 0.01,
        rotation: normalizeRotationDeg(placement.rotation),
        locked: placement.isLocked,
      }
    }
  }
  return result
}

export async function saveProject(
  projectId: string,
  payload: ProjectSaveRequestDto,
): Promise<ProjectResponseDto> {
  return requestJson<ProjectResponseDto>(`/projects/${projectId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function archiveProject(projectId: string): Promise<void> {
  const url = `${getApiBaseUrl()}/projects/${projectId}`
  const response = await fetch(url, {
    method: 'DELETE',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) {
    const parsed = await parseJsonSafe(response)
    if (isApiErrorEnvelope(parsed)) {
      throw new ApiClientError(
        parsed.error.message,
        response.status,
        parsed.error.code,
        parsed.error.details ?? [],
      )
    }
    throw new ApiClientError(
      `Archive project request failed with HTTP ${response.status}.`,
      response.status,
      'HTTP_ERROR',
    )
  }
}

export async function uploadProjectArtwork(params: {
  projectId: string
  file: File
  surface: SurfaceName
  operationId: string
}): Promise<ArtworkUploadResponseDto> {
  const formData = new FormData()
  formData.append('file', params.file)
  formData.append('surface', params.surface)
  formData.append('operation_id', params.operationId)

  return requestJson<ArtworkUploadResponseDto>(
    `/projects/${params.projectId}/artworks`,
    {
      method: 'POST',
      body: formData,
    },
  )
}

export async function validateProjectOnServer(
  projectId: string,
  surfaces: SurfacesStateMap,
  garmentId?: string,
): Promise<ProjectValidationResponseDto> {
  const body: Record<string, unknown> = {
    surfaces: serializeSurfacesToApi(surfaces),
  }
  if (garmentId) {
    body.garment_id = garmentId
  }
  return requestJson<ProjectValidationResponseDto>(
    `/projects/${projectId}/validate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
}

export async function removeArtworkBackground(params: {
  artworkId: string
  projectId: string
  surface: SurfaceName
  operationId: string
}): Promise<RemoveBackgroundResponseDto> {
  return requestJson<RemoveBackgroundResponseDto>(
    `/artworks/${params.artworkId}/remove-background`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: params.projectId,
        surface: params.surface,
        operation_id: params.operationId,
      }),
    },
  )
}

export async function upscaleArtwork(params: {
  artworkId: string
  projectId: string
  surface: SurfaceName
  operationId: string
  scale: UpscaleScale
  physicalWidthCm?: number
  physicalHeightCm?: number
}): Promise<UpscaleResponseDto> {
  const payload: Record<string, unknown> = {
    project_id: params.projectId,
    surface: params.surface,
    operation_id: params.operationId,
    scale: params.scale,
  }
  if (
    params.physicalWidthCm !== undefined &&
    params.physicalHeightCm !== undefined
  ) {
    payload.physical_width_cm = normalizeDimensionCm(params.physicalWidthCm) ?? 0.01
    payload.physical_height_cm = normalizeDimensionCm(params.physicalHeightCm) ?? 0.01
  }
  return requestJson<UpscaleResponseDto>(`/artworks/${params.artworkId}/upscale`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function submitProjectQuote(
  projectId: string,
  payload: QuoteCreateRequestDto,
  idempotencyKey?: string,
): Promise<QuoteResponseDto> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey
  }
  return requestJson<QuoteResponseDto>(`/projects/${projectId}/quotes`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function fetchQuote(quoteId: string): Promise<QuoteResponseDto> {
  return requestJson<QuoteResponseDto>(`/quotes/${quoteId}`, { method: 'GET' })
}

function extractFilenameFromDisposition(
  headerValue: string | null,
  fallback: string,
): string {
  if (!headerValue) {
    return fallback
  }
  const utf8Match = /filename\*=UTF-8''([^;\s]+)/i.exec(headerValue)
  if (utf8Match && utf8Match[1]) {
    try {
      return decodeURIComponent(utf8Match[1])
    } catch {
      return fallback
    }
  }
  const quotedMatch = /filename="([^"]+)"/i.exec(headerValue)
  if (quotedMatch && quotedMatch[1]) {
    return quotedMatch[1]
  }
  const bareMatch = /filename=([^;\s]+)/i.exec(headerValue)
  if (bareMatch && bareMatch[1]) {
    return bareMatch[1]
  }
  return fallback
}

export async function exportProjectDesign(
  projectId: string,
  payload: ProjectExportRequestDto,
): Promise<{ blob: Blob; filename: string; mediaType: string }> {
  const url = `${getApiBaseUrl()}/projects/${projectId}/export`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: '*/*',
    },
    body: JSON.stringify(payload),
  })

  if (!response.ok) {
    const parsed = await parseJsonSafe(response)
    if (isApiErrorEnvelope(parsed)) {
      throw new ApiClientError(
        parsed.error.message,
        response.status,
        parsed.error.code,
        parsed.error.details ?? [],
      )
    }
    throw new ApiClientError(
      `Export request failed with HTTP ${response.status}.`,
      response.status,
      'HTTP_ERROR',
    )
  }

  const fallbackName =
    payload.export_options.format === 'mockup_sheet_png'
      ? `tshirt-design-${projectId.slice(0, 8)}-visual-mockup.png`
      : `tshirt-design-${projectId.slice(0, 8)}-print-pack-${payload.export_options.dpi}dpi.zip`
  const filename = extractFilenameFromDisposition(
    response.headers.get('Content-Disposition'),
    fallbackName,
  )
  const mediaType =
    response.headers.get('Content-Type') ??
    (payload.export_options.format === 'mockup_sheet_png'
      ? 'image/png'
      : 'application/zip')
  const blob = await response.blob()
  return { blob, filename, mediaType }
}
