/**
 * Saved Projects modal in Apple Liquid Glass styling (FR10).
 * Supports Load Project, non-destructive Soft Archival, and lightweight skeleton loaders.
 */

import { useEffect, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import {
  archiveSavedProject,
  loadSavedProject,
  refreshSavedProjects,
} from '../services/projectWorkflow.ts'
import { ApiClientError } from '../services/apiClient.ts'
import { CloseIcon } from './Icons.tsx'

interface ProjectsModalProps {
  onClose: () => void
}

export default function ProjectsModal({ onClose }: ProjectsModalProps) {
  const savedProjects = useDesignStore((s) => s.savedProjects)
  const garments = useDesignStore((s) => s.garments)
  const activeProjectId = useDesignStore((s) => s.projectId)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const showToast = useDesignStore((s) => s.showToast)

  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [pendingLoadId, setPendingLoadId] = useState<string | null>(null)
  const [archiveNotice, setArchiveNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && busyId === null) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, busyId])

  useEffect(() => {
    let active = true
    refreshSavedProjects()
      .catch((err: unknown) => {
        if (!active) {
          return
        }
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to load saved projects from backend.',
        )
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [])

  const executeLoad = async (projectId: string) => {
    setBusyId(projectId)
    setPendingLoadId(null)
    setError(null)
    try {
      const loaded = await loadSavedProject(projectId)
      showToast(`Loaded "${loaded.name}"`, 'success')
      onClose()
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to load selected project.',
      )
    } finally {
      setBusyId(null)
    }
  }

  const handleLoad = (projectId: string) => {
    if (hasUnsavedChanges) {
      setPendingLoadId(projectId)
      return
    }
    void executeLoad(projectId)
  }

  const handleArchive = async (projectId: string, projectName: string) => {
    setBusyId(projectId)
    setError(null)
    setArchiveNotice(null)
    try {
      await archiveSavedProject(projectId)
      setArchiveNotice(
        `"${projectName}" was soft-archived and removed from active listings. Original uploads, AI variants, and submitted quotation snapshots remain preserved.`,
      )
    } catch (err: unknown) {
      setError(
        err instanceof ApiClientError ? err.message : 'Unable to archive project.',
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div
      data-testid="projects-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="projects-modal-title"
      style={{ background: 'var(--glass-modal-scrim)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md"
    >
      <div className="glass-modal flex max-h-[82vh] w-full max-w-lg flex-col text-[var(--text-primary)]">
        <div className="flex items-start justify-between gap-4 border-b border-[var(--glass-border)] px-5 py-4">
          <div>
            <h2 id="projects-modal-title" className="text-sm font-semibold tracking-tight">
              Saved Projects
            </h2>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              Load a saved design or soft-archive it (originals and artwork files stay preserved).
            </p>
          </div>
          <button
            type="button"
            data-testid="close-projects-modal"
            onClick={onClose}
            aria-label="Close saved projects dialog"
            className="glass-btn flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="studio-scroll flex-1 overflow-y-auto p-4">
          {error && (
            <p className="mb-3 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-2.5 text-xs text-[var(--danger-text)]">
              {error}
            </p>
          )}

          {archiveNotice && (
            <p
              data-testid="projects-archive-notice"
              className="mb-3 rounded-xl border border-[var(--ok-border)] bg-[var(--ok-bg)] p-2.5 text-xs text-[var(--ok-text)]"
            >
              {archiveNotice}
            </p>
          )}

          {pendingLoadId && (
            <div
              data-testid="confirm-load-unsaved-banner"
              role="alert"
              className="mb-3 flex flex-col gap-2 rounded-xl border border-[var(--warn-border)] bg-[var(--warn-bg)] p-3 text-xs text-[var(--warn-text)]"
            >
              <p>
                You have unsaved edits in your active studio. Loading this project will discard
                unsaved changes and reset undo history.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingLoadId(null)}
                  className="glass-btn cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-load-unsaved"
                  onClick={() => void executeLoad(pendingLoadId)}
                  className="cursor-pointer rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
                >
                  Discard &amp; Load Project
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="flex flex-col gap-2 py-2" aria-label="Loading saved projects">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="glass-inset h-14 animate-pulse rounded-2xl"
                />
              ))}
            </div>
          ) : savedProjects.length === 0 ? (
            <p className="py-10 text-center text-xs text-[var(--text-muted)]">
              No saved projects yet. Customize your T-shirt and click Save.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {savedProjects.map((proj) => {
                const isCurrent = proj.id === activeProjectId
                const isBusy = busyId === proj.id
                const projGarment = garments.find((g) => g.id === proj.garment_id)
                return (
                  <li
                    key={proj.id}
                    data-testid={`saved-project-row-${proj.id}`}
                    className="glass-inset flex items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full border border-slate-400/40"
                          style={{ backgroundColor: proj.garment_color }}
                        />
                        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {proj.name}
                        </p>
                        {projGarment && (
                          <span className="shrink-0 rounded-full border border-[var(--glass-border-strong)] bg-[var(--glass-control-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                            Size {projGarment.size}
                          </span>
                        )}
                        {isCurrent && (
                          <span className="rounded-full border border-[var(--ok-border)] bg-[var(--ok-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ok-text)]">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                        Surfaces:{' '}
                        {proj.configured_surfaces.length > 0
                          ? proj.configured_surfaces.map((s) => s.replace('_', ' ')).join(', ')
                          : 'Blank garment'}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        data-testid={`load-project-${proj.id}`}
                        disabled={isBusy}
                        onClick={() => handleLoad(proj.id)}
                        className="glass-btn-primary cursor-pointer rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-50"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        data-testid={`archive-project-${proj.id}`}
                        disabled={isBusy}
                        onClick={() => void handleArchive(proj.id, proj.name)}
                        className="glass-btn cursor-pointer rounded-full px-3 py-1 text-xs font-medium text-[var(--danger-text)] disabled:opacity-50"
                      >
                        Archive
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
