/** The session's own model chip: native admission and live projection state, for a root session or a child. */
import { useSyncExternalStore, type ReactNode } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ModelSelectionConfig } from '../shared.ts'
import { MenuPortalScope, ModelPicker, type MenuControls, type MenuOptionControls, type ModelCatalogAccess } from './ModelPicker.tsx'
import type { MainModelStore } from './config-store.ts'
import type { LocaleKey } from './locales.ts'

export interface SessionModelPickerInjected {
  access: ModelCatalogAccess
  mainStore: MainModelStore
  t: (key: LocaleKey) => string
  /** A subagent session: its chip shows the child's own model and never the new-session default. */
  child: boolean
  /** Saves through the host entry this session's choices go to; absent when the host takes none. */
  select?: (selection: ModelSelectionConfig) => Promise<void>
  /** The host seam a save would need and lacks; the read-only chip names it. */
  missingSeam?: string
  renderNativeOptions?: (standard: Record<string, unknown>, controls: MenuOptionControls) => ReactNode
  renderNativePane?: (standard: Record<string, unknown>, paneKey: string, controls: MenuControls) => ReactNode
}
export type SessionModelPickerProps = PropsRuntime<'conversation.input.model'> & Partial<SessionModelPickerInjected>
export function SessionModelPicker({ access, mainStore, t, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }: SessionModelPickerProps) {
  if (!access || !mainStore || !t) return null
  return <MenuPortalScope standard={standard}>
    <SessionModelPickerLoaded {...standard} access={access} mainStore={mainStore} t={t} child={child === true} select={select} missingSeam={missingSeam} renderNativeOptions={renderNativeOptions} renderNativePane={renderNativePane} />
  </MenuPortalScope>
}
function SessionModelPickerLoaded({ access, mainStore, t, locked, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }: PropsRuntime<'conversation.input.model'> & SessionModelPickerInjected) {
  const { sessionId, useSessions } = standard
  const projection = useSessions(state => state.projectionsBySession[sessionId]?.values.modelSelection ?? state.byId[sessionId]?.projectionValues?.modelSelection)
  const main = useSyncExternalStore(listener => mainStore.subscribe(listener), () => mainStore.getSnapshot())
  const chosen = projection?.next ?? projection?.lastUsed
  const value = chosen ?? (child ? undefined : main.value)
  // Each native option decides for itself whether it applies to this session (Agent Teams skips children).
  return <ModelPicker
    compact
    sessionId={sessionId}
    access={access}
    value={value}
    onChange={selection => select === undefined ? Promise.reject(new Error(t('childModelUnavailable'))) : select(selection)}
    t={t}
    placement="top"
    roleLabel={t(child ? 'chatChildRole' : 'chatMainRole')}
    disabled={locked || select === undefined}
    triggerHint={select === undefined && missingSeam !== undefined ? `${t('childModelUnavailable')}\n${t('seamMissing')}${missingSeam}` : undefined}
    scopeHint={t(child ? 'childScope' : 'mainScope')}
    sourceLabel={child ? undefined : t(chosen ? 'sessionSource' : 'defaultSource')}
    seed={false}
    renderOptions={renderNativeOptions === undefined ? undefined : controls => renderNativeOptions(standard, { ...controls, locked: locked || controls.locked })}
    renderPane={renderNativePane === undefined ? undefined : (paneKey, controls) => renderNativePane(standard, paneKey, { ...controls, locked: locked || controls.locked })}
  />
}
