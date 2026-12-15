/** Only host-acknowledged locks and admitted request facts are shown here. */
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelSelectionConfig } from '../shared.ts'
import { MenuPortalScope, ModelPicker, useMenuMount, type ModelCatalogAccess } from './ModelPicker.tsx'
import type { RouteStatusStore } from './route-status-store.ts'
import type { LocaleKey } from './locales.ts'
import { lockPaused, SeamNotice } from './SeamNotice.tsx'
import css from './SubagentModelBadge.module.css'
export interface SubagentModelBadgeInjected { routes: RouteStatusStore; access: ModelCatalogAccess; t: (key: LocaleKey) => string }
export type SubagentModelBadgeProps = PropsRuntime<'conversation.session.header.actions'> & Partial<SubagentModelBadgeInjected>
/** Provider, model and effort ids of a route, or a dash without one. */
export const describeRoute = (value?: ModelSelectionConfig): string => value ? `${value.provider}/${value.model}${value.reasoningEffort ? ' · ' + value.reasoningEffort : ''}` : '—'
export interface BadgePanelPosition { left: number; top: number; width: number; maxHeight: number }
/**
 * The open panel sits below the badge, right-aligned to it and kept 12px
 * inside the viewport. The header clips whatever overflows it, so the panel
 * floats in a document-level layer at fixed coordinates.
 */
export function badgePanelPosition(trigger: { right: number; bottom: number }, viewport: { width: number; height: number }): BadgePanelPosition {
  const width = Math.min(400, Math.round(viewport.width * 0.85))
  const left = Math.max(12, Math.min(trigger.right - width, viewport.width - width - 12))
  const top = trigger.bottom + 6
  return { left, top, width, maxHeight: Math.max(160, viewport.height - top - 12) }
}
export function SubagentModelBadge(props: SubagentModelBadgeProps) {
  if (!props.routes || !props.access || !props.t) return null
  return <MenuPortalScope standard={props}><Loaded {...props} routes={props.routes} access={props.access} t={props.t} /></MenuPortalScope>
}
function Loaded({ sessionId, useSessions, routes, access, t }: PropsRuntime<'conversation.session.header.actions'> & SubagentModelBadgeInjected) {
  const origin = useSessions(state => state.byId[sessionId]?.origin)
  const snap = useSyncExternalStore(routes.subscribe, () => routes.get(sessionId))
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<BadgePanelPosition | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Set by a press anywhere in the panel's React tree, a nested picker menu in its own layer included.
  const pressedInside = useRef(false)
  const mount = useMenuMount()
  const panelId = useId()
  useEffect(() => origin === 'subagent' ? routes.watch(sessionId) : undefined, [routes, sessionId, origin])
  useLayoutEffect(() => {
    if (!open) return
    const place = (): void => {
      const trigger = triggerRef.current?.getBoundingClientRect()
      if (trigger !== undefined) setPosition(badgePanelPosition(trigger, { width: window.innerWidth, height: window.innerHeight }))
    }
    place()
    // Capture runs before React dispatches the press, the bubbling listener after it.
    const reset = (): void => { pressedInside.current = false }
    const outside = (event: PointerEvent): void => {
      if (pressedInside.current || triggerRef.current?.contains(event.target as Node | null)) return
      setOpen(false)
    }
    // A nested picker that handles Escape marks the event; only an unhandled one closes the panel.
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      setOpen(false)
      triggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', reset, true)
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', reset, true)
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', place)
      setPosition(null)
    }
  }, [open])
  if (origin !== 'subagent') return null
  const status = snap.value
  const source = status?.source
  const sourceText = source ? t(source === 'session' ? 'sessionSource' : source === 'default' ? 'defaultSource' : source === 'follow-main' ? 'followingMain' : source === 'inherited-lock' ? 'routeInherited' : 'routeConfirmed') : '—'
  const label = snap.error ? t('routeUnavailable') : status?.state === 'blocked' ? t('routeBlocked') : status?.state === 'confirmation-required' ? t('routeConfirmRequired') : status?.state === 'locked' ? `${t('routeLocked')} · ${status.expected?.model}` : t('statusLoading')
  return <span className={css.details} data-model-switch-badge="">
    <button ref={triggerRef} type="button" className={css.badge} aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => { setOpen(value => !value) }}>{label}</button>
    {open && position !== null && mount(<div id={panelId} role="dialog" aria-label={label} className={css.panel} style={position} onPointerDown={() => { pressedInside.current = true }}>
      <SeamNotice reports={status?.seams ?? []} t={t} />
      {(snap.error || (status?.error && !lockPaused(status.seams))) && <p role="alert">{snap.error ?? status?.error}</p>}
      {status?.state === 'confirmation-required' && status.parentId && <ModelPicker sessionId={sessionId} access={access} value={undefined} onChange={selection => routes.confirm(status.parentId!, sessionId, selection)} roleLabel={t('routeConfirm')} scopeHint={t('routeConfirmHint')} t={t} />}
      {status?.expected && <><p>{t('routeExpected')}: {describeRoute(status.expected)}</p><p>{t('routeActual')}: {status.actual ? describeRoute(status.actual) : t('routeNoRequest')}</p><p>{t('routeSource')}: {sourceText}</p></>}
      {status?.conflict && <p>{t('routeConflict')}: {describeRoute(status.conflict as ModelSelectionConfig)}</p>}
    </div>)}
  </span>
}
