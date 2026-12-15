import { readFileSync } from 'node:fs'
import { transform } from 'lightningcss'
import React from 'react'
import { act, create, type ReactTestRenderer, type ReactTestRendererJSON } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async () => ({
  Switch: (await import('../preview/ui-primitives.tsx')).Switch,
  IconCheckOutlineMedium: () => null,
  IconChevronDownOutlineMedium: () => null,
  IconChevronLeftOutlineMedium: () => null,
  // The client entry also loads the plan review panel.
  Button: () => null,
  IconEditOutlineMedium: () => null,
  MarkdownText: () => null,
}))
vi.mock('react-dom', () => ({ createPortal: (node: React.ReactNode) => node, flushSync: (run: () => void) => { run() } }))
vi.stubGlobal('document', { body: {}, addEventListener: vi.fn(), removeEventListener: vi.fn(), activeElement: null })
vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 900, addEventListener: vi.fn(), removeEventListener: vi.fn() })

import { ModelPicker, type MenuControls, type MenuOptionControls, type ModelCatalog, type ModelCatalogAccess } from '../src/client/ModelPicker.tsx'
import { SessionModelPicker } from '../src/client/SessionModelPicker.tsx'
import { SessionModelControls } from '../src/client/SessionModelControls.tsx'
import { en } from '../src/client/locales.ts'
import pickerCss from '../src/client/ModelPicker.module.css'

const catalog: ModelCatalog = {
  groups: [{ id: 'p', name: 'Provider', models: [{ id: 'm', name: 'Model' }, { id: 'n', name: 'Next model' }] }],
  failures: [],
}
const access: ModelCatalogAccess = { loadCatalog: async () => catalog, currentSelection: () => undefined }
const subscribe = () => () => {}
const routeSnapshot = { value: undefined }
const mainSnapshot = { value: { provider: 'p', model: 'm' } }
const emptyMainSnapshot = { value: undefined }
const emptyOverridesSnapshot = { value: {} }
const emptySettingsSnapshot = { value: {} }
const t = (key: keyof typeof en) => en[key]
const renderSlot = vi.fn((slot: string, owner: MenuOptionControls) => React.createElement('button', {
  role: 'menuitem', 'data-native-option': slot, 'data-model-menu-pane': 'agent-team',
  onClick: () => { owner.openPane({ key: 'agent-team', title: 'Agent Teams' }) },
}, 'Agent Teams'))
const renderPane = vi.fn((paneKey: string, controls: MenuControls) => React.createElement('button', { role: 'switch', 'data-native-pane': paneKey, onClick: controls.dismiss }, 'Team switch'))
const sessionProps = {
  sessionId: 's1',
  useSessions: (selector: (state: unknown) => unknown) => selector({ byId: {}, projectionsBySession: {} }),
  useSession: (selector: (state: unknown) => unknown) => selector({ subagent: null }),
  useProjection: (key: string) => key === 'agentTeam' ? { enabled: false } : { lastUsed: null },
  locked: false,
}
let tree: ReactTestRenderer | undefined
let errors: unknown[] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => { errors.push(args) })
})
afterEach(() => {
  if (tree) act(() => tree!.unmount())
  tree = undefined
  renderSlot.mockClear()
  renderPane.mockClear()
  vi.restoreAllMocks()
})

function NativeOptionProbe({ controls, standard }: { controls: MenuOptionControls; standard: Record<string, unknown> }) {
  React.useEffect(() => { controls.reportPresence(true) }, [controls])
  return renderSlot('conversation.input.model.options', { ...standard, ...controls } as MenuOptionControls)
}
const text = () => JSON.stringify(tree!.toJSON())
const keyDown = (key: string) => { tree!.root.findByProps({ role: 'dialog' }).props.onKeyDown({ key, shiftKey: false, preventDefault() {}, target: null }) }

async function mountPicker(extra: Record<string, unknown> = {}) {
  await act(async () => {
    tree = create(React.createElement(SessionModelPicker, {
      ...sessionProps,
      access,
      select: vi.fn(async () => {}),
      child: false,
      mainStore: { subscribe, getSnapshot: () => mainSnapshot },
      t,
      renderNativeOptions: (standard: Record<string, unknown>, controls: MenuOptionControls) => React.createElement(NativeOptionProbe, { controls, standard }),
      renderNativePane: (standard: Record<string, unknown>, paneKey: string, controls: MenuControls) => renderPane(paneKey, { ...standard, ...controls } as MenuControls),
      ...extra,
    } as never))
  })
  await act(async () => { tree!.root.findAllByType('button')[0]!.props.onClick() })
}

describe('native model menu options', () => {
  it('passes the stock owner contract to native options, including pane navigation', async () => {
    await mountPicker()
    expect(tree!.root.findByProps({ role: 'dialog' }).props.className.split(' ')).toContain(pickerCss.menuWithNativeOptions)
    expect(renderSlot).toHaveBeenCalledWith('conversation.input.model.options', expect.objectContaining({
      locked: false,
      useSession: expect.any(Function),
      useProjection: expect.any(Function),
      sessionId: 's1',
      dismiss: expect.any(Function),
      reportFailure: expect.any(Function),
      openPane: expect.any(Function),
    }))
    const owner = renderSlot.mock.calls[0]![1]
    act(() => { owner.reportFailure('Could not save teamwork') })
    expect(text()).toContain('Could not save teamwork')
    expect(errors).toEqual([])
  })

  it('opens a native detail pane in place of the model list, and Escape or Back returns to it', async () => {
    await mountPicker()
    act(() => { tree!.root.findByProps({ 'data-native-option': 'conversation.input.model.options' }).props.onClick() })
    expect(renderPane).toHaveBeenCalledWith('agent-team', expect.objectContaining({ locked: false, sessionId: 's1', dismiss: expect.any(Function), reportFailure: expect.any(Function) }))
    expect(tree!.root.findByProps({ 'aria-label': 'Agent Teams' }).type).toBe('section')
    expect(tree!.root.findAllByProps({ placeholder: en.searchPlaceholder })).toHaveLength(0)
    expect(tree!.root.findAllByProps({ 'data-native-option': 'conversation.input.model.options' })).toHaveLength(0)
    act(() => { keyDown('Escape') })
    expect(tree!.root.findAllByProps({ 'data-native-pane': 'agent-team' })).toHaveLength(0)
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1)
    expect(tree!.root.findAllByProps({ placeholder: en.searchPlaceholder })).toHaveLength(1)
    act(() => { tree!.root.findByProps({ 'data-native-option': 'conversation.input.model.options' }).props.onClick() })
    act(() => { tree!.root.findByProps({ 'aria-label': en.paneBack }).props.onClick() })
    expect(tree!.root.findAllByProps({ 'data-native-pane': 'agent-team' })).toHaveLength(0)
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1)
    // Escape at the root closes the menu.
    act(() => { keyDown('Escape') })
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0)
    expect(errors).toEqual([])
  })

  it('mounts the menu through the host’s document portal when the slot provides one, and straight into the body otherwise', async () => {
    const Portal = ({ children }: { children?: React.ReactNode }) => React.createElement('div', { 'data-document-portal': '' }, children)
    await mountPicker({ useDocumentPortal: () => Portal })
    const layer = tree!.root.findByProps({ 'data-document-portal': '' })
    expect(layer.findAllByProps({ role: 'dialog' })).toHaveLength(1)
    act(() => tree!.unmount()); tree = undefined
    await mountPicker()
    expect(tree!.root.findAllByProps({ 'data-document-portal': '' })).toHaveLength(0)
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1)
  })

  it('lets a pane close the whole menu through dismiss', async () => {
    await mountPicker()
    act(() => { tree!.root.findByProps({ 'data-native-option': 'conversation.input.model.options' }).props.onClick() })
    act(() => { tree!.root.findByProps({ 'data-native-pane': 'agent-team' }).props.onClick() })
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0)
  })

  it('does not render main-session options in other pickers', async () => {
    await act(async () => {
      tree = create(React.createElement(ModelPicker, {
        sessionId: undefined, access, value: undefined, onChange: vi.fn(), t, controlLabel: 'Subagent default',
      }))
    })
    await act(async () => { tree!.root.findByType('button').props.onClick() })
    expect(renderSlot).not.toHaveBeenCalled()
    expect(tree!.root.findByProps({ role: 'dialog' }).props.className).toBe(pickerCss.menu)
  })

  it('passes only its own slot shares to the main and subagent pickers', () => {
    act(() => {
      tree = create(React.createElement(SessionModelControls, {
        ...sessionProps,
        access,
        select: vi.fn(),
        child: false,
        mainStore: { subscribe, getSnapshot: () => emptyMainSnapshot },
        overrides: { subscribe, getSnapshot: () => emptyOverridesSnapshot, start: vi.fn(), stop: vi.fn() },
        store: { subscribe, getSnapshot: () => emptySettingsSnapshot },
        routes: { subscribe, get: () => routeSnapshot, watch: () => () => {} },
        t,
        unrelated: 'do not forward',
      } as never))
    })
    expect(text()).toContain('Select model')
    expect(text()).not.toContain('undefined')
  })
})

describe('a child session chip', () => {
  const childProjection = { next: null, lastUsed: { provider: 'p', model: 'n' } }
  const childSessions = (selector: (state: unknown) => unknown) => selector({ byId: { s1: { origin: 'subagent' } }, projectionsBySession: { s1: { values: { modelSelection: childProjection } } } })

  it('shows the child’s own model and saves a new choice through the injected child selector', async () => {
    const select = vi.fn(async () => {})
    await mountPicker({ child: true, select, useSessions: childSessions, renderNativeOptions: undefined, renderNativePane: undefined })
    const trigger = tree!.root.findAllByType('button')[0]!
    expect(trigger.props.disabled).toBe(false)
    expect(text()).toContain(en.chatChildRole)
    expect(text()).toContain(en.childScope)
    expect(text()).not.toContain(en.sessionSource)
    expect(text()).not.toContain(en.defaultSource)
    const apply = () => tree!.root.find(node => node.type === 'button' && node.children.includes(en.applySelection))
    await act(async () => {
      // Nothing to apply before a choice.
      expect(apply().props.disabled).toBe(true)
      tree!.root.findAll(node => node.props['data-model-option'] !== undefined && String(node.props.title).startsWith('Model ·'))[0]!.props.onClick()
      // Apply reads the draft of the next render.
      await Promise.resolve()
      expect(apply().props.disabled).toBe(false)
      apply().props.onClick()
    })
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'p', model: 'm' })
  })

  it('stays read-only when the host takes no model choice for this child', () => {
    act(() => {
      tree = create(React.createElement(SessionModelPicker, {
        ...sessionProps, useSessions: childSessions, access, child: true, select: undefined,
        mainStore: { subscribe, getSnapshot: () => mainSnapshot }, t,
      } as never))
    })
    const trigger = tree!.root.findAllByType('button')[0]!
    expect(trigger.props.disabled).toBe(true)
    // Ids until the catalog loads on open.
    expect(trigger.props['aria-label']).toBe(`${en.chatChildRole} · n`)
    // Read-only by design here, so there is nothing to name.
    expect(trigger.props.title).toBe(trigger.props['aria-label'])
  })

  it('names the missing host method on a read-only chip the host could otherwise change', () => {
    act(() => {
      tree = create(React.createElement(SessionModelPicker, {
        ...sessionProps, useSessions: childSessions, access, child: true, select: undefined, missingSeam: 'remote.subagents.selectModelByUser',
        mainStore: { subscribe, getSnapshot: () => mainSnapshot }, t,
      } as never))
    })
    const trigger = tree!.root.findAllByType('button')[0]!
    expect(trigger.props.disabled).toBe(true)
    expect(trigger.props['aria-label']).toBe(`${en.chatChildRole} · n`)
    expect(trigger.props.title).toBe(`${en.chatChildRole} · n\n${en.childModelUnavailable}\n${en.seamMissing}remote.subagents.selectModelByUser`)
  })

  it('leaves no options group in its menu when every native option skips children', async () => {
    const core = await nativeCore()
    const asked: string[] = []
    // Registered as the stock Agent Teams summary is (no injection) and, like it, empty for a child session.
    const TeamSummary = ({ sessionId, useSession, useSessions, openPane, t: translate }: TeamSummaryProps) => {
      asked.push(sessionId)
      const addressed = useSession(snapshot => snapshot.subagent !== null)
      const listed = useSessions(state => state.byId[sessionId]?.origin === 'subagent')
      if (addressed || listed) return null
      return React.createElement('button', { role: 'menuitem', 'data-model-menu-pane': 'agent-team', onClick: () => { openPane({ key: 'agent-team', title: translate('command.title') }) } }, translate('command.title'))
    }
    core.register({ name: 'conversation.input.model.options', id: 'agent-team', locale: 'agent-team' }, TeamSummary)
    const entry = await chatEntry(core, id => id === 'c1' ? { parentSessionId: 's1', childSessionId: 'c1', mode: 'continuable' } : undefined)
    const open = async (standard: Record<string, unknown>) => {
      await act(async () => {
        tree = create(React.createElement(SessionModelPicker, { ...sessionProps, ...standard, ...entry.inject(standard.sessionId as string), mainStore: { subscribe, getSnapshot: () => mainSnapshot } } as never))
      })
      await act(async () => { tree!.root.findAllByType('button')[0]!.props.onClick() })
    }
    const rendered = (className: string | undefined) => findRendered(tree!.toJSON(), element => element.props.className === className)
    const childState = { byId: { c1: { origin: 'subagent' } }, projectionsBySession: { c1: { values: { modelSelection: childProjection } } } }
    await open({
      sessionId: 'c1',
      useSession: (selector: (snapshot: unknown) => unknown) => selector({ subagent: { parentSessionId: 's1', childSessionId: 'c1', mode: 'continuable' } }),
      useSessions: (selector: (state: unknown) => unknown) => selector(childState),
    })
    // The child still gets the option; the option itself renders nothing,
    // so its group holds no node at all and no pane is open.
    expect(asked).toContain('c1')
    expect(rendered(pickerCss.nativeOptions)).toMatchObject({ props: { role: 'menu' }, children: null })
    expect(rendered(pickerCss.pane)).toBeUndefined()
    // An empty group is then not laid out (no strip, nothing in the accessibility
    // tree), and the menu keeps the layer of a menu without options.
    expect(pickerRules.filter(rule => rule.startsWith('.nativeOptions:empty'))).toEqual(['.nativeOptions:empty{display:none}'])
    expect(pickerRules.filter(rule => rule.startsWith('.menuWithNativeOptions'))).toEqual(['.menuWithNativeOptions:has(>.nativeOptions:not(:empty),>.pane){z-index:1099}'])

    // The same option in a root session's menu fills the group.
    act(() => tree!.unmount())
    tree = undefined
    await open({ sessionId: 's1' })
    expect(rendered(pickerCss.nativeOptions)?.children).toEqual([expect.objectContaining({ type: 'button', props: expect.objectContaining({ 'data-model-menu-pane': 'agent-team' }) })])
  })

  it('never falls back to the new-session default for a child without a model yet', () => {
    act(() => {
      tree = create(React.createElement(SessionModelPicker, {
        ...sessionProps, access, child: true, select: vi.fn(),
        mainStore: { subscribe, getSnapshot: () => mainSnapshot }, t,
      } as never))
    })
    expect(tree!.root.findAllByType('button')[0]!.props['aria-label']).toBe(`${en.chatChildRole} · ${en.triggerFallback}`)
  })
})

async function nativeCore() {
  // The package's runtime exports live in its browser bundle; the test loads the same source.
  const { SlotCore } = await import('@deepseek-ai/dsh-client-ui-slots/src/client/index.ts')
  const core = new SlotCore()
  core.register({ name: 'root', children: { 'conversation.input.model': { kind: 'single', scope: 'session' } } }, () => null)
  core.register({
    name: 'conversation.input.model',
    children: {
      'conversation.input.model.options': { kind: 'list', scope: 'session' },
      'conversation.input.model.pane': { kind: 'keyed', scope: 'session' },
    },
  }, () => null)
  return core
}

type TeamSummaryProps = MenuOptionControls & {
  sessionId: string
  useSession: (select: (snapshot: { subagent: unknown }) => boolean) => boolean
  useSessions: (select: (state: { byId: Record<string, { origin?: string } | undefined> }) => boolean) => boolean
  t: (key: string) => string
}

/** The chat entry the client registers, reading native options from `core` as from the host's slot registry. */
async function chatEntry(core: Awaited<ReturnType<typeof nativeCore>>, address: (id: string) => unknown) {
  const { apply } = await import('../src/client/index.tsx')
  const remote = {
    session: { selectModel: vi.fn() },
    models: { catalog: async () => ({ ok: true, value: catalog }) },
    subagents: { selectModelByUser: vi.fn() },
  }
  const services: Record<string, unknown> = {
    configForms: { get: () => ({ getSnapshot: () => ({ status: 'ready', value: {} }), subscribe }) },
    remote, 'remote.models': remote.models, 'remote.session': remote.session, 'remote.subagents': remote.subagents,
    sessions: { list: { getSnapshot: () => ({ byId: {}, projectionsBySession: {} }) }, subagentAddress: address },
  }
  const entries = new Map<string, { inject: (sessionId: string) => Record<string, unknown> }>()
  const ctx = {
    get: (name: string) => services[name],
    effect: (install: () => unknown) => install(),
    locale: { register: () => () => {}, bind: (namespace: string) => namespace === 'model-switch' ? t : (key: string, params?: Record<string, string>) => params?.message ?? key },
    slots: {
      entriesOfSlot: (key: string) => core.entriesOfSlot(key),
      getVersion: (key: string) => core.getVersion(key),
      subscribe: (key: string, listener: () => void) => core.subscribe(key, listener),
      inject: (_slot: string, add: () => unknown) => add(),
      register: (spec: { id?: string; name: string; inject: (sessionId: string) => Record<string, unknown> }) => { entries.set(spec.id ?? spec.name, spec); return () => {} },
    },
    inject(deps: string[], start: (scope: unknown) => void) { if (deps.every(name => services[name] !== undefined)) start({ ...ctx, ...services }) },
  }
  apply(ctx as never)
  return entries.get('conversation.input.model')!
}

/** The first rendered element `match` accepts: the tree the stylesheet applies to. */
function findRendered(node: ReactTestRendererJSON | string | null | readonly (ReactTestRendererJSON | string)[], match: (element: ReactTestRendererJSON) => boolean): ReactTestRendererJSON | undefined {
  if (node === null || typeof node === 'string') return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findRendered(child, match)
      if (hit) return hit
    }
    return undefined
  }
  const element = node as ReactTestRendererJSON
  return match(element) ? element : findRendered(element.children, match)
}

/** The picker stylesheet as the bundle compiles it, with plain class names: one top-level rule per item. */
const pickerRules = transform({
  filename: 'ModelPicker.module.css',
  code: readFileSync(new URL('../src/client/ModelPicker.module.css', import.meta.url)),
  cssModules: { pattern: '[local]' },
  minify: true,
}).code.toString().split('}').map(rule => `${rule}}`)

describe('native option ledger bridge', () => {
  it('renders an injection-free native option and its injected pane without redeclaring either slot', async () => {
    const { NativeModelOptions, NativeModelPane, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const core = await nativeCore()
    const selectTeamMode = vi.fn()
    const Summary = (props: MenuOptionControls & { t: (key: string) => string }) => React.createElement('button', { role: 'menuitem', 'data-model-menu-pane': 'agent-team', onClick: () => { props.openPane({ key: 'agent-team', title: props.t('command.title') }) } }, props.t('command.title'))
    const Pane = (props: MenuControls & { selectTeamMode: (enabled: boolean) => void; t: (key: string) => string }) => React.createElement('button', { role: 'switch', disabled: props.locked, onClick: () => props.selectTeamMode(true) }, props.t('mode.label'))
    core.register({ name: 'conversation.input.model.options', id: 'agent-team', locale: 'agent-team' }, Summary)
    core.register({ name: 'conversation.input.model.pane', key: 'agent-team', locale: 'agent-team', inject: (sessionId: string) => ({ selectTeamMode: (enabled: boolean) => selectTeamMode(sessionId, enabled) }) }, Pane)
    core.register({ name: 'conversation.input.model', priority: -1 }, () => null)
    const words: Record<string, string> = { 'command.title': 'Agent Teams', 'mode.label': 'Enable agent teamwork' }
    const host = nativeModelOptionsHost(core as never, namespace => (key: string) => namespace === 'agent-team' ? words[key] ?? key : key)!
    const openPane = vi.fn()
    await act(async () => {
      tree = create(React.createElement(React.Fragment, null,
        React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), reportPresence: vi.fn(), openPane }),
        React.createElement(NativeModelPane, { host, sessionId: 's1', standard: {}, paneKey: 'agent-team', locked: false, dismiss: vi.fn(), reportFailure: vi.fn() }),
      ))
    })
    tree!.root.findByProps({ role: 'menuitem' }).props.onClick()
    expect(openPane).toHaveBeenCalledWith({ key: 'agent-team', title: 'Agent Teams' })
    const toggle = tree!.root.findByProps({ role: 'switch' })
    expect(toggle.children).toContain('Enable agent teamwork')
    toggle.props.onClick()
    expect(selectTeamMode).toHaveBeenCalledWith('s1', true)
  })

  it('renders nothing for a pane key without an entry, and skips hook-valued injections', async () => {
    const { NativeModelOptions, NativeModelPane, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const core = await nativeCore()
    core.register({ name: 'conversation.input.model.options', id: 'hooked', inject: () => ({ hooks: {} }) }, () => React.createElement('span', null, 'hooked'))
    const host = nativeModelOptionsHost(core as never, () => (key: string) => key)!
    const reportPresence = vi.fn()
    await act(async () => {
      tree = create(React.createElement(React.Fragment, null,
        React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), reportPresence, openPane: vi.fn() }),
        React.createElement(NativeModelPane, { host, sessionId: 's1', standard: {}, paneKey: 'missing', locked: false, dismiss: vi.fn(), reportFailure: vi.fn() }),
      ))
    })
    expect(tree!.toJSON()).toBeNull()
    // Its inject runs inside the entry's own boundary, so it counts like any
    // option that renders nothing: the group stays empty and the stylesheet hides it.
    expect(reportPresence).toHaveBeenLastCalledWith(true)
  })
})

describe('empty native option registry', () => {
  it('keeps a stable empty snapshot for an empty registry', async () => {
    const { NativeModelOptions, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const host = nativeModelOptionsHost({ entriesOfSlot: () => [], getVersion: () => 0, subscribe: () => () => {} }, () => (key: string) => key)!
    expect(host.options()).toBe(host.options())
    expect(host.panes()).toBe(host.panes())
    const reportPresence = vi.fn()
    await act(async () => {
      tree = create(React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, locked: false, dismiss: vi.fn(), reportFailure: vi.fn(), reportPresence, openPane: vi.fn() }))
    })
    expect(tree!.toJSON()).toBeNull()
    expect(reportPresence).toHaveBeenCalledWith(false)
  })

  it('offers no bridge when the registry lacks a read it needs, and names that read', async () => {
    const { missingSlotReads, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const full = { entriesOfSlot: () => [], getVersion: () => 0, subscribe: () => () => {} }
    expect(missingSlotReads(full)).toEqual([])
    for (const read of ['entriesOfSlot', 'getVersion', 'subscribe'] as const) {
      const slots = { ...full, [read]: undefined }
      expect(nativeModelOptionsHost(slots, () => (key: string) => key)).toBeUndefined()
      expect(missingSlotReads(slots)).toEqual([read])
    }
  })
})

const OPTIONS = 'conversation.input.model.options'
const PANES = 'conversation.input.model.pane'
const ownCopy = (namespace: string) => (key: string) => namespace === 'model-switch' ? en[key as keyof typeof en] : key
const paneControls = () => ({ locked: false, dismiss: vi.fn(), reportFailure: vi.fn() })
const optionControls = () => ({ ...paneControls(), openPane: vi.fn() })
const row = (label: string) => () => React.createElement('button', { role: 'menuitem' }, label)
/** The chat entry's picker for root session s1, opened. */
async function openChatPicker(core: Awaited<ReturnType<typeof nativeCore>>, extra: Record<string, unknown> = {}) {
  const entry = await chatEntry(core, () => undefined)
  await act(async () => {
    tree = create(React.createElement(SessionModelPicker, { ...sessionProps, ...entry.inject('s1'), mainStore: { subscribe, getSnapshot: () => mainSnapshot }, ...extra } as never))
  })
  await act(async () => { tree!.root.findAllByType('button')[0]!.props.onClick() })
}

describe('inline agent teamwork', () => {
  const toggle = () => tree!.root.findByProps({ role: 'switch' })
  const button = (label: string) => tree!.root.find(node => node.type === 'button' && node.children.includes(label))
  const nextModel = () => tree!.root.findByProps({ 'aria-label': 'Provider' }).findByProps({ 'aria-label': 'Next model · Provider' })
  const reopen = async () => { await act(async () => { tree!.root.findAllByType('button')[0]!.props.onClick() }) }

  async function setup(extra: Record<string, unknown> = {}) {
    const core = await nativeCore()
    const select = vi.fn(async () => {})
    const selectTeamMode = vi.fn(async (_sessionId: string, _enabled: boolean): Promise<string | null> => null)
    const requestDisableConfirmation = vi.fn()
    const inject = vi.fn((sessionId: string) => ({
      selectTeamMode: (enabled: boolean) => selectTeamMode(sessionId, enabled),
      requestDisableConfirmation,
    }))
    core.register({ name: OPTIONS, id: 'agent-team', locale: 'agent-team' }, row('Team settings'))
    const unregister = core.register({ name: PANES, key: 'agent-team', locale: 'agent-team', inject }, () => null)
    await openChatPicker(core, { select, ...extra })
    return { core, inject, select, selectTeamMode, requestDisableConfirmation, unregister }
  }

  it('saves teamwork directly, follows the host projection and closes with Done without saving a model', async () => {
    let enabled = false
    const { select, selectTeamMode } = await setup({ useProjection: (key: string) => key === 'agentTeam' ? { enabled } : { lastUsed: null } })
    selectTeamMode.mockImplementation(async (_sessionId, next) => { enabled = next; return null })
    expect(tree!.root.findByProps({ className: pickerCss.nativeOptions }).props.role).toBe('group')
    expect(toggle().props).toMatchObject({ 'aria-label': 'command.title', 'aria-checked': false, title: 'mode.description' })
    expect(tree!.root.findByProps({ id: toggle().props['aria-describedby'] }).children).toContain(en.teamImmediate)
    expect(text()).not.toContain('Team settings')
    expect(text()).not.toContain(en.applySelection)
    await act(async () => { toggle().props.onClick() })
    expect(selectTeamMode).toHaveBeenCalledExactlyOnceWith('s1', true)
    act(() => { button(en.done).props.onClick() })
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0)
    await reopen()
    expect(toggle().props['aria-checked']).toBe(true)
    expect(select).not.toHaveBeenCalled()
    expect(errors).toEqual([])
  })

  it('keeps an independent draft and saves it only through Apply Model', async () => {
    const { select, selectTeamMode } = await setup()
    act(() => { nextModel().props.onClick() })
    await act(async () => { toggle().props.onClick() })
    expect(selectTeamMode).toHaveBeenCalledExactlyOnceWith('s1', true)
    expect(nextModel().props['aria-pressed']).toBe(true)
    expect(button(en.applyModel).props.disabled).toBe(false)
    act(() => { button(en.cancel).props.onClick() })
    await reopen()
    expect(nextModel().props['aria-pressed']).toBe(false)
    expect(select).not.toHaveBeenCalled()
    act(() => { nextModel().props.onClick() })
    await act(async () => { button(en.applyModel).props.onClick() })
    expect(select).toHaveBeenCalledExactlyOnceWith({ provider: 'p', model: 'n' })
    expect(selectTeamMode).toHaveBeenCalledTimes(1)
  })

  it('lets DSH confirm disabling after a turn and restores the interrupted draft once', async () => {
    const { select, selectTeamMode, requestDisableConfirmation } = await setup({
      useProjection: (key: string) => key === 'agentTeam' ? { enabled: true } : { lastUsed: mainSnapshot.value },
    })
    expect(text()).toContain(en.teamConfirmOff)
    act(() => { nextModel().props.onClick() })
    act(() => { toggle().props.onClick() })
    expect(requestDisableConfirmation).toHaveBeenCalledOnce()
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(0)
    await reopen()
    expect(nextModel().props['aria-pressed']).toBe(true)
    act(() => { keyDown('Escape') })
    await reopen()
    expect(nextModel().props['aria-pressed']).toBe(false)
    expect(selectTeamMode).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
  })

  it('locks during writes, reports both failure paths and clears errors on retry', async () => {
    const { selectTeamMode } = await setup()
    const pending = Promise.withResolvers<string | null>()
    selectTeamMode.mockReturnValueOnce(pending.promise).mockRejectedValueOnce(new Error('unavailable'))
    act(() => { toggle().props.onClick() })
    expect(toggle().props.disabled).toBe(true)
    expect(text()).toContain(en.statusSaving)
    await act(async () => { pending.resolve('rejected') })
    expect(tree!.root.findByProps({ role: 'alert' }).children).toEqual(['rejected'])
    expect(toggle().props.disabled).toBe(false)
    await act(async () => { toggle().props.onClick() })
    expect(tree!.root.findByProps({ role: 'alert' }).children).toEqual(['unavailable'])
    await act(async () => { toggle().props.onClick() })
    expect(tree!.root.findAllByProps({ role: 'alert' })).toHaveLength(0)
  })

  it.each([
    { useSession: (read: (value: unknown) => boolean) => read({ subagent: {} }) },
    { useSessions: (read: (value: unknown) => boolean) => read({ byId: { s1: { origin: 'subagent' } }, projectionsBySession: {} }) },
    { useProjection: () => undefined },
  ])('skips child sessions and sessions with no teamwork projection (%#)', async extra => {
    const { inject } = await setup(extra)
    expect(inject).not.toHaveBeenCalled()
    expect(tree!.root.findAllByProps({ role: 'switch' })).toHaveLength(0)
    expect(button(en.applySelection).props.disabled).toBe(true)
  })

  it('waits for the model projection before allowing changes', async () => {
    const { selectTeamMode } = await setup({ useProjection: (key: string) => key === 'agentTeam' ? { enabled: true } : undefined })
    expect(toggle().props.disabled).toBe(true)
    expect(selectTeamMode).not.toHaveBeenCalled()
  })

  it('preserves adjacent menu items and falls back to the host entry when the pane changes', async () => {
    const { core, unregister } = await setup()
    await act(async () => {
      core.register({ name: OPTIONS, id: 'first', order: -1 }, row('Before'))
      core.register({ name: OPTIONS, id: 'last', order: 1 }, row('After'))
    })
    const group = () => tree!.root.findByProps({ className: pickerCss.nativeOptions })
    expect(group().findAllByType('button').map(control => control.props.role)).toEqual(['menuitem', 'switch', 'menuitem'])
    expect(group().findAllByProps({ role: 'menu' })).toHaveLength(2)
    await act(async () => {
      unregister()
      core.register({ name: PANES, key: 'agent-team', locale: 'agent-team', inject: () => ({ selectTeamMode: vi.fn() }) }, () => null)
    })
    expect(group().props.role).toBe('menu')
    expect(group().findAllByType('button').map(control => control.children[0])).toEqual(['Before', 'Team settings', 'After'])
  })
})

describe('a native entry that throws', () => {
  it('hides only that option and keeps the plugin’s menu, whether its inject or its render throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const core = await nativeCore()
    core.register({ name: OPTIONS, id: 'agent-team' }, row('Agent Teams'))
    core.register({ name: OPTIONS, id: 'broken-render' }, () => { throw new Error('render failed') })
    core.register({ name: OPTIONS, id: 'broken-inject', inject: () => { throw new Error('inject failed') } }, row('never shown'))
    await openChatPicker(core)
    // Uncontained, either throw would reach the seat's boundary and hand the whole menu back to DSH.
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1)
    expect(tree!.root.findAllByProps({ placeholder: en.searchPlaceholder })).toHaveLength(1)
    expect(text()).toContain('Agent Teams')
    expect(text()).not.toContain('never shown')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls.map(([message]) => String(message).match(/"([^"]+)"/)?.[1]).sort()).toEqual(['broken-inject', 'broken-render'])
  })

  it.each([
    ['its render', () => ({ selectTeamMode: vi.fn() }), () => { throw new Error('pane failed') }],
    ['its inject', () => { throw new Error('pane inject failed') }, () => React.createElement('p', null, 'never shown')],
  ])('shows a short notice in the pane body when %s throws, and Back still returns to the model list', async (_, inject, Pane) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const core = await nativeCore()
    core.register({ name: OPTIONS, id: 'agent-team' }, ({ openPane }: MenuOptionControls) => React.createElement('button', {
      role: 'menuitem', 'data-model-menu-pane': 'agent-team', onClick: () => { openPane({ key: 'agent-team', title: 'Agent Teams' }) },
    }, 'Agent Teams'))
    core.register({ name: PANES, key: 'agent-team', inject }, Pane)
    await openChatPicker(core)
    act(() => { tree!.root.findByProps({ 'data-model-menu-pane': 'agent-team' }).props.onClick() })
    const body = tree!.root.findByProps({ className: pickerCss.paneBody })
    expect(body.findByProps({ role: 'alert' }).children).toEqual([en.nativePaneFailed])
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0]![0]).toContain('"agent-team"')
    expect(tree!.root.findAllByProps({ role: 'dialog' })).toHaveLength(1)
    expect(text()).not.toContain('never shown')
    act(() => { tree!.root.findByProps({ 'aria-label': en.paneBack }).props.onClick() })
    expect(tree!.root.findAllByProps({ placeholder: en.searchPlaceholder })).toHaveLength(1)
  })

  it('shows a working registration that replaces a failed one under the same id while the menu is open', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const core = await nativeCore()
    const dispose = core.register({ name: OPTIONS, id: 'agent-team' }, () => { throw new Error('render failed') })
    await openChatPicker(core)
    expect(text()).not.toContain('Agent Teams')
    await act(async () => {
      dispose()
      core.register({ name: OPTIONS, id: 'agent-team' }, row('Agent Teams'))
    })
    expect(text()).toContain('Agent Teams')
  })

  it('warns once per failing registration, however often the menu opens', async () => {
    const { NativeModelOptions, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const core = await nativeCore()
    core.register({ name: OPTIONS, id: 'broken' }, () => { throw new Error('render failed') })
    const host = nativeModelOptionsHost(core as never, ownCopy)!
    for (let opened = 0; opened < 2; opened += 1) {
      await act(async () => {
        tree = create(React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, reportPresence: vi.fn(), ...optionControls() }))
      })
      expect(tree!.toJSON()).toBeNull()
      act(() => tree!.unmount())
      tree = undefined
    }
    expect(warn).toHaveBeenCalledOnce()
  })
})

describe('native entries the bridge passes over or orders', () => {
  it('leaves entries that declare children or a store to the native menu', async () => {
    const { NativeModelOptions, NativeModelPane, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const core = await nativeCore()
    // Only the host renderer gives these their renderSlot, useStore and actions.
    core.register({ name: OPTIONS, id: 'with-children', children: { 'native.extra': { kind: 'list', scope: 'session' } } }, row('needs renderSlot'))
    core.register({ name: OPTIONS, id: 'with-store', store: () => ({}) }, row('needs useStore'))
    core.register({ name: PANES, key: 'with-store', store: () => ({}) }, row('needs useStore'))
    const host = nativeModelOptionsHost(core as never, ownCopy)!
    const reportPresence = vi.fn()
    await act(async () => {
      tree = create(React.createElement(React.Fragment, null,
        React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, reportPresence, ...optionControls() }),
        React.createElement(NativeModelPane, { host, sessionId: 's1', standard: {}, paneKey: 'with-store', ...paneControls() }),
      ))
    })
    expect(tree!.toJSON()).toBeNull()
    expect(reportPresence).toHaveBeenLastCalledWith(false)
    expect(warn).not.toHaveBeenCalled()
  })

  it('lists options in the order the native menu does, not in registry sequence', async () => {
    const { NativeModelOptions, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const core = await nativeCore()
    // A shadowing priority ranks an entry first in the registry; a native list still orders rows by `order`.
    core.register({ name: OPTIONS, id: 'second', order: 20, priority: -1 }, row('second'))
    core.register({ name: OPTIONS, id: 'first', order: 10 }, row('first'))
    expect(core.entriesOfSlot(OPTIONS).map(entry => entry.options.id)).toEqual(['second', 'first'])
    const host = nativeModelOptionsHost(core as never, ownCopy)!
    await act(async () => {
      tree = create(React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, reportPresence: vi.fn(), ...optionControls() }))
    })
    expect(tree!.root.findAllByType('button').map(button => button.children[0])).toEqual(['first', 'second'])
  })

  it('reports its options while committing, so an opened menu paints with the options layout', async () => {
    const { NativeModelOptions, nativeModelOptionsHost } = await import('../src/client/NativeModelOptions.tsx')
    const core = await nativeCore()
    core.register({ name: OPTIONS, id: 'agent-team' }, row('Agent Teams'))
    const host = nativeModelOptionsHost(core as never, ownCopy)!
    const reportPresence = vi.fn()
    // Outside act a legacy root commits synchronously and defers passive
    // effects past the commit; a layout effect runs inside the commit whatever
    // the update's priority.
    tree = create(React.createElement(NativeModelOptions, { host, sessionId: 's1', standard: {}, reportPresence, ...optionControls() }))
    expect(reportPresence).toHaveBeenCalledWith(true)
  })
})
