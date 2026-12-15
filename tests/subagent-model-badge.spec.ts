import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconCheckOutlineMedium: () => null,
  IconChevronDownOutlineMedium: () => null,
  IconChevronLeftOutlineMedium: () => null,
}))
vi.mock('react-dom', () => ({ createPortal: (node: React.ReactNode) => node, flushSync: (run: () => void) => { run() } }))
type Listener = (event: unknown) => void
const listeners: { type: string; listener: Listener; capture: boolean }[] = []
const record = (type: string, listener: Listener, capture?: boolean) => { listeners.push({ type, listener, capture: capture === true }) }
const forget = (type: string, listener: Listener, capture?: boolean) => {
  const at = listeners.findIndex(entry => entry.type === type && entry.listener === listener && entry.capture === (capture === true))
  if (at !== -1) listeners.splice(at, 1)
}
vi.stubGlobal('document', { body: {}, addEventListener: record, removeEventListener: forget, activeElement: null })
vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 900, addEventListener: vi.fn(), removeEventListener: vi.fn() })

import { badgePanelPosition, SubagentModelBadge } from '../src/client/SubagentModelBadge.tsx'
import type { ModelCatalogAccess } from '../src/client/ModelPicker.tsx'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en) => en[key]
const access: ModelCatalogAccess = { loadCatalog: async () => ({ groups: [], failures: [] }), currentSelection: () => undefined }
const locked = { value: { state: 'locked', expected: { provider: 'glm', model: 'flash' }, source: 'default' } }
const routes = { subscribe: () => () => {}, get: () => locked, watch: () => () => {}, confirm: vi.fn() }
const trigger = { getBoundingClientRect: () => ({ right: 900, bottom: 40 }), contains: (node: unknown) => node === trigger, focus: vi.fn() }
const Portal = ({ children }: { children?: React.ReactNode }) => React.createElement('div', { 'data-document-portal': '' }, children)
let tree: ReactTestRenderer | undefined

function mount(standard: Record<string, unknown> = { useDocumentPortal: () => Portal }) {
  act(() => {
    tree = create(React.createElement(SubagentModelBadge, {
      sessionId: 'child',
      useSessions: (selector: (state: unknown) => unknown) => selector({ byId: { child: { origin: 'subagent' } } }),
      routes, access, t,
      ...standard,
    } as never), { createNodeMock: element => element.type === 'button' ? trigger : {} })
  })
}
const fire = (type: string, event: unknown, capture: boolean) => {
  for (const entry of listeners.filter(item => item.type === type && item.capture === capture)) entry.listener(event)
}
/** A press as the browser delivers it: document capture, React's own dispatch, then the document bubble. */
const press = (target: unknown, insidePanel = false) => act(() => {
  fire('pointerdown', { target }, true)
  if (insidePanel) tree!.root.findByProps({ role: 'dialog' }).props.onPointerDown()
  fire('pointerdown', { target }, false)
})
const panels = () => tree!.root.findAllByProps({ role: 'dialog' })

beforeEach(() => { listeners.length = 0; trigger.focus.mockClear() })
afterEach(() => { if (tree) act(() => tree!.unmount()); tree = undefined })

describe('subagent badge panel', () => {
  it('opens below the badge in the host document layer, outside the clipped session header', () => {
    mount()
    expect(panels()).toHaveLength(0)
    act(() => { tree!.root.findByType('button').props.onClick() })
    const layer = tree!.root.findByProps({ 'data-document-portal': '' })
    const panel = layer.findByProps({ role: 'dialog' })
    expect(panel.props.style).toEqual({ left: 500, top: 46, width: 400, maxHeight: 842 })
    expect(tree!.root.findByType('button').props['aria-expanded']).toBe(true)
  })

  it('mounts straight into the body when the slot has no document portal', () => {
    mount({})
    act(() => { tree!.root.findByType('button').props.onClick() })
    expect(tree!.root.findAllByProps({ 'data-document-portal': '' })).toHaveLength(0)
    expect(panels()).toHaveLength(1)
  })

  it('stays open for presses inside it, a nested picker layer included, and closes on a press outside', () => {
    mount()
    act(() => { tree!.root.findByType('button').props.onClick() })
    press({}, true)
    expect(panels()).toHaveLength(1)
    press(trigger)
    expect(panels()).toHaveLength(1)
    press({})
    expect(panels()).toHaveLength(0)
  })

  it('closes on an Escape nothing inside handled and returns focus to the badge', () => {
    mount()
    act(() => { tree!.root.findByType('button').props.onClick() })
    act(() => { fire('keydown', { key: 'Escape', defaultPrevented: true }, false) })
    expect(panels()).toHaveLength(1)
    act(() => { fire('keydown', { key: 'Escape', defaultPrevented: false }, false) })
    expect(panels()).toHaveLength(0)
    expect(trigger.focus).toHaveBeenCalled()
    expect(listeners).toEqual([])
  })

  it('keeps the panel inside the viewport', () => {
    expect(badgePanelPosition({ right: 100, bottom: 30 }, { width: 1200, height: 900 })).toEqual({ left: 12, top: 36, width: 400, maxHeight: 852 })
    expect(badgePanelPosition({ right: 1250, bottom: 30 }, { width: 1200, height: 900 })).toMatchObject({ left: 788 })
    expect(badgePanelPosition({ right: 300, bottom: 30 }, { width: 320, height: 200 })).toEqual({ left: 28, top: 36, width: 272, maxHeight: 160 })
  })
})
