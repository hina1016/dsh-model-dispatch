import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
// Entries are registered, not rendered; the host UI kit is not installed for tests.
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({ Button: () => null, MarkdownText: () => null, IconCheckOutlineMedium: () => null, IconChevronDownOutlineMedium: () => null, IconChevronLeftOutlineMedium: () => null, IconEditOutlineMedium: () => null }))
import { apply, inject } from '../src/client/index.tsx'
import { en } from '../src/client/locales.ts'
import { SeamNotice } from '../src/client/SeamNotice.tsx'
afterEach(() => vi.unstubAllGlobals())

type Address = { parentSessionId: string; childSessionId: string; mode: string } | undefined
function boot({ omit = [] as string[], address = (() => undefined) as (id: string) => Address, overrides = {} as Record<string, unknown>, reads = {} as Record<string, unknown> } = {}) {
  const selectModel = vi.fn(async () => ({ ok: true, value: undefined }))
  const selectModelByUser = vi.fn(async () => ({ ok: true, value: undefined }))
  const catalog = vi.fn(async () => ({ ok: true, value: { groups: [], failures: [] } }))
  const remote = { session: { selectModel }, models: { catalog }, subagents: { selectModelByUser } }
  // Like cordis, each remote namespace is a service of its own name.
  const all: Record<string, unknown> = {
    configForms: { get: () => ({ getSnapshot: () => ({ status: 'ready', value: {} }), subscribe: () => () => {} }) },
    remote,
    'remote.models': remote.models,
    'remote.session': remote.session,
    'remote.subagents': remote.subagents,
    sessions: { list: { getSnapshot: () => ({ byId: {}, projectionsBySession: {} }) }, subagentAddress: address, refreshProjections: async () => {} },
    ...overrides,
  }
  const services = Object.fromEntries(Object.entries(all).filter(([name]) => !omit.includes(name)))
  const entries = new Map<string, any>()
  const lookup = (name: string) => services[name]
  const present = (name: string) => lookup(name) !== undefined
  const ctx: any = {
    get: lookup,
    effect: (install: () => unknown) => install(),
    locale: { register: () => () => {}, bind: () => (key: string) => key },
    slots: {
      entriesOfSlot: () => [], getVersion: () => 0, subscribe: () => () => {},
      ...reads,
      inject: (_slot: string, add: () => unknown) => add(),
      register: (spec: any) => { entries.set(spec.id ?? spec.name, spec); return () => {} },
    },
    inject(deps: string[], start: (scope: unknown) => void) { if (deps.every(present)) start({ ...ctx, ...services }) },
  }
  apply(ctx)
  return { entries, selectModel, selectModelByUser, catalog }
}
const DETAILS = 'conversation.session.panel.activity.item.details'

describe('client entries degrade one at a time', () => {
  it('needs only slots and locale to load', () => {
    expect(inject).toEqual(['slots', 'locale'])
    const { entries } = boot()
    expect([...entries.keys()].sort()).toEqual(['conversation.composer', 'conversation.input.model', DETAILS, 'model-switch', 'model-switch-badge'])
    expect(entries.get('conversation.input.model').children).toBeUndefined()
    expect(entries.get('conversation.input.model').priority).toBe(-1)
    // The panel's own subagent activity owns the key; a native body would rank first.
    expect(entries.get(DETAILS)).toMatchObject({ key: 'subagents', priority: 1 })
    expect(entries.get(DETAILS).inject()).toEqual({ routes: expect.anything(), t: expect.any(Function) })
    const chat = entries.get('conversation.input.model').inject('s1')
    expect(chat).toMatchObject({ child: false, select: expect.any(Function), renderNativeOptions: expect.any(Function), renderNativePane: expect.any(Function) })
    const option = chat.renderNativeOptions({ useSession: 'stock hook' }, { locked: false, dismiss: () => {}, reportFailure: () => {}, reportPresence: () => {}, openPane: () => {} })
    expect(option.props.sessionId).toBe('s1')
    expect(option.props.standard).toEqual({ useSession: 'stock hook' })
    const pane = chat.renderNativePane({}, 'agent-team', { locked: false, dismiss: () => {}, reportFailure: () => {} })
    expect(pane.props).toMatchObject({ sessionId: 's1', paneKey: 'agent-team' })
  })

  it('saves a root session choice through the session entry and reports a refusal', async () => {
    const { entries, selectModel, selectModelByUser } = boot()
    const chat = entries.get('conversation.input.model').inject('s1')
    await chat.select({ provider: 'p', model: 'm' })
    expect(selectModel).toHaveBeenCalledWith({ sessionId: 's1', provider: 'p', model: 'm' })
    expect(selectModelByUser).not.toHaveBeenCalled()
    selectModel.mockResolvedValueOnce({ ok: false, error: { message: 'not in catalog' } } as never)
    await expect(chat.select({ provider: 'p', model: 'x' })).rejects.toThrow('not in catalog')
  })

  it('saves a continuable child choice through the subagent entry', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
    const { entries, selectModel, selectModelByUser } = boot({ address: id => id === 'c1' ? { parentSessionId: 's1', childSessionId: 'c1', mode: 'continuable' } : undefined })
    const chat = entries.get('conversation.input.model').inject('c1')
    expect(chat.child).toBe(true)
    await chat.select({ provider: 'p', model: 'm', reasoningEffort: 'high' })
    expect(selectModelByUser).toHaveBeenCalledWith({ childSessionId: 'c1', provider: 'p', model: 'm', reasoningEffort: 'high' })
    expect(selectModel).not.toHaveBeenCalled()
    selectModelByUser.mockResolvedValueOnce({ ok: false, error: { message: 'Only the user can change the model of this child' } } as never)
    await expect(chat.select({ provider: 'p', model: 'x' })).rejects.toThrow('Only the user')
  })

  const continuable = (id: string): Address => id === 'c1' ? { parentSessionId: 's1', childSessionId: 'c1', mode: 'continuable' } : undefined
  const noHostReport = () => { vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, value: [] })))) }

  it('names the missing method on the chip and in the settings report when the host cannot change a continuable child', async () => {
    noHostReport()
    // An entry that is not a function is no entry.
    const { entries } = boot({ address: continuable, overrides: { 'remote.subagents': {} } })
    expect(entries.get('conversation.input.model').inject('c1')).toMatchObject({ child: true, select: undefined, missingSeam: 'remote.subagents.selectModelByUser' })
    const { reports } = await entries.get('model-switch').inject().seams()
    expect(reports).toEqual([{ capability: 'child-model', missing: ['remote.subagents.selectModelByUser'], mismatched: [] }])
    // The settings banner leads with what the user loses.
    expect(renderToStaticMarkup(createElement(SeamNotice, { reports, t: key => en[key] }))).toContain(en.seamChildModelOff)
  })

  it('keeps a child it cannot continue read-only without any report', async () => {
    noHostReport()
    const oneShot = (id: string): Address => id === 'c1' ? { parentSessionId: 's1', childSessionId: 'c1', mode: 'one-shot' } : undefined
    const { entries } = boot({ address: oneShot })
    const chat = entries.get('conversation.input.model').inject('c1')
    expect(chat).toMatchObject({ child: true, select: undefined })
    expect(chat).not.toHaveProperty('missingSeam')
    expect(await entries.get('model-switch').inject().seams()).toEqual({ reports: [] })
  })

  it('leaves a host without the subagents service to its host report', async () => {
    const host = [{ capability: 'model-lock', missing: ['subagents.startActivation', 'subagents.getProvider'], mismatched: [] }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, value: host }))))
    const { entries } = boot({ omit: ['remote.subagents'], address: continuable })
    // The chip still names what it lacks; the banner does not repeat the host's subagent seams.
    expect(entries.get('conversation.input.model').inject('c1')).toMatchObject({ child: true, select: undefined, missingSeam: 'remote.subagents.selectModelByUser' })
    expect(await entries.get('model-switch').inject().seams()).toEqual({ reports: host })
  })

  it('reports the child chip when only the client lacks the subagents remote', async () => {
    noHostReport()
    const { entries } = boot({ omit: ['remote.subagents'], address: continuable })
    expect(await entries.get('model-switch').inject().seams()).toEqual({ reports: [{ capability: 'child-model', missing: ['remote.subagents.selectModelByUser'], mismatched: [] }] })
  })

  it('names only the chat seat when the chat chips are not loaded at all', async () => {
    noHostReport()
    const { entries } = boot({ omit: ['remote.models'], address: continuable, overrides: { 'remote.subagents': {} } })
    expect(entries.has('conversation.input.model')).toBe(false)
    expect(await entries.get('model-switch').inject().seams()).toEqual({ reports: [{ capability: 'chat-controls', missing: ['remote.models'], mismatched: [] }] })
  })

  it('names the slot reads the native menu options need when the chat seat lacks one', async () => {
    noHostReport()
    const { entries } = boot({ reads: { getVersion: undefined } })
    // The seat's menu replaces the native one, so without the bridge the native options are gone from both.
    expect(entries.get('conversation.input.model').inject('s1')).not.toHaveProperty('renderNativeOptions')
    const { reports } = await entries.get('model-switch').inject().seams()
    expect(reports).toEqual([{ capability: 'native-options', missing: ['slots.getVersion'], mismatched: [] }])
    expect(renderToStaticMarkup(createElement(SeamNotice, { reports, t: key => en[key] }))).toContain(en.seamNativeOptionsOff)
  })

  it('leaves the native options to the chat report when the chat chips are not loaded', async () => {
    noHostReport()
    const { entries } = boot({ omit: ['remote.models'], reads: { entriesOfSlot: undefined, subscribe: undefined } })
    expect(await entries.get('model-switch').inject().seams()).toEqual({ reports: [{ capability: 'chat-controls', missing: ['remote.models'], mismatched: [] }] })
  })

  it('keeps the client reports when the host check fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })))
    const { entries } = boot({ address: continuable, overrides: { 'remote.subagents': {} } })
    expect(await entries.get('model-switch').inject().seams()).toEqual({
      reports: [{ capability: 'child-model', missing: ['remote.subagents.selectModelByUser'], mismatched: [] }], error: 'HTTP 503' })
  })

  it('reads the model catalog from the models entry, and a synchronous failure still arrives as a rejection', async () => {
    const { entries, catalog } = boot()
    const access = entries.get('model-switch').inject().access
    await expect(access.loadCatalog()).resolves.toEqual({ groups: [], failures: [] })
    expect(catalog).toHaveBeenCalledOnce()
    const throwing = boot({ overrides: { 'remote.models': { catalog: () => { throw new Error('remote closed') } } } }).entries.get('model-switch').inject().access
    let result: Promise<unknown> | undefined
    expect(() => { result = throwing.loadCatalog() }).not.toThrow()
    await expect(result).rejects.toThrow('remote closed')
  })

  it('drops only the chat chips without the models entry, and reports it with the host report', async () => {
    const { entries } = boot({ omit: ['remote.models'] })
    expect(entries.has('conversation.input.model')).toBe(false)
    expect(entries.has('model-switch')).toBe(true); expect(entries.has('model-switch-badge')).toBe(true); expect(entries.has(DETAILS)).toBe(true)
    const host = [{ capability: 'plan-switch', missing: ['sessionController.selectModel'], mismatched: [] }]
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, value: host }))))
    const settings = entries.get('model-switch').inject()
    expect(await settings.seams()).toEqual({ reports: [...host, { capability: 'chat-controls', missing: ['remote.models'], mismatched: [] }] })
    await expect(settings.access.loadCatalog()).rejects.toThrow('remote.models.catalog')
  })

  it('drops only the chat chips when the remote session service is missing', () => {
    const { entries } = boot({ omit: ['remote.session'] })
    expect(entries.has('conversation.input.model')).toBe(false)
    expect(entries.has('model-switch')).toBe(true); expect(entries.has('model-switch-badge')).toBe(true)
  })
})
