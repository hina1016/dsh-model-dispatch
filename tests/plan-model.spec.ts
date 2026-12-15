import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import {
  BOUNDARY_HANDLE_WAIT_MS, CREATED_SWITCH_WAIT_MS, installPlanModelSwitch, PLAN_MAINS_FILE, PLAN_MAINS_LOAD_ERRORS, type PlanMainStore,
} from '../src/plan-model.ts'
import { SessionOverrideStore } from '../src/session-overrides.ts'
import { planBoundaryDefinition } from '../src/plan-boundary.ts'
import { ANSWERED_ROUTE_REGISTRY_SEAM, AnsweredRoutes } from '../src/answered-route.ts'
import {
  HostSeams, PLAN_APPROVED_SEAM, PLAN_BOUNDARY_SEAM, PLAN_DISPATCH_SEAM, PLAN_DONE_SEAM, PLAN_EXECUTE_SEAM, PLAN_SELECTION_SEAM, PLAN_STATE_SEAM,
} from '../src/host-seams.ts'
import { sameSelection, type Config, type ModelSelectionConfig } from '../src/shared.ts'

const smart = { provider: 'step', model: 'step-model' }
const main = { provider: 'droid', model: 'sonnet', reasoningEffort: 'high' }
const quiet = { warn() {}, info() {} }
/** Calls to the registry-level `stateOf`, which the host deprecates; the fake host throws on each. */
let legacyReads = 0
afterEach(() => {
  const reads = legacyReads
  legacyReads = 0
  expect(reads, 'read host projections through getProjections and the boundary handle').toBe(0)
})
/** The units the fake registry holds, in registration order. */
const REGISTERED = ['modelSelection', 'plan'] as const
/**
 * A root session as the host runs it: each step fixes its route from the
 * session's model choice before prompt assembly, and its request may not
 * change it, so a choice recorded during assembly applies from the next step.
 * `without` drops optional host services before the switch installs.
 */
function setup(config: Config = { planPlanning: { mode: 'custom', selection: smart } }, isolated = false, store?: PlanMainStore, without: string[] = []) {
  const events = new Context()
  // A fork, a side chat or a restore makes a new Session object over the log.
  let session = { header: { id: 's1', origin: undefined as string | undefined, parentSession: undefined as string | undefined } }
  // Like the host's agent loop, opening a turn logs turn/start and closing it turn/end.
  let inTurn = false
  let turns = 0
  const turn = {
    get open() { return inTurn },
    set open(value: boolean) {
      if (value === inTurn) return
      inTurn = value
      if (value) log('turn/start', { turn: ++turns })
      else log('turn/end', { turn: turns, reason: { kind: 'completed' } })
    },
  }
  const agentOf = (id: string) => ({ id, session, options: { ...main }, get status() { return turn.open ? 'running' : 'idle' } })
  let agent = agentOf('s1')
  const warnings: unknown[][] = []
  const recorder = { warn: (...args: unknown[]) => { warnings.push(args) }, info() {} }
  // How the host settles a command; tests change it to model a changed DSH.
  // `unknown` drops /plan from the registry: the line then runs no command.
  const shape = { result: (execution: any): unknown => execution, done: (data: any): unknown => data, unknown: false }
  let attachmentsAdmitted: Promise<void> = Promise.resolve()
  // The logged plan state with the host projection's `wanted`, and the
  // selection the host holds in memory until its next accepted step (`pending`).
  const plan = { active: false, wanted: null as boolean | null, pending: undefined as boolean | undefined }
  let running: { commandId: string; wanted: boolean } | null = null
  let inboxStart = 0
  /** The host's inbox splice of one message for the next step. */
  const splice = (kind: string, content: unknown[]) => log('agent/inbox/spliced', { target: 'next-step', start: inboxStart++, inserted: [{ role: 'user', content, source: { kind } }] })
  const projected = { lastUsed: main as ModelSelectionConfig | null, pending: null as ModelSelectionConfig | null }
  // The session's model choice: what the host fixes for the next step.
  const selected = { current: main as ModelSelectionConfig }
  const values = new Map<string, ModelSelectionConfig>()
  const mains: PlanMainStore = store ?? { get: (id: string) => values.get(id), async set(id: string, value: ModelSelectionConfig | undefined) { if (value) values.set(id, { ...value }); else values.delete(id) } }
  let boundary = planBoundaryDefinition.init()
  const calls: ModelSelectionConfig[] = []
  let admission: Promise<void> = Promise.resolve()
  /** Append one event: fold the projections, then publish it to listeners at once. */
  const log = (type: string, data: any) => {
    boundary = planBoundaryDefinition.apply(boundary, { type, data })
    if (type === 'command/run' && data.name === 'plan' && data.args !== undefined) running = { commandId: data.commandId, wanted: data.args.trim() !== 'off' }
    if (type === 'command/done' && running?.commandId === data.commandId) {
      plan.wanted = data.kind === 'success' && running.wanted !== plan.active ? running.wanted : null
      running = null
    }
    if (type === 'plan/mode') { plan.active = data.active; plan.wanted = null }
    events.emit('session/event', session as never, { type, data } as never)
  }
  // How the registry serves the host's units and the switch's boundary; tests
  // change it to model a changed DSH. `view` reshapes a client view (undefined
  // drops it, as for a unit without one), `cut` reshapes a whole cut,
  // `stopped` holds what a unit's fold threw, and `handle` settles each
  // registration on the registry.
  const served = {
    unregistered: new Set<string>(),
    stopped: new Map<string, unknown>(),
    view: (_key: string, value: unknown): unknown => value,
    cut: (value: unknown): unknown => value,
    handle: async (): Promise<unknown> => ({ stateOf: () => boundary }),
  }
  const projectionReads: (readonly string[])[] = []
  /** The host's client views: plan `{ active, pending }` and model selection `{ lastUsed, next }`. */
  const viewOf = (key: string): unknown => {
    if (key === 'plan') {
      const want = running?.wanted ?? plan.wanted
      return { active: plan.active, pending: want !== null && want !== plan.active }
    }
    return key === 'modelSelection' ? { lastUsed: projected.lastUsed, next: projected.pending ?? projected.lastUsed } : undefined
  }
  // The host services the switch reads; tests remove a method to model a changed DSH.
  const services: Record<string, Record<string, unknown>> = {
    sessionProjections: {
      // Like the host's registration, a callable thenable whose handle arrives asynchronously.
      register() {
        const ready = served.handle()
        return Object.assign(async () => {}, { then: (fulfilled?: (value: unknown) => unknown, rejected?: (cause: unknown) => unknown) => ready.then(fulfilled, rejected) })
      },
      stateOf() { legacyReads++; throw new Error('sessionProjections.stateOf is deprecated') },
      getProjections(_session: unknown, keys: readonly string[]) {
        projectionReads.push([...keys])
        const values: Record<string, unknown> = {}
        const meta: Record<string, { error: boolean }> = {}
        let failure: { error: unknown } | undefined
        for (const key of REGISTERED) {
          if (!keys.includes(key) || served.unregistered.has(key)) continue
          const stop = served.stopped.has(key)
          meta[key] = { error: stop }
          if (stop) failure ??= { error: served.stopped.get(key) }
          const value = served.view(key, viewOf(key))
          if (value !== undefined) values[key] = value
        }
        return served.cut({ asOfSeq: 0, values, meta, ...failure })
      },
    },
    agents: { get: (id: string) => agent.id === id ? agent : undefined },
    sessionController: { prompt: () => step({ ...selected.current }), async selectModel(request: ModelSelectionConfig & { sessionId: string }) {
      await admission
      const { sessionId: _, ...choice } = request
      calls.push(request); projected.pending = choice; selected.current = choice
      log('model/selection', choice)
    } },
    agentDefaultModel: { saveSelection() {} },
  }
  /** One step: assemble the prompt for a route fixed beforehand, then send the request. Resolves to the route the step used. */
  const step = async (route: ModelSelectionConfig, context: Record<string, unknown> = {}) => {
    await events.waterfall('system-prompt/assemble', { variables: {} } as never, { agent, modelSelection: route, ...context } as never, (async () => ({ variables: {} })) as never)
    log('request/header', { header: { config: route } })
    const sent = await events.waterfall('agent/request' as never, {} as never, (async () => route) as never) as unknown as ModelSelectionConfig
    if (!sameSelection(sent, route)) throw new Error('use agent.model.select() before step preparation')
    return sent
  }
  /** Steps a steered message started between turns, each with the route fixed when it started. */
  const started: Promise<ModelSelectionConfig>[] = []
  // The host's plan selection: between turns it commits at once, during a
  // turn it waits for the next accepted step; an opposite selection cancels.
  const choose = (active: boolean): string => {
    const target = plan.pending ?? plan.active
    if (active === target) return 'noop'
    if (turn.open) { plan.pending = active; return plan.active === active ? 'cancelled' : 'queued' }
    plan.pending = undefined
    if (active === plan.active) return 'cancelled'
    log('plan/mode', { active })
    // Between turns the host tells the next step at once.
    splice('plan-mode', [{ type: 'text', text: active ? 'Plan mode on.' : 'Plan mode off.' }])
    return 'committed'
  }
  let commandSeq = 0
  // The native command executor with the /plan handler. It logs command/run
  // before admitting attachments: an unknown upload receipt settles as an
  // error and a caller cancelled meanwhile throws, both before the handler.
  // The handler steers its message; between turns that opens a turn whose
  // first step fixes its route before the command returns.
  const commands = { async execute(_agent: unknown, line: string, attachments: { type: string; receiptId?: string }[] = [], signal?: AbortSignal) {
    const match = /^\/plan(?=$|[\t\n\r ])/u.exec(line)
    if (match === null || shape.unknown) return undefined
    if (signal?.aborted) throw signal.reason
    const commandId = `cmd-${++commandSeq}`
    const args = line.slice(match[0].length)
    log('command/run', { commandId, name: 'plan', args, source: { kind: 'user' } })
    const settle = (result: { kind: 'success' | 'error'; text: string }) => { log('command/done', shape.done({ commandId, ...result })); return shape.result({ commandId, result }) as { commandId: string; result: { kind: string } } | undefined }
    if (attachments.length > 0) {
      await attachmentsAdmitted
      if (attachments.some(item => item.receiptId === 'unknown')) return settle({ kind: 'error', text: 'File upload receipt is unknown for this session.' })
      if (attachments.some(item => item.receiptId === 'cancelled')) {
        log('command/done', shape.done({ commandId, kind: 'error', text: 'caller cancelled' }))
        throw new Error('caller cancelled')
      }
    }
    const message = args.trim()
    if (message === 'off') return settle({ kind: 'success', text: choose(false) === 'committed' ? 'Plan mode off.' : 'Leaving plan mode (applies from the next step).' })
    const outcome = choose(true)
    // The handler steers what the /plan carried as one user message.
    if (message !== '' || attachments.length > 0) splice('user', [...attachments.map(item => ({ type: 'file', receiptId: item.receiptId })), ...message === '' ? [] : [{ type: 'text', text: message }]])
    if ((message !== '' || attachments.length > 0) && !turn.open) { turn.open = true; started.push(step({ ...selected.current })) }
    return settle({ kind: 'success', text: outcome === 'committed' ? 'Plan mode on.' : 'Entering plan mode (applies from the next step).' })
  } }
  // The native exit tool: an approval queues the exit for the next accepted step.
  const exitTool = { name: 'exit_plan_mode', async execute(args: { approve: boolean }) {
    if (args.approve) plan.pending = false
    return { approved: args.approve }
  } }
  const optional: Record<string, unknown> = { commands }
  for (const name of without) delete optional[name]
  const lookup = (name: string) => name === 'planMode' ? (isolated ? undefined : { get: () => plan }) : optional[name] ?? services[name]
  /**
   * One instance of the plugin; disposing it removes its listeners and
   * patches, and its scope goes inactive. A new plugin root has new HostSeams;
   * a restarted inject scope of the same root reports to the same ones.
   */
  const install = (seams = new HostSeams({ get: lookup, logger: quiet } as never)) => {
    const disposers: (() => unknown)[] = []
    let live = true
    const scope: Record<string, unknown> = {
      get: lookup, ...services, ...optional, logger: recorder,
      on(name: string, listener: never, options?: never) { const dispose = events.on(name as never, listener, options); disposers.push(dispose); return dispose },
      effect(add: () => () => void) { disposers.push(add()) },
      inject(deps: string[], apply: (ctx: unknown) => void) { if (deps.every(name => lookup(name) !== undefined)) apply(scope) },
    }
    // cordis refuses services to the scope of a disposed plugin.
    Object.defineProperty(scope, 'sessionController', { get() {
      if (!live) throw new Error('cannot get required service "sessionController" in inactive context')
      return services.sessionController
    } })
    installPlanModelSwitch(scope as never, () => config, mains, seams)
    return { seams, dispose() { live = false; for (const dispose of disposers.splice(0).reverse()) dispose() } }
  }
  let instance = install()
  /**
   * The host's dispatch of one exit tool call: the `tools/execute` waterfall
   * around the tool body, then `tools/result`. A call inside a PTC program
   * takes the same path. `through: false` models a host that skips the waterfall.
   * `error` models a pipeline that turns the result into an error after the
   * waterfall (a cancel or a post-execute block); `during` runs inside the
   * tool body, while the plan is under review; `between` runs before the
   * tool result arrives.
   */
  const runExit = async (approve: boolean, through = true, { error = false, during, between }: { error?: boolean; during?: () => unknown; between?: () => Promise<unknown> } = {}) => {
    const exec = { name: 'exit_plan_mode', agent }
    const body = async () => {
      await during?.()
      return { isError: false, value: await exitTool.execute({ approve }), content: [] }
    }
    const result = through ? await events.waterfall('tools/execute', exec as never, body as never) as Awaited<ReturnType<typeof body>> : await body()
    await between?.()
    events.emit('tools/result', exec as never, (error ? { ...result, isError: true } : result) as never)
    return result.value
  }
  const approveExit = () => runExit(true)
  /** A new Session object over the same log, as the host makes for a fork, a side chat or a restore; `seed` is its end-seed marker. */
  const reopen = (id: string, header: { origin?: string; parentSession?: string }, seed: Record<string, unknown>) => {
    session = { header: { id, origin: header.origin, parentSession: header.parentSession } }
    agent = agentOf(id)
    // The host holds a queued plan state and a running command per Session object;
    // the new Session's log ends at the cut, with no turn/end of its own.
    plan.pending = undefined; running = null; inTurn = false
    log('session/end-seed', seed)
  }
  return {
    plan, projected, calls, mains, services, commands, exitTool, optional, turn, started, approveExit, runExit, events, shape, warnings, served, projectionReads,
    get session() { return session },
    get agent() { return agent },
    /** A fork of the Session as `sessionController.fork` makes it; a side chat or a rewind child names its source. */
    fork(header: { id?: string; origin?: string; parentSession?: string } = {}) { reopen(header.id ?? 's2', header, { inherited: true }) },
    /** The Session restored in a new process: the plugin instance and everything kept in memory start again. */
    restart() { reopen(session.header.id, {}, {}); instance.dispose(); instance = install() },
    /** Hold attachment admission, which every /plan with attachments waits for between command/run and its handler. */
    holdAttachments(promise: Promise<void>) { attachmentsAdmitted = promise },
    /** The live instance's seam checks. */
    get seams() { return instance.seams },
    /** The route the host fixes for the next step. */
    nextRoute: () => selected.current,
    dispose() { instance.dispose() },
    /** Reload the plugin: the next instance shares only what the process shares. */
    reload() { instance.dispose(); instance = install() },
    /** The host restarts the switch's inject scope, as when a service it injects is replaced; the plugin root and its HostSeams stay. */
    rescope() { const { seams } = instance; instance.dispose(); instance = install(seams) },
    gate(promise: Promise<void>) { admission = promise },
    event: log,
    /** The host announces an agent it created (`startup`, as for a fork) or resumed, before the agent takes its first input. */
    async created(source: 'startup' | 'resume' = 'resume') { await events.serial('agent/created' as never, { agent, source } as never) },
    /**
     * An approved exit as the log keeps it, without the host's queued exit or
     * this process seeing it: after a restart, or in a fork of the Session.
     */
    logApproval() {
      log('tool/call', { name: 'exit_plan_mode', callId: 'exit1' })
      log('tool/result', { message: { source: { callId: 'exit1' }, content: [{ type: 'text', text: 'Plan approved — plan mode exited; carry out the plan starting with your next step.' }] } })
    },
    /** A model the user picks for the session. */
    select(value: ModelSelectionConfig) { selected.current = value; projected.pending = value; log('model/selection', value) },
    async reviewResult(approved: boolean, isError = false) {
      await events.emit('tools/result', { name: 'exit_plan_mode', agent } as never, { isError, value: { approved }, content: [] } as never)
    },
    async reviewValue(value: unknown) {
      await events.emit('tools/result', { name: 'exit_plan_mode', agent } as never, { isError: false, value, content: [] } as never)
    },
    /** One step with the route the session holds now. */
    request: (context: Record<string, unknown> = {}) => step({ ...selected.current }, context),
    prompt: () => (services.sessionController!.prompt as (request: { sessionId: string }, signal: AbortSignal) => Promise<ModelSelectionConfig>)({ sessionId: agent.id }, new AbortController().signal),
    /** Enter plan mode through the native command, which the switch follows at once. */
    enterPlan: () => commands.execute(agent, '/plan'),
    /** Run a slash command as a UI does; `receipt` attaches one staged file. Resolves to the result kind, or 'threw'. */
    async command(line: string, receipt?: string) {
      try {
        const execution = await commands.execute(agent, line, receipt === undefined ? [] : [{ type: 'file', receiptId: receipt }], new AbortController().signal)
        return execution?.result.kind
      } catch { return 'threw' }
    },
    consume() { projected.lastUsed = selected.current; projected.pending = null },
    /** The host's accepted pre-step: commit a selection it holds that changes the logged state. */
    async commit() {
      const pending = plan.pending
      plan.pending = undefined
      if (pending !== undefined && pending !== plan.active) log('plan/mode', { active: pending })
    },
  }
}
type Harness = ReturnType<typeof setup>
/** A host whose command/done no longer carries the result kind under `kind`. */
const unreadableDone = ({ kind, ...data }: any) => ({ ...data, outcome: kind })

/** An isolated-planMode session inside a turn that drafted one step on the planning model. */
async function planning(): Promise<Harness> {
  const h = setup(undefined, true)
  await h.request(); h.consume(); await h.enterPlan(); h.turn.open = true
  expect((await h.request()).model).toBe(smart.model); h.consume()
  return h
}

/** The approved plan closes: no further step runs on the planning model, and the host exits at its next step. */
async function closesOnMain(h: Harness): Promise<void> {
  expect(h.nextRoute()).toMatchObject(main)
  expect(await h.request()).toEqual(main); h.consume()
  await h.commit(); expect(h.plan.active).toBe(false)
  expect(await h.request()).toEqual(main); expect(h.mains.get('s1')).toBeUndefined()
}

describe('temporary planning models', () => {
  it('blocks generation if plan recovery storage cannot load instead of silently disabling switching', async () => {
    const h = setup(undefined, false, { ready: async () => { throw new Error('corrupt recovery file') }, get: () => undefined, set: async () => {} })
    await expect(h.request()).rejects.toThrow('corrupt recovery file')
    expect(h.calls).toEqual([])
  })
  it('leaves ordinary chats and repeated assemblies untouched', async () => {
    const h = setup(); expect(await h.request()).toEqual(main); expect(await h.request()).toEqual(main); expect(h.calls).toEqual([])
  })
  it('drafts on the planning model, then the first execution step after an approved exit uses the full original route', async () => {
    const h = setup(); await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); expect(h.mains.get('s1')).toEqual(main); h.consume()
    await h.approveExit()
    expect(await h.request()).toEqual(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('discards an earlier canonical approval when a new /plan intent supersedes it', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.reviewResult(true)
    h.event('command/run', { name: 'plan', args: '', commandId: 'plan-again' })
    h.event('command/done', { commandId: 'plan-again', kind: 'success' })
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
  it('restores on the canonical approval value whatever its rendered text, from the step after the result', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    // Only the result event carried the approval: the step already fixed keeps planning.
    await h.reviewResult(true)
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
    h.consume(); expect(await h.request()).toEqual(main)
  })
  it('keeps the planning model after a successful approved:false dismissal and after errors', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.reviewResult(false)
    expect((await h.request()).model).toBe(smart.model)
    await h.reviewResult(true, true)
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
  it('uses the planning model from the first step after /plan is issued during an open turn with isolated planMode', async () => {
    const h = setup(undefined, true)
    expect(await h.request()).toEqual(main); h.consume()
    // During a turn the native command queues the selection for pre-step to
    // commit; the parent service cannot see the isolated pending intent.
    h.turn.open = true; await h.enterPlan()
    expect(h.plan.active).toBe(false); expect(h.nextRoute()).toMatchObject(smart)
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); h.consume(); h.turn.open = false
    await h.approveExit()
    expect(await h.request()).toEqual(main)
  })
  it('captures a changed main model on the next cycle', async () => {
    const h = setup(); await h.request(); h.consume()
    await h.enterPlan(); await h.request(); h.consume(); await h.approveExit(); await h.request(); await h.commit(); h.consume()
    const next = { provider: 'other', model: 'main-2' }; h.select(next); h.consume()
    await h.enterPlan(); expect(h.mains.get('s1')).toEqual(next)
    await h.request(); h.consume(); await h.approveExit()
    expect(await h.request()).toEqual(next)
  })
  it('restores even when the temporary selection has not been consumed', async () => {
    const h = setup(); h.plan.pending = true; await h.request(); expect(h.nextRoute()).toMatchObject(smart)
    h.plan.active = true; h.plan.pending = false
    await h.request(); expect(h.nextRoute()).toMatchObject(main)
  })
  it('restores after the plan state turns off directly instead of requiring review', async () => {
    const h = setup(undefined, true); h.plan.active = true; await h.request(); h.consume(); h.plan.active = false
    await h.request(); expect(h.nextRoute()).toMatchObject(main)
    h.consume(); expect(await h.request()).toEqual(main)
  })
  for (const exit of ['approval', '/plan off']) {
    it(`restores when ${exit} is projected before pre-step, and retries failed admission`, async () => {
      const h = setup(undefined, true)
      await h.request(); h.consume(); await h.enterPlan()
      expect((await h.request()).model).toBe(smart.model); h.consume()
      if (exit === 'approval') await h.reviewResult(true)
      h.event('plan/mode', { active: false })
      await h.commit()
      h.gate(Promise.reject(new Error('restore unavailable')))
      await expect(h.request()).rejects.toThrow('restore unavailable')
      expect(h.mains.get('s1')).toEqual(main)
      h.gate(Promise.resolve())
      expect(await h.prompt()).toEqual(main)
      expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
      h.consume(); expect(await h.request()).toEqual(main)
    })
  }
  it('preserves a durable original model across restart and direct exit', async () => {
    const first = setup(); first.plan.pending = true; await first.request()
    const resumed = setup(undefined, true, first.mains); resumed.select(smart); resumed.consume(); resumed.plan.active = true
    await resumed.request(); expect(resumed.mains.get('s1')).toEqual(main)
    resumed.plan.active = false; await resumed.request(); expect(resumed.nextRoute()).toMatchObject(main)
  })
  it('uses agent options when a brand new plan has no model header', async () => {
    const h = setup(); h.projected.lastUsed = null; h.plan.pending = true; await h.request()
    expect(h.mains.get('s1')).toEqual(main)
  })
  it('holds the step until the planning model is admitted', async () => {
    const h = setup(); h.plan.pending = true; let release!: () => void
    h.gate(new Promise<void>(resolve => { release = resolve })); let finished = false
    const request = h.request().then(result => { finished = true; return result })
    await Promise.resolve(); expect(finished).toBe(false); release()
    // The step was fixed before assembly; the planning model applies from the next one.
    expect(await request).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
  })
  it('does not override manual picks during drafting or after execution', async () => {
    const h = setup(); await h.request(); h.consume(); await h.enterPlan(); await h.request(); h.consume()
    const manual = { provider: 'manual', model: 'draft' }; h.select(manual); expect(await h.request()).toEqual(manual)
    await h.approveExit(); await h.request(); await h.commit(); h.consume()
    h.select(manual); expect(await h.request()).toEqual(manual)
  })
  it('leaves subagents untouched and uses main for unconfigured planning', async () => {
    const h = setup(); h.session.header.origin = 'subagent'; h.plan.pending = true
    expect(await h.request()).toEqual(main); expect(h.mains.get('s1')).toBeUndefined()
    const follow = setup({}); follow.plan.pending = true; expect(await follow.request()).toEqual(main); expect(follow.calls).toEqual([])
  })
  it('fails before switching when the original model cannot be persisted', async () => {
    const h = setup(undefined, false, { get: () => undefined, set: async () => { throw new Error('disk unavailable') } }); h.plan.pending = true
    await expect(h.request()).rejects.toThrow('disk unavailable'); expect(h.calls).toEqual([])
  })
  it('retries restore admission failures without forgetting the original', async () => {
    const h = setup(undefined, true); h.plan.active = true; await h.request(); h.consume()
    h.plan.pending = false; await h.reviewResult(true)
    h.gate(Promise.reject(new Error('unavailable'))); await expect(h.request()).rejects.toThrow('unavailable')
    expect(h.mains.get('s1')).toEqual(main); h.gate(Promise.resolve())
    expect(await h.prompt()).toEqual(main); expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
  })
})

describe('switching when the plan intent happens', () => {
  it('records the planning model while /plan runs, before the next step fixes its route', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    await h.enterPlan()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    expect((await h.request()).model).toBe(smart.model); expect(h.calls).toHaveLength(1)
  })
  it('restores the main model while /plan off runs', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan(); h.consume()
    await h.commands.execute(h.agent, '/plan off')
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('restores the main model inside an approved exit tool call, and keeps planning on a rejected one', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan(); h.consume()
    await h.request()
    await expect(h.runExit(false)).resolves.toEqual({ approved: false })
    expect(h.nextRoute()).toMatchObject(smart)
    await expect(h.approveExit()).resolves.toEqual({ approved: true })
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
  })
  it('restores the main model when a PTC program approves the exit, though its step declares only the program tool', async () => {
    const h = setup(undefined, true)
    const ptcStep = { toolStep: { declarations: [{ name: 'run_code', execute: async () => 'x' }] } }
    await h.request(ptcStep); h.consume(); await h.enterPlan()
    expect((await h.request(ptcStep)).model).toBe(smart.model); h.consume()
    await h.approveExit()
    expect(await h.request(ptcStep)).toEqual(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('reports an approved exit that skipped the dispatch waterfall, and restores at assembly instead', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.runExit(true, false)
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_DISPATCH_SEAM] })
    // The host fixed this step before the late switch; main applies from the next one.
    expect((await h.request()).model).toBe(smart.model); expect(h.nextRoute()).toMatchObject(main)
    await h.commit(); h.consume()
    await h.enterPlan(); await h.request(); h.consume()
    await h.approveExit()
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
  })
  it('keeps an approval the pipeline turns into an error afterwards, so the closing plan runs no step on the planning model', async () => {
    const h = await planning()
    // The tool body approved, so the host exits plan mode at the next boundary.
    await h.runExit(true, true, { error: true })
    await closesOnMain(h)
  })
  it('plans again on a /plan between the approval and its tool result', async () => {
    const h = await planning()
    await h.runExit(true, true, { between: () => h.enterPlan() })
    // The later intent stands: no step of the new plan runs on the main model.
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); expect(h.plan.active).toBe(true)
    expect((await h.request()).model).toBe(smart.model)
  })
  it('reports no skipped dispatch for an exit an earlier instance of the plugin dispatched, as after a reload during the review', async () => {
    const h = await planning()
    // A waterfall that started before the reload runs only the old instance's
    // listener, whose switch can no longer reach the host's services.
    await h.runExit(true, true, { during: () => h.reload() })
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
    // The new instance knows the approval and restores main from the next step.
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(main); h.consume()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(main)
  })
  it('plans again on a /plan between the approval and its tool result, after a reload during the review', async () => {
    const h = await planning()
    // Only the earlier instance's waterfall took the approval; the new
    // instance sees the tool result after the new /plan cancelled the exit.
    await h.runExit(true, true, { during: () => h.reload(), between: () => h.enterPlan() })
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); expect(h.plan.active).toBe(true)
    expect((await h.request()).model).toBe(smart.model); expect(h.mains.get('s1')).toEqual(main)
  })
  it('switches nothing for /plan off between turns outside plan mode', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan off')).toBe('success')
    expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('never switches for a command whose name only starts with plan', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/planner design it')).toBeUndefined()
    expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
    expect(await h.request()).toEqual(main)
  })
  it('restores the native command on unload', async () => {
    const h = setup(undefined, true)
    await h.request(); h.dispose()
    await h.commands.execute(h.agent, '/plan'); expect(h.calls).toEqual([])
  })
  it('falls back to switching at assembly when the host has no commands service, from the step after', async () => {
    const h = setup(undefined, true, undefined, ['commands'])
    await h.request(); h.consume(); h.plan.active = true
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(smart)
    expect((await h.request()).model).toBe(smart.model)
  })
})

describe('a /plan the host still queues', () => {
  it('V1 keeps a /plan queued in the turn across a reload before it commits', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(smart)
    h.reload()
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model)
  })
  it('V4 keeps the saved main when the plugin reloads between a queued /plan and its commit', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    expect(h.mains.get('s1')).toEqual(main)
    h.reload()
    expect((await h.request()).model).toBe(smart.model)
    expect(h.mains.get('s1')).toEqual(main)
    await h.commit(); h.consume()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('pairs a /plan with its command/done across a reload while the host admits its attachments', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    let admit!: () => void
    h.holdAttachments(new Promise<void>(resolve => { admit = resolve }))
    const result = h.command('/plan', 'staged')
    h.reload(); admit()
    expect(await result).toBe('success')
    // The earlier instance can no longer switch; the new one does at the next assembly.
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model)
  })
})

describe('a /plan that fails changes no plan intent', () => {
  // The executor logs command/run before admitting attachments: an unknown
  // upload receipt settles the command as an error, and a caller who cancels
  // meanwhile makes it throw. Either way the handler never runs.
  for (const [receipt, outcome] of [['unknown', 'error'], ['cancelled', 'threw']] as const) {
    const failing = outcome === 'error' ? 'fails' : 'throws'
    it(`keeps an approved exit when /plan ${failing} before the tool result`, async () => {
      const h = await planning()
      let result: string | undefined
      await h.runExit(true, true, { between: async () => { result = await h.command('/plan also cover X', receipt) } })
      expect(result).toBe(outcome)
      await closesOnMain(h)
    })
    it(`keeps an approved exit when /plan ${failing} after the tool result, during the turn`, async () => {
      const h = await planning()
      await h.approveExit()
      expect(await h.command('/plan also cover X', receipt)).toBe(outcome)
      await closesOnMain(h)
    })
    it(`keeps an approved exit when /plan ${failing} after the tool result, between turns`, async () => {
      const h = await planning()
      // The user cancels the turn right after the approval: the exit waits for the next turn.
      await h.approveExit(); h.turn.open = false
      expect(await h.command('/plan also cover X', receipt)).toBe(outcome)
      expect(h.started).toEqual([])
      h.turn.open = true
      await closesOnMain(h)
    })
    it(`keeps a /plan queued earlier in the turn when a later one ${failing}`, async () => {
      const h = setup(undefined, true)
      await h.request(); h.consume(); h.turn.open = true
      expect(await h.command('/plan')).toBe('success')
      expect(h.nextRoute()).toMatchObject(smart)
      expect(await h.command('/plan also cover X', receipt)).toBe(outcome)
      expect((await h.request()).model).toBe(smart.model)
      await h.commit(); expect(h.plan.active).toBe(true); h.consume()
      expect((await h.request()).model).toBe(smart.model)
    })
  }
  it('returns a failed /plan without waiting for a model switch in flight', async () => {
    const h = await planning()
    let release!: () => void
    let result: Promise<string | undefined> | undefined
    h.gate(new Promise<void>(resolve => { release = resolve }))
    const approval = h.runExit(true, true, { during: () => { result = h.command('/plan also cover X', 'unknown') } })
    // The approval's restore waits for model admission; the failed command does not.
    expect(await result).toBe('error')
    release(); await approval
    await closesOnMain(h)
  })
})

describe('/plan <message> between turns', () => {
  // The handler commits plan mode and steers the message, which opens a turn
  // whose first step fixes its route before the command returns.
  it('enters the planning route before the handler starts the turn, so its first step plans', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change')).toBe('success')
    expect(h.started).toHaveLength(1)
    expect((await h.started[0])?.model).toBe(smart.model)
    expect(h.plan.active).toBe(true); expect(h.mains.get('s1')).toEqual(main)
    await h.commit(); h.consume(); expect((await h.request()).model).toBe(smart.model)
  })
  it('enters the planning route while an approved exit is still queued, which the handler cancels before its turn', async () => {
    const h = await planning()
    await h.approveExit(); h.turn.open = false
    expect(h.plan).toMatchObject({ active: true, pending: false }); expect(h.nextRoute()).toMatchObject(main)
    expect(await h.command('/plan revise step 2')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model)
    // The plan stays active: no later step runs on the main model either.
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model); expect(h.mains.get('s1')).toEqual(main)
  })
  for (const [receipt, outcome] of [['unknown', 'error'], ['cancelled', 'threw']] as const) {
    it(`puts the main route back when /plan <message> ${outcome === 'error' ? 'fails' : 'throws'} before its handler runs`, async () => {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      expect(await h.command('/plan design the change', receipt)).toBe(outcome)
      expect(h.started).toEqual([]); expect(h.plan.active).toBe(false)
      expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
      expect(await h.request()).toEqual(main)
    })
  }
})

describe('approvals last as long as the host holds the exit', () => {
  it('keeps planning when the log holds an approved result this process never saw, as after a restart or in a fork', async () => {
    // A new process or a new Session object: the log has the plan, the
    // approval and the main model it selected, but the host has no queued exit.
    const h = setup(undefined, true)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    h.logApproval(); h.select(main); h.consume()
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    h.consume(); h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    // A new approval still closes the plan on the main model.
    await h.approveExit()
    await closesOnMain(h)
  })
  it('plans from the first step of an agent created for a Session whose log keeps the plan active', async () => {
    const h = setup(undefined, true)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    h.logApproval(); h.select(main); h.consume()
    await h.created()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('leaves an agent created without an active plan untouched', async () => {
    const h = setup(undefined, true)
    await h.created()
    expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('restores the main model in a fork of a plan /plan <message> began, which has no saved route', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    // The fork's agent: a new view of the same log, without a route saved for its Session.
    h.reload(); await h.mains.set('s1', undefined)
    await h.created()
    expect(h.mains.get('s1')).toEqual(main)
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('keeps planning when the log holds a queued /plan off this process never saw', async () => {
    const h = setup(undefined, true)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    h.plan.wanted = false
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
  it('keeps an approval this process saw across a plugin reload', async () => {
    const h = await planning()
    await h.approveExit()
    expect(h.nextRoute()).toMatchObject(main)
    h.reload()
    // The exit is still queued: the new instance does not plan again meanwhile.
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(main); h.consume()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('keeps a model picked after the restore across a reload before the exit commits', async () => {
    const h = await planning()
    await h.approveExit()
    const manual = { provider: 'manual', model: 'pick' }
    h.select(manual); h.reload()
    expect(await h.request()).toEqual(manual)
    expect(h.nextRoute()).toMatchObject(manual); h.consume()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(manual)
  })
  it('stays on main after a reload when the plan began with /plan <message> and its restore already ran', async () => {
    // The planning model was selected before the host logged plan/mode:true,
    // so the log's selection at the plan boundary is the planning model.
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    await h.approveExit(); h.turn.open = false
    h.reload()
    h.turn.open = true
    await closesOnMain(h)
  })
})

describe('approvals end with the exit they approved', () => {
  it('drops an approval when the exit commits, so a plan begun later without a /plan plans', async () => {
    const h = await planning()
    await h.approveExit(); await h.request(); h.consume()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(main); h.consume()
    h.event('plan/mode', { active: true })
    await h.request()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
  it('drops an approval whose restore ran after the exit committed, so a plan begun during a reload plans', async () => {
    const h = await planning()
    // The host commits the approved exit before the switch sees the approval.
    h.plan.pending = false; await h.commit(); await h.reviewResult(true)
    await h.request(); h.consume()
    expect(await h.request()).toEqual(main); h.consume()
    // The host begins a plan while the plugin reloads, so no listener of it sees the commit.
    h.dispose(); h.event('plan/mode', { active: true }); h.reload()
    await h.request()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
})

describe('forks, side chats and restores', () => {
  it('V2 restores the model picked right before a bare /plan in a fork', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    const picked = { provider: 'other', model: 'picked' }
    h.select(picked)
    expect(await h.command('/plan')).toBe('success')
    expect(h.mains.get('s1')).toEqual(picked)
    h.consume(); h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    h.reload(); await h.mains.set('s1', undefined)
    await h.created()
    expect(h.mains.get('s1')).toEqual(picked)
  })
  it('V3 keeps the planning model as main in a fork when the user picked it right before /plan', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.select(smart)
    expect(await h.command('/plan')).toBe('success')
    expect(h.mains.get('s1')).toEqual(smart)
    h.consume(); h.turn.open = true
    await h.request(); h.consume()
    h.reload(); await h.mains.set('s1', undefined)
    await h.created()
    expect(h.mains.get('s1')).toEqual(smart)
  })
  it('restores the model picked right before an in-turn /plan <message> in a fork', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    const picked = { provider: 'other', model: 'picked' }
    h.select(picked)
    expect(await h.command('/plan also cover X')).toBe('success')
    expect(h.mains.get('s1')).toEqual(picked)
    expect((await h.request()).model).toBe(smart.model); await h.commit(); h.consume()
    h.fork(); await h.created('startup')
    expect(h.mains.get('s2')).toEqual(picked)
  })
  it('restores the main model in a fork of a plan an attachment-only /plan began between turns', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan', 'staged')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    h.fork(); await h.created('startup')
    expect(h.mains.get('s2')).toEqual(main)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s2')).toBeUndefined()
  })
  it('puts a fork back on main when the /plan its source queued in the last step never committed', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(smart)
    // The turn ends before a step commits the plan; the fork's host never holds it.
    h.fork(); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s2')).toBeUndefined()
    expect(await h.request()).toEqual(main)
    // The source keeps the route saved for the plan its host still queues.
    expect(h.mains.get('s1')).toEqual(main)
  })
  it('keeps a model picked after the queued /plan in a fork', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    const manual = { provider: 'manual', model: 'pick' }
    h.select(manual)
    h.fork(); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(manual); expect(h.calls).toHaveLength(1)
  })
  it('keeps the planning model the user picked right before an in-turn /plan <message> in a fork cut before the plan commits', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    // In a paused step the user picks the planning model and sends /plan with a message, nothing between.
    h.select(smart)
    expect(await h.command('/plan also cover X')).toBe('success')
    expect(h.mains.get('s1')).toEqual(smart)
    // The turn ends before a step commits the plan; the fork's host never holds it.
    h.turn.open = false
    h.fork(); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(smart); expect(h.calls).toEqual([]); expect(h.mains.get('s2')).toBeUndefined()
    expect((await h.request()).model).toBe(smart.model)
  })
  it('puts a restored Session back on main when its queued /plan never committed, though its saved route is lost', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    await h.mains.set('s1', undefined)
    h.restart(); await h.created()
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
    expect(await h.request()).toEqual(main)
  })
  it('carries the source saved route into a side chat whose log cannot place the plan main', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    // The user picks the planning model, then starts the plan with a message:
    // the log reads as if the switch had run ahead of that /plan.
    h.select(smart)
    expect(await h.command('/plan design the change')).toBe('success')
    expect(h.mains.get('s1')).toEqual(smart)
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.mains.get('s2')).toEqual(smart)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s2')).toBeUndefined()
  })
  it('carries the source saved route into a side chat whose queued /plan never committed', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.select(smart)
    expect(await h.command('/plan also cover X')).toBe('success')
    expect(h.mains.get('s1')).toEqual(smart)
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(smart); expect(h.calls).toEqual([]); expect(h.mains.get('s2')).toBeUndefined()
  })
  it('takes no saved route from a source for a child whose log has no plan, nor for a resumed child', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    await h.mains.set('elsewhere', smart)
    h.fork({ origin: 'side', parentSession: 'elsewhere' }); await h.created('startup')
    expect(h.mains.get('s2')).toBeUndefined(); expect(h.calls).toEqual([])
    h.event('plan/mode', { active: true })
    h.fork({ id: 's3', origin: 'side', parentSession: 'elsewhere' }); await h.created()
    expect(h.mains.get('s3')).toEqual(main)
  })
})

describe('a side chat takes the source saved route only where its log names it', () => {
  it('keeps a model picked after the queued /plan in a side chat', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    const manual = { provider: 'manual', model: 'pick' }
    h.select(manual)
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(manual); expect(h.calls).toHaveLength(1)
  })
  it('takes no saved route of a later plan of the source into a side chat cut inside an earlier plan', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    // The source has since closed this plan and begun another one on another main.
    const later = { provider: 'other', model: 'later' }
    await h.mains.set('s1', later)
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.mains.get('s2')).toEqual(main)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    expect(h.nextRoute()).toMatchObject(main)
  })
  it('takes no saved route of a later plan of the source into a side chat whose queued /plan never committed', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    // The source has since begun another plan on another main; the child's log names only the one it dropped.
    const later = { provider: 'other', model: 'later' }
    await h.mains.set('s1', later)
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s2')).toBeUndefined()
    expect(await h.request()).toEqual(main)
  })
  it('carries the source saved route into a side chat where the dropped /plan names it beside a prior', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    // The user picks the planning model as main and sends a /plan with an attachment between turns.
    h.select(smart)
    let admit!: () => void
    h.holdAttachments(new Promise<void>(resolve => { admit = resolve }))
    const result = h.command('/plan', 'staged')
    await new Promise<void>(resolve => { setTimeout(resolve, 0) })
    // A turn begins while the host admits the attachment, so the host only queues the plan state.
    h.turn.open = true; admit()
    expect(await result).toBe('success')
    expect(h.plan.active).toBe(false); expect(h.mains.get('s1')).toEqual(smart)
    // The log reads as if the switch had run ahead of that /plan: the user's pick looks like the switch's.
    h.fork({ origin: 'side', parentSession: 's1' }); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(smart); expect(h.calls).toEqual([]); expect(h.mains.get('s2')).toBeUndefined()
  })
})

describe('agent creation waits for the switch only so long', () => {
  /** A Session whose log keeps the plan active on the main model, as a fork after an approval the host still held. */
  const pendingPlan = () => {
    const h = setup(undefined, true)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    h.logApproval(); h.select(main); h.consume()
    return h
  }
  it('opens the agent once the switch outlasts its wait, then switches in the background one step late', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const h = pendingPlan()
      let release!: () => void
      h.gate(new Promise<void>(resolve => { release = resolve }))
      let opened = false
      const creating = h.created().then(() => { opened = true })
      await vi.advanceTimersByTimeAsync(CREATED_SWITCH_WAIT_MS - 1)
      expect(opened).toBe(false)
      await vi.advanceTimersByTimeAsync(1); await creating
      expect(h.warnings).toHaveLength(1)
      expect(h.mains.get('s1')).toEqual(main); expect(h.calls).toEqual([])
      // A step that starts meanwhile has its route already: it waits for the switch at assembly.
      h.turn.open = true
      const first = h.request()
      release()
      expect(await first).toEqual(main)
      expect(h.nextRoute()).toMatchObject(smart); h.consume()
      expect((await h.request()).model).toBe(smart.model)
    } finally { vi.useRealTimers() }
  })
  it('leaves no wait behind when the switch settles in time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const h = pendingPlan()
      await h.created()
      expect(vi.getTimerCount()).toBe(0); expect(h.warnings).toEqual([])
      expect(h.nextRoute()).toMatchObject(smart)
    } finally { vi.useRealTimers() }
  })
})

describe('plan auto-switch host seams', () => {
  it('keeps main requests on the main model while a plan seam is missing, and switches once it returns', async () => {
    const h = setup(); const controller = h.services.sessionController!; const select = controller.selectModel
    delete controller.selectModel
    h.plan.pending = true
    expect(await h.request()).toEqual(main); expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: ['sessionController.selectModel'], mismatched: [] })
    controller.selectModel = select
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
    expect((await h.request()).model).toBe(smart.model)
  })
  it('reports a /plan execution whose result kind it cannot read, and switches from the step after', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.result = ({ commandId, result }) => ({ commandId, outcome: result })
    await expect(h.commands.execute(h.agent, '/plan')).resolves.toMatchObject({ outcome: { kind: 'success' } })
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_EXECUTE_SEAM] })
    expect(h.nextRoute()).toMatchObject(main)
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    h.shape.result = execution => execution
    expect(await h.command('/plan')).toBe('success')
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
  it('reports a /plan that ran without settling to an execution, but not a line that ran no command', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.shape.unknown = true
    expect(await h.command('/plan')).toBeUndefined()
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
    h.shape.unknown = false; h.shape.result = () => undefined
    expect(await h.command('/plan')).toBeUndefined()
    expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_EXECUTE_SEAM])
  })
  it('reports a /plan command/done whose kind it cannot read, and settles the /plan from its execution instead', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    expect(await h.command('/plan')).toBe('success')
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_DONE_SEAM] })
    // The /plan the host queues plans from the next step, as with a readable kind.
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model)
    h.shape.done = data => data
    expect(await h.command('/plan')).toBe('success')
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
  it('reports no mismatch for a /plan that settles with an error kind, as for an invalid attachment', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change', 'unknown')).toBe('error')
    h.turn.open = true
    expect(await h.command('/plan also cover X', 'unknown')).toBe('error')
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('reads no kind from a command/done that another command logged, or that pairs with no /plan', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.event('command/run', { commandId: 'g1', name: 'goal', args: 'ship it', source: { kind: 'user' } })
    h.event('command/done', { commandId: 'g1', text: 'Goal set.' })
    h.event('command/run', { commandId: 'p1', name: 'plan', args: '', source: { kind: 'user' } })
    h.event('command/done', { commandId: 'g2', text: 'Done.' })
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
    h.event('command/done', { commandId: 'p1', kind: 'success', text: 'Entering plan mode.' })
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
  it('reports an approval result without a boolean approved and still restores on the plan exit', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.reviewValue({ status: 'approved' })
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_APPROVED_SEAM] })
    expect((await h.request()).model).toBe(smart.model); expect(h.nextRoute()).toMatchObject(smart)
    h.event('plan/mode', { active: false }); await h.commit()
    await h.request(); expect(h.nextRoute()).toMatchObject(main)
    await h.reviewResult(false)
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
  })
})

describe('a /plan whose command/done kind cannot be read', () => {
  // DSH appends command/done right before `commands.execute` resolves; a
  // `shape.result` hook runs between the two.
  it('drops an approved exit the host still queues when a /plan between turns settles from its execution', async () => {
    const h = await planning()
    // The user cancels the turn right after the approval: the exit waits for the next turn.
    await h.approveExit(); h.turn.open = false
    expect(h.nextRoute()).toMatchObject(main)
    h.shape.done = unreadableDone
    expect(await h.command('/plan')).toBe('success')
    // The /plan cancelled the queued exit: the plan goes on, on the planning model.
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model)
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model)
    await h.approveExit()
    await closesOnMain(h)
  })
  it('settles no /plan from an execution that names another command', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    h.shape.result = ({ result }) => ({ commandId: 'cmd-other', result })
    expect(await h.command('/plan')).toBe('success')
    // Left unsettled, the /plan switches once the host commits the plan.
    expect(h.nextRoute()).toMatchObject(main)
    await h.commit(); expect(h.plan.active).toBe(true)
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
  })
  it('counts a /plan as failed when neither its command/done nor its execution carries a readable kind', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    h.shape.result = ({ commandId, result }) => ({ commandId, outcome: result })
    await expect(h.commands.execute(h.agent, '/plan')).resolves.toMatchObject({ outcome: { kind: 'success' } })
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_DONE_SEAM, PLAN_EXECUTE_SEAM] })
    expect(h.nextRoute()).toMatchObject(main)
    // A step that assembles before the host commits the plan switches nothing yet.
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(main); h.consume()
    await h.commit()
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
  })
  it('settles a /plan the listener read only once, so an approval between its command/done and its execution stands', async () => {
    const h = await planning()
    h.shape.result = async execution => { await h.approveExit(); return execution }
    expect(await h.command('/plan')).toBe('success')
    await closesOnMain(h)
  })
  it('drops a /plan waiting for its execution when an approval comes first', async () => {
    const h = await planning()
    h.shape.done = unreadableDone
    h.shape.result = async execution => { await h.approveExit(); return execution }
    expect(await h.command('/plan')).toBe('success')
    await closesOnMain(h)
  })
  it('drops a /plan waiting for its execution when a newer /plan comes first', async () => {
    const h = await planning()
    h.shape.done = unreadableDone
    h.shape.result = async execution => {
      h.shape.result = later => later; h.shape.done = data => data
      expect(await h.command('/plan off')).toBe('success')
      return execution
    }
    expect(await h.command('/plan')).toBe('success')
    // The later /plan off stands: the plan closes on main.
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(main)
  })
  it('drops a /plan waiting for its execution when the host commits a plan state first', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    h.shape.result = async execution => { await h.commit(); return execution }
    expect(await h.command('/plan')).toBe('success')
    expect(h.plan.active).toBe(true); expect(h.nextRoute()).toMatchObject(smart); h.consume()
    // The plan ends while no instance of the plugin listens; no selection of that /plan outlives the commit.
    h.dispose(); h.event('plan/mode', { active: false }); h.reload()
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('settles a /plan from its execution across a reload while the host admits its attachments', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    let admit!: () => void
    h.holdAttachments(new Promise<void>(resolve => { admit = resolve }))
    const result = h.command('/plan', 'staged')
    h.reload(); admit()
    expect(await result).toBe('success')
    // The earlier instance can no longer switch; the new one does at the next assembly.
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    await h.commit(); expect(h.plan.active).toBe(true); h.consume()
    expect((await h.request()).model).toBe(smart.model)
  })
  it('settles the source only: a fork made between the command/done and the execution starts without it', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    let child: unknown
    h.shape.result = async execution => {
      h.fork(); await h.created('startup')
      child = { route: h.nextRoute(), calls: [...h.calls], saved: h.mains.get('s2') }
      return execution
    }
    expect(await h.command('/plan')).toBe('success')
    expect(child).toEqual({ route: main, calls: [], saved: undefined })
    expect(h.calls).toEqual([{ sessionId: 's1', ...smart }]); expect(h.mains.get('s1')).toEqual(main)
  })
  it('settles a /plan off from its execution as leaving the plan, between turns and inside a turn', async () => {
    // Between turns the host commits plan mode off inside the handler, before the unreadable command/done.
    const idle = await planning()
    idle.turn.open = false
    idle.shape.done = unreadableDone
    expect(await idle.command('/plan off')).toBe('success')
    expect(idle.plan.active).toBe(false)
    expect(idle.nextRoute()).toMatchObject(main); expect(idle.mains.get('s1')).toBeUndefined()
    expect(await idle.request()).toEqual(main)
    // Inside a turn the host queues it: the switch leaves at the command, not once the host commits.
    const queued = await planning()
    queued.shape.done = unreadableDone
    expect(await queued.command('/plan off')).toBe('success')
    expect(queued.plan.active).toBe(true)
    expect(queued.nextRoute()).toMatchObject(main)
    expect(await queued.request()).toEqual(main); queued.consume()
    await queued.commit(); expect(queued.plan.active).toBe(false)
    expect(await queued.request()).toEqual(main); expect(queued.mains.get('s1')).toBeUndefined()
  })
  it('puts a fork back on main when the /plan its source queued in the last step settled from its execution but never committed', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume(); h.turn.open = true
    h.shape.done = unreadableDone
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(smart)
    // The turn ends before a step commits the plan; the fork's host never holds it.
    h.turn.open = false
    h.fork(); await h.created('startup')
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s2')).toBeUndefined()
    expect(await h.request()).toEqual(main)
  })
})

describe('host projection reads', () => {
  /** Let a registration settle: the host delivers its handle a few microtasks later. */
  const settle = () => new Promise<void>(resolve => { setTimeout(resolve, 0) })
  it('reads the plan state and the model choice in one cut per transition, and the plan state again once main is back', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.projectionReads.length = 0
    await h.enterPlan()
    expect(h.projectionReads).toEqual([['plan', 'modelSelection']])
    expect((await h.request()).model).toBe(smart.model); h.consume()
    h.projectionReads.length = 0
    await h.approveExit()
    expect(h.projectionReads).toEqual([['plan', 'modelSelection'], ['plan']])
    expect(h.nextRoute()).toMatchObject(main)
  })
  it('waits for the boundary handle before it reads the main model the boundary records', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    const deliver = h.served.handle
    let release!: () => void
    const held = new Promise<void>(resolve => { release = resolve })
    h.served.handle = async () => { await held; return deliver() }
    // A new instance without a saved route: only the boundary places the main model.
    h.reload(); await h.mains.set('s1', undefined)
    const creating = h.created()
    await settle()
    expect(h.mains.get('s1')).toBeUndefined(); expect(h.calls).toHaveLength(1)
    release(); await creating
    expect(h.mains.get('s1')).toEqual(main)
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
  it('reports a refused boundary registration and still switches on the saved route', async () => {
    const h = setup(undefined, true)
    h.served.handle = async () => { throw new Error('session projection key is already registered') }
    h.reload(); await settle()
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_BOUNDARY_SEAM] })
    expect(h.warnings).toHaveLength(1); expect(String(h.warnings[0]![0])).toContain('plan boundary')
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    expect(await h.request()).toEqual(main)
  })
  it('reports a refused boundary registration under its own seam, apart from the model lock refusal in the same HostSeams', async () => {
    const h = setup(undefined, true)
    const deliver = h.served.handle
    h.served.handle = async () => { throw new Error('session projection key is already registered') }
    h.rescope()
    // The model lock registers its answered-route projection on the same registry and reports to the same HostSeams.
    new AnsweredRoutes().install({ inject: (_deps: string[], apply: (scope: unknown) => void) => apply({ sessionProjections: h.services.sessionProjections, effect() {}, logger: quiet }) } as never, h.seams)
    await settle()
    expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_BOUNDARY_SEAM])
    expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
    // Each clears on its own.
    h.served.handle = deliver
    h.rescope(); await settle()
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
    expect(h.seams.check('model-lock').mismatched).toEqual([ANSWERED_ROUTE_REGISTRY_SEAM])
  })
  it('clears a refusal an earlier scope reported once a later scope registers the boundary, and reads it again', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    expect(await h.command('/plan design the change')).toBe('success')
    expect((await h.started[0])?.model).toBe(smart.model); h.consume()
    const deliver = h.served.handle
    h.served.handle = async () => { throw new Error('session projection key is already registered') }
    h.rescope(); await settle()
    expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_BOUNDARY_SEAM])
    h.served.handle = deliver
    h.rescope(); await settle()
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
    // A view without a saved route: only the boundary places the main model.
    await h.mains.set('s1', undefined)
    await h.created()
    expect(h.mains.get('s1')).toEqual(main)
  })
  it('reports a host without getProjections as missing, and neither switches nor throws', async () => {
    const h = setup(undefined, true)
    const registry = h.services.sessionProjections!
    const read = registry.getProjections
    delete registry.getProjections
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(main); expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
    await h.created()
    await expect(h.request()).resolves.toEqual(main)
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: ['sessionProjections.getProjections'], mismatched: [] })
    expect(h.warnings).toEqual([])
    registry.getProjections = read
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    expect(h.seams.check('plan-switch').missing).toEqual([])
  })
  it('reports a cut without values as an unreadable plan state, and switches nothing until it reads', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.served.cut = (cut: any) => ({ asOfSeq: cut.asOfSeq, states: cut.values })
    expect(await h.command('/plan')).toBe('success')
    expect(h.nextRoute()).toMatchObject(main); expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [PLAN_STATE_SEAM], mismatched: [] })
    h.served.cut = cut => cut
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    expect(h.seams.check('plan-switch').missing).toEqual([])
  })
  it('reports a boundary handle it cannot read', async () => {
    const h = setup(undefined, true)
    h.served.handle = async () => ({ state: () => undefined })
    h.reload(); await settle()
    expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_BOUNDARY_SEAM])
    expect(h.warnings).toEqual([])
  })
  it('leaves a boundary registration that settles after its scope ended unused and unreported', async () => {
    const h = setup(undefined, true)
    const deliver = h.served.handle
    let refuse!: (cause: unknown) => void, hand!: (handle: unknown) => void
    h.served.handle = () => new Promise((_resolve, reject) => { refuse = reject })
    h.reload()
    const refused = h.seams
    h.served.handle = () => new Promise(resolve => { hand = resolve })
    h.reload()
    const unreadable = h.seams
    h.served.handle = deliver
    h.reload()
    refuse(new Error('inactive effect')); hand({}); await settle()
    expect(h.warnings).toEqual([])
    expect(refused.check('plan-switch').mismatched).toEqual([]); expect(unreadable.check('plan-switch').mismatched).toEqual([])
  })
  it('switches nothing while the host registers no plan unit, and reads an unregistered model choice as none, as before', async () => {
    const h = setup()
    h.served.unregistered.add('plan')
    h.plan.pending = true
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(main); expect(h.calls).toEqual([])
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [] })
    h.served.unregistered.delete('plan'); h.served.unregistered.add('modelSelection')
    expect(await h.request()).toEqual(main)
    // Without a model choice the agent's options are the main model, and the planning model is selected anyway.
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main); expect(h.calls).toHaveLength(1)
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
  it('holds every transition on a plan view of another shape, and never takes it for an inactive plan', async () => {
    // Only the log says the plan is active: no /plan or approval this process saw.
    const h = setup(undefined, true)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    expect((await h.request()).model).toBe(smart.model); expect(h.mains.get('s1')).toEqual(main)
    h.served.view = (key, value) => key === 'plan' ? { mode: 'plan' } : value
    expect((await h.request()).model).toBe(smart.model)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [PLAN_STATE_SEAM], mismatched: [] })
    h.served.view = (_key, value) => value; h.consume()
    expect((await h.request()).model).toBe(smart.model)
    expect(h.seams.check('plan-switch').missing).toEqual([])
    await h.approveExit()
    await closesOnMain(h)
  })
  it('keeps the approval when the plan state cannot be read once main is back', async () => {
    const h = await planning()
    // Only the read after the restore, the one that asks for the plan state alone, gets another shape.
    h.served.view = (key, value) => key === 'plan' && h.projectionReads.at(-1)?.length === 1 ? { mode: 'plan' } : value
    await h.approveExit()
    expect(h.nextRoute()).toMatchObject(main)
    expect(h.seams.check('plan-switch').missing).toEqual([PLAN_STATE_SEAM])
    h.served.view = (_key, value) => value
    await closesOnMain(h)
  })
  it('holds a plan beginning while the plan unit serves no view, and enters once it does', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    h.served.view = (key, value) => key === 'plan' ? undefined : value
    h.event('plan/mode', { active: true })
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(main)
    expect(h.seams.check('plan-switch').missing).toEqual([PLAN_STATE_SEAM])
    h.served.view = (_key, value) => value
    expect(await h.request()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    expect(h.seams.check('plan-switch').missing).toEqual([])
  })
  for (const [shape, reshape] of [
    ['the selection state without next', (value: any) => ({ lastUsed: value.lastUsed, pending: null })],
    ['a next without a model', (value: any) => ({ lastUsed: value.lastUsed, next: { provider: value.next.provider } })],
    ['a next whose reasoning effort is not a string', (value: any) => ({ lastUsed: value.lastUsed, next: { ...value.next, reasoningEffort: 3 } })],
  ] as const) {
    it(`holds a transition on a model choice served as ${shape}, then switches once it reads`, async () => {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      h.served.view = (key, value) => key === 'modelSelection' ? reshape(value) : value
      await h.enterPlan()
      expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined(); expect(h.calls).toEqual([])
      expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [PLAN_SELECTION_SEAM], mismatched: [] })
      h.served.view = (_key, value) => value
      expect(await h.request()).toEqual(main)
      expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
      expect(h.seams.check('plan-switch').missing).toEqual([])
    })
  }
  it('throws what a stopped unit threw where the registry-level read did, and the plan state its own', async () => {
    const h = setup()
    expect(await h.request()).toEqual(main)
    const selectionStop = new Error('model selection fold failed')
    h.served.stopped.set('modelSelection', selectionStop)
    // No transition is due, so the model choice is not read.
    expect(await h.request()).toEqual(main)
    h.plan.pending = true
    await expect(h.request()).rejects.toBe(selectionStop)
    // The cut names the first stopped unit in registration order; the plan state is read first.
    const planStop = new Error('plan fold failed')
    h.served.stopped.set('plan', planStop)
    await expect(h.request()).rejects.toBe(planStop)
    h.served.stopped.clear()
    expect(await h.request()).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    expect(h.seams.check('plan-switch').mismatched).toEqual([])
  })
})

describe('transitions wait for the boundary handle only so long', () => {
  const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  /** Let promise callbacks run without moving the fake clock. */
  const flush = async () => { for (let tick = 0; tick < 200; tick++) await Promise.resolve() }
  /** A promise and whether it has settled yet. */
  const watch = <T>(promise: Promise<T>) => {
    const state = { done: false, value: undefined as T | undefined }
    return Object.assign(promise.then(value => { state.done = true; state.value = value; return value }), { state })
  }
  it('holds the first step at most BOUNDARY_HANDLE_WAIT_MS for a registration that never settles, then goes on without the boundary', async () => {
    fakeTimers()
    try {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      h.served.handle = () => new Promise(() => {})
      h.rescope()
      const step = watch(h.request())
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS - 1)
      expect(step.state.done).toBe(false); expect(h.warnings).toEqual([])
      await vi.advanceTimersByTimeAsync(1); await flush()
      expect(step.state).toEqual({ done: true, value: main })
      expect(h.seams.check('plan-switch')).toEqual({ capability: 'plan-switch', missing: [], mismatched: [PLAN_BOUNDARY_SEAM] })
      expect(h.warnings).toHaveLength(1); expect(String(h.warnings[0]![0])).toContain('did not register within 1 s')
      // The scope waited once: later transitions go on at once, on the saved routes.
      expect(vi.getTimerCount()).toBe(0)
      const command = watch(h.command('/plan'))
      await flush()
      expect(command.state).toEqual({ done: true, value: 'success' })
      expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
      h.turn.open = true
      expect((await h.request()).model).toBe(smart.model); h.consume()
      await h.approveExit()
      await closesOnMain(h)
      expect(h.warnings).toHaveLength(1)
    } finally { vi.useRealTimers() }
  })
  it('lets an agent creation go on after the boundary wait, well within its own', async () => {
    fakeTimers()
    try {
      const h = setup(undefined, true)
      // The log keeps the plan active, and the approval in it is not this process's.
      h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
      h.logApproval(); h.select(main); h.consume()
      h.served.handle = () => new Promise(() => {})
      h.rescope()
      const creating = watch(h.created())
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS); await flush()
      expect(creating.state.done).toBe(true)
      expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
      expect(h.warnings).toHaveLength(1); expect(vi.getTimerCount()).toBe(0)
    } finally { vi.useRealTimers() }
  })
  it('uses a boundary handle that arrives after the wait from then on, and clears the report', async () => {
    fakeTimers()
    try {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      expect(await h.command('/plan design the change')).toBe('success')
      expect((await h.started[0])?.model).toBe(smart.model); h.consume()
      const deliver = h.served.handle
      let hand!: () => void
      h.served.handle = () => new Promise(resolve => { hand = () => { resolve(deliver()) } })
      h.rescope()
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS)
      expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_BOUNDARY_SEAM])
      // A step after the wait does not wait again.
      const step = watch(h.request())
      await flush()
      expect(step.state.done).toBe(true); h.consume()
      hand(); await flush()
      expect(h.seams.check('plan-switch').mismatched).toEqual([])
      // The saved route is lost: only the boundary still names the main model to close the plan on.
      await h.mains.set('s1', undefined)
      await h.approveExit()
      await closesOnMain(h)
      expect(h.warnings).toHaveLength(1)
    } finally { vi.useRealTimers() }
  })
  it('lets a step with a switch due go on when its scope ends during the wait, and leaves the switch to the next scope', async () => {
    fakeTimers()
    try {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      h.served.handle = () => new Promise(() => {})
      h.rescope()
      // The host commits plan mode past the switch's wrapper: the next assembly has a switch to make.
      h.event('plan/mode', { active: true })
      const step = watch(h.request().catch((cause: unknown) => cause))
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS / 2)
      expect(step.state.done).toBe(false)
      // The plugin reloads: the ended scope can no longer reach host services, so it switches nothing.
      h.reload(); await flush()
      expect(step.state).toEqual({ done: true, value: main })
      expect(h.calls).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
      // The new scope makes the switch once its own wait is over.
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS); await flush()
      expect(await h.request()).toEqual(main)
      expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
      expect(h.warnings).toHaveLength(1); expect(String(h.warnings[0]![0])).toContain('did not register within 1 s')
    } finally { vi.useRealTimers() }
  })
  it('lets a step still waiting go on when its scope ends, and reports nothing for the ended scope', async () => {
    fakeTimers()
    try {
      const h = setup(undefined, true)
      await h.request(); h.consume()
      h.served.handle = () => new Promise(() => {})
      h.rescope()
      const step = watch(h.request())
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS / 2)
      expect(step.state.done).toBe(false)
      // The plugin reloads: the step waiting in the ended scope goes on at once.
      h.reload(); await flush()
      expect(step.state).toEqual({ done: true, value: main })
      // The new scope bounds its own wait from its start; the ended one never warns.
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS / 2)
      expect(h.warnings).toEqual([])
      await vi.advanceTimersByTimeAsync(BOUNDARY_HANDLE_WAIT_MS / 2)
      expect(h.warnings).toHaveLength(1); expect(h.seams.check('plan-switch').mismatched).toEqual([PLAN_BOUNDARY_SEAM])
    } finally { vi.useRealTimers() }
  })
})

describe('plan boundary projection', () => {
  type State = ReturnType<typeof planBoundaryDefinition.init>
  const fold = (events: [string, unknown][], state: State = planBoundaryDefinition.init()) =>
    events.reduce((folded, [type, data]) => planBoundaryDefinition.apply(folded, { type, data }), state)
  const plan = (id: string, args = '') => ['command/run', { commandId: id, name: 'plan', args }] as [string, unknown]
  const done = (id: string, kind = 'success') => ['command/done', { commandId: id, kind }] as [string, unknown]
  it('records the selection in force when a plan begins and folds no approval', () => {
    let state = fold([['model/selection', main], ['plan/mode', { active: true }]])
    expect(state).toEqual({ active: true, current: main, main })
    state = fold([['request/header', { header: { config: smart } }]], state); expect(state.current).toEqual(smart)
    const before = state
    state = fold([
      ['tool/call', { name: 'exit_plan_mode', callId: 'ok' }],
      ['tool/result', { message: { toolCallId: 'ok', content: [{ type: 'text', text: 'Plan approved — plan mode exited; carry out the plan starting with your next step.' }] } }],
    ], state)
    expect(state).toBe(before)
    state = fold([['plan/mode', { active: false }]], state); expect(state).toEqual({ active: false, current: smart, main, atExit: smart })
    expect(planBoundaryDefinition.stateSchema.parse(state)).toEqual(state)
  })
  it('takes the main selection from the /plan that began the plan, though the switch logged the planning model first', () => {
    // A /plan queued during a turn: the switch runs when it succeeds, the host commits at the next step.
    const queued = fold([['model/selection', main], ['request/header', { header: { config: main } }], plan('c1'), done('c1'), ['model/selection', smart], ['request/header', { header: { config: main } }], ['plan/mode', { active: true }]])
    expect(queued).toMatchObject({ main }); expect(queued.prior).toBeUndefined()
    // Any later plan begins from the selection in force at its own /plan.
    const next = fold([['plan/mode', { active: false }], ['model/selection', smart], ['request/header', { header: { config: smart } }], plan('c2'), done('c2'), ['model/selection', main], ['plan/mode', { active: true }]], queued)
    expect(next.main).toEqual(smart)
  })
  it('keeps the selection logged right before a plan began as its prior, where the switch may have logged its own', () => {
    // `/plan <message>` between turns: the switch logs the planning model right before the /plan runs.
    const ahead = fold([['model/selection', main], ['request/header', { header: { config: main } }], ['model/selection', smart], plan('c1', ' design it'), ['plan/mode', { active: true }], done('c1')])
    expect(ahead).toMatchObject({ active: true, main: smart, prior: main }); expect(ahead.recent).toBeUndefined()
    expect(planBoundaryDefinition.stateSchema.parse(ahead)).toEqual(ahead)
    // A host commit right after a switch at assembly, with no /plan seen.
    const assembled = fold([['model/selection', main], ['request/header', { header: { config: main } }], ['model/selection', smart], ['plan/mode', { active: true }]])
    expect(assembled).toMatchObject({ main: smart, prior: main })
    // Any other event between them ends it.
    const apart = fold([['model/selection', main], ['model/selection', smart], ['request/header', { header: { config: smart } }], plan('c1', ' design it'), ['plan/mode', { active: true }]])
    expect(apart.main).toEqual(smart); expect(apart.prior).toBeUndefined()
    // The plan's own record lasts until the next plan begins.
    expect(fold([['plan/mode', { active: false }]], ahead)).toMatchObject({ main: smart, prior: main })
  })
  it('ignores a /plan that failed, or one an earlier commit of the other state did not settle', () => {
    const failed = fold([['model/selection', main], plan('c1'), done('c1', 'error'), ['model/selection', smart], ['plan/mode', { active: true }]])
    expect(failed.main).toEqual(smart)
    // An approved exit commits while a /plan waits for its attachments; that /plan then queues plan mode.
    const active = fold([['model/selection', main], ['plan/mode', { active: true }], ['model/selection', smart]])
    const replanned = fold([['model/selection', main], plan('c2', ' also cover X'), ['plan/mode', { active: false }], done('c2'), ['model/selection', smart], ['plan/mode', { active: true }]], active)
    expect(replanned.main).toEqual(main)
    // `/plan off` drops the selection of a /plan before it.
    const off = fold([['model/selection', main], plan('c3'), done('c3'), plan('c4', ' off'), done('c4'), ['model/selection', smart], ['plan/mode', { active: true }]])
    expect(off.main).toEqual(smart)
  })
  it('V5 keeps the first /plan intent when a later /plan in the same turn succeeds after other events', () => {
    const state = fold([
      ['model/selection', main], ['request/header', { header: { config: main } }], plan('c1'), done('c1'), ['model/selection', smart],
      ['command/run', { commandId: 'h1', name: 'feedback', args: '' }], ['command/done', { commandId: 'h1', kind: 'error' }],
      plan('c2', ' also cover X'), done('c2'), ['plan/mode', { active: true }],
    ])
    expect(state.main).toEqual(main)
  })
  it('keeps a prior only for a /plan that carried a message or attachments', () => {
    const picked = [['model/selection', main], ['request/header', { header: { config: main } }], ['model/selection', smart]] as [string, unknown][]
    const notice = ['agent/inbox/spliced', { target: 'next-step', inserted: [{ role: 'user', source: { kind: 'plan-mode' } }] }] as [string, unknown]
    const input = ['agent/inbox/spliced', { target: 'next-step', inserted: [{ role: 'user', source: { kind: 'user' } }] }] as [string, unknown]
    // A bare /plan between turns: the switch never runs ahead of one.
    const bare = fold([...picked, plan('c1'), ['plan/mode', { active: true }], notice, done('c1')])
    expect(bare).toMatchObject({ active: true, main: smart }); expect(bare.prior).toBeUndefined(); expect(bare.command).toBeUndefined()
    // Attachments only: the handler steers them after the plan/mode it commits.
    const attached = fold([...picked, plan('c2'), ['plan/mode', { active: true }], notice, input, done('c2')])
    expect(attached).toMatchObject({ active: true, main: smart, prior: main }); expect(attached.command).toBeUndefined(); expect(attached.intent).toBeUndefined()
    expect(planBoundaryDefinition.stateSchema.parse(attached)).toEqual(attached)
    // A bare /plan queued during a turn, then committed.
    const queued = fold([...picked, plan('c3'), done('c3'), ['plan/mode', { active: true }]])
    expect(queued.main).toEqual(smart); expect(queued.prior).toBeUndefined()
    // During a turn the steered message settles the input before command/done.
    const steered = fold([...picked, plan('c4'), input, done('c4'), ['plan/mode', { active: true }]])
    expect(steered).toMatchObject({ main: smart, prior: main })
  })
  it('keeps no prior for a /plan inside a turn, where the selection logged right before it is the user\'s own', () => {
    const inside = fold([['model/selection', main], ['turn/start', { turn: 1 }], ['model/selection', smart], plan('c1', ' also cover X'), done('c1')])
    expect(inside).toMatchObject({ turn: true, intent: { selection: smart } }); expect(inside.intent?.prior).toBeUndefined()
    expect(planBoundaryDefinition.stateSchema.parse(inside)).toEqual(inside)
    // The same /plan between turns keeps it, whether or not a turn ran before.
    const between = fold([['model/selection', main], ['model/selection', smart], plan('c1', ' also cover X'), done('c1')])
    expect(between.intent).toEqual({ selection: smart, prior: main })
    const after = fold([['turn/start', { turn: 1 }], ['turn/end', { turn: 1 }], ['model/selection', main], ['model/selection', smart], plan('c1', ' also cover X'), done('c1')])
    expect(after.intent).toEqual({ selection: smart, prior: main }); expect(after.turn).toBeUndefined()
    // A fork or a restore starts its Session outside any turn.
    expect(fold([['session/end-seed', { inherited: true }]], inside)).toEqual({ active: false, current: smart, orphan: { selection: smart } })
  })
  it('counts a /plan whose command/done kind it cannot read as a success, and only an error kind as a failure', () => {
    const unread = (id: string) => ['command/done', { commandId: id, outcome: 'success' }] as [string, unknown]
    // The switch may settle such a /plan from its execution and log the planning model before the host commits.
    const queued = fold([['model/selection', main], ['request/header', { header: { config: main } }], plan('c1'), unread('c1'), ['model/selection', smart], ['plan/mode', { active: true }]])
    expect(queued).toMatchObject({ active: true, main }); expect(queued.prior).toBeUndefined()
    expect(fold([['session/end-seed', {}]], fold([['model/selection', main], plan('c1'), unread('c1')])).orphan).toEqual({ selection: main })
    expect(fold([['model/selection', main], plan('c1'), done('c1'), plan('c2', ' off'), unread('c2')]).intent).toBeUndefined()
    expect(fold([['model/selection', main], plan('c1'), done('c1', 'error')]).intent).toBeUndefined()
  })
  it('begins a later plan from the selection in force then, while the /plan that began an earlier one still runs', () => {
    const other = { provider: 'other', model: 'picked' }
    const state = fold([
      ['model/selection', main], ['request/header', { header: { config: main } }], ['model/selection', smart], plan('c1', ' design it'),
      ['plan/mode', { active: true }], ['plan/mode', { active: false }], ['model/selection', other], ['plan/mode', { active: true }], done('c1'),
    ])
    expect(state).toMatchObject({ active: true, main: other, prior: smart }); expect(state.command).toBeUndefined()
  })
  it('sets aside a /plan intent a fork or a restore drops, until a selection, a plan state or another /plan follows', () => {
    const queued = fold([['model/selection', main], ['request/header', { header: { config: main } }], plan('c1'), done('c1'), ['model/selection', smart], plan('c2', ' design it')])
    expect(queued.intent).toEqual({ selection: main }); expect(queued.command?.id).toBe('c2')
    for (const seed of [{ inherited: true }, {}]) {
      const reopened = fold([['session/end-seed', seed]], queued)
      expect(reopened.intent).toBeUndefined(); expect(reopened.command).toBeUndefined()
      expect(reopened.orphan).toEqual({ selection: main })
      expect(planBoundaryDefinition.stateSchema.parse(reopened)).toEqual(reopened)
      // The command still running at the cut never settles in the new Session.
      expect(fold([done('c2')], reopened)).toEqual(reopened)
      expect(fold([['request/header', { header: { config: smart } }]], reopened).orphan).toEqual({ selection: main })
      expect(fold([['model/selection', main]], reopened).orphan).toBeUndefined()
      expect(fold([['plan/mode', { active: true }]], reopened).orphan).toBeUndefined()
      expect(fold([plan('c3', ' off')], reopened).orphan).toBeUndefined()
    }
    const settled = fold([['model/selection', main], plan('c1'), done('c1'), ['plan/mode', { active: true }]])
    expect(fold([['session/end-seed', { inherited: true }]], settled)).toEqual(settled)
  })
})

/** A host refusal for every model selection until the gate changes, already handled so no rejection goes unseen. */
function refusing(message: string): Promise<void> {
  const refused = Promise.reject(new Error(message))
  refused.catch(() => {})
  return refused
}
const restoreRefused = 'Cannot restore the pre-plan main model droid/sonnet · high: droid is unavailable. Pick another model to continue.'

describe('a restore the host refuses', () => {
  /** Model selections the switch made for the main model. */
  const restores = (h: Harness) => h.calls.filter(call => call.model === main.model)
  it('names the route and the way out, retries until the user picks another model, and never restores over that pick', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    // The exit tool's early restore fails and leaves the request to report it.
    await expect(h.approveExit()).resolves.toEqual({ approved: true })
    expect(h.warnings.map(([, cause]) => (cause as Error).message)).toEqual([restoreRefused])
    await expect(h.request()).rejects.toThrow(restoreRefused)
    // The host's reason appears once, and no cause repeats it.
    const failure = await h.request().catch((cause: unknown) => cause as Error)
    expect(failure.message).toBe(restoreRefused); expect(failure.cause).toBeUndefined()
    expect(h.mains.get('s1')).toEqual(main); expect(h.plan.active).toBe(true)
    const picked = { provider: 'manual', model: 'opus' }
    h.select(picked)
    expect(await h.request()).toEqual(picked); h.consume()
    expect(h.mains.get('s1')).toBeUndefined()
    await h.commit(); expect(h.plan.active).toBe(false)
    // The main model is available again: the pick stands.
    h.gate(Promise.resolve())
    expect(await h.request()).toEqual(picked); expect(h.nextRoute()).toEqual(picked)
    expect(await h.command('/plan off')).toBe('success')
    expect(await h.request()).toEqual(picked)
    expect(restores(h)).toEqual([])
  })
  it('keeps the exit due on /plan off alone, or on picking the planning model or the choice at the refusal again', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    expect(await h.command('/plan off')).toBe('success')
    await expect(h.request()).rejects.toThrow(restoreRefused)
    h.select({ ...smart }); await expect(h.request()).rejects.toThrow(restoreRefused)
    // Another reasoning effort of the same model is no other model.
    h.select({ ...smart, reasoningEffort: 'low' }); await expect(h.request()).rejects.toThrow(restoreRefused)
    h.select({ ...smart }); await expect(h.request()).rejects.toThrow(restoreRefused)
    expect(h.mains.get('s1')).toEqual(main); expect(restores(h)).toEqual([])
    h.gate(Promise.resolve())
    expect(await h.prompt()).toEqual(main)
    expect(h.nextRoute()).toMatchObject(main); expect(h.mains.get('s1')).toBeUndefined(); h.consume()
    await h.commit(); expect(h.plan.active).toBe(false)
    expect(await h.request()).toEqual(main)
  })
  it('stops a direct step fixed on the wrong model when a refused restoration finally succeeds at assembly', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    h.gate(Promise.resolve())
    await expect(h.request()).rejects.toThrow(/restored.*retry/i)
    await closesOnMain(h)
  })
  it('preserves a replacement selected after a committed /plan off when the host restarts before the next message', async () => {
    const h = await planning()
    h.turn.open = false
    h.gate(refusing('droid is unavailable'))
    expect(await h.command('/plan off')).toBe('success')
    expect(h.plan.active).toBe(false)
    expect(h.mains.get('s1')).toEqual(main)
    const replacement = { provider: 'manual', model: 'replacement' }
    h.select(replacement)
    h.restart()
    await h.created()
    expect(await h.request()).toEqual(replacement)
    expect(h.mains.get('s1')).toBeUndefined()
  })
  it('drops the refusal when a /plan selects plan mode again, so the next exit restores main over a model picked during the plan', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    // The plan goes on: the host drops the approved exit it queued.
    expect(await h.command('/plan')).toBe('success')
    expect((await h.request()).model).toBe(smart.model); h.consume()
    const drafting = { provider: 'manual', model: 'draft' }
    h.select(drafting); expect(await h.request()).toEqual(drafting); h.consume()
    expect(h.mains.get('s1')).toEqual(main)
    h.gate(Promise.resolve())
    await h.approveExit()
    await closesOnMain(h)
  })
  it('counts a model the user picked during the plan as the choice at the refusal', async () => {
    const h = await planning()
    const drafting = { provider: 'manual', model: 'draft' }
    h.select(drafting); expect(await h.request()).toEqual(drafting); h.consume()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    h.select({ ...drafting }); await expect(h.request()).rejects.toThrow(restoreRefused)
    h.select({ ...drafting, reasoningEffort: 'high' }); await expect(h.request()).rejects.toThrow(restoreRefused)
    const other = { provider: 'manual', model: 'other' }
    h.select(other); expect(await h.request()).toEqual(other)
    expect(h.mains.get('s1')).toBeUndefined(); expect(restores(h)).toEqual([])
  })
  it('keeps the refusal across a plugin reload, so a pick made before it still ends the exit', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    const picked = { provider: 'manual', model: 'opus' }
    h.select(picked); h.reload()
    expect(await h.request()).toEqual(picked); h.consume()
    expect(h.mains.get('s1')).toBeUndefined()
    await h.commit(); expect(h.plan.active).toBe(false)
    h.gate(Promise.resolve())
    expect(await h.request()).toEqual(picked); expect(restores(h)).toEqual([])
  })
  it('forgets the refusal in a restart, with the approved exit the host held in memory: the plan goes on, and its next exit restores main', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    h.restart()
    // The log still has the plan active, and the saved route still names main.
    expect((await h.request()).model).toBe(smart.model); h.consume()
    expect(h.plan.active).toBe(true); expect(h.mains.get('s1')).toEqual(main)
    h.turn.open = true; await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    // A pick made before the next restart is dropped with that exit as well:
    // the plan is active again, so it plans.
    h.select({ provider: 'manual', model: 'opus' })
    h.restart(); h.gate(Promise.resolve())
    await h.created()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('keeps a pick that ended the exit before a restart', async () => {
    const h = await planning()
    h.gate(refusing('droid is unavailable'))
    await h.approveExit()
    await expect(h.request()).rejects.toThrow(restoreRefused)
    const picked = { provider: 'manual', model: 'opus' }
    h.select(picked); expect(await h.request()).toEqual(picked); h.consume()
    await h.commit()
    h.restart(); h.gate(Promise.resolve())
    await h.created()
    expect(await h.request()).toEqual(picked); expect(restores(h)).toEqual([]); expect(h.mains.get('s1')).toBeUndefined()
  })
  it('explains a planning model the host refuses when the plan begins, and /plan off still leaves the plan on the model picked last', async () => {
    const h = setup(undefined, true)
    await h.request(); h.consume()
    // Only the planning model is refused.
    const select = h.services.sessionController!.selectModel as (request: ModelSelectionConfig & { sessionId: string }) => Promise<void>
    h.services.sessionController!.selectModel = async (request: ModelSelectionConfig & { sessionId: string }) => {
      if (request.provider === smart.provider) throw new Error('step is unavailable.')
      return select(request)
    }
    const entry = 'Cannot switch to the planning model step/step-model: step is unavailable. Change the planning model in the plugin settings, or leave the plan with /plan off.'
    expect(await h.command('/plan')).toBe('success')
    expect(h.warnings.map(([, cause]) => (cause as Error).message)).toEqual([entry])
    const failure = await h.request().catch((cause: unknown) => cause as Error)
    expect(failure.message).toBe(entry); expect(failure.cause).toBeUndefined()
    // A pick does not leave the plan: the next step tries the planning model again.
    const picked = { provider: 'manual', model: 'opus' }
    h.select(picked); await expect(h.request()).rejects.toThrow(entry)
    h.select({ ...main })
    expect(await h.command('/plan off')).toBe('success')
    expect(await h.request()).toEqual(main)
    expect(h.mains.get('s1')).toBeUndefined(); expect(h.calls).toEqual([])
    // /plan off leaves a plan whose planning model was refused, without a refusal of its own.
    expect(await h.command('/plan')).toBe('success')
    await expect(h.request()).rejects.toThrow(entry)
    expect(await h.command('/plan off')).toBe('success')
    expect(await h.request()).toEqual(main); expect(h.calls).toEqual([])
  })
})

describe('without a planning model', () => {
  /** A saved-route store that records every write. */
  const recording = () => {
    const values = new Map<string, ModelSelectionConfig>()
    const writes: unknown[] = []
    const store: PlanMainStore = { get: id => values.get(id), async set(id, value) { writes.push([id, value]); if (value) values.set(id, { ...value }); else values.delete(id) } }
    return { store, writes }
  }
  const picked = { provider: 'manual', model: 'opus' }
  for (const exit of ['approval', '/plan off'] as const) {
    it(`saves and switches nothing, and keeps a model picked during the plan after the ${exit}`, async () => {
      const { store, writes } = recording()
      const h = setup({}, true, store)
      await h.request(); h.consume()
      expect(await h.command('/plan')).toBe('success')
      expect(await h.request()).toEqual(main); h.consume()
      h.select(picked); expect(await h.request()).toEqual(picked); h.consume()
      if (exit === 'approval') { h.turn.open = true; await h.approveExit(); expect(await h.request()).toEqual(picked); h.consume(); await h.commit() }
      else expect(await h.command('/plan off')).toBe('success')
      expect(h.plan.active).toBe(false)
      expect(await h.request()).toEqual(picked)
      expect(h.calls).toEqual([]); expect(writes).toEqual([])
    })
  }
  it('saves nothing for a plan it first sees active, after a restart or in a created agent', async () => {
    const { store, writes } = recording()
    const h = setup({}, true, store)
    h.select(main); h.event('plan/mode', { active: true }); h.consume()
    await h.created(); expect(await h.request()).toEqual(main)
    h.restart(); await h.created()
    h.turn.open = true; await h.approveExit(); expect(await h.request()).toEqual(main)
    expect(h.calls).toEqual([]); expect(writes).toEqual([])
  })
  it('still restores the route a plan saved when a planning model was configured, after the configuration changes to follow the main model', async () => {
    const config: Config = { planPlanning: { mode: 'custom', selection: smart } }
    const h = setup(config, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    config.planPlanning = { mode: 'follow-main' }
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('still restores that route after a restart that came after the configuration change', async () => {
    const config: Config = { planPlanning: { mode: 'custom', selection: smart } }
    const h = setup(config, true)
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    config.planPlanning = { mode: 'follow-main' }
    h.restart(); await h.created()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    expect(h.mains.get('s1')).toEqual(main)
    h.turn.open = true; await h.approveExit()
    await closesOnMain(h)
  })
  it('restores nothing for a plan entered without a planning model when one is configured during the plan', async () => {
    const { store, writes } = recording()
    const config: Config = {}
    const h = setup(config, true, store)
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    expect(await h.request()).toEqual(main); h.consume()
    config.planPlanning = { mode: 'custom', selection: smart }
    // The plan began on the session's model, and goes on there.
    expect(await h.request()).toEqual(main); h.consume()
    h.select(picked); expect(await h.request()).toEqual(picked); h.consume()
    h.turn.open = true; await h.approveExit()
    expect(await h.request()).toEqual(picked); h.consume(); await h.commit()
    expect(await h.request()).toEqual(picked)
    expect(h.calls).toEqual([]); expect(writes).toEqual([])
  })
  it('keeps such a plan on the session\'s model through a plugin reload, and forgets it once the plan has ended', async () => {
    const { store, writes } = recording()
    const config: Config = {}
    const h = setup(config, true, store)
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    expect(await h.request()).toEqual(main); h.consume()
    config.planPlanning = { mode: 'custom', selection: smart }
    h.select(picked); h.reload()
    expect(await h.request()).toEqual(picked); h.consume()
    h.turn.open = true; await h.approveExit()
    expect(await h.request()).toEqual(picked); h.consume(); await h.commit()
    expect(await h.request()).toEqual(picked)
    expect(h.calls).toEqual([]); expect(writes).toEqual([])
    // The next plan uses the planning model now configured.
    await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    expect(h.mains.get('s1')).toEqual(picked)
  })
  it('forgets such a plan once an instance sees it ended, so a later plan begun during a reload plans', async () => {
    const config: Config = {}
    const h = setup(config, true)
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    expect(await h.request()).toEqual(main); h.consume()
    config.planPlanning = { mode: 'custom', selection: smart }
    // The plan ends right before a reload; the next instance first sees it ended.
    h.event('plan/mode', { active: false }); h.reload()
    expect(await h.request()).toEqual(main); h.consume()
    // Another plan begins during the next reload.
    h.dispose(); h.event('plan/mode', { active: true }); h.reload()
    await h.request()
    expect(h.nextRoute()).toMatchObject(smart); expect(h.mains.get('s1')).toEqual(main)
  })
  it('takes up such a plan after a restart like any plan it first sees active: it saves the logged main model and plans', async () => {
    const config: Config = {}
    const h = setup(config, true)
    await h.request(); h.consume()
    expect(await h.command('/plan')).toBe('success')
    expect(await h.request()).toEqual(main); h.consume()
    config.planPlanning = { mode: 'custom', selection: smart }
    h.restart(); await h.created()
    expect(h.mains.get('s1')).toEqual(main); expect(h.nextRoute()).toMatchObject(smart)
    h.turn.open = true
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.approveExit()
    await closesOnMain(h)
  })
  it('uses a manual pick as the main model if a following plan resumes with a new planning model', async () => {
    const config: Config = {}
    const h = setup(config, true)
    await h.request(); h.consume(); await h.enterPlan()
    h.select(picked)
    await h.request(); h.consume()
    config.planPlanning = { mode: 'custom', selection: smart }
    h.restart(); await h.created()
    expect(h.mains.get('s1')).toEqual(picked)
    expect(h.nextRoute()).toMatchObject(smart)
    await h.command('/plan off')
    expect(await h.request()).toEqual(picked)
  })
  it('throws for a lost saved route only where the plan switched when it began', async () => {
    const h = setup(undefined, true)
    // No boundary handle either: nothing else names the main model.
    h.served.handle = async () => ({})
    h.rescope()
    await h.request(); h.consume(); await h.enterPlan()
    expect((await h.request()).model).toBe(smart.model); h.consume()
    await h.mains.set('s1', undefined)
    h.turn.open = true; await h.approveExit()
    await expect(h.request()).rejects.toThrow('Cannot restore the main model: no saved pre-plan selection')
  })
})

describe('a plan recovery file the store cannot load', () => {
  it('keeps the current model after repairing a file if planning followed the main model', async () => {
    const h = setup({}, true)
    const manual = { provider: 'manual', model: 'replacement' }
    await h.request(); h.consume(); await h.enterPlan()
    h.select(manual); await h.request(); h.consume()
    h.mains.ready = async () => { throw new Error('corrupt recovery file') }
    h.restart(); await h.created()
    h.mains.ready = async () => {}
    expect(await h.command('/plan off')).toBe('success')
    expect(await h.request()).toEqual(manual)
  })

  it('restores the logged main if the user removes the unreadable file and immediately runs /plan off', async () => {
    const h = await planning()
    h.turn.open = false
    await h.mains.set('s1', undefined)
    h.mains.ready = async () => { throw new Error('corrupt recovery file') }
    h.restart(); await h.created()
    h.mains.ready = async () => {}
    expect(await h.command('/plan off')).toBe('success')
    expect(await h.request()).toEqual(main)
  })
  const oldHome = process.env.DSH_HOME
  afterEach(() => { if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome })
  /** The real store over a fresh DSH home whose recovery file holds `text`. */
  async function stored(text: string) {
    const home = await mkdtemp(join(tmpdir(), 'model-switch-plan-'))
    process.env.DSH_HOME = home
    const dir = join(home, 'storages', 'model-switch')
    await mkdir(dir, { recursive: true })
    const file = join(dir, PLAN_MAINS_FILE)
    await writeFile(file, text)
    return { file, store: new SessionOverrideStore(PLAN_MAINS_FILE, { errors: PLAN_MAINS_LOAD_ERRORS, retryFailedLoad: true }) }
  }
  const blocked = 'Requests in main sessions are blocked until the file is fixed or removed. Removing it drops the pre-plan models saved for plans in progress'
  for (const [shape, text, problem] of [
    ['corrupt', '{corrupt', 'is not valid JSON: Expected property name'],
    ['wrong-shape', '[]', 'is not an object of session IDs to saved models'],
    ['wrong-entry', JSON.stringify({ s1: { model: 5 } }), 'holds an invalid saved model for session s1'],
  ] as const) {
    it(`blocks main requests with an error naming the ${shape} file, and takes the file up once it is removed`, async () => {
      const { file, store } = await stored(text)
      const h = setup(undefined, true, store)
      const failure = await h.request().catch((cause: unknown) => cause as Error)
      expect(failure.message).toContain(`The plan recovery file ${file} ${problem}`)
      expect(failure.message).toContain(blocked)
      expect(failure.message).not.toContain('delegation')
      expect(h.calls).toEqual([])
      await rm(file)
      expect(await h.request()).toEqual(main)
    })
  }
  it('restores the main model the session log recorded for a plan in progress once the file is removed', async () => {
    const { file, store } = await stored('{corrupt')
    const h = setup(undefined, true, store)
    h.select(main); h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    await expect(h.request()).rejects.toThrow(file)
    await rm(file)
    expect((await h.request()).model).toBe(smart.model); h.consume()
    expect(store.get('s1')).toEqual(main)
    h.turn.open = true; await h.approveExit()
    await closesOnMain(h)
  })
  it('keeps the current model at the exit of a plan in progress whose session log recorded no main model', async () => {
    const { file, store } = await stored('{corrupt')
    const h = setup(undefined, true, store)
    h.event('plan/mode', { active: true }); h.select(smart); h.consume()
    await expect(h.request()).rejects.toThrow(file)
    await rm(file)
    expect((await h.request()).model).toBe(smart.model); h.consume()
    h.turn.open = true; await h.approveExit()
    expect((await h.request()).model).toBe(smart.model); expect(h.calls).toEqual([])
  })
})
