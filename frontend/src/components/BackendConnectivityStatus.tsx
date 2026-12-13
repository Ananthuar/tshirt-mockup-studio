import { useEffect, useState } from 'react'
import {
  ApiClientError,
  fetchBackendHealth,
  getApiBaseUrl,
} from '../services/apiClient'
import type { ApiErrorDetail, HealthResponse } from '../types/api'

type ConnectivityState =
  | { kind: 'loading' }
  | { kind: 'ready'; health: HealthResponse }
  | { kind: 'error'; code: string; message: string; details: ApiErrorDetail[] }

export default function BackendConnectivityStatus() {
  const [state, setState] = useState<ConnectivityState>({ kind: 'loading' })
  const [checkCounter, setCheckCounter] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    fetchBackendHealth(controller.signal)
      .then((health) => {
        if (active) {
          setState({ kind: 'ready', health })
        }
      })
      .catch((err: unknown) => {
        if (!active || (err instanceof DOMException && err.name === 'AbortError')) {
          return
        }
        if (err instanceof ApiClientError) {
          setState({
            kind: 'error',
            code: err.code,
            message: err.message,
            details: err.details,
          })
          return
        }
        setState({
          kind: 'error',
          code: 'NETWORK_ERROR',
          message: 'Unable to reach backend API.',
          details: [],
        })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [checkCounter])

  const handleRecheck = () => {
    setState({ kind: 'loading' })
    setCheckCounter((count) => count + 1)
  }

  return (
    <section
      data-testid="backend-connectivity"
      aria-labelledby="backend-connectivity-heading"
      className="w-full px-6 py-6"
    >
      <h2 id="backend-connectivity-heading">Backend API Connectivity Verification</h2>

      <div className="mt-3 flex w-full flex-col gap-3 rounded-lg border border-gray-700 bg-gray-900 p-4 text-left text-gray-100">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-gray-300">
            <span className="text-gray-400">API Base URL: </span>
            <code
              data-testid="backend-api-base-url"
              className="font-mono text-gray-100"
            >
              {getApiBaseUrl()}
            </code>
          </div>

          <button
            type="button"
            data-testid="recheck-backend-health"
            onClick={handleRecheck}
            className="cursor-pointer rounded-md border border-gray-500 bg-gray-800 px-3 py-1.5 text-sm font-medium text-gray-100 transition-colors hover:border-gray-300 hover:bg-gray-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            Re-check Health
          </button>
        </div>

        {state.kind === 'loading' && (
          <p
            data-testid="backend-health-status"
            className="text-sm text-amber-300"
          >
            Checking backend readiness...
          </p>
        )}

        {state.kind === 'ready' && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            <span
              data-testid="backend-health-status"
              className="rounded-md bg-emerald-700 px-2.5 py-0.5 font-semibold text-white"
            >
              Backend Ready ({state.health.status})
            </span>
            <span data-testid="backend-health-database">
              Database: <strong className="font-mono">{state.health.database}</strong>
            </span>
            <span data-testid="backend-health-storage">
              Storage: <strong className="font-mono">{state.health.storage}</strong>
            </span>
            <span
              data-testid="backend-health-timestamp"
              className="font-mono text-xs text-gray-400"
            >
              {state.health.timestamp}
            </span>
          </div>
        )}

        {state.kind === 'error' && (
          <div className="flex flex-col gap-1 text-sm text-rose-300">
            <p data-testid="backend-health-status" className="font-semibold">
              Backend Unavailable ({state.code}): {state.message}
            </p>
            {state.details.length > 0 && (
              <ul className="list-disc pl-5 font-mono text-xs text-rose-200">
                {state.details.map((item) => (
                  <li key={`${item.field}-${item.message}`}>
                    {item.field}: {item.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
