import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it } from 'vitest'
import { SessionOverrideStore, installSessionOverridesHttp } from '../src/session-overrides.ts'
import { PLAN_MAINS_FILE, PLAN_MAINS_LOAD_ERRORS } from '../src/plan-model.ts'
import type { RouteValidator } from '../src/model-route.ts'
const oldHome = process.env.DSH_HOME
afterEach(() => { if (oldHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = oldHome })
async function setup() {
  const home = await mkdtemp(join(tmpdir(), 'model-switch-'))
  process.env.DSH_HOME = home
  return { home, store: new SessionOverrideStore() }
}
async function route(store: SessionOverrideStore, method: string, body?: unknown, validate?: RouteValidator) {
  let handler!: (req: unknown, res: unknown) => Promise<void>
  installSessionOverridesHttp({ get: () => ({ register: (row: { handler: typeof handler }) => { handler = row.handler; return () => {} } }), effect: (fn: () => unknown) => fn() } as never, store, validate)
  const req = Object.assign(new EventEmitter(), { method })
  const response = { status: 0, body: '', writeHead(status: number) { this.status = status }, end(bytes?: Buffer) { this.body = bytes?.toString() ?? '' } }
  const pending = handler(req, response)
  if (method === 'POST') { req.emit('data', Buffer.from(JSON.stringify(body))); req.emit('end') }
  await pending
  return response
}
describe('session overrides through the activation/HTTP lifecycle', () => {
  it('detaches caller selections before asynchronous loading and returns detached snapshots', async () => {
    const { store } = await setup(); const selection = { provider: 'p', model: 'selected' }
    const saving = store.set('s1', selection); selection.model = 'mutated'; await saving
    expect(store.get('s1')?.model).toBe('selected')
    store.snapshot().s1!.model = 'snapshot mutation'
    expect(store.get('s1')?.model).toBe('selected')
  })
  it('restores disk values before startup reads and the first GET', async () => {
    const { store } = await setup()
    await store.set('s1', { provider: 'p', model: 'm' })
    const fresh = new SessionOverrideStore(); await fresh.ready()
    expect(fresh.get('s1')).toEqual({ provider: 'p', model: 'm' })
    const http = await route(new SessionOverrideStore(), 'GET')
    expect(JSON.parse(http.body).value.s1.model).toBe('m')
  })
  it('stores pre-plan models independently and restores them from disk', async () => {
    const { store } = await setup()
    await store.set('s1', { provider: 'child', model: 'glm' })
    const plans = new SessionOverrideStore('plan-main-models.json')
    await plans.set('s1', { provider: 'droid', model: 'sonnet', reasoningEffort: 'high' })
    const restored = new SessionOverrideStore('plan-main-models.json'); await restored.ready()
    expect(restored.get('s1')).toEqual({ provider: 'droid', model: 'sonnet', reasoningEffort: 'high' })
    expect(store.get('s1')).toEqual({ provider: 'child', model: 'glm' })
  })
  it('accepts null through the real HTTP clear path, including after a restart', async () => {
    const { store } = await setup(); await store.set('s1', { provider: 'p', model: 'm' })
    const result = await route(new SessionOverrideStore(), 'POST', { sessionId: 's1', selection: null })
    expect(result.status).toBe(200); expect(JSON.parse(result.body).value).toEqual({})
    const fresh = new SessionOverrideStore(); await fresh.ready(); expect(fresh.snapshot()).toEqual({})
  })
  it('serializes concurrent initial saves without losing either entry', async () => {
    const { store } = await setup()
    await Promise.all([store.set('a', { provider: 'p', model: 'a' }), store.set('b', { provider: 'p', model: 'b' })])
    const fresh = new SessionOverrideStore(); await fresh.ready()
    expect(Object.keys(fresh.snapshot())).toEqual(['a', 'b'])
  })
  it('returns a save failure without acknowledging a non-durable value', async () => {
    const { home, store } = await setup(); await store.ready()
    await writeFile(join(home, 'storages'), 'blocks-directory')
    expect((await route(store, 'POST', { sessionId: 's1', selection: { provider: 'p', model: 'm' } })).status).toBe(500)
    expect(store.snapshot()).toEqual({})
  })
  it('rejects malformed selections and null request bodies without mutating data', async () => {
    const { store } = await setup()
    expect((await route(store, 'POST', { sessionId: 's1', selection: { model: 'm' } })).status).toBe(400)
    expect((await route(store, 'POST', null)).status).toBe(400)
    expect(store.snapshot()).toEqual({})
  })
  it('rejects unavailable routes before persistence, but clearing does not require a valid model', async () => {
    const { store } = await setup()
    const previous = { provider: 'factory-g', model: 'glm-5.3-flash', reasoningEffort: 'max' }
    await store.set('s1', previous)
    const reject = async () => { throw new Error('UNKNOWN_MODEL: opencode-go/deepseek-v4.1-flash') }
    const invalid = await route(store, 'POST', { sessionId: 's1', selection: { provider: 'opencode-go', model: 'deepseek-v4.1-flash' } }, reject)
    expect(invalid.status).toBe(400)
    expect(JSON.parse(invalid.body).error.message).toContain('UNKNOWN_MODEL')
    expect(store.get('s1')).toEqual(previous)
    const fresh = new SessionOverrideStore(); await fresh.ready(); expect(fresh.get('s1')).toEqual(previous)
    expect((await route(store, 'POST', { sessionId: 's1', selection: null }, reject)).status).toBe(200)
  })
  it('refuses corrupt saved selections without silently following another model', async () => {
    const { home } = await setup()
    const dir = join(home, 'storages', 'model-switch'); await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'session-overrides.json'), JSON.stringify({ good: { provider: 'p', model: 'm' }, bad: { model: 5 } }))
    const store = new SessionOverrideStore()
    await expect(store.ready()).rejects.toThrow('Invalid saved model selection')
    await expect(store.set('other', { provider: 'p', model: 'other' })).rejects.toThrow()
    expect(JSON.parse(await readFile(join(dir, 'session-overrides.json'), 'utf8')).bad).toEqual({ model: 5 })
  })
})

describe('each use of the store words a file it cannot load', () => {
  /** A fresh DSH home whose model-switch storage holds `text` under `name`, or a directory there when `text` is undefined. */
  async function storage(name: string, text: string | undefined) {
    const { home } = await setup()
    const dir = join(home, 'storages', 'model-switch'); await mkdir(dir, { recursive: true })
    const file = join(dir, name)
    if (text === undefined) await mkdir(file); else await writeFile(file, text)
    return file
  }
  const plans = () => new SessionOverrideStore(PLAN_MAINS_FILE, { errors: PLAN_MAINS_LOAD_ERRORS, retryFailedLoad: true })
  const blocked = 'Requests in main sessions are blocked until the file is fixed or removed. Removing it drops the pre-plan models saved for plans in progress: such a plan then restores the model its session log recorded when the plan began, or keeps its current model where the log has none.'
  it('names the plan recovery file with its full path, what it blocks and what removing it costs', async () => {
    for (const [text, problem] of [
      ['{corrupt', 'is not valid JSON: Expected property name'],
      ['[]', 'is not an object of session IDs to saved models'],
      ['null', 'is not an object of session IDs to saved models'],
      [JSON.stringify({ s1: { provider: 'droid', model: 'sonnet' }, s2: { model: 5 } }), 'holds an invalid saved model for session s2'],
    ] as const) {
      const file = await storage(PLAN_MAINS_FILE, text)
      const failure = await plans().ready().catch((cause: unknown) => cause as Error)
      expect(failure.message).toContain(`The plan recovery file ${file} ${problem}`)
      expect(failure.message).toContain(blocked)
      expect(failure.message).not.toMatch(/delegation|Session model selections/)
      // The reason is in the text once; no cause repeats it.
      expect(failure.cause).toBeUndefined()
    }
    const unreadable = await storage(PLAN_MAINS_FILE, undefined)
    const failure = await plans().ready().catch((cause: unknown) => cause as Error)
    expect(failure.message.startsWith(`Cannot read the plan recovery file ${unreadable}: EISDIR`), failure.message).toBe(true)
    expect(failure.message).toContain(blocked)
  })
  it('loads a plan recovery file again once it is fixed or removed, and keeps nothing of a file it refused', async () => {
    const file = await storage(PLAN_MAINS_FILE, JSON.stringify({ s1: { provider: 'droid', model: 'sonnet' }, s2: { model: 5 } }))
    const store = plans()
    await expect(store.ready()).rejects.toThrow('holds an invalid saved model for session s2')
    expect(store.get('s1')).toBeUndefined()
    await expect(store.set('s3', { provider: 'p', model: 'm' })).rejects.toThrow('holds an invalid saved model for session s2')
    await writeFile(file, JSON.stringify({ s2: { provider: 'step', model: 'fixed' } }))
    await store.ready()
    expect(store.snapshot()).toEqual({ s2: { provider: 'step', model: 'fixed' } })
    const removed = plans()
    await writeFile(file, '{corrupt'); await expect(removed.ready()).rejects.toThrow('is not valid JSON')
    await rm(file); await removed.ready()
    expect(removed.snapshot()).toEqual({})
    // The store writes only once it has loaded.
    await removed.set('s1', { provider: 'p', model: 'm' })
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ s1: { provider: 'p', model: 'm' } })
  })
  it('keeps the subagent selections wording, and their load failure, as before', async () => {
    const file = await storage('session-overrides.json', '{corrupt')
    const store = new SessionOverrideStore()
    const failure = await store.ready().catch((cause: unknown) => cause as Error)
    expect(failure.message).toBe('Session model selections are corrupt; delegation is blocked')
    expect(failure.cause).toBeInstanceOf(SyntaxError)
    await writeFile(file, '{}')
    await expect(store.ready()).rejects.toThrow('Session model selections are corrupt; delegation is blocked')
    await writeFile(file, '[]')
    await expect(new SessionOverrideStore().ready()).rejects.toThrow(/^Invalid session model selections$/)
    await rm(file); await mkdir(file)
    await expect(new SessionOverrideStore().ready()).rejects.toMatchObject({ code: 'EISDIR' })
  })
})
