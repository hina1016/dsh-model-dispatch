/** User-owned routing, persisted before generation and checked again at dispatch. */
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { isAgentLoopRequest, type GenerateOptions, type LlmCallConfig } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-system-prompt'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-compaction'
import type { AgentOptions } from '@deepseek-ai/dsh-agent'
import { readRoute } from './config.ts'
import { sameSelection, type Config, type ModelSelectionConfig } from './shared.ts'
import { mergeAgentOptions } from './merge.ts'
import { delegationSelection } from './delegation-selection.ts'
import { type LockStore, validSelection } from './route-locks.ts'
import { PLUGIN_VERSION, ROUTE_POLICY_VERSION, type RouteLock, type RouteSource, type RouteStatus } from './route-contract.ts'
import { COMPACTION_ID_SEAM, PARENT_MODEL_SEAM, PROVIDER_CONTRACT_SEAM, START_PARENT_SEAM, lockPausedMessage, type HostSeams } from './host-seams.ts'
import { ANSWERED_ROUTE_REGISTRY_SEAM, ANSWERED_ROUTE_SEAM, AnsweredRoutes, answeredRoute } from './answered-route.ts'

/**
 * Missing seams that pause children already running. An unreadable start
 * request, provider or parent model stops only new starts (`admitStart`,
 * `delegate`, `decision`); children that hold a lock keep their requests.
 */
function pausing(missing: readonly string[]): string[] {
  return missing.filter(seam => seam !== START_PARENT_SEAM && seam !== PROVIDER_CONTRACT_SEAM && seam !== PARENT_MODEL_SEAM)
}
export class RouteBlocked extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = 'ModelRouteBlocked' }
}
export interface RoutingAgent {
  id: string
  options?: AgentOptions
  model?: { current?(): unknown; select?(selection: ModelSelectionConfig): void }
  session: { header: { origin?: string; parentSession?: string } }
}
/** The error code a native model choice reports when it may have been recorded without confirmed persistence. */
const SELECTION_UNCONFIRMED = 'PERSISTENCE_UNCONFIRMED'
/** The route a host fixed for a step, when it passes one (`modelSelection`). */
function stepRoute(value: unknown): ModelSelectionConfig | undefined {
  const route = value as { provider?: unknown; model?: unknown; reasoningEffort?: unknown } | undefined
  if (typeof route?.provider !== 'string' || typeof route.model !== 'string') return undefined
  return { provider: route.provider, model: route.model, ...route.reasoningEffort === undefined ? {} : { reasoningEffort: String(route.reasoningEffort) } }
}
function routeLabel(selection: Partial<ModelSelectionConfig>): string {
  return `${selection.provider}/${selection.model}${selection.reasoningEffort === undefined ? '' : ' · ' + selection.reasoningEffort}`
}
export interface RouteDecision { selection: ModelSelectionConfig; source: RouteSource }
export type RouteAdmission = (route: ModelSelectionConfig) => Promise<ModelSelectionConfig>
interface Overrides { ready(): Promise<void>; get(id: string): ModelSelectionConfig | undefined }
interface Creation extends RouteDecision { parentId: string; conflict?: Partial<ModelSelectionConfig> }
export class RouteEnforcer {
  private state: 'loading' | 'ready' | 'blocked' = 'loading'
  private failure?: string
  private initialization?: Promise<void>
  private creation = new AsyncLocalStorage<Creation>()
  private compactions = new WeakMap<object, string>()
  private actual = new Map<string, ModelSelectionConfig>()
  private blocked = new Map<string, string>()
  private attached = new WeakSet<object>()
  private requestGuards = new WeakMap<object, () => unknown>()
  private conflicts = new Map<string, Partial<ModelSelectionConfig>>()
  /**
   * Routes a running child's step may still use after the user's latest
   * choice: a step the host prepared before the choice keeps its model.
   * `replaced` is the revision of the lock that choice replaced; a dispatch
   * on that lock, while the new one is still being written, keeps them.
   * Cleared once the child dispatches with a later lock.
   */
  private previous = new Map<string, { replaced: string; routes: ModelSelectionConfig[] }>()
  /** One native model choice per child at a time, so each reads the lock the last one left. */
  private selecting = new Map<string, Promise<unknown>>()
  /** Children whose lock holds a user's choice the host has not confirmed yet. */
  private unconfirmed = new Set<string>()
  /** The route of each session's latest answer, which DSH's native summarizer targets. */
  private answered = new AnsweredRoutes()
  constructor(private ctx: Context, private current: () => Config, private overrides: Overrides,
    readonly locks: LockStore, private admit: RouteAdmission, private seams: HostSeams) {}

  /** Checked at every use: a missing seam pauses children until the host provides it again. */
  private requireSeams(): void {
    const missing = pausing(this.seams.check('model-lock').missing)
    if (missing.length) throw new RouteBlocked('HOST_SEAMS_MISSING', lockPausedMessage(missing))
  }
  /**
   * A native start request whose parent cannot be read stops that start and is
   * reported as a missing seam until a readable request arrives.
   */
  admitStart(readable: boolean): asserts readable {
    this.seams.observe('model-lock', START_PARENT_SEAM, readable, true)
    if (!readable) throw new RouteBlocked('HOST_SEAMS_MISSING', lockPausedMessage([START_PARENT_SEAM]))
  }

  /** Call after installing guards. Errors are contained so guards stay mounted. */
  initialize(): Promise<void> {
    return this.initialization ??= Promise.all([this.overrides.ready(), this.locks.ready()]).then(() => {
      if (this.state !== 'blocked') this.state = 'ready'
    }).catch(cause => { this.fail(cause) })
  }
  fail(cause: unknown): void { this.state = 'blocked'; this.failure = cause instanceof Error ? cause.message : String(cause) }
  async ready(): Promise<void> {
    await this.initialize()
    if (this.state !== 'ready') throw new RouteBlocked('ROUTING_UNAVAILABLE', this.failure ?? 'Model routing is not ready')
  }
  async decision(parent: RoutingAgent): Promise<RouteDecision> {
    await this.ready()
    if (parent.session.header.origin === 'subagent') {
      const lock = this.requireLock(parent)
      return { selection: { ...lock.selection }, source: 'inherited-lock' }
    }
    const session = this.overrides.get(parent.id)
    if (session !== undefined) {
      if (!validSelection(session)) throw new RouteBlocked('INVALID_USER_SELECTION', 'The session child model is invalid')
      return { selection: { ...session }, source: 'session' }
    }
    const route = readRoute(this.current().subagent)
    if (route !== undefined && route.mode !== 'custom' && route.mode !== 'follow-main') throw new RouteBlocked('INVALID_USER_SELECTION', 'Unknown child model mode')
    if (route?.mode === 'custom') {
      if (!validSelection(route.selection)) throw new RouteBlocked('INVALID_USER_SELECTION', 'The configured child model is incomplete')
      return { selection: { ...route.selection }, source: 'default' }
    }
    // The parent's live choice, the same source native delegation inherits from.
    const readable = typeof parent.model?.current === 'function'
    this.seams.observe('model-lock', PARENT_MODEL_SEAM, readable, true)
    if (!readable) throw new RouteBlocked('HOST_SEAMS_MISSING', lockPausedMessage([PARENT_MODEL_SEAM]))
    let main: unknown
    try { main = parent.model!.current!() } catch { main = undefined }
    if (!validSelection(main)) throw new RouteBlocked('MAIN_MODEL_UNAVAILABLE', 'Cannot determine the current main model; delegation is blocked')
    return { selection: { provider: main.provider, model: main.model, ...main.reasoningEffort === undefined ? {} : { reasoningEffort: String(main.reasoningEffort) } }, source: 'follow-main' }
  }
  async resolve(parent: RoutingAgent): Promise<RouteDecision> {
    const decision = await this.decision(parent)
    return { ...decision, selection: await this.admit(decision.selection) }
  }
  async delegate<T>(providerName: string, parent: RoutingAgent, requested: AgentOptions | undefined,
    run: (options: AgentOptions) => Promise<T>): Promise<T> {
    this.requireSeams()
    const active = this.creation.getStore()
    const decision = active?.parentId === parent.id ? { selection: { ...active.selection }, source: active.source } : await this.resolve(parent)
    // Only a provider that declares local continuable children has them run as
    // Agents here, where agent/request and llm/stream enforce the lock; any
    // other backend executes through its own start() with its own model.
    const runtime = this.ctx.get('subagents') as { getProvider?(name: string): { continuable?: unknown; start?: unknown } | undefined } | undefined
    const provider = runtime?.getProvider?.(providerName)
    if (provider !== undefined) {
      const readable = provider.continuable === true || typeof provider.start === 'function'
      this.seams.observe('model-lock', PROVIDER_CONTRACT_SEAM, readable, true)
      if (!readable) throw new RouteBlocked('HOST_SEAMS_MISSING', lockPausedMessage([PROVIDER_CONTRACT_SEAM]))
    }
    if (provider?.continuable !== true) throw new RouteBlocked('UNVERIFIABLE_BACKEND', 'This delegation backend cannot guarantee the selected child model')
    const supplied = delegationSelection.getStore()
    const candidate = supplied?.parent === parent ? supplied : this.hostDefault(requested) ? undefined : requested
    const conflict = candidate && (['provider', 'model', 'reasoningEffort'] as const)
      .some(key => candidate[key] !== undefined && candidate[key] !== decision.selection[key])
      ? { ...candidate.provider === undefined ? {} : { provider: String(candidate.provider) }, ...candidate.model === undefined ? {} : { model: String(candidate.model) }, ...candidate.reasoningEffort === undefined ? {} : { reasoningEffort: String(candidate.reasoningEffort) } } : undefined
    return this.creation.run({ ...decision, parentId: parent.id, conflict: conflict ?? (active?.parentId === parent.id ? active.conflict : undefined) }, () => run(mergeAgentOptions(requested, decision.selection)))
  }
  async created(agent: RoutingAgent): Promise<void> {
    if (agent.session.header.origin !== 'subagent') return
    await this.ready()
    const existing = this.locks.get(agent.id)
    if (existing) {
      // The host may resume a child to apply the user's choice, or for a
      // message, before it confirms that choice. It records an accepted
      // choice itself; recording it here would outlive a refusal.
      if (!this.unconfirmed.has(agent.id)) this.align(agent, this.requireLock(agent).selection)
      return
    }
    const pending = this.creation.getStore()
    if (!pending || pending.parentId !== agent.session.header.parentSession) {
      this.blocked.set(agent.id, 'Confirm the model for this historical subagent before continuing')
      return
    }
    await this.locks.set({ childId: agent.id, parentId: pending.parentId, selection: { ...pending.selection }, source: pending.source,
      policyVersion: 1, revision: randomUUID(), ...pending.conflict ? { conflict: pending.conflict } : {} })
    if (pending.conflict) this.conflicts.set(agent.id, pending.conflict)
  }
  requireLock(agent: RoutingAgent): RouteLock {
    const lock = this.locks.get(agent.id)
    if (!lock || lock.parentId !== agent.session.header.parentSession) throw new RouteBlocked('MODEL_CONFIRMATION_REQUIRED', 'Confirm the model for this historical subagent before continuing')
    return lock
  }
  async request(agent: RoutingAgent, seed: LlmCallConfig): Promise<LlmCallConfig> {
    await this.ready()
    this.requireSeams()
    let lock = this.requireLock(agent)
    let route = await this.admit(lock.selection)
    // A refused choice may roll the lock back while its route is admitted:
    // check the step against the lock in force.
    for (let now = this.requireLock(agent); now.revision !== lock.revision; now = this.requireLock(agent)) {
      lock = now
      route = await this.admit(lock.selection)
    }
    if (!sameSelection(route, lock.selection)) throw new RouteBlocked('LOCKED_MODEL_CHANGED', 'The provider changed the locked model or reasoning effort')
    // The host fixes a step's route before this request and rejects any change
    // here, so a different route fails with the lock named instead.
    const step = { provider: seed.provider, model: seed.model, ...seed.reasoningEffort === undefined ? {} : { reasoningEffort: String(seed.reasoningEffort) } }
    if (this.admitStep(agent.id, step, lock)) this.settle(agent.id, lock)
    return seed
  }
  /**
   * Whether a step runs on the lock's route. A step on a route kept across the
   * user's latest choice is admitted too; any other step is refused.
   */
  private admitStep(id: string, step: ModelSelectionConfig, lock: RouteLock): boolean {
    if (sameSelection(step, lock.selection)) return true
    if (this.previous.get(id)?.routes.some(route => sameSelection(route, step))) return false
    throw new RouteBlocked('LOCKED_MODEL_CHANGED', `This step uses ${routeLabel(step)}, but the child is locked to ${routeLabel(lock.selection)}`)
  }
  /** A dispatch on a lock later than the one the user's choice replaced ends the kept routes. */
  private settle(id: string, lock: RouteLock): void {
    if (this.previous.get(id)?.replaced !== lock.revision) this.previous.delete(id)
  }
  /**
   * Optional seam `subagents.selectModel`: a native model choice for a child.
   * The user's choice replaces the lock before the host records it, so the
   * guards never see the two disagree; any other authority cannot change it.
   */
  async select<T>(childId: string, selection: ModelSelectionConfig, authority: unknown,
    run: (selection: ModelSelectionConfig) => Promise<T>): Promise<T> {
    // A choice waits for the one before it, refused or not, so a rollback
    // never writes back a lock another choice has not had confirmed.
    const turn = (this.selecting.get(childId) ?? Promise.resolve()).catch(() => undefined)
      .then(() => this.selectNow(childId, selection, authority, run))
    this.selecting.set(childId, turn)
    try { return await turn } finally { if (this.selecting.get(childId) === turn) this.selecting.delete(childId) }
  }
  private async selectNow<T>(childId: string, selection: ModelSelectionConfig, authority: unknown,
    run: (selection: ModelSelectionConfig) => Promise<T>): Promise<T> {
    await this.ready()
    this.requireSeams()
    const header = await this.header(childId)
    if (header?.origin !== 'subagent' || typeof header.parentSession !== 'string') return run(selection)
    const existing = this.locks.get(childId)
    if (existing && existing.parentId !== header.parentSession) throw new RouteBlocked('INVALID_CHILD_OWNERSHIP', 'Child lock ownership does not match the session')
    if ((authority as { kind?: unknown } | undefined)?.kind !== 'user') {
      if (existing && sameSelection(selection, existing.selection)) return run(selection)
      throw new RouteBlocked('LOCKED_MODEL_CHANGED', 'Only the user can change the model of this child')
    }
    // The adapter's effective effort is pinned, as at creation; the host
    // records that same choice.
    const admitted = await this.admit(selection)
    const lock: RouteLock = { childId, parentId: header.parentSession, selection: admitted, source: 'user-confirmed', policyVersion: 1, revision: randomUUID() }
    // A step the child already prepared keeps the route it had.
    const kept = this.previous.get(childId)
    const restore = (): void => { if (kept === undefined) this.previous.delete(childId); else this.previous.set(childId, kept) }
    if (existing && !sameSelection(existing.selection, admitted)) {
      this.previous.set(childId, { replaced: existing.revision, routes: [...kept?.routes ?? [], existing.selection] })
    }
    try { await this.locks.replace(childId, lock, existing?.revision) } catch (cause) { restore(); throw cause }
    this.blocked.delete(childId); this.conflicts.delete(childId)
    this.unconfirmed.add(childId)
    try { return await run({ ...admitted }) } catch (cause) {
      // Only an unconfirmed outcome may have changed the child; keep its lock then.
      // A lock that cannot be restored stays on the refused choice, so the
      // child's steps fail closed; the host's reason is what the user sees.
      if ((cause as { code?: unknown } | null)?.code !== SELECTION_UNCONFIRMED) {
        try { await this.locks.replace(childId, existing, lock.revision) } catch (failure) {
          this.ctx.logger?.warn('Model switch: cannot restore the child model lock after the host refused a choice', failure)
        } finally { restore() }
      }
      throw cause
    } finally { this.unconfirmed.delete(childId) }
  }
  /** Optional seam `subagentModelSelection.defaultRoute`: the Host child default is not a model's request. */
  private hostDefault(requested: AgentOptions | undefined): boolean {
    if (!requested || requested.reasoningEffort !== undefined) return false
    const settings = this.ctx.get('subagentModelSelection') as { defaultRoute?(): { provider?: unknown; model?: unknown } | undefined } | undefined
    const route = typeof settings?.defaultRoute === 'function' ? settings.defaultRoute() : undefined
    return route !== undefined && route.provider === requested.provider && route.model === requested.model
  }
  async verify(options: { sessionId?: string; provider: string; model: string; reasoningEffort?: string; purpose?: string }): Promise<void> {
    const loop = isAgentLoopRequest(options as GenerateOptions)
    if (!options.sessionId) {
      if (loop || options.purpose === 'compaction') throw new RouteBlocked('MISSING_SESSION', 'A loop or compaction request without session identity cannot be verified')
      return
    }
    const agent = this.agent(options.sessionId)
    const lock = this.locks.get(options.sessionId)
    const header = agent?.session.header ?? await this.header(options.sessionId)
    if (!header) throw new RouteBlocked('UNKNOWN_SESSION', 'Cannot verify the owner of this loop request')
    const child = header?.origin === 'subagent' || lock !== undefined
    if (!child) return
    await this.ready()
    this.requireSeams()
    if (!lock || (header && lock.parentId !== header.parentSession)) throw new RouteBlocked('MODEL_CONFIRMATION_REQUIRED', 'A verified child model lock is required before dispatch')
    // Only the native, currently open compaction transaction may omit effort,
    // as DSH's summary request does. A public purpose string alone never
    // relaxes the lock, nor does a loop request carrying that string.
    const compactDefault = !loop && options.purpose === 'compaction' && options.reasoningEffort === undefined
      && agent !== undefined && this.compactions.has(agent.session)
    const fields = ['provider', 'model', 'reasoningEffort'] as const
    const differences = (route: ModelSelectionConfig) => fields.filter(key => !(key === 'reasoningEffort' && compactDefault) && route[key] !== options[key])
    const mismatches = differences(lock.selection)
    // Only a step on the lock shows the child has moved on. A compaction
    // summary, which may omit effort, can run inside a step still kept.
    if (!mismatches.length && loop) this.settle(options.sessionId, lock)
    // A step the child prepared before the user's latest choice finishes on its route.
    const kept = mismatches.length > 0 && this.previous.get(options.sessionId)?.routes.some(route => differences(route).length === 0) === true
    // DSH's native summary goes to the route of the child's latest answer, a
    // parent's turn in inherited history included. That route already answered
    // in this conversation, and the request is the one DSH sends without the
    // plugin. Steps and any other route still need the lock.
    const answered = mismatches.length > 0 && !kept && compactDefault && this.answeredBy(agent.session, options)
    if (mismatches.length && !kept && !answered) {
      // The reason keeps one prefix and only names the compaction after it.
      const reason = `Blocked model mismatch${options.purpose === 'compaction' ? ' in a compaction summary' : ''}: ` + mismatches.map(key =>
        `${key} expected ${JSON.stringify(lock.selection[key]) ?? '<default>'}, received ${JSON.stringify(options[key]) ?? '<default>'}`).join('; ')
      this.blocked.set(options.sessionId, reason)
      throw new RouteBlocked('MODEL_ROUTE_MISMATCH', reason)
    }
    this.blocked.delete(options.sessionId)
    this.actual.set(options.sessionId, { provider: options.provider, model: options.model,
      ...options.reasoningEffort === undefined ? {} : { reasoningEffort: options.reasoningEffort } })
  }
  /**
   * Whether a request uses the route of the session's latest answer, replayed
   * from its log so it holds after a restart. A route that cannot be read is
   * reported and allows nothing.
   */
  private answeredBy(session: object, route: { provider: string; model: string }): boolean {
    const answered = this.answered.of(session)
    if (answered === undefined) this.seams.observe('model-lock', ANSWERED_ROUTE_REGISTRY_SEAM, false)
    else if (answered === false) this.seams.observe('model-lock', ANSWERED_ROUTE_SEAM, false)
    return !!answered && answered.provider === route.provider && answered.model === route.model
  }

  /** Saved session override or settings default, without a live agent; not live-verified. */
  private savedRoute(id: string): { selection?: ModelSelectionConfig; source: RouteSource } {
    const session = this.overrides.get(id)
    if (session !== undefined) {
      if (!validSelection(session)) throw new RouteBlocked('INVALID_USER_SELECTION', 'The saved session child model is invalid')
      return { selection: { ...session }, source: 'session' }
    }
    const route = readRoute(this.current().subagent)
    if (route !== undefined && route.mode !== 'custom' && route.mode !== 'follow-main') throw new RouteBlocked('INVALID_USER_SELECTION', 'Unknown child model mode')
    if (route?.mode === 'custom') {
      if (!validSelection(route.selection)) throw new RouteBlocked('INVALID_USER_SELECTION', 'The configured child model is incomplete')
      return { selection: { ...route.selection }, source: 'default' }
    }
    return { source: 'follow-main' }
  }
  private agent(id: string): RoutingAgent | undefined {
    return (this.ctx.get('agents') as { get(id: string): RoutingAgent | undefined } | undefined)?.get(id)
  }
  async header(id: string): Promise<RoutingAgent['session']['header'] | undefined> {
    const live = this.agent(id)
    if (live) return live.session.header
    const persistence = this.ctx.get('sessionPersistence') as { stat(id: string): Promise<{ header?: RoutingAgent['session']['header'] } | undefined> } | undefined
    const stat = await persistence?.stat(id)
    return stat?.header
  }
  async confirm(parentId: string, childId: string, selection: ModelSelectionConfig): Promise<RouteLock> {
    await this.ready()
    const parent = await this.header(parentId); const child = await this.header(childId)
    if (!parent || child?.origin !== 'subagent' || child.parentSession !== parentId) throw new RouteBlocked('INVALID_CHILD_OWNERSHIP', 'The child does not belong to this parent')
    if (this.locks.get(childId)) throw new RouteBlocked('ALREADY_LOCKED', 'This child already has a locked model')
    const lock: RouteLock = { childId, parentId, selection: await this.admit(selection), source: 'user-confirmed', policyVersion: 1, revision: randomUUID() }
    await this.locks.set(lock); this.blocked.delete(childId)
    const live = this.agent(childId)
    if (live) this.align(live, lock.selection)
    return lock
  }
  /**
   * `agent.model.select`: the host fixes a step's route from the recorded
   * choice before `agent/request`, so record the lock there first. Without
   * the method the request guard blocks the mismatching step instead.
   */
  private align(agent: RoutingAgent, selection: ModelSelectionConfig): void {
    if (typeof agent.model?.select === 'function') agent.model.select({ ...selection })
  }
  async status(id: string): Promise<RouteStatus> {
    await this.initialize()
    const value: RouteStatus = { pluginVersion: PLUGIN_VERSION, policyVersion: ROUTE_POLICY_VERSION, health: this.state, state: this.state === 'ready' ? 'ready' : 'blocked', sessionId: id }
    const seams = this.seams.report()
    if (seams.length) value.seams = seams
    const paused = pausing(seams.find(report => report.capability === 'model-lock')?.missing ?? [])
    try {
      await this.ready()
      if (paused.length) throw new RouteBlocked('HOST_SEAMS_MISSING', lockPausedMessage(paused))
      const header = await this.header(id)
      if (!header) {
        value.state = 'missing'; value.error = 'Session does not exist or is unavailable'
        return value
      }
      if (header.origin === 'subagent' || this.locks.get(id)) {
        value.parentId = header?.parentSession ?? this.locks.get(id)?.parentId
        const lock = this.locks.get(id)
        if (!lock) { value.state = 'confirmation-required'; return value }
        if (header && lock.parentId !== header.parentSession) throw new RouteBlocked('INVALID_CHILD_OWNERSHIP', 'Child lock ownership does not match the session')
        value.expected = lock.selection; value.source = lock.source; value.revision = lock.revision; value.state = 'locked'
        value.actual = this.actual.get(id); value.conflict = this.conflicts.get(id) ?? lock.conflict
        const resolved = await this.admit(lock.selection)
        if (!sameSelection(resolved, lock.selection)) throw new RouteBlocked('LOCKED_MODEL_CHANGED', 'The locked route is no longer valid')
        if (this.blocked.has(id)) { value.state = 'blocked'; value.error = this.blocked.get(id) }
      } else {
        const agent = this.agent(id)
        if (!agent) {
          // Saved selection remains editable, but without live parent state it
          // is not a verified delegation route and must never receive a checkmark.
          const saved = this.savedRoute(id)
          value.source = saved.source; value.state = 'unverified'
          if (saved.selection) value.expected = await this.admit(saved.selection)
          return value
        }
        const decision = await this.resolve(agent); value.expected = decision.selection; value.source = decision.source
      }
    } catch (cause) { value.state = 'blocked'; value.error = cause instanceof Error ? cause.message : String(cause) }
    return value
  }
  private attachRequestGuard(agent: RoutingAgent & { ctx: Context }): void {
    if (agent.session.header.origin !== 'subagent' || this.attached.has(agent)) return
    this.attached.add(agent)
    const dispose = this.ctx.effect(() => agent.ctx.on('agent/request', async (_payload, next) => {
      try { return await this.request(agent, await next()) }
      catch (cause) { this.blocked.set(agent.id, cause instanceof Error ? cause.message : String(cause)); throw cause }
    }, { prepend: true }), 'model-switch: child request lock')
    this.requestGuards.set(agent, dispose)
  }
  installGuards(): void {
    this.answered.install(this.ctx, this.seams)
    this.ctx.on('session/event', (session, event): undefined => {
      if (event.type === 'assistant/message') {
        this.seams.observe('model-lock', ANSWERED_ROUTE_SEAM, answeredRoute(event) !== undefined)
        return
      }
      if (event.type !== 'compaction/start' && event.type !== 'compaction/end') return
      // Without a readable id no compaction is open, so missing effort stays rejected.
      const id = (event.data as { compactionId?: unknown } | undefined)?.compactionId
      if (event.type === 'compaction/start') {
        this.seams.observe('model-lock', COMPACTION_ID_SEAM, typeof id === 'string')
        if (typeof id === 'string') this.compactions.set(session, id)
      } else if (typeof id === 'string' && this.compactions.get(session) === id) this.compactions.delete(session)
    }, { global: true })
    this.ctx.on('agent/created', async ({ agent }) => { await this.created(agent as unknown as RoutingAgent) })
    this.ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
      const agent = context.agent
      if (agent?.session.header.origin !== 'subagent') return next()
      await this.ready(); const lock = this.requireLock(agent as unknown as RoutingAgent)
      // The host may fix the step's route before assembly and persist the
      // rendered prompt: a step off the lock fails before anything is written.
      // Assembly dispatches nothing, so the kept routes stay: the compaction
      // this step's pre-step may run still summarizes on the route that answered.
      const step = stepRoute((context as { modelSelection?: unknown }).modelSelection)
      if (step !== undefined) {
        try { this.admitStep(agent.id, step, lock) } catch (cause) {
          this.blocked.set(agent.id, (cause as Error).message)
          throw cause
        }
      }
      const assembled = await next()
      return { ...assembled, variables: { ...assembled.variables, ...step ?? lock.selection } }
    }, { prepend: true })
    this.ctx.on('agent/created', ({ agent }): undefined => { this.attachRequestGuard(agent as unknown as RoutingAgent & { ctx: Context }) })
    this.ctx.on('agent/disposed', ({ agent }): undefined => {
      this.requestGuards.get(agent)?.()
      this.requestGuards.delete(agent)
    })
    // HMR may activate while existing children are idle or running. Attach to
    // their next request without cancelling a stream already in progress.
    const registry = this.ctx.get('agents') as { list?(): (RoutingAgent & { ctx: Context })[] } | undefined
    for (const agent of registry?.list?.() ?? []) this.attachRequestGuard(agent)
    const enforcer = this
    this.ctx.on('llm/stream', async function* (options, next) {
      await enforcer.verify(options)
      yield* next()
    }, { prepend: true })
  }
}
