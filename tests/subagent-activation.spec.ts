/** Compatibility against the shipped native delegation tool, not a copy. */
import { describe, expect, it, vi } from 'vitest'
import { apply as applyNativeTool } from '@deepseek-ai/dsh-tool-subagent'
import { installSubagentCatalog, assertCatalogRoute } from '../src/subagent-catalog.ts'
import { hostServices, memoryLocks } from './route-fixture.ts'
import { installSubagentRouting } from '../src/subagent-routing.ts'
import { RouteEnforcer, type RoutingAgent } from '../src/route-enforcer.ts'
import { HostSeams } from '../src/host-seams.ts'
import type { ModelSelectionConfig } from '../src/shared.ts'

const main = { provider: 'droid', model: 'main', reasoningEffort: 'high' }
const step = { provider: 'step', model: 'planner', reasoningEffort: 'max' }
function setup(settingsDefault?: { provider: string; model: string }) {
  const definitions = new Map<string, any>()
  const hooks = new Map<string, Function[]>()
  const cleanups: (() => void)[] = []
  const policy = [{ provider: main.provider, model: main.model }]
  const session = { header: { origin: 'user' } }
  // The parent's live choice is what a child inherits; its creation options are stale.
  const parent = { id: 'parent', session, options: { ...main, model: 'stale' }, model: { current: () => main } }
  let override: ModelSelectionConfig | undefined = step
  let authority: RouteEnforcer | undefined
  const locks = memoryLocks()
  let children = 0
  const provider = { name: 'dsh', inheritsParentContext: false, continuable: true as const, capabilities: { agentOptions: true, depthLimit: true, agentPreset: true } }
  // The host creates the child inside the start, as `agent/created` would report it.
  const start = vi.fn(async (spec: { parent: RoutingAgent; name?: string }) => {
    const child = { id: `child-${++children}`, session: { header: { origin: 'subagent', parentSession: spec.parent.id } } }
    await authority?.created(child as never)
    return { childId: child.id, name: spec.name ?? `agent-${children}`, result: new Promise(() => {}), dispose: async () => {} }
  })
  const runtime = { startActivation: start, getProvider: () => provider, resolveMaxDepth: (value: unknown) => value === 'provider-managed' ? undefined : value ?? 1, maxActiveSubagents: 4 }
  const llm = { listProviders: () => [{ id: main.provider }, { id: step.provider }],
    listModels: async (name: string) => [{ id: name === main.provider ? main.model : step.model }],
    async resolveCallConfig(next: ModelSelectionConfig) { if (next.reasoningEffort === 'invalid') throw new Error('unsupported effort'); return next },
  }
  const tools = {
    get: (name: string) => definitions.get(name),
    getAll: () => [...definitions.values()],
    register(tool: any) { definitions.set(tool.name, tool); return () => definitions.delete(tool.name) },
  }
  const scope = {
    subagents: runtime, tools,
    systemPrompt: { context() {}, getContextOrder: () => 0 },
    logger: { warn() {}, info() {} },
    get: hostServices({ llm, subagents: runtime, tools, agentPresets: {},
      subagentModelSelection: { allowedRoutes: () => policy, defaultRoute: () => settingsDefault } }),
    on(name: string, fn: Function) { const rows = hooks.get(name) ?? []; rows.push(fn); hooks.set(name, rows); return () => {} },
    inject(_deps: unknown, apply: (ctx: unknown) => void) { apply(scope) },
    effect(install: () => () => void) { const dispose = install(); cleanups.push(dispose); return dispose },
  }
  applyNativeTool(scope as never, { provider: 'dsh', maxDepth: 2, modelSelection: true, allowedAgentPresets: ['standard', 'research'] })
  const args = { description: 'route test', name: 'router', prompt: 'Reply OK', provider: step.provider, model: step.model, reasoning_effort: step.reasoningEffort, agent_preset: 'research' }
  const exec = { agent: parent, signal: new AbortController().signal }
  return { scope, parent, runtime, start, policy, args, exec, definitions, locks,
    setOverride(value: ModelSelectionConfig | undefined) { override = value },
    call: (args: object) => definitions.get('subagent').execute(args, exec),
    async install() {
      const admit = async (route: ModelSelectionConfig) => { await assertCatalogRoute(scope as never, route); return llm.resolveCallConfig(route) }
      authority = new RouteEnforcer(scope as never, () => ({}), { ready: async () => {}, get: () => override }, locks, admit, new HostSeams(scope as never))
      installSubagentCatalog(scope as never, authority)
      installSubagentRouting(scope as never, authority)
      for (const assemble of hooks.get('system-prompt/assemble') ?? []) await assemble({}, { agent: parent }, async () => ({}))
    },
    dispose() { for (const cleanup of cleanups.reverse()) cleanup() },
  }
}
describe('native managed activations', () => {
  it('routes the user selection despite the model’s route fields and the host policy, preserving name, preset, delivery and signal', async () => {
    const h = setup()
    await expect(h.call(h.args)).rejects.toThrow('not allowed by the current subagent model selection setting')
    await h.install(); const result = await h.call(h.args)
    expect(result).toEqual({ kind: 'activation', name: 'router' })
    expect(h.start).toHaveBeenCalledExactlyOnceWith({ provider: 'dsh', label: h.args.description, name: 'router', delivery: 'parent', signal: h.exec.signal,
      parent: h.parent, agentPreset: 'research', maxDepth: 2, prompt: [{ type: 'text', text: h.args.prompt }], agentOptions: step })
    expect(h.policy).toEqual([{ provider: main.provider, model: main.model }])
    expect(h.runtime).not.toHaveProperty('start'); expect(h.runtime).not.toHaveProperty('startContinuable')
    h.dispose(); expect(h.runtime.startActivation).toBe(h.start)
  })
  it('applies a session override with no model fields and follows the parent’s live model after clearing it', async () => {
    const h = setup(); await h.install()
    const args = { description: 'default route', prompt: 'OK' }
    await h.call(args)
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: step })
    h.setOverride(undefined); await h.call(args)
    expect(h.start.mock.calls[1]?.[0]).toMatchObject({ agentOptions: main })
  })
  it('preserves the native preset restriction and validates the locked route before activation', async () => {
    const h = setup(); await h.install()
    await expect(h.call({ ...h.args, agent_preset: 'forbidden' })).rejects.toThrow(/agent_preset.*must be one of/)
    h.setOverride({ ...step, reasoningEffort: 'invalid' }); await expect(h.call(h.args)).rejects.toThrow('unsupported effort')
    expect(h.start).not.toHaveBeenCalled()
  })
  it('replaces the model’s route fields with the lock and records them as the child’s conflicting request', async () => {
    const h = setup(); await h.install()
    await h.call({ ...h.args, provider: main.provider, model: main.model, reasoning_effort: 'invalid' })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: step })
    expect(h.locks.get('child-1')).toMatchObject({ selection: step, source: 'session', conflict: { provider: main.provider, model: main.model, reasoningEffort: 'invalid' } })
  })
  it('records no conflict when the host fills in its settings default route for a call without route fields', async () => {
    const h = setup({ provider: main.provider, model: main.model }); await h.install()
    await h.call({ description: 'settings default', prompt: 'OK' })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: step })
    expect(h.locks.get('child-1')).toMatchObject({ selection: step, source: 'session' })
    expect(h.locks.get('child-1')).not.toHaveProperty('conflict')
  })
  it('preserves a reserved child identity, output contract and caller delivery for non-tool callers', async () => {
    const h = setup(); await h.install()
    const spec = { provider: 'dsh', childId: 'reserved-child', label: 'structured', delivery: 'caller', signal: h.exec.signal,
      parent: h.parent, outputSchema: { type: 'object' }, maxDepth: 1 }
    await (h.runtime.startActivation as (spec: unknown) => Promise<unknown>)(spec)
    expect(h.start).toHaveBeenCalledWith({ ...spec, agentOptions: step })
  })
})
