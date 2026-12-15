/** Hover-card body of one child row in the session panel: the child's model lock as the host reports it. */
import { useEffect, useSyncExternalStore } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { RouteStatusStore, RouteSnapshot } from './route-status-store.ts'
import type { LocaleKey } from './locales.ts'
import { describeRoute } from './SubagentModelBadge.tsx'
import css from './SubagentPanelDetails.module.css'

export interface SubagentPanelDetailsInjected { routes: RouteStatusStore; t: (key: LocaleKey) => string }
export type SubagentPanelDetailsProps = PropsRuntime<'conversation.session.panel.activity.item.details'> & Partial<SubagentPanelDetailsInjected>

export function SubagentPanelDetails({ itemId, routes, t }: SubagentPanelDetailsProps) {
  if (!routes || !t) return null
  return <ChildRoute childId={itemId} routes={routes} t={t} />
}

/** The lock state in words; the host status decides, never a local guess. */
export function lockState(snap: RouteSnapshot, t: (key: LocaleKey) => string): string {
  if (snap.error !== undefined) return t('routeUnavailable')
  switch (snap.value?.state) {
    case undefined: return t('statusLoading')
    case 'locked': return t('routeLocked')
    case 'confirmation-required': return t('routeConfirmRequired')
    case 'missing': return t('routeSessionMissing')
    case 'blocked': return t('routeBlocked')
    default: return t('routeUnverifiedShort')
  }
}

function ChildRoute({ childId, routes, t }: { childId: string } & SubagentPanelDetailsInjected) {
  const snap = useSyncExternalStore(routes.subscribe, () => routes.get(childId))
  // The hover card mounts its body only while it shows, so the poll lasts as long as the card.
  useEffect(() => routes.watch(childId), [routes, childId])
  const status = snap.value
  return <dl className={css.details} data-model-switch-details="">
    <div className={css.row}><dt>{t('panelModel')}</dt><dd>{describeRoute(status?.expected)}</dd></div>
    <div className={css.row}><dt>{t('panelLock')}</dt><dd>{lockState(snap, t)}</dd></div>
    {status?.state === 'blocked' && status.error !== undefined && <p className={css.error}>{status.error}</p>}
  </dl>
}
