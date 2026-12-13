/**
 * Studio application header with project naming, undo/redo, save/load, and backend health badge.
 */

import { useEffect, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { loadSavedProject, saveActiveProject } from '../services/projectWorkflow.ts'

interface HeaderProps {
  backendReady: boolean | null
  onOpenProjectsModal: () => void
  onOpenExportModal: () => void
  onOpenQuoteModal: () => void
}

export default function Header({
  backendReady,
  onOpenProjectsModal,
  onOpenExportModal,
  onOpenQuoteModal,
}: HeaderProps) {
  const projectId = useDesignStore((s) => s.projectId)
  const projectName = useDesignStore((s) => s.projectName)
  const projectStatus = useDesignStore((s) => s.projectStatus)
  const hasUnsavedChanges = useDesignStore((s) => s.hasUnsavedChanges)
  const saveStatus = useDesignStore((s) => s.saveStatus)
  const saveError = useDesignStore((s) => s.saveError)
  const canUndo = useDesignStore((s) => s.past.length > 0)
  const canRedo = useDesignStore((s) => s.future.length > 0)
  const setProjectName = useDesignStore((s) => s.setProjectName)
  const resetToNewProject = useDesignStore((s) => s.resetToNewProject)
  const undo = useDesignStore((s) => s.undo)
  const redo = useDesignStore((s) => s.redo)

  const [confirmingNew, setConfirmingNew] = useState(false)
  const [reconciling, setReconciling] = useState(false)

  const handleReconcileProject = async () => {
    if (!projectId || reconciling) {
      return
    }
    setReconciling(true)
    try {
      await loadSavedProject(projectId)
    } catch {
      // Keep current uncertain banner visible if backend is still unreachable.
    } finally {
      setReconciling(false)
    }
  }

  const handleNewProjectClick = () => {
    if (hasUnsavedChanges) {
      setConfirmingNew(true)
      return
    }
    resetToNewProject()
  }

  // Standard keyboard shortcuts: Ctrl/Cmd+Z for undo, Ctrl/Cmd+Shift+Z or Ctrl+Y for redo.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) {
          useDesignStore.getState().redo()
        } else {
          useDesignStore.getState().undo()
        }
      } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        useDesignStore.getState().redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const saveBadge =
    saveStatus === 'saving'
      ? { text: 'Saving…', cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40' }
      : saveStatus === 'error' || saveStatus === 'uncertain'
        ? { text: 'Save Error', cls: 'bg-rose-500/20 text-rose-200 border-rose-400/40' }
        : hasUnsavedChanges
          ? { text: 'Unsaved Changes', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' }
          : projectStatus === 'saved'
            ? { text: 'Saved', cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40' }
            : { text: 'Draft', cls: 'bg-slate-700/70 text-slate-300 border-slate-600' }

  return (
    <header
      data-testid="studio-header"
      className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/95 px-5 py-3 text-slate-100"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white shadow">
            TS
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold tracking-tight text-white">
              T-Shirt Mockup Studio
            </h1>
            <p className="text-[11px] text-slate-400">2D / 3D Print Customizer</p>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-800" />

        <label className="sr-only" htmlFor="project-name-input">
          Project Name
        </label>
        <input
          id="project-name-input"
          data-testid="project-name-input"
          type="text"
          maxLength={160}
          value={projectName}
          onChange={(e) => setProjectName(e.target.value)}
          placeholder="Untitled Project"
          className="w-52 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-sm font-medium text-white placeholder-slate-500 focus:border-emerald-400 focus:outline-none"
        />

        <span
          data-testid="project-save-status"
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${saveBadge.cls}`}
        >
          {saveBadge.text}
        </span>

        {saveError && (
          <span
            data-testid="project-save-error"
            className="max-w-xs truncate text-xs text-rose-300"
            title={saveError}
          >
            {saveError}
          </span>
        )}

        {saveStatus === 'uncertain' && projectId && (
          <button
            type="button"
            data-testid="reconcile-project-button"
            disabled={reconciling}
            onClick={() => void handleReconcileProject()}
            className="cursor-pointer rounded border border-amber-400/60 bg-amber-950/60 px-2 py-0.5 text-[11px] font-medium text-amber-200 hover:bg-amber-900/70 disabled:opacity-50"
          >
            {reconciling ? 'Reloading…' : 'Reload State'}
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div
          data-testid="header-backend-status"
          className="mr-1 flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300"
          title="Backend API and PostgreSQL readiness"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              backendReady === true
                ? 'bg-emerald-400'
                : backendReady === false
                  ? 'bg-rose-400'
                  : 'bg-amber-400'
            }`}
          />
          <span>
            {backendReady === true
              ? 'API Ready'
              : backendReady === false
                ? 'API Offline'
                : 'Checking API'}
          </span>
        </div>

        <button
          type="button"
          data-testid="undo-button"
          disabled={!canUndo}
          onClick={undo}
          className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Undo
        </button>

        <button
          type="button"
          data-testid="redo-button"
          disabled={!canRedo}
          onClick={redo}
          className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Redo
        </button>

        <div className="h-5 w-px bg-slate-800" />

        <button
          type="button"
          data-testid="new-project-button"
          onClick={handleNewProjectClick}
          className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
        >
          New
        </button>

        <button
          type="button"
          data-testid="load-projects-button"
          onClick={onOpenProjectsModal}
          className="cursor-pointer rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
        >
          Projects
        </button>

        <button
          type="button"
          data-testid="save-project-button"
          disabled={saveStatus === 'saving'}
          onClick={() => void saveActiveProject()}
          className="cursor-pointer rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saveStatus === 'saving' ? 'Saving…' : 'Save Project'}
        </button>

        <div className="h-5 w-px bg-slate-800" />

        <button
          type="button"
          data-testid="open-export-button"
          onClick={onOpenExportModal}
          className="cursor-pointer rounded-md border border-sky-500/50 bg-sky-600/20 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-600/35"
        >
          Export
        </button>

        <button
          type="button"
          data-testid="open-quote-button"
          onClick={onOpenQuoteModal}
          className="cursor-pointer rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white shadow transition hover:bg-indigo-500"
        >
          Get Quote
        </button>
      </div>

      {confirmingNew && (
        <div
          data-testid="confirm-new-unsaved-banner"
          role="alert"
          className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-950/50 px-3 py-2 text-xs text-amber-200"
        >
          <span>You have unsaved changes. Start a new blank project and discard unsaved edits?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="cancel-discard-changes"
              onClick={() => setConfirmingNew(false)}
              className="cursor-pointer rounded border border-slate-600 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
            >
              Keep Editing
            </button>
            <button
              type="button"
              data-testid="confirm-discard-changes"
              onClick={() => {
                setConfirmingNew(false)
                resetToNewProject()
              }}
              className="cursor-pointer rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-500"
            >
              Discard &amp; Start New
            </button>
          </div>
        </div>
      )}
    </header>
  )
}
