/**
 * Minimal, consistent 1.6px stroke iconography matching the Apple Liquid Glass aesthetic.
 * Authored originally as lightweight inline SVGs (zero third-party icon font bloat).
 */

interface IconProps {
  className?: string
}

const baseProps = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
}

export function UndoIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M4.2 6.2H10a3.4 3.4 0 1 1 0 6.8H7.2" />
      <path d="M6.4 3.8 3.8 6.2l2.6 2.4" />
    </svg>
  )
}

export function RedoIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M11.8 6.2H6a3.4 3.4 0 1 0 0 6.8h2.8" />
      <path d="M9.6 3.8 12.2 6.2 9.6 8.6" />
    </svg>
  )
}

export function SunIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <circle cx="8" cy="8" r="2.8" />
      <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
    </svg>
  )
}

export function MoonIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M13 9.7A5.2 5.2 0 0 1 6.3 3a5.2 5.2 0 1 0 6.7 6.7Z" />
    </svg>
  )
}

export function FolderIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.7l1.3 1.5h5A1.5 1.5 0 0 1 14 6v5.5A1.5 1.5 0 0 1 12.5 13h-9A1.5 1.5 0 0 1 2 11.5v-7Z" />
    </svg>
  )
}

export function SaveIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M3 2.5h8.2L13.5 4.8V13a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z" />
      <path d="M5.5 2.5v3.2h4.8V2.5M5 13.5V9.5h6v4" />
    </svg>
  )
}

export function DownloadIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M8 2.5v7.2M5.2 7.2 8 10l2.8-2.8M2.8 11.8v1.1a.8.8 0 0 0 .8.8h8.8a.8.8 0 0 0 .8-.8v-1.1" />
    </svg>
  )
}

export function QuoteIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <rect x="2.5" y="2.2" width="11" height="11.6" rx="2" />
      <path d="M5.2 5.8h5.6M5.2 8.4h5.6M5.2 11h3.4" />
    </svg>
  )
}

export function UploadIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M8 10.5V3.3M5.2 5.8 8 3l2.8 2.8M2.8 11.5v1.2a.8.8 0 0 0 .8.8h8.8a.8.8 0 0 0 .8-.8v-1.2" />
    </svg>
  )
}

export function SparklesIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M8 2.2 9.1 5.9 12.8 7 9.1 8.1 8 11.8 6.9 8.1 3.2 7l3.7-1.1L8 2.2Z" />
      <path d="M12.4 10.6l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5.5-1.4Z" />
    </svg>
  )
}

export function ScissorsIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <circle cx="4.3" cy="4.8" r="1.8" />
      <circle cx="4.3" cy="11.2" r="1.8" />
      <path d="M5.8 5.8 13.5 11.5M5.8 10.2 13.5 4.5" />
    </svg>
  )
}

export function LockIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <rect x="3.2" y="7" width="9.6" height="6.8" rx="1.6" />
      <path d="M5.4 7V5.2a2.6 2.6 0 1 1 5.2 0V7" />
    </svg>
  )
}

export function UnlockIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <rect x="3.2" y="7" width="9.6" height="6.8" rx="1.6" />
      <path d="M5.4 7V5.2a2.6 2.6 0 0 1 4.8-1.4" />
    </svg>
  )
}

export function LinkIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M6.8 9.2a2.6 2.6 0 0 0 3.7 0l1.9-1.9a2.6 2.6 0 0 0-3.7-3.7l-1 1" />
      <path d="M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.6 8.7a2.6 2.6 0 0 0 3.7 3.7l1-1" />
    </svg>
  )
}

export function CenterIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M8 2v2.4M8 11.6V14M2 8h2.4M11.6 8H14" />
      <circle cx="8" cy="8" r="2.2" />
    </svg>
  )
}

export function FitIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M2.5 5.5V3.5a1 1 0 0 1 1-1h2M10.5 2.5h2a1 1 0 0 1 1 1v2M13.5 10.5v2a1 1 0 0 1-1 1h-2M5.5 13.5h-2a1 1 0 0 1-1-1v-2" />
      <rect x="5.5" y="5.5" width="5" height="5" rx="0.8" />
    </svg>
  )
}

export function RotateResetIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M3 8a5 5 0 1 1 1.4 3.5" />
      <path d="M3 11.5V8h3.5" />
    </svg>
  )
}

export function PlusIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </svg>
  )
}

export function CloseIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  )
}

export function ZoomInIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" className={className} {...baseProps}>
      <circle cx="7.2" cy="7.2" r="4.4" />
      <path d="m10.5 10.5 3 3M7.2 5.3v3.8M5.3 7.2h3.8" />
    </svg>
  )
}
