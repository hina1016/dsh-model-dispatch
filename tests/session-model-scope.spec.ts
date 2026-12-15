import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { SessionController } from '@deepseek-ai/dsh-api-session-controller'
// Pin this compatibility check to the actual native command implementation.
import { SessionCommandController } from '../node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/commands.js'
import { installSessionModelScope } from '../src/session-model-scope.ts'
import { HostSeams } from '../src/host-seams.ts'
import { hostServices } from './route-fixture.ts'
import type { ModelSelectionConfig } from '../src/shared.ts'

const initial = { provider: 'p', model: 'default', reasoningEffort: 'max' }
function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}
function setup() {
  let configured: ModelSelectionConfig = { ...initial }
  const selections = new Map<string, ModelSelectionConfig>()
  const chains = new Map<string, Promise<unknown>>()
  let admit = async (next: ModelSelectionConfig) => next
  const saveSelection = vi.fn(async (next: ModelSelectionConfig) => { configured = { ...next } })
  const defaults = { saveSelection, currentSelection: () => ({ ...configured }) }
  const nativeContext = {
    agentDefaultModel: defaults,
    llm: {
      isModelInCatalog: async (provider: string, model: string) => provider === 'p' && ['default', 'a', 'b'].includes(model),
      resolveCallConfig: (next: ModelSelectionConfig) => admit(next),
    },
    logger: { warn: vi.fn() },
  }
  const agents = {
    resolveAgent: async (id: string) => ({ agent: { id, model: { select(next: ModelSelectionConfig) { selections.set(id, next) } } } }),
    serializeImageAdmission(agent: { id: string }, operation: () => Promise<unknown>) {
      const result = (chains.get(agent.id) ?? Promise.resolve()).then(operation)
      chains.set(agent.id, result.catch(() => {}))
      return result
    },
  }
  const commands = new SessionCommandController(nativeContext as never, agents as never, '.')
  const controller = Object.assign(Object.create(SessionController.prototype), { commands }) as SessionController
  const originalSelect = controller.selectModel
  let dispose!: () => void
  installSessionModelScope({ inject(_deps: unknown, apply: (scope: unknown) => void) {
    apply({ sessionController: controller, agentDefaultModel: defaults, effect(install: () => () => void) { dispose = install() } })
  } } as never)
  return { controller, defaults, saveSelection, selections, originalSelect,
    dispose: () => dispose(),
    configure(next: ModelSelectionConfig) { configured = { ...next } },
    admission(next: typeof admit) { admit = next },
    pick(id: string, model: string) { return controller.selectModel({ sessionId: id, provider: 'p', model, reasoningEffort: 'max' } as never) },
  }
}

describe('configured defaults independent from native session selections', () => {
  it('keeps concurrent native chat/plan selections local while new chats read the configured default', async () => {
    const h = setup()
    const [a, b] = await Promise.all([h.pick('s1', 'a'), h.pick('s2', 'b')])
    expect(a.selected.model).toBe('a'); expect(b.selected.model).toBe('b')
    expect(h.selections.get('s1')?.model).toBe('a'); expect(h.selections.get('s2')?.model).toBe('b')
    expect(h.defaults.currentSelection()).toEqual(initial)
    expect(h.saveSelection).not.toHaveBeenCalled()
    // The settings ConfigForm edits owning volatile fields directly.
    h.configure({ provider: 'p', model: 'b' })
    await h.pick('s1', 'a')
    expect(h.defaults.currentSelection()).toEqual({ provider: 'p', model: 'b' })
  })
  it('allows an unrelated default write while a session switch is awaiting admission', async () => {
    const h = setup(); const gate = deferred(); const entered = deferred()
    h.admission(async next => { entered.resolve(); await gate.promise; return next })
    const switching = h.pick('s1', 'a'); await entered.promise
    const nextDefault = { provider: 'p', model: 'b' }
    await h.defaults.saveSelection(nextDefault)
    gate.resolve(); await switching
    expect(h.saveSelection).toHaveBeenCalledExactlyOnceWith(nextDefault)
    expect(h.defaults.currentSelection()).toEqual(nextDefault)
  })
  it('preserves native model validation failures without changing the session or default', async () => {
    const h = setup()
    await expect(h.pick('s1', 'missing')).rejects.toThrow('available model')
    expect(h.selections.size).toBe(0)
    expect(h.defaults.currentSelection()).toEqual(initial)
    await h.pick('s1', 'a')
    expect(h.defaults.currentSelection()).toEqual(initial)
  })
  it('restores original service methods on unload', async () => {
    const h = setup(); h.dispose()
    expect(h.controller.selectModel).toBe(h.originalSelect)
    await h.pick('s1', 'a')
    expect(h.defaults.currentSelection().model).toBe('a')
    expect(h.saveSelection).toHaveBeenCalledTimes(1)
  })
  it('takes both wrappers off real cordis services on unload, so the native default save runs again', async () => {
    // Host services are cordis Services, whose proxy shadows each method read.
    const root = new Context()
    const saved: unknown[] = []
    class Defaults extends Service { async saveSelection(next: unknown) { saved.push(next) } }
    class Controller extends Service {
      async selectModel(request: Record<string, unknown>) { await (this.ctx.get('agentDefaultModel') as Defaults).saveSelection(request) }
    }
    new Defaults(root, 'agentDefaultModel'); new Controller(root, 'sessionController')
    const controller = root.get('sessionController') as Controller, defaults = root.get('agentDefaultModel') as Defaults
    const load = async () => { const fiber = root.plugin({ name: 'model-switch', apply: (ctx: Context) => installSessionModelScope(ctx) }); await fiber; return fiber }
    const first = await load()
    await controller.selectModel({ sessionId: 's1', provider: 'p', model: 'a' })
    expect(saved).toEqual([])
    await first.dispose()
    for (const [service, key] of [[controller, 'selectModel'], [defaults, 'saveSelection']] as const) expect(Object.getOwnPropertyDescriptor(service, key)).toBeUndefined()
    await controller.selectModel({ sessionId: 's1', provider: 'p', model: 'b' })
    expect(saved).toEqual([{ sessionId: 's1', provider: 'p', model: 'b' }])
    // A reload wraps each method once again.
    const second = await load()
    await controller.selectModel({ sessionId: 's1', provider: 'p', model: 'c' })
    expect(saved).toHaveLength(1)
    await second.dispose()
  })
  it('installs nothing when the host has no default saver, so plan switching reports the gap and stays off', () => {
    const controller = { selectModel() {} }; const select = controller.selectModel; const defaults = {}
    installSessionModelScope({ inject(_deps: unknown, apply: (scope: unknown) => void) {
      apply({ sessionController: controller, agentDefaultModel: defaults, effect(install: () => () => void) { install() } })
    } } as never)
    expect(controller.selectModel).toBe(select); expect(defaults).not.toHaveProperty('saveSelection')
    const seams = new HostSeams({ get: hostServices({ sessionController: controller, agentDefaultModel: defaults }), logger: { warn() {}, info() {} } } as never)
    expect(seams.check('plan-switch').missing).toEqual(['agentDefaultModel.saveSelection'])
  })
})
