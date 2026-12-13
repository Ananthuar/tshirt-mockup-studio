/**
 * Saved Projects modal supporting Load Project and non-destructive Soft Archival (FR10).
 */

import { useEffect, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import {
  archiveSavedProject,
  loadSavedProject,
  refreshSavedProjects,
} from '../services/projectWorkflow.ts'
import { ApiClientError } from '../services/apiClient.ts'

interface ProjectsModalProps {
  onClose: () => void
}

export default function ProjectsModal({ onClose }: ProjectsModalProps) {
  const savedProjects = useDesignStore((s) => s.savedProjects)
  const activeProjectId = useDesignStore((s) => s.projectId)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)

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
      await loadSavedProject(projectId)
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-slate-700 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div>
            <h2 id="projects-modal-title" className="text-sm font-semibold text-white">
              Saved Projects
            </h2>
            <p className="text-xs text-slate-400">
              Load a saved design or archive it (originals and artwork files stay preserved).
            </p>
          </div>
          <button
            type="button"
            data-testid="close-projects-modal"
            onClick={onClose}
            className="cursor-pointer rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
          >
            Close
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {error && (
            <p className="mb-3 rounded-lg border border-rose-500/40 bg-rose-950/50 p-2.5 text-xs text-rose-200">
              {error}
            </p>
          )}

          {archiveNotice && (
            <p
              data-testid="projects-archive-notice"
              className="mb-3 rounded-lg border border-emerald-500/40 bg-emerald-950/35 p-2.5 text-xs text-emerald-200"
            >
              {archiveNotice}
            </p>
          )}

          {pendingLoadId && (
            <div
              data-testid="confirm-load-unsaved-banner"
              role="alert"
              className="mb-3 flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-950/50 p-3 text-xs text-amber-200"
            >
              <p>
                You have unsaved edits in your active studio. Loading this project will discard
                unsaved changes and reset undo history.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingLoadId(null)}
                  className="cursor-pointer rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-load-unsaved"
                  onClick={() => void executeLoad(pendingLoadId)}
                  className="cursor-pointer rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
                >
                  Discard &amp; Load Project
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <p className="py-8 text-center text-xs text-slate-400">Loading saved projects…</p>
          ) : savedProjects.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-400">
              No saved projects yet. Customize your T-shirt and click Save Project.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {savedProjects.map((proj) => {
                const isCurrent = proj.id === activeProjectId
                const isBusy = busyId === proj.id
                return (
                  <li
                    key={proj.id}
                    data-testid={`saved-project-row-${proj.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/75 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/30"
                          style={{ backgroundColor: proj.garment_color }}
                        />
                        <p className="truncate text-sm font-medium text-white">{proj.name}</p>
                        {isCurrent && (
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-400">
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
                        className="cursor-pointer rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        Load
                      </button>
                      <button
                        type="button"
                        data-testid={`archive-project-${proj.id}`}
                        disabled={isBusy}
                        onClick={() => void handleArchive(proj.id, proj.name)}
                        className="cursor-pointer rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-rose-300 hover:border-rose-400/50 hover:bg-rose-950/40 disabled:opacity-50"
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
