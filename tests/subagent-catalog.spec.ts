import { describe, expect, it, vi } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { installSubagentCatalog, assertCatalogRoute } from '../src/subagent-catalog.ts'
import { authorityFor, hostServices } from './route-fixture.ts'
import { installSubagentRouting } from '../src/subagent-routing.ts'

const step = { provider: 'step', model: 'step-5-preview' }
const droid = { provider: 'factory-g', model: 'glm-5.3-flash', reasoningEffort: 'max' }
function setup() {
  const parent = { id: 'old-session', options: droid, session: { header: { origin: 'user' } } }
  const other = { id: 'other-session', options: droid, session: { header: { origin: 'user' } } }
  const models: Record<string, string[]> = { step: [step.model], 'factory-g': [droid.model] }
  const resolveCallConfig = vi.fn(async (selection: Record<string, unknown>) => {
    if (selection.reasoningEffort === 'invalid') throw new Error('Unsupported reasoning effort')
    return selection as unknown as typeof droid
  })
  const llm = {
    listProviders: () => Object.keys(models).map(id => ({ id, name: id })),
    listModels: async (id: string) => (models[id] ?? []).map(id => ({ id, name: id })),
    resolveModelInfo: async (_p: string, id: string) => ({ id, name: id, reasoning: { defaultEffort: 'max', efforts: [{ id: 'max', name: 'Max' }] } }),
    resolveCallConfig,
  }
  const start = vi.fn(async (spec: unknown) => spec)
  const runtime = { startActivation: start, getProvider: () => ({ continuable: true }) }
  const nativeArgs: unknown[] = []
  const definition = defineTool({ name: 'subagent', description: 'native', parameters: {
    provider: { type: 'string' }, model: { type: 'string' }, reasoning_effort: { type: 'string' },
    run_in_background: { type: 'boolean' },
  }, output: { schema: { type: 'json' }, render: () => [] }, async execute(args, exec) {
    nativeArgs.push(args)
    // Simulates rc.2's captured old-session policy: only Droid was allowed.
    if (args.provider && args.provider !== droid.provider) throw new Error('not allowed for this Session')
    return runtime.startActivation({ provider: 'standard', label: 'native', delivery: args.run_in_background ? 'parent' : 'caller',
      parent: exec.agent, agentOptions: { temperature: 0.7, ...droid }, signal: exec.signal })
  } })
  const discovery = defineTool({ name: 'list_subagent_models', description: 'native list', parameters: {
    provider: { type: 'string' }, model: { type: 'string' },
  }, output: { schema: { type: 'string' }, render: () => [] }, async execute() { return 'factory-g only' } })
  const originals = [definition.execute, discovery.execute]
  let assemble!: (a: unknown, context: unknown, next: () => Promise<unknown>) => Promise<unknown>
  // The waterfall runs straight to the body until the plugin listens to it.
  let execute = (_exec: unknown, next: () => Promise<unknown>): Promise<unknown> => next()
  const disposers: (() => void)[] = []
  const extra: unknown[] = []
  const scope = { tools: { getAll: () => [definition, discovery, ...extra] },
    get: hostServices({ llm, subagents: runtime }),
    inject(_deps: unknown, apply: (ctx: unknown) => void) { apply(scope) },
    on(name: string, hook: (...args: never[]) => Promise<unknown>) {
      if (name === 'system-prompt/assemble') assemble = hook as typeof assemble
      if (name === 'tools/execute') execute = hook as typeof execute
    },
    effect(install: () => () => void) { disposers.push(install()) },
    logger: { warn() {}, info() {} }, subagents: runtime,
  }
  let selected: typeof step | typeof droid = droid
  const picks = new Map<string, typeof step | typeof droid>()
  const authority = authorityFor(scope, () => ({ subagent: { mode: 'custom', selection: selected } }), id => picks.get(id),
    async selection => { await assertCatalogRoute(scope as never, selection); return resolveCallConfig(selection as unknown as Record<string, unknown>) })
  installSubagentCatalog({ inject(_deps: unknown, apply: (scope: unknown) => void) { apply(scope) } } as never, authority)
  installSubagentRouting(scope as never, authority)
  const signal = new AbortController()
  const exec = (agent = parent) => ({ agent, signal: signal.signal }) as never
  return { authority, setSelection: (value: typeof step | typeof droid) => { selected = value }, picks, parent, other, models, runtime, start, definition, discovery, originals, nativeArgs, resolveCallConfig, signal, extra, scope,
    assemble: () => assemble({}, { agent: parent }, async () => ({})),
    assembleWith: (context: unknown) => assemble({}, context, async () => ({})),
    call: (args: unknown, agent = parent) => definition.execute(args, exec(agent)),
    discover: (args: unknown) => discovery.execute(args, exec()),
    /**
     * A call as the host dispatches it, with no assembly first: the
     * `tools/execute` waterfall, whose innermost step runs the body of the
     * definition the call resolved, read after every wrapper ran.
     */
    dispatch: (definition: { name: string; execute(args: never, exec: never): Promise<unknown> } | undefined, args: unknown, agent = parent, name = definition?.name) => {
      const call = { name, ...definition ? { definition } : {}, agent, signal: signal.signal, arguments: Object.freeze(args) }
      return execute(call, async () => {
        if (!definition) throw new Error(`unknown tool "${name}"`)
        return definition.execute(call.arguments as never, call as never)
      })
    },
    dispose: () => { for (const dispose of disposers.reverse()) dispose() },
  }
}
describe('live catalog child authorization', () => {
  it('extends an old native session without editing its policy, schema or caller arguments', async () => {
    const h = setup(); h.setSelection(step); const parameters = h.definition.parameters
    await expect(h.call(step)).rejects.toThrow('not allowed')
    await h.assemble()
    const args = Object.freeze({ ...step, reasoning_effort: 'max' })
    await h.call(args)
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ parent: h.parent, agentOptions: { ...step, temperature: 0.7 } })
    expect(args).toEqual({ ...step, reasoning_effort: 'max' })
    expect(h.definition.parameters).toBe(parameters)
    expect(h.nativeArgs.at(-1)).toEqual({})
  })
  it('keeps human catalog additions available while model discovery exposes only the user route', async () => {
    const h = setup(); await h.assemble()
    expect(await h.discover({ provider: 'step' })).toContain('factory-g/glm-5.3-flash')
    h.models.future = ['next-model']; h.setSelection({ provider: 'future', model: 'next-model' })
    expect(await h.discover({})).toContain('future/next-model')
    await h.call({ provider: 'step', model: step.model })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: { provider: 'future', model: 'next-model' } })
    delete h.models.future
    await expect(h.call({})).rejects.toThrow('not in the current model catalog')
    expect(h.start).toHaveBeenCalledTimes(1)
  })
  it('uses provider default effort on a new explicit route rather than leaking the configured effort', async () => {
    const h = setup(); h.setSelection(step); await h.assemble(); await h.call(droid)
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: step })
    expect((h.start.mock.calls[0]?.[0] as { agentOptions: object }).agentOptions).toHaveProperty('reasoningEffort', undefined)
  })
  it('validates user effort and user model before creating children', async () => {
    const h = setup(); await h.assemble()
    h.setSelection({ ...step, reasoningEffort: 'invalid' }); await expect(h.call({})).rejects.toThrow('Unsupported reasoning effort')
    h.setSelection({ ...step, model: 'missing' }); await expect(h.call({})).rejects.toThrow('not in the current model catalog')
    expect(h.start).not.toHaveBeenCalled()
  })
  it('preserves background delivery', async () => {
    const h = setup(); h.setSelection(step); await h.assemble(); await h.call({ ...droid, run_in_background: true })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ delivery: 'parent', parent: h.parent, agentOptions: step })
  })
  it('isolates concurrent human selections and leaves later default delegations unchanged', async () => {
    const h = setup(); await h.assemble()
    h.picks.set(h.parent.id, step)
    await Promise.all([h.call(droid), h.call({ ...droid, reasoning_effort: 'max' }, h.other)])
    expect(h.start.mock.calls.map(call => (call[0] as { agentOptions: unknown }).agentOptions)).toEqual(expect.arrayContaining([
      { ...step, temperature: 0.7 }, { ...droid, temperature: 0.7 },
    ]))
    h.picks.clear(); await h.call({})
    expect(h.start.mock.calls.at(-1)?.[0]).toMatchObject({ agentOptions: droid })
  })
  it('ignores incomplete machine preferences and observes cancellation', async () => {
    const h = setup(); await h.assemble()
    await h.call({ provider: 'step' })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: droid })
    h.signal.abort(); await expect(h.call(step)).rejects.toThrow()
    expect(h.start).toHaveBeenCalledTimes(1)
  })
  it('ignores model-authored effort changes to the user tuple', async () => {
    const h = setup(); await h.assemble(); await h.call({ reasoning_effort: 'high' })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: droid })
  })
  it('restores native bodies and start methods on unload without double wrapping', async () => {
    const h = setup(); await h.assemble(); const wrapped = h.definition.execute
    await h.assemble(); expect(h.definition.execute).toBe(wrapped)
    h.dispose(); expect(h.definition.execute).toBe(h.originals[0]); expect(h.discovery.execute).toBe(h.originals[1])
    expect(h.runtime.startActivation).toBe(h.start)
  })
})
describe('delegation tools under other names', () => {
  const tool = (name: string, parameters: Record<string, unknown>, properties: Record<string, unknown>) => defineTool({ name, description: name,
    parameters: parameters as never, output: { schema: { type: 'object', additionalProperties: false, properties } as never, render: () => [] }, async execute() { return {} } })
  it('adapts an alias by its activation output and leaves other tools alone', async () => {
    const h = setup()
    const alias = tool('delegate', { prompt: { type: 'string' }, description: { type: 'string' } }, { kind: { type: 'string', const: 'activation' }, name: { type: 'string' } })
    const lookalike = tool('activate', { prompt: { type: 'string' } }, { kind: { type: 'string', const: 'activation' }, name: { type: 'string' } })
    const unnamed = tool('legacy', { prompt: { type: 'string' }, description: { type: 'string' } }, { kind: { type: 'string', const: 'activation' }, subagentId: { type: 'string' } })
    const bodies = [alias.execute, lookalike.execute, unnamed.execute]
    h.extra.push(alias, lookalike, unnamed); await h.assemble()
    expect(alias.execute).not.toBe(bodies[0]); expect(lookalike.execute).toBe(bodies[1]); expect(unnamed.execute).toBe(bodies[2])
  })
  it('treats an empty route argument as omitted, like the native tool', async () => {
    const h = setup(); h.setSelection(step); await h.assemble()
    await h.call({ provider: '', model: '', reasoning_effort: '' })
    expect(h.nativeArgs.at(-1)).toEqual({})
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ agentOptions: step })
  })
  it('records no conflict when the host fills in the tool’s own configured route for omitted fields', async () => {
    const h = setup(); h.setSelection(step); await h.assemble()
    // The host creates the child while the start runs; the lock records what the model asked for.
    const child = (id: string) => ({ id, session: { header: { origin: 'subagent', parentSession: h.parent.id } } }) as never
    h.start.mockImplementation(async (spec: unknown) => { await h.authority.created(child(`child-${h.start.mock.calls.length}`)); return spec })
    // The native stub starts with its configured Droid route; the model wrote none.
    const spec = await h.call({ run_in_background: true }) as { agentOptions: unknown }
    expect(spec.agentOptions).toMatchObject(step)
    expect(h.nativeArgs.at(-1)).toEqual({ run_in_background: true })
    expect(h.authority.locks.get('child-1')).toMatchObject({ selection: step })
    expect(h.authority.locks.get('child-1')?.conflict).toBeUndefined()
    // A route the model did write is still recorded as an ignored conflict.
    await h.call({ provider: droid.provider, model: droid.model })
    expect(h.authority.locks.get('child-2')?.conflict).toEqual({ provider: droid.provider, model: droid.model })
  })
})
describe('tool entries a model step declared', () => {
  it('adapts the step’s declared entries, which its calls execute, before the registry’s list', async () => {
    const h = setup(); h.setSelection(step)
    const declared = defineTool({ name: 'subagent', description: 'declared', parameters: { prompt: { type: 'string' } },
      output: { schema: { type: 'json' }, render: () => [] }, async execute() { return 'native' } })
    const original = declared.execute
    await h.assembleWith({ agent: h.parent, toolStep: { declarations: [declared] } })
    expect(declared.execute).not.toBe(original)
    // The registry's own entry was not this step's, so it stays native.
    expect(h.definition.execute).toBe(h.originals[0])
  })
})
describe('calls dispatched without assembly, such as the calls of a PTC program', () => {
  it('adapts the definition a call runs, so the list names only the user route and a start drops the route fields', async () => {
    const h = setup(); h.setSelection(step)
    // No assembly: a PTC step declares only the program tool.
    await expect(h.dispatch(h.discovery, {})).resolves.toBe('User-locked child model: step/step-5-preview. Model and effort arguments cannot change this route. Omit them when delegating.')
    const args = { provider: droid.provider, model: droid.model, reasoning_effort: 'max', run_in_background: true }
    await h.dispatch(h.definition, args)
    expect(h.nativeArgs.at(-1)).toEqual({ run_in_background: true })
    expect(h.start.mock.calls[0]?.[0]).toMatchObject({ parent: h.parent, delivery: 'parent', agentOptions: step })
    expect(args).toEqual({ provider: droid.provider, model: droid.model, reasoning_effort: 'max', run_in_background: true })
  })
  it('leaves other tools alone and passes every call on, also one that resolved no definition', async () => {
    const h = setup()
    const other = defineTool({ name: 'read', description: 'read', parameters: { prompt: { type: 'string' } },
      output: { schema: { type: 'string' }, render: () => [] }, async execute() { return 'native read' } })
    const body = other.execute
    await expect(h.dispatch(other, { prompt: 'x' })).resolves.toBe('native read')
    expect(other.execute).toBe(body)
    await expect(h.dispatch(undefined, {}, h.parent, 'subagent')).rejects.toThrow('unknown tool "subagent"')
    expect(h.definition.execute).toBe(h.originals[0])
  })
  it('restores a definition it adapted at dispatch on unload', async () => {
    const h = setup(); await h.dispatch(h.definition, {}); await h.dispatch(h.discovery, {})
    expect(h.definition.execute).not.toBe(h.originals[0])
    h.dispose(); expect(h.definition.execute).toBe(h.originals[0]); expect(h.discovery.execute).toBe(h.originals[1])
  })
})
describe('tool adaptation without the tools.getAll seam', () => {
  function bare(tools: unknown) {
    let assemble!: (a: unknown, context: unknown, next: () => Promise<unknown>) => Promise<unknown>
    const scope = { tools, get: hostServices({}),
      on(name: string, hook: typeof assemble) { if (name === 'system-prompt/assemble') assemble = hook }, effect() {}, logger: { warn() {}, info() {} } }
    const authority = authorityFor(scope, () => ({}), () => undefined, async route => route)
    installSubagentCatalog({ inject(_deps: unknown, apply: (ctx: unknown) => void) { apply(scope) } } as never, authority)
    return () => assemble({}, { agent: { id: 'main' } }, async () => 'assembled')
  }
  it('lets every request assemble when the host tools service cannot list an agent’s tools', async () => {
    await expect(bare({ get: () => undefined })()).resolves.toBe('assembled')
    await expect(bare({ getAll: () => { throw new Error('tool root unavailable') } })()).resolves.toBe('assembled')
  })
})
