/**
 * Delegation calls dispatched the way DSH runs the calls of a PTC program:
 * through the host's own executor (prepare, the `tools/execute` waterfall, the
 * tool body, complete) and with no system prompt assembly first, because the
 * program's step declares only the program tool. The definitions are the
 * shipped native delegation tools with model selection and discovery on, as
 * the bundled presets configure them, and one definition serves every session.
 */
import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ToolExecutionPipeline } from '@deepseek-ai/dsh-tools/pipeline'
import { apply as applyNativeTool } from '@deepseek-ai/dsh-tool-subagent'
import { installSubagentCatalog, assertCatalogRoute } from '../src/subagent-catalog.ts'
import { installSubagentRouting } from '../src/subagent-routing.ts'
import { RouteEnforcer, type RoutingAgent } from '../src/route-enforcer.ts'
import { HostSeams } from '../src/host-seams.ts'
import { hostServices, memoryLocks } from './route-fixture.ts'
import type { ModelSelectionConfig } from '../src/shared.ts'

const main = { provider: 'droid', model: 'main', reasoningEffort: 'high' }
const step = { provider: 'step', model: 'planner', reasoningEffort: 'max' }
/** Route fields a program writes: the step route, which the host's allowlist does not admit. */
const written = { provider: step.provider, model: step.model, reasoning_effort: step.reasoningEffort }
/** A root chat on the main model; without a pick of its own its children follow that model. */
const chat = (id: string) => ({ id, session: { header: { origin: 'user' } }, options: main, model: { current: () => main } })
interface Outcome { isError: boolean; value?: unknown; content: { type: string; text?: string }[]; error?: { message?: string; info?: { code?: string } } }
const textOf = (result: Outcome) => result.content.filter(part => part.type === 'text').map(part => part.text).join('')

async function setup() {
  const definitions = new Map<string, any>()
  // The host's allowlist admits only the parent's route.
  const policy = [{ provider: main.provider, model: main.model }]
  const llm = {
    listProviders: () => [main.provider, step.provider].map(id => ({ id, name: id })),
    listModels: async (provider: string) => [{ id: provider === main.provider ? main.model : step.model, name: provider }],
    async resolveCallConfig(route: ModelSelectionConfig) { return route },
  }
  const locks = memoryLocks()
  const childOf = new Map<string, string>()
  let authority!: RouteEnforcer
  let children = 0
  const provider = { name: 'dsh', inheritsParentContext: false, continuable: true as const, capabilities: { agentOptions: true, depthLimit: true, agentPreset: true } }
  // The host creates the child inside the start, as `agent/created` reports it.
  const start = vi.fn(async (spec: { parent: RoutingAgent; agentOptions?: unknown }) => {
    const child = { id: `child-${++children}`, session: { header: { origin: 'subagent', parentSession: spec.parent.id } } }
    childOf.set(spec.parent.id, child.id)
    await authority.created(child as never)
    return { childId: child.id, name: `agent-${children}`, result: new Promise(() => {}), dispose: async () => {} }
  })
  const runtime = { startActivation: start, getProvider: () => provider, resolveMaxDepth: (value: unknown) => value ?? 1, maxActiveSubagents: 4 }
  const services = hostServices({ llm, subagents: runtime, subagentModelSelection: { allowedRoutes: () => policy, defaultRoute: () => undefined } })
  // The shipped tool registers its definitions once, for every Agent.
  applyNativeTool({
    subagents: runtime, get: services, logger: { warn() {}, info() {} },
    tools: { register(tool: any) { definitions.set(tool.name, tool); return () => definitions.delete(tool.name) } },
    systemPrompt: { context() {}, getContextOrder: () => 0 },
    on: () => () => {}, effect: (install: () => () => void) => install(),
  } as never, { provider: 'dsh', maxDepth: 2, modelSelection: true, modelDiscovery: true })
  const natives = new Map([...definitions].map(([name, definition]) => [name, definition.execute]))
  const picks = new Map<string, ModelSelectionConfig>()
  const scope = { get: services, subagents: runtime, logger: { warn() {}, info() {} },
    inject(_deps: unknown, apply: (ctx: unknown) => void) { apply(scope) }, effect(install: () => () => void) { install() } }
  const admit = async (route: ModelSelectionConfig) => { await assertCatalogRoute(scope as never, route); return llm.resolveCallConfig(route) }
  authority = new RouteEnforcer(scope as never, () => ({}), { ready: async () => {}, get: id => picks.get(id) }, locks, admit, new HostSeams(scope as never))
  installSubagentRouting(scope as never, authority)
  // The catalog runs in a real cordis plugin scope, which an unload disposes.
  const root = new Context()
  class Tools extends Service { checkGuards() { return undefined } }
  new Tools(root, 'tools')
  const load = async () => { const fiber = root.plugin({ name: 'model-switch', apply: (ctx: Context) => installSubagentCatalog(ctx, authority) }); await fiber; return fiber }
  const plugin = await load()
  // A later `tools/execute` listener, such as a host policy: a call reaches it only if the plugin passes it on.
  const reached: string[] = []
  root.on('tools/execute', (exec, next) => { reached.push(exec.name); return next() })
  // A PTC registry's executor for program calls: it resolves its bindings, which no assembly saw.
  const executor = new ToolExecutionPipeline(root, { get: name => definitions.get(name) })
  const observed: { name: string; arguments: unknown }[] = []
  root.on('tools/result', exec => { observed.push({ name: exec.name, arguments: exec.arguments }) })
  let calls = 0
  const call = async (name: string, args: Record<string, unknown>, agent: RoutingAgent): Promise<Outcome> => {
    const prepared = await executor.prepare({ callId: `call-${++calls}` as never, name, arguments: args, agent: agent as never,
      parent: { token: Symbol('run_code') as never, host: undefined }, signal: new AbortController().signal })
    const outcome = prepared.kind === 'dispatch' ? await executor.dispatch(prepared.exec) : prepared
    return await executor.complete(prepared.exec, outcome) as unknown as Outcome
  }
  const assemble = (context: unknown) => root.waterfall('system-prompt/assemble', {} as never, context as never, async () => ({}) as never)
  return { definitions, natives, picks, locks, childOf, start, root, plugin, load, call, observed, reached, assemble }
}

describe('delegation calls a PTC program makes, dispatched by the host executor without assembly', () => {
  it('lists only the locked route and starts on it, dropping the route fields before the host allowlist and recording them', async () => {
    const h = await setup(); const lead = chat('lead')
    const listed = await h.call('list_subagent_models', {}, lead)
    expect(listed.isError).toBe(false)
    expect(textOf(listed)).toBe('User-locked child model: droid/main · high. Model and effort arguments cannot change this route. Omit them when delegating.')
    const started = await h.call('subagent', { description: 'child', prompt: 'Reply OK', ...written }, lead)
    expect(started).toMatchObject({ isError: false, value: { kind: 'activation', name: 'agent-1' } })
    expect(h.start).toHaveBeenCalledOnce()
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ parent: lead, agentOptions: main })
    expect(h.locks.get(h.childOf.get(lead.id)!)).toMatchObject({ selection: main, source: 'follow-main', conflict: step })
    // The plugin adapts the definition, never the call: observers still see the fields the program wrote,
    // and both calls went on through the rest of the waterfall.
    expect(h.observed.at(-1)).toEqual({ name: 'subagent', arguments: { description: 'child', prompt: 'Reply OK', ...written } })
    expect(h.reached).toEqual(['list_subagent_models', 'subagent'])
  })

  it('follows the calling session’s lock in two sessions at once through the same definitions', async () => {
    const h = await setup(); const picked = chat('picked'), following = chat('following')
    h.picks.set(picked.id, step)
    const [pickedList, followingList] = await Promise.all([h.call('list_subagent_models', {}, picked), h.call('list_subagent_models', {}, following)])
    expect(textOf(pickedList)).toContain('User-locked child model: step/planner · max.')
    expect(textOf(followingList)).toContain('User-locked child model: droid/main · high.')
    const starts = await Promise.all([picked, following].map(agent => h.call('subagent', { description: 'child', prompt: 'Reply OK', ...written }, agent)))
    expect(starts.map(result => result.isError)).toEqual([false, false])
    // The same fields are the session's own route in one and a conflict in the other.
    const pickedLock = h.locks.get(h.childOf.get(picked.id)!), followingLock = h.locks.get(h.childOf.get(following.id)!)
    expect(pickedLock).toMatchObject({ selection: step, source: 'session' }); expect(pickedLock).not.toHaveProperty('conflict')
    expect(followingLock).toMatchObject({ selection: main, source: 'follow-main', conflict: step })
    const optionsOf = (agent: RoutingAgent) => h.start.mock.calls.find(([spec]) => spec.parent === agent)?.[0].agentOptions
    expect(optionsOf(picked)).toMatchObject(step); expect(optionsOf(following)).toMatchObject(main)
  })

  it('adapts each definition once, also after assembly adapted it, and unload restores every one it adapted', async () => {
    const h = await setup(); const lead = chat('lead')
    const list = h.definitions.get('list_subagent_models'), subagent = h.definitions.get('subagent')
    // A direct step declared the list tool; the program's subagent binding is seen at dispatch only.
    await h.assemble({ agent: lead, toolStep: { declarations: [list] } })
    const listAdapted = list.execute
    expect(listAdapted).not.toBe(h.natives.get('list_subagent_models')); expect(subagent.execute).toBe(h.natives.get('subagent'))
    await h.call('list_subagent_models', {}, lead)
    expect(list.execute).toBe(listAdapted)
    await h.call('subagent', { description: 'first', prompt: 'Reply OK', ...written }, lead)
    const subagentAdapted = subagent.execute
    expect(subagentAdapted).not.toBe(h.natives.get('subagent'))
    await h.call('subagent', { description: 'second', prompt: 'Reply OK', ...written }, lead)
    expect(subagent.execute).toBe(subagentAdapted)
    // One adaptation: the second start records the fields the model wrote, as the first did.
    expect(h.locks.get('child-2')).toMatchObject({ selection: main, conflict: step })
    await h.plugin.dispose()
    expect(list.execute).toBe(h.natives.get('list_subagent_models')); expect(subagent.execute).toBe(h.natives.get('subagent'))
    // Nothing of the plugin is left on the host's dispatch path.
    expect(textOf(await h.call('list_subagent_models', {}, lead))).toBe('droid — droid')
    const refused = await h.call('subagent', { description: 'third', prompt: 'Reply OK', ...written }, lead)
    expect(refused.isError).toBe(true); expect(textOf(refused)).toContain('is not allowed by the current subagent model selection setting')
    expect(h.start).toHaveBeenCalledTimes(2)
    // A reload adapts again, once.
    const reloaded = await h.load()
    await h.call('subagent', { description: 'fourth', prompt: 'Reply OK', ...written }, lead)
    expect(subagent.execute).not.toBe(h.natives.get('subagent'))
    expect(h.locks.get('child-3')).toMatchObject({ selection: main, conflict: step })
    await reloaded.dispose()
    expect(subagent.execute).toBe(h.natives.get('subagent'))
  })

  it('leaves other tools and calls without a definition to the host', async () => {
    const h = await setup(); const lead = chat('lead')
    const echo = defineTool({ name: 'echo', description: 'echo', parameters: { text: { type: 'string' } },
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] }, async execute(args) { return String(args.text) } })
    const body = echo.execute
    h.definitions.set('echo', echo)
    expect(await h.call('echo', { text: 'hi' }, lead)).toMatchObject({ isError: false, value: 'hi' })
    expect(echo.execute).toBe(body)
    // A call the registry resolves to no definition reaches no body: it fails as an unknown tool.
    expect(await h.call('subagent_fork', { description: 'x', prompt: 'y' }, lead)).toMatchObject({ isError: true, error: { info: { code: 'UNKNOWN_TOOL' } } })
    expect(h.start).not.toHaveBeenCalled()
  })
})
