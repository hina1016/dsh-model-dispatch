/**
 * Preview stand-ins for the DSH primitives src/client imports; tests/repo-rules.spec.ts
 * names any that is missing. The real package pulls in markdown, code
 * highlighting, and host stores; the icons copy its artwork.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react'

interface IconProps { size?: number; className?: string }

export const IconCheckOutlineMedium = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true" strokeWidth={1.3}>
    <path d="M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4" stroke="currentColor" />
  </svg>
)

export const IconChevronDownOutlineMedium = ({ size = 14, className }: IconProps) => (
  <svg width={size} height={size} className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true" strokeWidth={1.3}>
    <path d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6" stroke="currentColor" />
  </svg>
)

export const IconChevronLeftOutlineMedium = ({ size = 14, className }: IconProps) => (
  <svg width={size} height={size} className={className} viewBox="1 1 14 14" fill="none" aria-hidden="true" strokeWidth={1.3}>
    <path d="M10 4L6.70711 7.29289C6.31658 7.68342 6.31658 8.31658 6.70711 8.70711L10 12" stroke="currentColor" />
  </svg>
)

export const IconEditOutlineMedium = ({ size = 16, className }: IconProps) => (
  <svg width={size} height={size} className={className} viewBox="0 0 16 16" fill="none" aria-hidden="true" strokeWidth={1.3}>
    <path d="M8.85596 2.19971H4.19971C3.09514 2.19971 2.19971 3.09514 2.19971 4.19971V11.8003C2.19971 12.9049 3.09514 13.8003 4.19971 13.8003H11.8003C12.9049 13.8003 13.8003 12.9049 13.8003 11.8003V7.89893" stroke="currentColor" />
    <path d="M7.7849 8.23878L13.888 2.13574" stroke="currentColor" />
  </svg>
)

/** A plain button with the real one's leading icon; variant and size only style the real one. */
export const Button = ({ variant: _variant, size: _size, icon, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string; icon?: ReactNode }) => (
  <button type="button" {...rest}>{icon}{children}</button>
)

export const Switch = ({ checked, onChange, label, disabled, describedBy, title, className }: {
  checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; describedBy?: string; title?: string; className?: string
}) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} aria-describedby={describedBy} title={title} className={className} disabled={disabled}
    onClick={() => onChange(!checked)} style={{ width: 36, height: 20, padding: 2, border: 0, borderRadius: 999, background: checked ? '#0f1115' : '#dedee3', cursor: disabled ? 'default' : 'pointer' }}>
    <span style={{ display: 'block', width: 16, height: 16, borderRadius: '50%', background: '#fff', transform: checked ? 'translateX(16px)' : 'none' }} />
  </button>
)

/** The markdown source as plain text; labels and the other rendering options have nothing to act on. */
export const MarkdownText = ({ text }: { text: string; [option: string]: unknown }) => <div style={{ whiteSpace: 'pre-wrap' }}>{text}</div>
