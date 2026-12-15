import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { installSubagentRouting } from '../src/subagent-routing.ts'
import { PROVIDER_CONTRACT_SEAM, START_PARENT_SEAM } from '../src/host-seams.ts'
import { modelRouteResolver } from '../src/model-route.ts'
import { RouteBlocked } from '../src/route-enforcer.ts'
import { authorityFor, hostServices } from './route-fixture.ts'
import type { Config, ModelSelectionConfig } from '../src/shared.ts'
const invalid = { provider: 'invalid', model: 'flash', reasoningEffort: 'high' }
const valid = { provider: 'glm', model: 'flash', reasoningEffort: 'high' }
const parent = { id: 's1', options: valid, model: { current: () => valid }, session: { header: { origin: 'user' } } }
/** A backend whose children run as local Agents, where the lock is enforced. */
const local = { name: 'standard', continuable: true as const }
interface HostRuntime {
  startActivation(spec: unknown): Promise<unknown>
  getProvider(name: string): unknown
  selectModel(childId: string, selection: unknown, authority: unknown, signal?: AbortSignal): Promise<unknown>
}
/**
 * The host's `subagents` as cordis hands it out: a Service with the given
 * methods on its class, read through the proxy that shadows every method read.
 */
function hostRuntime(methods: Partial<HostRuntime>, root = new Context()): HostRuntime {
  class SubagentRuntime extends Service {}
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(SubagentRuntime.prototype, name, { value, writable: true, configurable: true })
  new SubagentRuntime(root, 'subagents')
  return root.get('subagents') as unknown as HostRuntime
}
/** `provider` lists what getProvider answers; omitted, it is the local backend. */
function setup(override?: ModelSelectionConfig, config?: Config, ...provider: unknown[]) {
  const startActivation = vi.fn(async (..._args: unknown[]) => 'activation')
  const runtime = hostRuntime({ startActivation, getProvider: () => provider.length ? provider[0] : local })
  return { ...install(runtime, override, config), runtime, startActivation }
}
/** Activation specs whose parent agent cannot be read, including the nested request older hosts sent. */
const UNREADABLE: unknown[] = [
  undefined, null, {}, { provider: 'standard' }, { provider: 'standard', task: { owner: parent } },
  { provider: 'standard', parent: null }, { provider: 'standard', parent: { id: 1 } }, { provider: 'standard', request: { parent } },
]
function install(runtime: object, override: ModelSelectionConfig | undefined = valid, config: Config = {}) {
  const resolveCallConfig = vi.fn(async (next: ModelSelectionConfig) => {
    if (next.provider !== valid.provider || next.model !== valid.model) throw new Error('no configured model')
    if (next.reasoningEffort === 'wrong') throw new Error('unsupported reasoning effort')
    return { ...next, maxTokens: 1000 }
  })
  const disposers: (() => void)[] = []
  const llm = { resolveCallConfig, listProviders: () => [], listModels: async () => [] }
  const scope: Record<string, unknown> = { subagents: runtime, get: hostServices({ llm, subagents: runtime }),
    inject(_deps: unknown, apply: (ctx: unknown) => void) { apply(scope) },
    effect(install: () => () => void) { disposers.push(install()) } }
  const authority = authorityFor(scope, () => config, id => id === parent.id ? override : undefined, modelRouteResolver(scope as never))
  installSubagentRouting(scope as never, authority)
  return { authority, resolveCallConfig, dispose: () => { for (const dispose of disposers.splice(0).reverse()) dispose() } }
}
describe('user authority at the native start entry', () => {
  it('rejects an invalid user route even when a valid machine route is supplied', async () => {
    const h = setup(invalid)
    await expect(h.runtime.startActivation({ provider: 'standard', parent, agentOptions: valid })).rejects.toThrow('no configured model')
    expect(h.startActivation).not.toHaveBeenCalled()
  })
  it('overwrites every conflicting route field and hands the rest of the spec back untouched', async () => {
    const h = setup(); const signal = new AbortController().signal
    const spec = { provider: 'standard', parent, childId: 'reserved', delivery: 'caller', label: 'test', cwd: '/test', maxDepth: 2, signal,
      outputSchema: { type: 'object' }, agentOptions: { ...invalid, reasoningEffort: 'wrong', temperature: .5 } }
    await expect(h.runtime.startActivation(spec)).resolves.toBe('activation')
    expect(h.startActivation).toHaveBeenCalledExactlyOnceWith({ ...spec, agentOptions: { ...valid, temperature: .5 } })
    expect(h.resolveCallConfig).toHaveBeenCalledWith(valid)
  })
  it('applies the user route to a spec that names no model', async () => {
    const h = setup(); await h.runtime.startActivation({ provider: 'standard', parent })
    expect(h.startActivation).toHaveBeenCalledExactlyOnceWith({ provider: 'standard', parent, agentOptions: valid })
  })
  it('waits for adapter admission before starting any child', async () => {
    const h = setup(); let release!: () => void
    h.resolveCallConfig.mockImplementation(() => new Promise(resolve => { release = () => resolve({ ...valid, maxTokens: 1000 }) }))
    const waiting = h.runtime.startActivation({ provider: 'standard', parent })
    await vi.waitFor(() => expect(release).toBeTypeOf('function'))
    expect(h.startActivation).not.toHaveBeenCalled(); release(); await waiting
    expect(h.startActivation.mock.calls[0]?.[0]).toMatchObject({ agentOptions: valid })
  })
  it('rejects unsupported human effort, never retries a fallback', async () => {
    const h = setup({ ...valid, reasoningEffort: 'wrong' })
    await expect(h.runtime.startActivation({ provider: 'standard', parent })).rejects.toThrow('unsupported reasoning effort')
    expect(h.startActivation).not.toHaveBeenCalled()
  })
  it('strictly resolves the parent route and restores the native entry on unload', async () => {
    const h = setup(undefined); const spec = { provider: 'standard', parent: { ...parent, id: 'other' } }
    await h.runtime.startActivation(spec)
    expect(h.startActivation).toHaveBeenCalledWith({ ...spec, agentOptions: valid })
    h.dispose(); const delegate = vi.spyOn(h.authority, 'delegate')
    // Nothing is left on the service: the host's own method takes the start untouched.
    expect(Object.getOwnPropertyDescriptor(h.runtime, 'startActivation')).toBeUndefined()
    await h.runtime.startActivation({ ...spec, agentOptions: invalid })
    expect(delegate).not.toHaveBeenCalled()
    expect(h.startActivation).toHaveBeenLastCalledWith({ ...spec, agentOptions: invalid })
  })
})
describe('delegation backends', () => {
  it('refuses a backend that runs its children through its own start', async () => {
    for (const provider of [undefined, { name: 'acp', start() {} }]) {
      const h = setup(valid, {}, provider)
      const outcome = await h.runtime.startActivation({ provider: 'standard', parent }).then(() => 'started', (error: unknown) => error)
      expect(outcome, JSON.stringify(provider)).toBeInstanceOf(RouteBlocked)
      expect((outcome as RouteBlocked).code).toBe('UNVERIFIABLE_BACKEND')
      expect(h.startActivation).not.toHaveBeenCalled()
      expect((await h.authority.status('s1')).seams).toBeUndefined()
    }
  })
  it('reports a provider that declares neither contract as a missing seam, and recovers once one does', async () => {
    let provider: unknown = { name: 'old', prepareContinuable() {} }
    const startActivation = vi.fn(async (..._args: unknown[]) => 'activation')
    const runtime = hostRuntime({ startActivation, getProvider: () => provider })
    const h = { ...install(runtime), runtime }
    for (const unreadable of [provider, { name: 'odd', continuable: 'yes' }]) {
      provider = unreadable
      const outcome = await h.runtime.startActivation({ provider: 'standard', parent }).then(() => 'started', (error: unknown) => error)
      expect(outcome, JSON.stringify(unreadable)).toBeInstanceOf(RouteBlocked)
      expect((outcome as RouteBlocked).code).toBe('HOST_SEAMS_MISSING')
      expect((outcome as Error).message).toContain(PROVIDER_CONTRACT_SEAM)
    }
    expect(startActivation).not.toHaveBeenCalled()
    // Shown on the status page, but children that already hold a lock keep running.
    const status = await h.authority.status('s1')
    expect(status.seams).toEqual([{ capability: 'model-lock', missing: [PROVIDER_CONTRACT_SEAM], mismatched: [] }])
    expect(status.state).not.toBe('blocked')
    expect(status.error ?? '').not.toContain('Subagent dispatch is paused')
    provider = local
    await expect(h.runtime.startActivation({ provider: 'standard', parent })).resolves.toBe('activation')
    expect((await h.authority.status('s1')).seams).toBeUndefined()
  })
})
describe('start requests without a readable parent', () => {
  it('pauses the start, reports the missing seam, then recovers on a readable request', async () => {
    const h = setup()
    for (const spec of UNREADABLE) {
      const outcome = await Promise.resolve().then(() => (h.runtime.startActivation as (spec: unknown) => Promise<unknown>)(spec)).then(() => 'started', (error: unknown) => error)
      expect(outcome, JSON.stringify(spec)).toBeInstanceOf(RouteBlocked)
      expect((outcome as Error).message).toContain(START_PARENT_SEAM)
    }
    expect(h.startActivation).not.toHaveBeenCalled()
    expect((await h.authority.status('s1')).seams).toEqual([{ capability: 'model-lock', missing: [START_PARENT_SEAM], mismatched: [] }])
    await expect(h.runtime.startActivation({ provider: 'standard', parent })).resolves.toBe('activation')
    expect((await h.authority.status('s1')).seams).toBeUndefined()
  })
})
describe('subagents service as a host seam', () => {
  function late(runtime: object) {
    let provide: ((ctx: unknown) => void) | undefined
    const services: Record<string, unknown> = { llm: { resolveCallConfig: async (route: unknown) => route, listProviders: () => [], listModels: async () => [] } }
    const scope = { get: hostServices(services), logger: { warn: vi.fn(), info: vi.fn() },
      inject(_deps: unknown, apply: (ctx: unknown) => void) { provide = apply },
      effect(install: () => () => void) { install() } }
    const authority = authorityFor(scope, () => ({}), () => valid, async route => route)
    installSubagentRouting(scope as never, authority)
    return { authority, offer() { services.subagents = runtime; provide!({ ...scope, subagents: runtime }) } }
  }
  it('installs without the service and routes every start once the host provides it', async () => {
    const startActivation = vi.fn(async (..._args: unknown[]) => 'activation')
    const runtime = hostRuntime({ startActivation, getProvider: () => local })
    const h = late(runtime)
    expect(Object.getOwnPropertyDescriptor(runtime, 'startActivation')).toBeUndefined()
    h.offer()
    await runtime.startActivation({ provider: 'standard', parent, agentOptions: invalid })
    expect(startActivation).toHaveBeenCalledWith({ provider: 'standard', parent, agentOptions: valid })
  })
  it('reports a missing start entry as a model-lock seam instead of failing the whole authority', async () => {
    const h = late(hostRuntime({ getProvider: () => local })); h.offer()
    const status = await h.authority.status('s1')
    expect(status.health).toBe('ready')
    expect(status.seams).toEqual([{ capability: 'model-lock', missing: ['subagents.startActivation'], mismatched: [] }])
  })
})
describe('native child model choices', () => {
  it('routes the host’s child model choice through the authority and restores it on unload', async () => {
    const selectModel = vi.fn(async (_childId: string, selection: unknown) => ({ selected: selection }))
    const runtime = hostRuntime({ startActivation: vi.fn(), getProvider: () => local, selectModel })
    const h = install(runtime); const select = vi.spyOn(h.authority, 'select')
    const signal = new AbortController().signal; const user = { kind: 'user' }
    // Not a child: the host's own rules apply, with every argument kept.
    await expect(runtime.selectModel('s1', valid, user, signal)).resolves.toEqual({ selected: valid })
    expect(select).toHaveBeenCalledWith('s1', valid, user, expect.any(Function))
    expect(selectModel).toHaveBeenCalledExactlyOnceWith('s1', valid, user, signal)
    h.dispose()
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')).toBeUndefined()
    await runtime.selectModel('s1', valid, user, signal)
    expect(select).toHaveBeenCalledOnce()
    expect(selectModel).toHaveBeenCalledTimes(2)
  })
  it('adds nothing to a host without native child model choices', () => {
    const runtime = hostRuntime({ startActivation: vi.fn(), getProvider: () => local })
    install(runtime)
    expect(runtime).not.toHaveProperty('selectModel')
  })
})
describe('plugin reload on the host’s cordis runtime', () => {
  /** Load the routing as the host does: a plugin fiber that injects `subagents` from the root context. */
  async function load(root: Context) {
    const llm = { resolveCallConfig: async (route: unknown) => route, listProviders: () => [], listModels: async () => [] }
    const authority = authorityFor({ get: hostServices({ llm, subagents: root.get('subagents') }) }, () => ({}), () => valid, async route => route)
    const fiber = root.plugin({ name: 'model-switch', apply: (ctx: Context) => installSubagentRouting(ctx, authority) })
    await fiber
    return { fiber, delegate: vi.spyOn(authority, 'delegate'), select: vi.spyOn(authority, 'select') }
  }
  it('takes both wrappers off when the plugin unloads, so a reload wraps each entry once', async () => {
    const root = new Context(); const user = { kind: 'user' }
    const startActivation = vi.fn(async (..._args: unknown[]) => 'activation')
    const selectModel = vi.fn(async (_childId: string, selection: unknown) => selection)
    const runtime = hostRuntime({ startActivation, getProvider: () => local, selectModel }, root)
    const use = async () => {
      await runtime.startActivation({ provider: 'standard', parent, agentOptions: invalid })
      await runtime.selectModel('s1', valid, user)
    }
    const first = await load(root); await use()
    await first.fiber.dispose()
    expect(Object.getOwnPropertyDescriptor(runtime, 'startActivation')).toBeUndefined()
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')).toBeUndefined()
    await use()
    expect(startActivation).toHaveBeenLastCalledWith({ provider: 'standard', parent, agentOptions: invalid })
    const second = await load(root); await use()
    expect(startActivation).toHaveBeenLastCalledWith({ provider: 'standard', parent, agentOptions: valid })
    // The unloaded authority is never asked again, and the reload adds one wrapper per entry.
    expect([first.delegate, first.select, second.delegate, second.select].map(spy => spy.mock.calls.length)).toEqual([1, 1, 1, 1])
    await second.fiber.dispose()
    expect(Object.getOwnPropertyDescriptor(runtime, 'startActivation')).toBeUndefined()
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')).toBeUndefined()
  })
})
