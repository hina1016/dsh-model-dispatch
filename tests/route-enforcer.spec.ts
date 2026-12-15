import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { markAgentLoopRequest } from '@deepseek-ai/dsh-llm'
import { RouteEnforcer, type RoutingAgent } from '../src/route-enforcer.ts'
import { COMPACTION_ID_SEAM, PARENT_MODEL_SEAM, START_PARENT_SEAM, HostSeams } from '../src/host-seams.ts'
import { ANSWERED_ROUTE_REGISTRY_SEAM, ANSWERED_ROUTE_SEAM, answeredRouteDefinition } from '../src/answered-route.ts'
import { memoryLocks } from './route-fixture.ts'
import type { Config, ModelSelectionConfig } from '../src/shared.ts'
const glm = { provider: 'glm', model: 'flash', reasoningEffort: 'max' }
const opus = { provider: 'droid', model: 'opus', reasoningEffort: 'high' }
const step = { provider: 'step', model: 'preview' }
function setup() {
  const agents = new Map<string, RoutingAgent>()
  const headers = new Map<string, RoutingAgent['session']['header']>()
  let main: ModelSelectionConfig | undefined = step
  // The host's live choice for the parent; its creation options are stale.
  const parent: RoutingAgent = { id: 'parent', session: { header: { origin: 'user' } }, options: opus, model: { current: () => main } }
  agents.set(parent.id, parent)
  const locks = memoryLocks()
  const hooks = new Map<string, Function[]>()
  let config: Config = { subagent: { mode: 'custom', selection: glm } }
  const overrides = new Map<string, ModelSelectionConfig>()
  const admit = vi.fn(async (route: ModelSelectionConfig) => {
    if (route.model === 'invalid') throw new Error('Model unavailable')
    return { ...route }
  })
  // Each session's committed events. A registered projection folds them on
  // every read, as the host replays a session's log after a reload or restart.
  const logs = new WeakMap<object, SessionEvent[]>()
  const logOf = (session: object) => { let events = logs.get(session); if (!events) logs.set(session, events = []); return events }
  interface Unit { init(): unknown; apply(state: unknown, event: SessionEvent): unknown }
  // A complete fake host: tests remove one seam to model a changed DSH.
  const services: Record<string, Record<string, unknown>> = {
    subagents: { startActivation() {}, getProvider: (name: string) => name === 'local' ? { continuable: true } : { start() {} } },
    agents: { get: (id: string) => agents.get(id), list: () => [...agents.values()] },
    sessionProjections: { getProjections: () => ({ values: {}, meta: {} }), stateOf: () => { throw new Error('deprecated sessionProjections.stateOf') },
      register: async (unit: Unit) => ({ stateOf: (session: object) => logOf(session).reduce((state, event) => unit.apply(state, event), unit.init()) }) },
    sessionController: { selectModel() {} },
    agentDefaultModel: { saveSelection() {} },
    sessionPersistence: { stat: async (id: string) => headers.has(id) ? { header: headers.get(id) } : undefined },
    llm: { resolveCallConfig: async (route: unknown) => route, listProviders: () => [], listModels: async () => [] },
  }
  const logger = { warn: vi.fn(), info: vi.fn() }
  const ctx = { get: (key: string) => services[key], logger,
    on: (name: string, fn: Function) => { const rows = hooks.get(name) ?? []; rows.push(fn); hooks.set(name, rows); return () => {} },
    effect: (fn: Function) => fn(),
    inject(names: string[], apply: (scope: unknown) => void) {
      if (names.every(name => services[name] !== undefined)) apply({ ...ctx, ...Object.fromEntries(names.map(name => [name, services[name]])) })
    },
  }
  /** Append a committed event to the session's log and hand it to every listener. */
  const commit = (session: object, event: SessionEvent) => {
    logOf(session).push(event)
    for (const hook of hooks.get('session/event') ?? []) hook(session, event)
  }
  /** The model answers: DSH records the route that produced the message. */
  const answer = (session: object, route: { provider: string; model: string }) =>
    commit(session, { type: 'assistant/message', data: { message: { role: 'assistant', content: [], source: { kind: 'model', provider: route.provider, model: route.model } } } })
  const compaction = (session: object, type: 'compaction/start' | 'compaction/end', compactionId = 'c1') => commit(session, { type, data: { compactionId } })
  const seams = new HostSeams(ctx as never)
  const enforcer = new RouteEnforcer(ctx as never, () => config, { ready: async () => {}, get: id => overrides.get(id) }, locks, admit, seams)
  const child = (id = 'child', parentId = parent.id): RoutingAgent => {
    const agent = { id, ctx: new Context(), session: { header: { origin: 'subagent', parentSession: parentId } } }
    agents.set(id, agent); return agent
  }
  const start = async (id = 'child', p = parent, requested = opus) => enforcer.delegate('local', p, requested, async options => {
    const agent = child(id, p.id); await enforcer.created(agent); return { agent, options }
  })
  return { ctx, services, logger, seams, parent, enforcer, locks, overrides, agents, headers, hooks, admit, child, start,
    logOf, commit, answer, compaction,
    setConfig: (value: Config) => { config = value }, setMain: (value: ModelSelectionConfig | undefined) => { main = value } }
}
interface SessionEvent { type: string; data?: unknown }
/** A step request as the agent loop sends it; only such a dispatch ends the routes kept for a prepared step. */
const loopStep = (sessionId: string, route: ModelSelectionConfig) => markAgentLoopRequest({ sessionId, ...route } as never) as never
/** DSH's native summary request: the route's provider and model, no effort, outside the agent loop. */
const summaryOn = (route: { provider: string; model: string }, sessionId = 'child') =>
  ({ sessionId, provider: route.provider, model: route.model, purpose: 'compaction' })
describe('user model authority across child lifetimes', () => {
  it('prioritizes session choice over defaults, machine route and preset effort', async () => {
    const h = setup(); h.overrides.set('parent', step)
    const { options } = await h.start()
    expect(options).toEqual(step); expect(h.locks.get('child')).toMatchObject({ selection: step, source: 'session', conflict: opus })
  })
  it('follows the parent’s live model choice, not its stale creation options', async () => {
    const h = setup(); h.setConfig({}); h.setMain(glm)
    expect((await h.start()).options).toEqual(glm)
    expect(h.locks.get('child')?.source).toBe('follow-main')
  })
  it('blocks follow-main when the parent has no live model choice, never using the tool route', async () => {
    const h = setup(); h.setConfig({})
    expect((await h.start()).options).toEqual(step)
    h.setMain(undefined)
    await expect(h.start('other')).rejects.toThrow('Cannot determine')
  })
  it('reports a parent without a live model choice as a missing seam, pausing only new follow-main starts', async () => {
    const h = setup(); h.setConfig({}); const { agent } = await h.start()
    const model = h.parent.model; delete h.parent.model
    await expect(h.start('other')).rejects.toMatchObject({ code: 'HOST_SEAMS_MISSING', message: expect.stringContaining(PARENT_MODEL_SEAM) })
    expect(h.seams.check('model-lock').missing).toEqual([PARENT_MODEL_SEAM])
    // The child that already holds a lock keeps dispatching.
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    expect((await h.enforcer.status('parent')).error).toContain(PARENT_MODEL_SEAM)
    h.parent.model = model
    expect((await h.start('third')).options).toEqual(step)
    expect(h.seams.check('model-lock').missing).toEqual([])
  })
  it('blocks follow-main with the lock’s reason when reading the parent’s live choice throws', async () => {
    const h = setup(); h.setConfig({})
    h.parent.model = { current: () => { throw new Error('projection failed to apply') } }
    await expect(h.start()).rejects.toMatchObject({ code: 'MAIN_MODEL_UNAVAILABLE' })
  })
  it('sends an explicit empty effort so a child on the parent route cannot inherit the parent effort', async () => {
    const h = setup(); h.overrides.set('parent', step)
    const { options } = await h.start()
    expect(options).toHaveProperty('reasoningEffort', undefined)
  })
  it('does not leak another model’s effort, and revalidates availability on each request', async () => {
    const h = setup(); h.overrides.set('parent', step); const { agent } = await h.start()
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    await expect(h.enforcer.request(agent, { ...step, reasoningEffort: 'high' } as never)).rejects.toThrow('locked to step/preview')
    h.admit.mockRejectedValue(new Error('Removed from catalog'))
    await expect(h.enforcer.request(agent, step as never)).rejects.toThrow('Removed')
  })
  it('keeps existing and nested children locked after the root selection changes', async () => {
    const h = setup(); const { agent } = await h.start(); h.overrides.set('parent', step)
    expect((await h.start('new')).options).toEqual(step)
    expect((await h.start('nested', agent)).options).toEqual(glm)
    expect(h.locks.get('nested')?.source).toBe('inherited-lock')
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    await expect(h.enforcer.request(agent, step as never)).rejects.toThrow('locked to glm/flash')
  })
  it('takes a detached selection snapshot across async admission and concurrent sessions', async () => {
    const h = setup(); const selection = { ...step }; h.overrides.set('parent', selection)
    let release!: () => void
    h.admit.mockImplementationOnce(route => new Promise(resolve => { release = () => resolve(route) }))
    const a = h.start('a'); await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    selection.model = 'changed'; release(); await a
    expect(h.locks.get('a')?.selection).toEqual(step)
    const other = { ...h.parent, id: 'other' }; h.agents.set(other.id, other)
    await Promise.all([h.start('b'), h.start('c', other)])
    expect(h.locks.get('c')?.selection).toEqual(glm)
  })
  it('requires durable lock completion before any child request can be released', async () => {
    const h = setup(); const original = h.locks.set; let release!: () => void
    h.locks.set = async lock => { await new Promise<void>(r => { release = r }); await original(lock) }
    const running = h.start(); await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    await expect(h.enforcer.verify({ sessionId: 'child', ...glm })).rejects.toThrow('lock is required')
    release(); await running; await h.enforcer.verify({ sessionId: 'child', ...glm })
  })
  it('stops creation on disk failure rather than running with inherited Opus', async () => {
    const h = setup(); h.locks.set = async () => { throw new Error('disk full') }
    await expect(h.start()).rejects.toThrow('disk full'); expect(h.locks.get('child')).toBeUndefined()
    await expect(h.enforcer.verify({ sessionId: 'child', ...opus })).rejects.toThrow()
  })
  it('keeps fail-closed guards installed when initialization fails', async () => {
    const h = setup(); h.locks.ready = async () => { throw new Error('Corrupt locks') }
    h.enforcer.installGuards(); await h.enforcer.initialize()
    expect(h.hooks.get('llm/stream')).toHaveLength(1)
    await expect(h.start()).rejects.toThrow('Corrupt locks')
    h.child(); await expect(h.enforcer.verify({ sessionId: 'child', ...opus })).rejects.toThrow('Corrupt locks')
    expect((await h.enforcer.status('child')).health).toBe('blocked')
  })
  it('rejects unverifiable external backends before launching them', async () => {
    const h = setup(); const launch = vi.fn()
    await expect(h.enforcer.delegate('external', h.parent, opus, launch)).rejects.toThrow('cannot guarantee')
    expect(launch).not.toHaveBeenCalled()
  })
  it('keeps one admission and conflict audit when a native entry delegates through another entry', async () => {
    const h = setup()
    await h.enforcer.delegate('local', h.parent, opus, async options => {
      h.overrides.set('parent', step)
      await h.enforcer.delegate('local', h.parent, options, async () => { await h.enforcer.created(h.child()) })
    })
    expect(h.locks.get('child')).toMatchObject({ selection: glm, conflict: opus })
    expect(h.admit).toHaveBeenCalledTimes(1)
  })
  it('rejects invalid user config and unknown modes without a machine fallback', async () => {
    const h = setup(); h.setConfig({ subagent: { mode: 'custom', selection: { provider: 'glm', model: 'invalid' } } })
    await expect(h.start()).rejects.toThrow('unavailable')
    h.setConfig({ subagent: { mode: 'custom' } }); await expect(h.start()).rejects.toThrow('incomplete')
    h.setConfig({ subagent: { mode: 'unknown' } } as never); await expect(h.start()).rejects.toThrow('Unknown')
  })
})
describe('cold and historical children', () => {
  // The host fixes a step's route from the recorded choice before
  // agent/request and rejects a different proposal there.
  const selectable = (agent: RoutingAgent) => Object.assign(agent, { model: { select: vi.fn() } }).model.select
  it('records the confirmed model on a live historical child before its next step', async () => {
    const h = setup(); const agent = h.child(); const select = selectable(agent)
    await h.enforcer.created(agent); expect(select).not.toHaveBeenCalled()
    await h.enforcer.confirm('parent', agent.id, step)
    expect(select).toHaveBeenCalledExactlyOnceWith(step)
  })
  it('records the saved lock on a cold child as it is created again', async () => {
    const h = setup(); await h.start()
    const resumed = h.child(); const select = selectable(resumed)
    await h.enforcer.created(resumed)
    expect(select).toHaveBeenCalledExactlyOnceWith(glm)
  })
  it('attaches to already live historical children on HMR and keeps their context after confirmation', async () => {
    const h = setup(); const child = Object.assign(h.child(), { ctx: new Context() }); const select = selectable(child)
    h.enforcer.installGuards()
    await expect(child.ctx.waterfall('agent/request', {}, async () => opus)).rejects.toThrow('Confirm')
    await h.enforcer.confirm('parent', child.id, step)
    expect(select).toHaveBeenCalledExactlyOnceWith(step)
    expect(await child.ctx.waterfall('agent/request', {}, async () => step)).toEqual(step)
    // A step the host fixed before the lock changed is refused and reported, not rewritten.
    await expect(child.ctx.waterfall('agent/request', {}, async () => opus)).rejects.toThrow('locked to step/preview')
    expect(await h.enforcer.status(child.id)).toMatchObject({ state: 'blocked', error: expect.stringContaining('locked to step/preview') })
  })
  it('refuses a historical child until its human parent confirms a catalog model', async () => {
    const h = setup(); const agent = h.child(); await h.enforcer.created(agent)
    expect((await h.enforcer.status(agent.id)).state).toBe('confirmation-required')
    await expect(h.enforcer.request(agent, opus as never)).rejects.toThrow('Confirm')
    await expect(h.enforcer.confirm('wrong-parent', agent.id, step)).rejects.toThrow('does not belong')
    await h.enforcer.confirm('parent', agent.id, step)
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    expect((await h.enforcer.status(agent.id)).source).toBe('user-confirmed')
    await expect(h.enforcer.confirm('parent', agent.id, opus)).rejects.toThrow('already')
  })
  it('accepts confirmed cold ownership from native persistence and rejects lost identity', async () => {
    const h = setup(); h.headers.set('cold', { origin: 'subagent', parentSession: 'parent' })
    await h.enforcer.confirm('parent', 'cold', glm)
    await h.enforcer.verify({ sessionId: 'cold', ...glm })
    h.headers.set('cold', { origin: 'subagent', parentSession: 'other' })
    await expect(h.enforcer.verify({ sessionId: 'cold', ...glm })).rejects.toThrow('lock is required')
    expect((await h.enforcer.status('cold')).state).toBe('blocked')
  })
  it('uses persisted locks after a new authority starts, independent of current defaults', async () => {
    const h = setup(); await h.start()
    const fresh = new RouteEnforcer(h.ctx as never, () => ({ subagent: { mode: 'custom', selection: opus } }), { ready: async () => {}, get: () => undefined }, h.locks, h.admit, h.seams)
    expect(await fresh.request(h.child(), glm as never)).toEqual(glm)
    await expect(fresh.request(h.child(), opus as never)).rejects.toThrow('locked to glm/flash')
    await fresh.verify({ sessionId: 'child', ...glm })
  })
})
describe('immutable outgoing request boundary', () => {
  it('dispatches zero Opus requests after user locks GLM, including retries and continuation', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const guard = h.hooks.get('llm/stream')![0]!
    const calls = { glm: 0, opus: 0 }
    async function send(route: ModelSelectionConfig) {
      const options = Object.freeze(markAgentLoopRequest({ sessionId: agent.id, ...route } as never))
      const before = { ...options }
      const iterator = guard(options, async function* () { calls[route.model === 'opus' ? 'opus' : 'glm']++; yield { type: 'finish' } })
      for await (const _ of iterator) {}
      expect(options).toEqual(before)
    }
    for (let i = 0; i < 3; i++) {
      await expect(h.enforcer.request(agent, opus as never)).rejects.toThrow('locked to glm/flash')
      await send(await h.enforcer.request(agent, glm as never))
      await expect(send(opus)).rejects.toThrow('Blocked model mismatch')
    }
    expect(calls).toEqual({ glm: 3, opus: 0 })
    expect((await h.enforcer.status(agent.id)).state).toBe('blocked')
    await send(glm)
    expect((await h.enforcer.status(agent.id))).toMatchObject({ state: 'locked', actual: glm, conflict: opus })
  })
  it('refuses effort drift and verifies loop identity without changing the frozen object', async () => {
    const h = setup(); await h.start()
    await expect(h.enforcer.verify(Object.freeze({ sessionId: 'child', ...glm, reasoningEffort: 'high' }))).rejects.toThrow('mismatch')
    await expect(h.enforcer.verify(markAgentLoopRequest({ ...glm } as never))).rejects.toThrow('without session identity')
    await expect(h.enforcer.verify(markAgentLoopRequest({ sessionId: 'unknown', ...glm } as never))).rejects.toThrow('Cannot verify')
    await h.enforcer.verify({ sessionId: 'parent', ...opus })
  })
})
describe('status without a live agent', () => {
  it('reports the saved session override', async () => {
    const h = setup(); h.agents.delete('parent'); h.headers.set('parent', { origin: 'user' }); h.overrides.set('parent', step)
    const s = await h.enforcer.status('parent')
    expect(s).toMatchObject({ state: 'unverified', source: 'session', expected: step }); expect(s.error).toBeUndefined()
  })
  it('falls back to the settings default', async () => {
    const h = setup(); h.agents.delete('parent'); h.headers.set('parent', { origin: 'user' })
    const s = await h.enforcer.status('parent')
    expect(s).toMatchObject({ state: 'unverified', source: 'default', expected: glm }); expect(s.error).toBeUndefined()
  })
  it('reports follow-main without an expected route when no default exists', async () => {
    const h = setup(); h.agents.delete('parent'); h.headers.set('parent', { origin: 'user' }); h.setConfig({})
    const s = await h.enforcer.status('parent')
    expect(s).toMatchObject({ state: 'unverified', source: 'follow-main' }); expect(s.expected).toBeUndefined(); expect(s.error).toBeUndefined()
  })
})

describe('auxiliary compaction route boundary', () => {
  it('allows missing effort only within a native compaction lifecycle, preserving all other checks', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const request = Object.freeze({ sessionId: agent.id, provider: glm.provider, model: glm.model, purpose: 'compaction' as const })
    await expect(h.enforcer.verify(request)).rejects.toThrow('reasoningEffort')
    const emit = (session: unknown, type: string, compactionId = 'c1') => {
      for (const hook of h.hooks.get('session/event') ?? []) hook(session, { type, data: { compactionId } })
    }
    await expect(h.enforcer.verify({ provider: glm.provider, model: glm.model, purpose: 'compaction' })).rejects.toThrow('without session identity')
    emit(agent.session, 'compaction/start')
    await expect(h.enforcer.verify(request)).resolves.toBeUndefined()
    expect((await h.enforcer.status(agent.id)).actual).toEqual({ provider: glm.provider, model: glm.model })
    // One prefix for every mismatch, so callers matching it see compaction blocks too.
    await expect(h.enforcer.verify({ ...request, provider: 'expensive' })).rejects.toThrow(/^Blocked model mismatch in a compaction summary: provider expected/)
    await expect(h.enforcer.verify({ ...request, model: 'opus' })).rejects.toThrow('model')
    await expect(h.enforcer.verify({ ...request, reasoningEffort: 'high' })).rejects.toThrow('reasoningEffort')
    await expect(h.enforcer.verify(markAgentLoopRequest({ ...request } as never))).rejects.toThrow('reasoningEffort')
    await expect(h.enforcer.verify({ ...request, sessionId: 'unknown' })).rejects.toThrow('Cannot verify')
    emit(agent.session, 'compaction/end', 'other')
    await expect(h.enforcer.verify(request)).resolves.toBeUndefined()
    emit(agent.session, 'compaction/end')
    await expect(h.enforcer.verify(request)).rejects.toThrow('reasoningEffort')
    await h.enforcer.verify({ sessionId: agent.id, ...glm })
    expect((await h.enforcer.status(agent.id))).toMatchObject({ state: 'locked', actual: glm })
  })
  it('does not use another child’s compaction to relax effort or ownership', async () => {
    const h = setup(); const a = (await h.start()).agent; const b = (await h.start('b')).agent; h.enforcer.installGuards()
    for (const hook of h.hooks.get('session/event') ?? []) hook(a.session, { type: 'compaction/start', data: { compactionId: 'c1' } })
    await expect(h.enforcer.verify({ sessionId: b.id, provider: glm.provider, model: glm.model, purpose: 'compaction' })).rejects.toThrow()
    a.session.header.parentSession = 'foreign'
    await expect(h.enforcer.verify({ sessionId: a.id, provider: glm.provider, model: glm.model, purpose: 'compaction' })).rejects.toThrow('lock is required')
  })
})
describe('unverified saved route status', () => {
  it('diagnoses missing sessions without claiming a ready route', async () => {
    const h = setup()
    expect(await h.enforcer.status('does-not-exist')).toMatchObject({ health: 'ready', state: 'missing', error: expect.stringContaining('does not exist') })
  })
  it('validates saved route availability even without a live agent', async () => {
    const h = setup(); h.agents.delete('parent'); h.headers.set('parent', { origin: 'user' })
    h.overrides.set('parent', { provider: 'glm', model: 'invalid' })
    expect(await h.enforcer.status('parent')).toMatchObject({ state: 'blocked', error: 'Model unavailable' })
    h.overrides.set('parent', step)
    expect(await h.enforcer.status('parent')).toMatchObject({ state: 'unverified', expected: step })
  })
})
describe('model lock host seams', () => {
  it('pauses delegation and child requests while a start seam is missing, keeps main requests, and resumes without restart', async () => {
    const h = setup(); const { agent } = await h.start()
    const entries = h.services.subagents!; const saved = { ...entries }
    delete entries.startActivation
    const launch = vi.fn()
    await expect(h.enforcer.delegate('local', h.parent, opus, launch)).rejects.toThrow('subagents.startActivation')
    expect(launch).not.toHaveBeenCalled()
    await expect(h.enforcer.request(agent, opus as never)).rejects.toThrow('subagents.startActivation')
    await expect(h.enforcer.verify({ sessionId: agent.id, ...glm })).rejects.toThrow('host seams')
    await h.enforcer.verify({ sessionId: 'parent', ...opus })
    expect(await h.enforcer.status(agent.id)).toMatchObject({ state: 'blocked', seams: [
      { capability: 'model-lock', missing: ['subagents.startActivation'], mismatched: [] }] })
    Object.assign(entries, saved)
    await h.enforcer.verify({ sessionId: agent.id, ...glm })
    const status = await h.enforcer.status(agent.id)
    expect(status.state).toBe('locked'); expect(status.seams).toBeUndefined()
  })
  it('stops a start whose request names no parent without pausing children that already hold a lock', async () => {
    const h = setup(); const { agent } = await h.start()
    expect(() => h.enforcer.admitStart(false)).toThrow(/Subagent dispatch is paused.*subagents\.startActivation spec\.parent/)
    await expect(h.enforcer.request(agent, glm as never)).resolves.toMatchObject({ provider: glm.provider, model: glm.model })
    await expect(h.enforcer.verify({ sessionId: agent.id, ...glm })).resolves.toBeUndefined()
    expect(await h.enforcer.status(agent.id)).toMatchObject({ state: 'locked', seams: [{ capability: 'model-lock', missing: [START_PARENT_SEAM], mismatched: [] }] })
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringContaining(START_PARENT_SEAM))
    h.enforcer.admitStart(true)
    expect((await h.enforcer.status(agent.id)).seams).toBeUndefined()
    expect((await h.start('next')).options).toEqual(glm)
  })
  it('keeps the compaction effort check strict on unexpected compaction data, reports it, and keeps delegating', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const request = Object.freeze({ sessionId: agent.id, provider: glm.provider, model: glm.model, purpose: 'compaction' as const })
    const emit = (data: unknown) => { for (const hook of h.hooks.get('session/event') ?? []) hook(agent.session, { type: 'compaction/start', data }) }
    emit({})
    await expect(h.enforcer.verify(request)).rejects.toThrow('reasoningEffort')
    emit(undefined)
    await expect(h.enforcer.verify(request)).rejects.toThrow('reasoningEffort')
    // The rejected request marks this child; the report explains the stricter check.
    expect(await h.enforcer.status(agent.id)).toMatchObject({ state: 'blocked', seams: [{ capability: 'model-lock', missing: [], mismatched: [COMPACTION_ID_SEAM] }] })
    expect((await h.start('next')).options).toEqual(glm)
    emit({ compactionId: 'c2' })
    await expect(h.enforcer.verify(request)).resolves.toBeUndefined()
    const status = await h.enforcer.status(agent.id)
    expect(status.state).toBe('locked'); expect(status.seams).toBeUndefined()
  })
  it('logs a degraded capability once per change in its missing seams', async () => {
    const h = setup(); const llm = h.services.llm!; const resolve = llm.resolveCallConfig
    delete llm.resolveCallConfig
    for (let i = 0; i < 3; i++) await h.enforcer.status('parent')
    expect(h.logger.warn).toHaveBeenCalledTimes(1)
    expect(String(h.logger.warn.mock.calls[0]![0])).toContain('llm.resolveCallConfig')
    llm.resolveCallConfig = resolve; await h.enforcer.status('parent'); await h.enforcer.status('parent')
    expect(h.logger.info).toHaveBeenCalledTimes(1); expect(h.logger.warn).toHaveBeenCalledTimes(1)
  })
})
describe('native child model choices', () => {
  const user = { kind: 'user' }
  it('replaces the lock with the user’s choice before the host records it', async () => {
    const h = setup(); const { agent } = await h.start(); const before = h.locks.get('child')!
    const run = vi.fn(async (selection: ModelSelectionConfig) => {
      expect(h.locks.get('child')?.selection).toEqual(step)
      return selection
    })
    expect(await h.enforcer.select('child', step, user, run)).toEqual(step)
    expect(h.locks.get('child')).toMatchObject({ selection: step, source: 'user-confirmed', parentId: 'parent' })
    expect(h.locks.get('child')?.revision).not.toBe(before.revision)
    expect(h.locks.get('child')).not.toHaveProperty('conflict')
    await h.enforcer.verify(loopStep('child', step))
    await expect(h.enforcer.verify({ sessionId: 'child', ...glm })).rejects.toThrow('mismatch')
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
  })
  it('records the adapter’s effective effort for both the lock and the host', async () => {
    const h = setup(); await h.start()
    h.admit.mockImplementationOnce(async route => ({ ...route, reasoningEffort: 'max' }))
    const run = vi.fn(async (selection: ModelSelectionConfig) => selection)
    await h.enforcer.select('child', step, user, run)
    expect(run).toHaveBeenCalledWith({ ...step, reasoningEffort: 'max' })
    expect(h.locks.get('child')?.selection).toEqual({ ...step, reasoningEffort: 'max' })
  })
  it('lets the user’s choice confirm a historical child', async () => {
    const h = setup(); const agent = h.child(); await h.enforcer.created(agent)
    expect((await h.enforcer.status('child')).state).toBe('confirmation-required')
    await h.enforcer.select('child', step, user, async selection => selection)
    expect(await h.enforcer.status('child')).toMatchObject({ state: 'locked', expected: step, source: 'user-confirmed' })
  })
  it('lets a step the running child prepared before the choice finish on its route, until the child moves on', async () => {
    const h = setup(); const { agent } = await h.start()
    await h.enforcer.select('child', step, user, async selection => selection)
    // The host keeps the prepared step on GLM: its request and stream pass.
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    await h.enforcer.verify({ sessionId: 'child', ...glm })
    await expect(h.enforcer.verify({ sessionId: 'child', ...opus })).rejects.toThrow('mismatch')
    // The first dispatch on the new lock ends the allowance.
    await h.enforcer.verify(loopStep('child', step))
    await expect(h.enforcer.verify({ sessionId: 'child', ...glm })).rejects.toThrow('mismatch')
    await expect(h.enforcer.request(agent, glm as never)).rejects.toThrow('locked to step/preview')
  })
  it('keeps each route a running step may hold across quick successive choices', async () => {
    const h = setup(); const { agent } = await h.start()
    await h.enforcer.select('child', opus, user, async selection => selection)
    await h.enforcer.select('child', step, user, async selection => selection)
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    expect(await h.enforcer.request(agent, opus as never)).toEqual(opus)
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    await expect(h.enforcer.request(agent, glm as never)).rejects.toThrow('locked to step/preview')
  })
  it('checks the step’s route at assembly, before the host writes the rendered prompt', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const assemble = h.hooks.get('system-prompt/assemble')!.at(-1)!
    const next = vi.fn(async () => ({ sections: [], variables: { cwd: '/w' } }))
    expect(await assemble({}, { agent, modelSelection: glm }, next)).toEqual({ sections: [], variables: { cwd: '/w', ...glm } })
    next.mockClear()
    await expect(assemble({}, { agent, modelSelection: opus }, next)).rejects.toThrow('locked to glm/flash')
    expect(next).not.toHaveBeenCalled()
    expect((await h.enforcer.status('child')).state).toBe('blocked')
    // A host that fixes no route before assembly gets the lock's.
    expect(await assemble({}, { agent }, next)).toMatchObject({ variables: { cwd: '/w', ...glm } })
    // After the user's choice, a step prepared on the old route assembles with it.
    await h.enforcer.select('child', step, user, async selection => selection)
    expect(await assemble({}, { agent, modelSelection: glm }, next)).toMatchObject({ variables: glm })
    expect(await assemble({}, { agent, modelSelection: step }, next)).toMatchObject({ variables: step })
  })
  it('restores the previous lock when the host refuses the choice, and keeps it when the outcome is unconfirmed', async () => {
    const h = setup(); await h.start(); const before = h.locks.get('child')
    await expect(h.enforcer.select('child', step, user, async () => { throw new Error('route rejected') })).rejects.toThrow('route rejected')
    expect(h.locks.get('child')).toEqual(before)
    const unconfirmed = Object.assign(new Error('durability unknown'), { code: 'PERSISTENCE_UNCONFIRMED' })
    await expect(h.enforcer.select('child', step, user, async () => { throw unconfirmed })).rejects.toThrow('durability')
    expect(h.locks.get('child')?.selection).toEqual(step)
    const fresh = h.child('fresh'); await h.enforcer.created(fresh)
    await expect(h.enforcer.select('fresh', step, user, async () => { throw new Error('child unavailable') })).rejects.toThrow('unavailable')
    expect(h.locks.get('fresh')).toBeUndefined()
  })
  it('takes one choice per child at a time, so two refused choices leave the lock the user had', async () => {
    const h = setup(); const { agent } = await h.start(); const before = h.locks.get('child')
    let releaseFirst!: () => void; const firstGate = new Promise<void>(resolve => { releaseFirst = resolve })
    let releaseSecond!: () => void; const secondGate = new Promise<void>(resolve => { releaseSecond = resolve })
    const secondRun = vi.fn(async () => { await secondGate; throw new Error('still pending') })
    const first = h.enforcer.select('child', step, user, async () => { await firstGate; throw new Error('pending input') })
    const second = h.enforcer.select('child', opus, user, secondRun)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(secondRun).not.toHaveBeenCalled()
    releaseFirst()
    await expect(first).rejects.toThrow('pending input')
    releaseSecond()
    await expect(second).rejects.toThrow('still pending')
    expect(secondRun).toHaveBeenCalledOnce()
    expect(h.locks.get('child')).toEqual(before)
    await expect(h.enforcer.request(agent, step as never)).rejects.toThrow('locked to glm/flash')
    await expect(h.enforcer.request(agent, opus as never)).rejects.toThrow('locked to glm/flash')
  })
  it('reports the host’s reason and fails closed when the refused choice’s lock cannot be restored', async () => {
    const h = setup(); const { agent } = await h.start()
    const replace = h.locks.replace; let calls = 0
    h.locks.replace = async (...args: Parameters<typeof replace>) => {
      if (++calls === 2) throw new Error('disk full')
      return replace(...args)
    }
    await expect(h.enforcer.select('child', step, user, async () => { throw new Error('route rejected') })).rejects.toThrow('route rejected')
    expect(h.logger.warn).toHaveBeenCalledWith(expect.stringContaining('cannot restore'), expect.objectContaining({ message: 'disk full' }))
    // The child stays on GLM and the lock on the refused choice: no step runs until the user chooses again.
    await expect(h.enforcer.request(agent, glm as never)).rejects.toThrow('locked to step/preview')
  })
  it('keeps a prepared step’s route while the new lock is still being written', async () => {
    const h = setup(); const { agent } = await h.start()
    // Like the lock file, memory changes only once the write finishes.
    const replace = h.locks.replace
    let commit!: () => void; const written = new Promise<void>(resolve => { commit = resolve })
    h.locks.replace = async (...args: Parameters<typeof replace>) => { await written; return replace(...args) }
    const choice = h.enforcer.select('child', step, user, async selection => selection)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    await h.enforcer.verify({ sessionId: 'child', ...glm })
    commit(); await choice
    // The same step's stream and its retry still pass under the new lock.
    await h.enforcer.verify({ sessionId: 'child', ...glm })
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    // The first dispatch on the new lock ends the allowance.
    await h.enforcer.verify(loopStep('child', step))
    await expect(h.enforcer.verify({ sessionId: 'child', ...glm })).rejects.toThrow('mismatch')
  })
  it('leaves a child the host resumes during an unconfirmed choice on the route the host records', async () => {
    const h = setup(); const { agent } = await h.start()
    const select = vi.fn(); agent.model = { select }
    // The host resumes the child to apply the choice, then refuses it.
    await expect(h.enforcer.select('child', step, user, async () => { await h.enforcer.created(agent); throw new Error('cancelled') })).rejects.toThrow('cancelled')
    expect(select).not.toHaveBeenCalled()
    expect(h.locks.get('child')?.selection).toEqual(glm)
    // An accepted choice is recorded by the host; a later resume aligns to the new lock.
    await h.enforcer.select('child', step, user, async selection => { await h.enforcer.created(agent); return selection })
    expect(select).not.toHaveBeenCalled()
    await h.enforcer.created(agent)
    expect(select).toHaveBeenCalledExactlyOnceWith(step)
  })
  it('checks a step against the lock in force when a refused choice rolls it back during admission', async () => {
    const h = setup(); const { agent } = await h.start()
    let refuse!: () => void; const refused = new Promise<void>(resolve => { refuse = resolve })
    const choice = h.enforcer.select('child', opus, user, async () => { await refused; throw new Error('cancelled') })
    await new Promise(resolve => setTimeout(resolve, 0))
    // The step's request reads the pending lock; the host refuses the choice while that lock is admitted.
    let admitted!: () => void; const admission = new Promise<void>(resolve => { admitted = resolve })
    h.admit.mockImplementationOnce(async route => { await admission; return { ...route } })
    const request = h.enforcer.request(agent, glm as never)
    await new Promise(resolve => setTimeout(resolve, 0))
    refuse(); await expect(choice).rejects.toThrow('cancelled')
    admitted()
    expect(await request).toEqual(glm)
  })
  it('keeps a prepared step’s route when a compaction summary matches the new lock without effort', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const high = { ...glm, reasoningEffort: 'high' }
    await h.enforcer.select('child', high, user, async selection => selection)
    for (const hook of h.hooks.get('session/event') ?? []) hook(agent.session, { type: 'compaction/start', data: { compactionId: 'c1' } })
    await h.enforcer.verify({ sessionId: agent.id, provider: glm.provider, model: glm.model, purpose: 'compaction' })
    // The step prepared on max effort retries after the summary.
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    await h.enforcer.verify(loopStep(agent.id, glm))
    // A step on the new lock ends the allowance.
    await h.enforcer.verify(loopStep(agent.id, high))
    await expect(h.enforcer.request(agent, glm as never)).rejects.toThrow('locked to glm/flash · high')
  })
  it('keeps a kept route through the next step’s assembly, so that step’s pre-step compaction can still summarize on it', async () => {
    // No answer is logged, so only the kept route can let the summary through.
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    const assemble = h.hooks.get('system-prompt/assemble')!.at(-1)!
    await h.enforcer.select('child', step, user, async selection => selection)
    // The host fixes the next step on the new lock and assembles it; nothing is dispatched yet.
    await assemble({}, { agent, modelSelection: step }, async () => ({ sections: [], variables: {} }))
    h.compaction(agent.session, 'compaction/start')
    await h.enforcer.verify(summaryOn(glm))
    h.compaction(agent.session, 'compaction/end')
    // The step's request on the new lock ends the kept route.
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    h.compaction(agent.session, 'compaction/start', 'c2')
    await expect(h.enforcer.verify(summaryOn(glm))).rejects.toThrow('in a compaction summary')
    await expect(assemble({}, { agent, modelSelection: glm }, async () => ({ sections: [], variables: {} }))).rejects.toThrow('locked to step/preview')
  })
  it('puts back the routes kept for a prepared step when writing a new choice fails', async () => {
    const h = setup(); const { agent } = await h.start()
    await h.enforcer.select('child', step, user, async selection => selection)
    const replace = h.locks.replace
    h.locks.replace = async () => { throw new Error('disk full') }
    await expect(h.enforcer.select('child', opus, user, async selection => selection)).rejects.toThrow('disk full')
    h.locks.replace = replace
    // GLM is kept only for the step prepared before the first choice, until the child moves on.
    expect(await h.enforcer.request(agent, glm as never)).toEqual(glm)
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    await expect(h.enforcer.request(agent, glm as never)).rejects.toThrow('locked to step/preview')
  })
  it('refuses a model-authored change and a choice the catalog does not admit', async () => {
    const h = setup(); await h.start(); const run = vi.fn(async (selection: ModelSelectionConfig) => selection)
    const ancestor = { kind: 'ancestor', agent: h.parent }
    await expect(h.enforcer.select('child', step, ancestor, run)).rejects.toThrow('Only the user')
    await expect(h.enforcer.select('child', { provider: 'glm', model: 'invalid' }, user, run)).rejects.toThrow('unavailable')
    expect(run).not.toHaveBeenCalled(); expect(h.locks.get('child')?.selection).toEqual(glm)
    await h.enforcer.select('child', glm, ancestor, run)
    expect(run).toHaveBeenCalledExactlyOnceWith(glm)
  })
  it('passes choices for sessions that are not children through untouched', async () => {
    const h = setup(); const run = vi.fn(async (selection: ModelSelectionConfig) => selection)
    await h.enforcer.select('parent', opus, user, run)
    expect(run).toHaveBeenCalledExactlyOnceWith(opus); expect(h.locks.get('parent')).toBeUndefined()
  })
})
describe('native compaction on the route of the latest answer', () => {
  const user = { kind: 'user' }
  it('lets a summary after the user’s choice use the route that answered last, once the kept route is gone', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    h.answer(agent.session, glm)
    await h.enforcer.select('child', step, user, async selection => selection)
    // The step on the new lock ends the kept route; its context overflows and DSH summarizes.
    expect(await h.enforcer.request(agent, step as never)).toEqual(step)
    h.compaction(agent.session, 'compaction/start')
    await h.enforcer.verify(summaryOn(glm))
    expect((await h.enforcer.status('child'))).toMatchObject({ state: 'locked', expected: step, actual: { provider: glm.provider, model: glm.model } })
    // Steps stay on the lock.
    await expect(h.enforcer.verify(loopStep('child', glm))).rejects.toThrow('Blocked model mismatch')
    await h.enforcer.verify(loopStep('child', step))
  })
  it('lets that summary through after a restart, when the routes kept in memory are gone', async () => {
    const h = setup(); const { agent } = await h.start()
    h.answer(agent.session, glm)
    await h.enforcer.select('child', step, user, async selection => selection)
    // A new process: the lock comes from disk and the session log replays the answer.
    const fresh = new RouteEnforcer(h.ctx as never, () => ({}), { ready: async () => {}, get: () => undefined }, h.locks, h.admit, h.seams)
    fresh.installGuards(); await fresh.initialize()
    h.compaction(agent.session, 'compaction/start')
    await fresh.verify(summaryOn(glm))
    await expect(fresh.status('child')).resolves.toMatchObject({ state: 'locked', expected: step })
    await expect(fresh.verify(loopStep('child', glm))).rejects.toThrow('Blocked model mismatch')
    await expect(fresh.request(agent, glm as never)).rejects.toThrow('locked to step/preview')
  })
  it('lets a fork child summarize on the route of the latest answer it inherited, and on no earlier one', async () => {
    const h = setup(); const { agent } = await h.start()
    // The inherited history, logged before the plugin loaded: the parent answered on Opus, then on Step.
    h.answer(agent.session, opus); h.answer(agent.session, step)
    h.enforcer.installGuards()
    h.compaction(agent.session, 'compaction/start')
    await h.enforcer.verify(summaryOn(step))
    await expect(h.enforcer.verify(summaryOn(opus))).rejects.toThrow(/^Blocked model mismatch in a compaction summary: provider expected "glm"/)
    // The lock's own route keeps its native allowance.
    await h.enforcer.verify(summaryOn(glm))
  })
  it('keeps the route of the latest answer blocked for steps, other routes, explicit effort, and outside the child’s open compaction', async () => {
    const h = setup(); const { agent } = await h.start(); await h.start('b'); h.enforcer.installGuards()
    h.answer(agent.session, step)
    const summary = summaryOn(step)
    await expect(h.enforcer.verify(summary)).rejects.toThrow('in a compaction summary')
    // Another child's compaction does not open this one's, nor does the route carry over to it.
    h.compaction(h.agents.get('b')!.session, 'compaction/start')
    await expect(h.enforcer.verify(summary)).rejects.toThrow('in a compaction summary')
    await expect(h.enforcer.verify(summaryOn(step, 'b'))).rejects.toThrow('in a compaction summary')
    h.compaction(agent.session, 'compaction/start')
    await h.enforcer.verify(summary)
    // DSH's summary request carries no effort; any explicit effort is checked against the lock.
    await expect(h.enforcer.verify({ ...summary, reasoningEffort: 'max' })).rejects.toThrow('in a compaction summary: provider expected')
    await expect(h.enforcer.verify({ ...summary, reasoningEffort: 'high' })).rejects.toThrow('Blocked model mismatch')
    // A step on that route, or a request without the compaction purpose.
    await expect(h.enforcer.verify(markAgentLoopRequest({ ...summary } as never))).rejects.toThrow('Blocked model mismatch')
    await expect(h.enforcer.verify({ sessionId: 'child', provider: step.provider, model: step.model })).rejects.toThrow('Blocked model mismatch')
    await expect(h.enforcer.request(agent, step as never)).rejects.toThrow('locked to glm/flash')
    // Any other provider or model.
    await expect(h.enforcer.verify({ ...summary, provider: opus.provider })).rejects.toThrow('in a compaction summary')
    await expect(h.enforcer.verify({ ...summary, model: opus.model })).rejects.toThrow('in a compaction summary')
    // A newer answer moves the route.
    h.answer(agent.session, opus)
    await expect(h.enforcer.verify(summary)).rejects.toThrow('in a compaction summary')
    await h.enforcer.verify(summaryOn(opus))
    h.compaction(agent.session, 'compaction/end')
    await expect(h.enforcer.verify(summaryOn(opus))).rejects.toThrow('in a compaction summary')
  })
  it('reports an answer whose route cannot be read and lets no earlier route stand in for it', async () => {
    const h = setup(); const { agent } = await h.start(); h.enforcer.installGuards()
    h.answer(agent.session, step)
    // A log replayed after a restart: no listener saw this answer arrive.
    h.logOf(agent.session).push({ type: 'assistant/message', data: { message: { role: 'assistant', content: [], source: { kind: 'model' } } } })
    h.compaction(agent.session, 'compaction/start')
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
    expect(h.seams.check('model-lock')).toEqual({ capability: 'model-lock', missing: [], mismatched: [ANSWERED_ROUTE_SEAM] })
    // The lock keeps working.
    await h.enforcer.verify(summaryOn(glm))
    await h.enforcer.verify(loopStep('child', glm))
    // A readable answer clears the report; a live unreadable one reports it at once.
    h.answer(agent.session, step)
    expect(h.seams.check('model-lock').mismatched).toEqual([])
    await h.enforcer.verify(summaryOn(step))
    h.commit(agent.session, { type: 'assistant/message', data: { message: { source: { kind: 'model', provider: step.provider } } } })
    expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_SEAM])
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
  })
  it('reports a projection the host cannot register and checks summaries strictly', async () => {
    const h = setup(); delete h.services.sessionProjections!.register
    const { agent } = await h.start(); h.enforcer.installGuards()
    expect(h.seams.check('model-lock')).toEqual({ capability: 'model-lock', missing: [], mismatched: [ANSWERED_ROUTE_REGISTRY_SEAM] })
    h.answer(agent.session, step); h.compaction(agent.session, 'compaction/start')
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
    await h.enforcer.verify(summaryOn(glm))
    // A registration the host refuses is logged and reported the same way.
    const other = setup(); other.services.sessionProjections!.register = async () => { throw new Error('state version conflict') }
    other.enforcer.installGuards(); await new Promise(resolve => setTimeout(resolve, 0))
    expect(other.logger.warn).toHaveBeenCalledWith(expect.stringContaining('answered-route'), expect.objectContaining({ message: 'state version conflict' }))
    expect(other.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
  })
  it('reports the projection at the first blocked summary when the host has no sessionProjections service', async () => {
    const h = setup(); delete h.services.sessionProjections
    const { agent } = await h.start(); h.enforcer.installGuards()
    // Nothing to register with yet: only a summary that needs the route shows the loss.
    expect(h.seams.check('model-lock').mismatched).toEqual([])
    h.answer(agent.session, step); h.compaction(agent.session, 'compaction/start')
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
    expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
    await h.enforcer.verify(summaryOn(glm))
  })
  it('stops reading the projection when its sessionProjections scope ends, also before the registration settles', async () => {
    const h = setup()
    // cordis runs the inject callback again whenever the service returns, and disposes its effects when it goes.
    const disposers: Array<() => void> = []
    const inject = h.ctx.inject
    const provide = () => inject(['sessionProjections'], scope => answered(scope))
    let answered: (scope: unknown) => void = () => {}
    h.ctx.inject = (names: string[], apply: (scope: unknown) => void) => {
      if (names.join() !== 'sessionProjections') return inject(names, apply)
      answered = scope => apply({ ...scope as object, effect: (fn: () => () => void) => { disposers.push(fn()) } })
      provide()
    }
    const end = () => { for (const dispose of disposers.splice(0)) dispose() }
    const settle = () => new Promise(resolve => setTimeout(resolve, 0))
    const { agent } = await h.start(); h.enforcer.installGuards()
    h.answer(agent.session, step); h.compaction(agent.session, 'compaction/start')
    // The service leaves before the host settles the registration: its late handle is never read.
    end(); await settle()
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
    expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
    provide(); await settle()
    await h.enforcer.verify(summaryOn(step))
    expect(h.seams.check('model-lock').mismatched).toEqual([])
    // Once the scope ends, the old handle is not read either.
    end()
    await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
    provide(); await settle()
    await h.enforcer.verify(summaryOn(step))
  })
  it('reads no route from a projection state of another shape or a read that throws, and reports it', async () => {
    const states = [() => ({ provider: step.provider }), () => ({ provider: step.provider, model: 7 }), () => 'step/preview', () => { throw new Error('session closed') }]
    for (const stateOf of states) {
      const h = setup(); h.services.sessionProjections!.register = async () => ({ stateOf })
      const { agent } = await h.start(); h.enforcer.installGuards(); await new Promise(resolve => setTimeout(resolve, 0))
      expect(h.seams.check('model-lock').mismatched).toEqual([])
      h.answer(agent.session, step); h.compaction(agent.session, 'compaction/start')
      await expect(h.enforcer.verify(summaryOn(step))).rejects.toThrow('in a compaction summary')
      expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
      await h.enforcer.verify(summaryOn(glm))
    }
  })
})
describe('answered route projection', () => {
  const answer = (source: unknown) => ({ type: 'assistant/message', data: { message: { role: 'assistant', content: [], source } } })
  it('folds the provider and model of the latest answer, keeping the same state while they stay the same', () => {
    const unit = answeredRouteDefinition
    let state = unit.init()
    expect(state).toBeNull()
    state = unit.apply(state, answer({ kind: 'model', ...glm }))
    expect(state).toEqual({ provider: glm.provider, model: glm.model })
    expect(unit.apply(state, answer({ kind: 'model', provider: glm.provider, model: glm.model, replayState: {} }))).toBe(state)
    for (const event of [{ type: 'user/message', data: {} }, { type: 'request/header', data: { header: { config: opus } } }, { type: 'model/selection', data: opus }]) {
      expect(unit.apply(state, event)).toBe(state)
    }
    for (const source of [undefined, { kind: 'model' }, { kind: 'model', provider: '', model: 'flash' }, { kind: 'model', provider: 'glm', model: 7 }]) {
      expect(unit.apply(state, answer(source))).toBe(false)
    }
    expect(unit.apply(false, answer({ kind: 'model', ...step }))).toEqual(step)
    for (const value of [null, false, { provider: 'glm', model: 'flash' }]) expect(unit.stateSchema.parse(value)).toEqual(value)
    expect(() => unit.stateSchema.parse({ provider: 'glm' })).toThrow()
    expect(() => unit.stateSchema.parse({ provider: 'glm', model: 'flash', reasoningEffort: 'max' })).toThrow()
  })
})
describe('host default child route', () => {
  it('does not report the route the host fills in for a call without one as a model’s request', async () => {
    const h = setup(); h.services.subagentModelSelection = { defaultRoute: () => ({ provider: opus.provider, model: opus.model }) }
    await h.start('a', h.parent, { provider: opus.provider, model: opus.model } as never)
    expect(h.locks.get('a')).not.toHaveProperty('conflict')
    await h.start('b', h.parent, opus)
    expect(h.locks.get('b')).toMatchObject({ conflict: opus })
    delete h.services.subagentModelSelection
    await h.start('c', h.parent, { provider: opus.provider, model: opus.model } as never)
    expect(h.locks.get('c')).toMatchObject({ conflict: { provider: opus.provider, model: opus.model } })
  })
})
