import type {
  ApiErrorDetail,
  ApiErrorEnvelope,
  HealthResponse,
} from '../types/api'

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
  const configured = import.meta.env.VITE_API_BASE_URL
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '')
  }
  return DEFAULT_API_BASE_URL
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

export async function fetchBackendHealth(
  signal?: AbortSignal,
): Promise<HealthResponse> {
  const url = `${getApiBaseUrl()}/health`
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal,
  })

  let parsed: unknown = null
  try {
    parsed = await response.json()
  } catch {
    parsed = null
  }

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
      `Backend health request failed with HTTP ${response.status}.`,
      response.status,
      'HTTP_ERROR',
    )
  }

  if (!isHealthResponse(parsed)) {
    throw new ApiClientError(
      'Backend returned an unexpected health response shape.',
      response.status,
      'INVALID_RESPONSE',
    )
  }

  return parsed
}
