/**
 * The route that produced a session's latest answer, replayed from its log.
 * With no summary model configured, DSH's native compaction summarizes on that
 * route; for a fork child it is the parent's turn the child inherited. That
 * route already answered in this conversation. The summary request may also
 * carry the fork prompt and the child's own instructions, exactly as DSH sends
 * it without the plugin. The plugin folds its own copy instead of reading the
 * host-only projection, and the log replays it for sessions open before the
 * plugin loaded and after a restart.
 */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-session-projection'
import { z } from 'zod'
import type { HostSeams } from './host-seams.ts'

export const ANSWERED_ROUTE_KEY = 'modelSwitchAnsweredRoute'
/** The answer's route. While it cannot be read, a child's summary must match its lock or a kept route. */
export const ANSWERED_ROUTE_SEAM = 'session/event assistant/message data.message.source'
/** The registry that replays the route from the session log; without it the same strict check applies. */
export const ANSWERED_ROUTE_REGISTRY_SEAM = 'sessionProjections.register'

export interface AnsweredRoute { provider: string; model: string }
/** `null` before the first answer; `false` when the latest answer names no readable route. */
export type AnsweredState = AnsweredRoute | false | null
interface SessionEventLike { type: string; data?: unknown }

/** The provider and model an `assistant/message` event records, or undefined when they cannot be read. */
export function answeredRoute(event: SessionEventLike): AnsweredRoute | undefined {
  const source = (event.data as { message?: { source?: { provider?: unknown; model?: unknown } } } | undefined)?.message?.source
  const provider = source?.provider, model = source?.model
  return typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '' ? { provider, model } : undefined
}

/** The plugin's own fold of every `assistant/message` source, mirroring the host's answered route. */
export const answeredRouteDefinition = {
  key: ANSWERED_ROUTE_KEY,
  stateVersion: 1,
  stateSchema: z.union([z.object({ provider: z.string(), model: z.string() }).strict(), z.literal(false)]).nullable(),
  init: (): AnsweredState => null,
  apply(state: AnsweredState, event: SessionEventLike): AnsweredState {
    if (event.type !== 'assistant/message') return state
    const route = answeredRoute(event)
    // An unreadable latest answer must not leave an earlier route standing.
    if (route === undefined) return false
    return state && state.provider === route.provider && state.model === route.model ? state : route
  },
}

interface ProjectionRegistry {
  register?(definition: typeof answeredRouteDefinition): PromiseLike<{ stateOf(session: object): unknown }>
}

/** Each session's answered route while the projection is registered. */
export class AnsweredRoutes {
  private reader?: (session: object) => unknown

  /** Register whenever the host provides `sessionProjections`; its loss leaves no reader. */
  install(ctx: Context, seams: HostSeams): void {
    ctx.inject(['sessionProjections'], scope => {
      const registry = scope.sessionProjections as unknown as ProjectionRegistry
      if (typeof registry.register !== 'function') { seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, false); return }
      let active = true
      let reader: ((session: object) => unknown) | undefined
      scope.effect(() => () => {
        active = false
        if (this.reader === reader) this.reader = undefined
      }, 'model-switch: answered route')
      Promise.resolve(registry.register(answeredRouteDefinition)).then(handle => {
        if (!active) return
        this.reader = reader = session => handle.stateOf(session)
        seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, true)
      }, cause => {
        scope.logger?.warn('Model switch: cannot register the answered-route projection', cause)
        seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, false)
      })
    })
  }

  /** The session's answered route, or undefined while the projection cannot be read. */
  of(session: object): AnsweredState | undefined {
    let state: unknown
    try { state = this.reader?.(session) } catch { return undefined }
    if (state === null || state === false) return state
    const route = state as Partial<AnsweredRoute> | undefined
    return typeof route?.provider === 'string' && typeof route.model === 'string' ? { provider: route.provider, model: route.model } : undefined
  }
}
