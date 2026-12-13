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
