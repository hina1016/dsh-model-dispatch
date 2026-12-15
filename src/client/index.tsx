/**
 * Browser half of dsh-model-dispatch: settings, chat model controls, plan review, subagent model readouts.
 */

import type { Context } from '@deepseek-ai/cordis'
import type { ClientRemote, SessionId } from '@deepseek-ai/dsh-api-remotes/client'
import type { ISessions } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-client-ui-session/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import { MODEL_SWITCH_NS, type Config, type ModelSelectionConfig } from '../shared.ts'
import { en, zh, type LocaleKey } from './locales.ts'
import { ConfigStore, MainModelStore } from './config-store.ts'
import { SettingsSection, type SeamCheck, type SettingsInjected } from './SettingsSection.tsx'
import { fetchHostSeams, RouteStatusStore } from './route-status-store.ts'
import { SessionOverrideStore } from './session-overrides-store.ts'
import { SessionModelControls } from './SessionModelControls.tsx'
import {
  PlanReviewComposer,
  selectPlanReview,
  type PlanReviewComposerInjected,
} from './PlanReviewComposer.tsx'
import { SubagentModelBadge, type SubagentModelBadgeInjected } from './SubagentModelBadge.tsx'
import { SubagentPanelDetails, type SubagentPanelDetailsInjected } from './SubagentPanelDetails.tsx'
import type { MenuControls, MenuOptionControls, ModelCatalog, ModelCatalogAccess } from './ModelPicker.tsx'
import { missingSlotReads, NativeModelOptions, NativeModelPane, nativeModelOptionsHost, type NativeSlotsFace } from './NativeModelOptions.tsx'
import type { UiCapability, UiCapabilityReport } from './SeamNotice.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'model-switch': LocaleKey
  }
}

const NS = 'model-switch'

/**
 * Base client seams: every entry renders localized text into a slot. Each
 * entry injects any further service it needs, so a missing service removes
 * only that entry and the native DSH entry stays (ADR 0001). The host half
 * enforces the model lock regardless of what the client shows.
 */
export const inject = ['slots', 'locale']

/** Native entry id owning the deployment main-model default. */
const AGENT_DEFAULT_MODEL_NS = 'agent-default-model'
/** Client services the chat model seat injects; the settings banner reports the same list. */
const CHAT_CONTROLS_SEAMS = ['configForms', 'remote', 'remote.models', 'remote.session', 'sessions']
const ENTRY_SEAMS: readonly (readonly [UiCapability, readonly string[]])[] = [
  ['chat-controls', CHAT_CONTROLS_SEAMS],
]
/** The host method a continuable child's chip saves through; without it the chip is read-only. */
const CHILD_MODEL_SEAM = 'remote.subagents.selectModelByUser'

type RemoteResult<T> = { ok: true; value: T } | { ok: false; error: { message: string } }
/** Host remote calls the client makes beyond its injected services; each is checked before use. */
interface ModelsRemote { catalog?: () => Promise<RemoteResult<ModelCatalog>> }
interface SubagentsRemote {
  selectModelByUser?: (request: { childSessionId: SessionId } & ModelSelectionConfig) => Promise<RemoteResult<unknown>>
}
function unwrap<T>(result: RemoteResult<T>): T {
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}

export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'model-switch: dictionaries')

  const t = ctx.locale.bind(NS) as (key: LocaleKey) => string
  const overrides = new SessionOverrideStore()
  const routes = new RouteStatusStore()

  // A remote namespace is a service of its own: reading it through the
  // `remote` proxy would require injecting it, so read it by name.
  const remoteModels = (): ModelsRemote | undefined => ctx.get('remote.models') as ModelsRemote | undefined
  const remoteSubagents = (): SubagentsRemote | undefined => ctx.get('remote.subagents') as SubagentsRemote | undefined
  const present = (seam: string): boolean => ctx.get(seam) !== undefined
  const clientSeams = (host: readonly UiCapabilityReport[]): UiCapabilityReport[] => {
    const reports: UiCapabilityReport[] = ENTRY_SEAMS
      .map(([capability, seams]) => ({ capability, missing: seams.filter(seam => !present(seam)), mismatched: [] }))
      .filter(report => report.missing.length > 0)
    // The child chip and the native menu options are part of the chat seat; without the seat the chat report covers them.
    if (reports.some(report => report.capability === 'chat-controls')) return reports
    // The seat's menu replaces the native one, so native options it cannot read are gone from both.
    const unread = missingSlotReads(ctx.slots as unknown as NativeSlotsFace)
    if (unread.length > 0) reports.push({ capability: 'native-options', missing: unread.map(read => `slots.${read}`), mismatched: [] })
    const subagents = remoteSubagents()
    if (typeof subagents?.selectModelByUser === 'function') return reports
    // A host without its subagents service has no child to change, and the
    // host report already names those seams.
    const noChildren = subagents === undefined && host.some(report => report.missing.some(seam => seam.startsWith('subagents.')))
    if (!noChildren) reports.push({ capability: 'child-model', missing: [CHILD_MODEL_SEAM], mismatched: [] })
    return reports
  }
  // Host and client reports together, read once each time the settings section
  // opens. A failed host check still shows what the client found itself.
  const seams = async (): Promise<SeamCheck> => {
    try {
      const host = await fetchHostSeams()
      return { reports: [...host, ...clientSeams(host)] }
    } catch (cause) {
      return { reports: clientSeams([]), error: cause instanceof Error ? cause.message : String(cause) }
    }
  }

  // Set while the configForms service exists; only a last-resort display fallback.
  let defaults: MainModelStore | undefined
  // Services are read when used, so the shared picker names a missing seam
  // in its load error instead of taking every entry down with it.
  const currentSelection = (sessionId: SessionId): ModelSelection | undefined => {
    // The host `dsh-session` augmentation wins the Context.sessions interface
    // merge; the runtime service here is the client ISessions implementation.
    const list = (ctx.get('sessions') as ISessions | undefined)?.list.getSnapshot()
    const selection = list?.projectionsBySession[sessionId]?.values.modelSelection ?? list?.byId[sessionId]?.projectionValues?.modelSelection
    return selection?.next ?? selection?.lastUsed ?? defaults?.getSnapshot().value
  }
  let catalogRequest: ReturnType<ModelCatalogAccess['loadCatalog']> | undefined
  let catalogExpires = 0
  const access: ModelCatalogAccess = {
    loadCatalog() {
      if (catalogRequest && Date.now() < catalogExpires) return catalogRequest
      const models = remoteModels()
      const catalog = models?.catalog
      if (typeof catalog !== 'function') return Promise.reject(new Error('DSH is missing the host seam remote.models.catalog'))
      catalogExpires = Date.now() + 15_000
      // Even a synchronous failure reaches the picker as a load error.
      catalogRequest = Promise.resolve().then(() => catalog.call(models)).then(unwrap)
        .catch(cause => { catalogRequest = undefined; throw cause })
      return catalogRequest
    },
    currentSelection,
  }

  // Settings transport: one shared ConfigForm per Host entry id.
  ctx.inject(['configForms'], scope => {
    const store = new ConfigStore(scope.configForms.get<Config>(MODEL_SWITCH_NS))
    const mainStore = new MainModelStore(scope.configForms.get<ModelSelectionConfig>(AGENT_DEFAULT_MODEL_NS))
    scope.effect(() => {
      defaults = mainStore
      return () => { if (defaults === mainStore) defaults = undefined }
    }, 'model-switch: main default fallback')

    const settingsInject = (): SettingsInjected => ({ store, mainStore, access, t, seams })
    scope.slots.inject('settings.section', () => scope.slots.register({
      name: 'settings.section',
      id: 'model-switch',
      order: 80,
      label: () => t('nav'),
      inject: settingsInject,
    }, SettingsSection))

    // A single seat contains the session's own model followed by its child route.
    scope.inject(CHAT_CONTROLS_SEAMS, seat => {
      const remote = seat.remote as ClientRemote
      const sessions = seat.sessions as unknown as ISessions
      /**
       * Where the host takes this session's model choice: the session's own
       * entry, or for a continuable child (optional seat
       * `remote.subagents.selectModelByUser`) the child entry, whose choice
       * the host half keeps in the child's lock. Read at each save.
       */
      const selectorFor = (sessionId: SessionId): ((selection: ModelSelectionConfig) => Promise<void>) | undefined => {
        const address = sessions.subagentAddress(sessionId)
        if (address === undefined) return async selection => { unwrap(await remote.session.selectModel({ sessionId, ...selection })) }
        const subagents = remoteSubagents()
        const choose = subagents?.selectModelByUser
        if (address.mode !== 'continuable' || typeof choose !== 'function') return undefined
        return async selection => {
          unwrap(await choose.call(subagents, { childSessionId: sessionId, ...selection }))
          void routes.refresh(sessionId).catch(() => {})
        }
      }
      seat.slots.inject('conversation.input.model', () => seat.slots.register({
        name: 'conversation.input.model',
        priority: -1,
        locale: NS,
        inject: (sessionId) => {
          const native = nativeModelOptionsHost(seat.slots as unknown as NativeSlotsFace, namespace => seat.locale.bind(namespace))
          const address = sessions.subagentAddress(sessionId)
          const selectable = selectorFor(sessionId) !== undefined
          return {
            access, mainStore, t, overrides, store, routes,
            child: address !== undefined,
            select: selectable ? (selection: ModelSelectionConfig) => {
              const select = selectorFor(sessionId)
              if (select === undefined) return Promise.reject(new Error(t('childModelUnavailable')))
              return select(selection)
            } : undefined,
            // A continuable child is read-only only for the missing method; the chip names it.
            ...selectable || address?.mode !== 'continuable' ? {} : { missingSeam: CHILD_MODEL_SEAM },
            ...native === undefined ? {} : {
              renderNativeOptions: (standard: Record<string, unknown>, controls: MenuOptionControls) => <NativeModelOptions host={native} sessionId={sessionId} standard={standard} {...controls} />,
              renderNativePane: (standard: Record<string, unknown>, paneKey: string, controls: MenuControls) => <NativeModelPane host={native} sessionId={sessionId} standard={standard} paneKey={paneKey} {...controls} />,
            },
          }
        },
      }, SessionModelControls))
    })
  })

  const planInject = (): PlanReviewComposerInjected => ({
    access,
    t,
  })

  ctx.slots.inject('conversation.composer', () => ctx.slots.register({
    name: 'conversation.composer',
    select: selectPlanReview,
    priority: -10,
    locale: NS,
    inject: planInject,
  }, PlanReviewComposer))

  const badgeInject = (): SubagentModelBadgeInjected => ({ routes, access, t })

  // Sits beside the hierarchy crumbs (header.actions is the neighbour of 会话层级).
  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions',
    id: 'model-switch-badge',
    order: 5,
    inject: badgeInject,
  }, SubagentModelBadge))

  // Optional seat: a session panel lists children under the activity id
  // `subagents`; each row's hover card adds the child's model and lock.
  const detailsInject = (): SubagentPanelDetailsInjected => ({ routes, t })
  ctx.slots.inject('conversation.session.panel.activity.item.details', () => ctx.slots.register({
    name: 'conversation.session.panel.activity.item.details',
    key: 'subagents',
    // Ranked after the default (lowest renders), so a native hover body for
    // subagents would replace this one instead of colliding with it.
    priority: 1,
    inject: detailsInject,
  }, SubagentPanelDetails))
}
