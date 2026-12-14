/**
 * Compact Apple Liquid Glass Studio Header.
 *
 * Features inline glass project naming, live save badge, subtle API status,
 * Light/Dark appearance toggle, Undo/Redo, Projects, Save, Export, and Get Quote,
 * plus keyboard shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Cmd/Ctrl+S, R for Reset View).
 */

import { useEffect, useState } from 'react'
import { useDesignStore } from '../store/useDesignStore.ts'
import { loadSavedProject, saveActiveProject } from '../services/projectWorkflow.ts'
import {
  DownloadIcon,
  FolderIcon,
  MoonIcon,
  PlusIcon,
  QuoteIcon,
  RedoIcon,
  SaveIcon,
  SunIcon,
  UndoIcon,
} from './Icons.tsx'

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
  const theme = useDesignStore((s) => s.theme)
  const canUndo = useDesignStore((s) => s.past.length > 0)
  const canRedo = useDesignStore((s) => s.future.length > 0)
  const setProjectName = useDesignStore((s) => s.setProjectName)
  const resetToNewProject = useDesignStore((s) => s.resetToNewProject)
  const toggleTheme = useDesignStore((s) => s.toggleTheme)
  const showToast = useDesignStore((s) => s.showToast)
  const undo = useDesignStore((s) => s.undo)
  const redo = useDesignStore((s) => s.redo)

  const [confirmingNew, setConfirmingNew] = useState(false)
  const [reconciling, setReconciling] = useState(false)

  const handleSave = async () => {
    const saved = await saveActiveProject()
    if (saved) {
      showToast(`Saved "${saved.name}"`, 'success')
    }
  }

  const handleReconcileProject = async () => {
    if (!projectId || reconciling) {
      return
    }
    setReconciling(true)
    try {
      await loadSavedProject(projectId)
      showToast('Project state synchronized from server.', 'info')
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

  // Global keyboard shortcuts: Undo, Redo, Save (Cmd/Ctrl+S), and Reset View (R).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const isEditingText =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (useDesignStore.getState().saveStatus !== 'saving') {
          void saveActiveProject().then((saved) => {
            if (saved) {
              useDesignStore.getState().showToast(`Saved "${saved.name}"`, 'success')
            }
          })
        }
        return
      }

      if (isEditingText) {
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
      } else if (
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'r'
      ) {
        event.preventDefault()
        useDesignStore.getState().focusCameraPreset('overview')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const saveBadge =
    saveStatus === 'saving'
      ? {
          text: 'Saving…',
          style: {
            background: 'var(--accent-soft)',
            borderColor: 'var(--accent-border)',
            color: 'var(--accent-text)',
          },
        }
      : saveStatus === 'error' || saveStatus === 'uncertain'
        ? {
            text: 'Save Error',
            style: {
              background: 'var(--danger-bg)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            },
          }
        : hasUnsavedChanges
          ? {
              text: 'Unsaved',
              style: {
                background: 'var(--warn-bg)',
                borderColor: 'var(--warn-border)',
                color: 'var(--warn-text)',
              },
            }
          : projectStatus === 'saved'
            ? {
                text: 'Saved',
                style: {
                  background: 'var(--ok-bg)',
                  borderColor: 'var(--ok-border)',
                  color: 'var(--ok-text)',
                },
              }
            : {
                text: 'Draft',
                style: {
                  background: 'var(--glass-inset)',
                  borderColor: 'var(--glass-border)',
                  color: 'var(--text-secondary)',
                },
              }

  return (
    <header
      data-testid="studio-header"
      className="glass-header z-30 flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5"
    >
      {/* Left: Brand identity + editable project title + status */}
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-2">
          <div
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] text-xs font-semibold tracking-tight text-white shadow-sm"
            style={{
              background: 'linear-gradient(145deg, #1d4ed8 0%, #0071e3 55%, #0ea5e9 100%)',
            }}
          >
            TS
          </div>
          <div className="hidden leading-tight sm:block">
            <h1 className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
              Mockup Studio
            </h1>
            <p className="text-[10px] font-medium text-[var(--text-muted)]">
              Atelier 3D Print Suite
            </p>
          </div>
        </div>

        <div className="hidden h-5 w-px bg-[var(--glass-border-strong)] sm:block" />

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
          className="glass-input w-40 rounded-full px-3 py-1 text-xs font-medium sm:w-48"
        />

        <span
          data-testid="project-save-status"
          style={saveBadge.style}
          className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium"
        >
          {saveBadge.text}
        </span>

        {saveError && (
          <span
            data-testid="project-save-error"
            className="max-w-[200px] truncate text-[11px] font-medium text-[var(--danger-text)]"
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
            className="cursor-pointer rounded-full border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--warn-text)] disabled:opacity-50"
          >
            {reconciling ? 'Reloading…' : 'Reload State'}
          </button>
        )}
      </div>

      {/* Right: API indicator, Undo/Redo, Theme, Project Lifecycle, Export, Quote */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div
          data-testid="header-backend-status"
          className="glass-inset mr-0.5 hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] xl:flex"
          title="Backend API and PostgreSQL readiness"
        >
          <span
            className={`h-2 w-2 rounded-full ${
              backendReady === true
                ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.55)]'
                : backendReady === false
                  ? 'bg-rose-500'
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

        {/* Undo / Redo glass pair */}
        <div className="glass-inset inline-flex items-center rounded-full p-0.5">
          <button
            type="button"
            data-testid="undo-button"
            disabled={!canUndo}
            onClick={undo}
            title="Undo (Ctrl/Cmd+Z)"
            className="flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--glass-control-bg)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <UndoIcon />
            <span className="hidden md:inline">Undo</span>
          </button>
          <button
            type="button"
            data-testid="redo-button"
            disabled={!canRedo}
            onClick={redo}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            className="flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] transition hover:bg-[var(--glass-control-bg)] disabled:cursor-not-allowed disabled:opacity-35"
          >
            <RedoIcon />
            <span className="hidden md:inline">Redo</span>
          </button>
        </div>

        {/* Light / Dark Liquid Glass appearance toggle */}
        <button
          type="button"
          data-testid="theme-toggle-button"
          onClick={toggleTheme}
          title={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} Liquid Glass theme`}
          aria-label={`Switch to ${theme === 'light' ? 'Dark' : 'Light'} appearance`}
          className="glass-btn flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-medium"
        >
          {theme === 'light' ? <MoonIcon /> : <SunIcon />}
          <span className="hidden lg:inline">{theme === 'light' ? 'Dark' : 'Light'}</span>
        </button>

        <div className="mx-0.5 hidden h-5 w-px bg-[var(--glass-border-strong)] sm:block" />

        <button
          type="button"
          data-testid="new-project-button"
          onClick={handleNewProjectClick}
          className="glass-btn flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium"
        >
          <PlusIcon />
          <span>New</span>
        </button>

        <button
          type="button"
          data-testid="load-projects-button"
          onClick={onOpenProjectsModal}
          className="glass-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium"
        >
          <FolderIcon />
          <span>Projects</span>
        </button>

        <button
          type="button"
          data-testid="save-project-button"
          disabled={saveStatus === 'saving'}
          onClick={() => void handleSave()}
          title="Save Project (Ctrl/Cmd+S)"
          className="glass-btn-primary flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          <SaveIcon />
          <span>{saveStatus === 'saving' ? 'Saving…' : 'Save'}</span>
        </button>

        <div className="mx-0.5 hidden h-5 w-px bg-[var(--glass-border-strong)] sm:block" />

        <button
          type="button"
          data-testid="open-export-button"
          onClick={onOpenExportModal}
          className="glass-btn flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold"
        >
          <DownloadIcon />
          <span>Export</span>
        </button>

        <button
          type="button"
          data-testid="open-quote-button"
          onClick={onOpenQuoteModal}
          className="glass-btn-ink flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold"
        >
          <QuoteIcon />
          <span>Get Quote</span>
        </button>
      </div>

      {confirmingNew && (
        <div
          data-testid="confirm-new-unsaved-banner"
          role="alert"
          className="mt-1 flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--warn-border)] bg-[var(--warn-bg)] px-3.5 py-2 text-xs text-[var(--warn-text)]"
        >
          <span>
            You have unsaved changes. Start a new blank project and discard unsaved edits?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="cancel-discard-changes"
              onClick={() => setConfirmingNew(false)}
              className="glass-btn cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium"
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
              className="cursor-pointer rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-500"
            >
              Discard &amp; Start New
            </button>
          </div>
        </div>
      )}
    </header>
  )
}
