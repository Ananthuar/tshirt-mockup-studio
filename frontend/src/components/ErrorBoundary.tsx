import { Component } from 'react'
import type { ErrorInfo, ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
  fallbackTitle?: string
  fallbackMessage?: string
}

interface ErrorBoundaryState {
  hasError: boolean
}

export default class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error boundary prevents unhandled rendering/WebGL faults from crashing the studio.
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-testid="error-boundary-fallback"
          className="glass-panel flex h-full min-h-[240px] flex-col items-center justify-center gap-3 border-[var(--danger-border)] p-6 text-center"
        >
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            {this.props.fallbackTitle ?? 'Something went wrong'}
          </h2>
          <p className="max-w-md text-xs text-[var(--text-secondary)]">
            {this.props.fallbackMessage ??
              'An unexpected rendering error occurred. Your design state in the studio was preserved.'}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="glass-btn-primary cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold"
          >
            Retry View
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
