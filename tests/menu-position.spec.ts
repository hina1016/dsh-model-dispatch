import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  IconCheckOutlineMedium: () => null,
  IconChevronDownOutlineMedium: () => null,
  IconChevronLeftOutlineMedium: () => null,
}))
const { flushSync } = vi.hoisted(() => ({ flushSync: vi.fn((run: () => void) => { run() }) }))
vi.mock('react-dom', () => ({ createPortal: (node: React.ReactNode) => node, flushSync }))
type Listener = (event: unknown) => void
const listeners: { on: string; type: string; listener: Listener; capture: boolean }[] = []
const events = (on: string) => ({
  addEventListener: (type: string, listener: Listener, capture?: boolean) => { listeners.push({ on, type, listener, capture: capture === true }) },
  removeEventListener: (type: string, listener: Listener, capture?: boolean) => {
    const at = listeners.findIndex(entry => entry.on === on && entry.type === type && entry.listener === listener && entry.capture === (capture === true))
    if (at !== -1) listeners.splice(at, 1)
  },
})
vi.stubGlobal('document', { body: {}, activeElement: null, ...events('document') })
vi.stubGlobal('window', { innerWidth: 1200, innerHeight: 900, ...events('window') })
// Event targets are DOM nodes; handlers may test them with instanceof.
class FakeNode {}
vi.stubGlobal('Node', FakeNode)
const frames = new Map<number, () => void>()
let frameId = 0
const requestFrame = vi.fn((run: () => void) => { frames.set(++frameId, run); return frameId })
vi.stubGlobal('requestAnimationFrame', requestFrame)
vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id) })
const observers: FakeIntersectionObserver[] = []
class FakeIntersectionObserver {
  targets: unknown[] = []
  disconnected = false
  constructor(readonly report: (entries: { isIntersecting: boolean }[]) => void) { observers.push(this) }
  observe(target: unknown) { this.targets.push(target) }
  disconnect() { this.disconnected = true }
}
vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)

import { ModelPicker, type ModelCatalogAccess } from '../src/client/ModelPicker.tsx'
import { menuPlacement } from '../src/client/menu-position.ts'
import { en } from '../src/client/locales.ts'

const node = <T extends object>(fields: T) => Object.assign(new FakeNode(), fields)
/** The trigger's box in the viewport; a test moves it to stand for a scroll. */
let box = { top: 800, bottom: 832, left: 100, right: 300 }
const trigger = node({ isConnected: true, getBoundingClientRect: vi.fn(() => box), contains: (other: unknown) => other === trigger, focus: vi.fn() })
const menuList = node({})
const menu = node({ dataset: {} as Record<string, string>, contains: (other: unknown) => other === menu || other === menuList })
const search = node({ focus: vi.fn() })
/** The conversation scroller, which always contains the chat's trigger. */
const conversation = node({ contains: (other: unknown) => other === trigger })
const nodeFor = (element: { type: unknown; props: Record<string, unknown> }) =>
  element.props['aria-haspopup'] === 'dialog' ? trigger : element.props.role === 'dialog' ? menu : element.type === 'input' ? search : {}
const access: ModelCatalogAccess = { loadCatalog: async () => ({ groups: [], failures: [] }), currentSelection: () => undefined }
const t = (key: keyof typeof en) => en[key]
const commits = vi.fn()
let tree: ReactTestRenderer | undefined

async function open(placement: 'top' | 'bottom') {
  await act(async () => {
    tree = create(React.createElement(React.Profiler, { id: 'picker', onRender: commits },
      React.createElement(ModelPicker, { sessionId: undefined, access, value: undefined, onChange: vi.fn(), t, placement })), { createNodeMock: nodeFor })
  })
  await act(async () => { tree!.root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
}
const menus = () => tree!.root.findAllByProps({ role: 'dialog' })
const style = () => menus()[0]!.props.style
/** The latest observer watching an element. */
const observing = (target: unknown) => observers.findLast(observer => observer.targets.includes(target))
/** A scroll as the document's capture listeners receive it: element scrolls do not bubble. */
const scroll = (target: unknown) => act(() => {
  for (const entry of listeners.filter(item => item.on === 'document' && item.type === 'scroll' && item.capture)) entry.listener({ target })
})
const nextFrame = () => act(() => {
  const due = [...frames.values()]
  frames.clear()
  for (const run of due) run()
})

beforeEach(() => {
  box = { top: 800, bottom: 832, left: 100, right: 300 }
  trigger.isConnected = true
  Object.assign(window, { innerWidth: 1200, innerHeight: 900 })
  menu.dataset = {}
  frames.clear()
  observers.length = 0
  for (const spy of [requestFrame, trigger.getBoundingClientRect, search.focus, commits, flushSync]) spy.mockClear()
})
afterEach(() => {
  if (tree) act(() => tree!.unmount())
  tree = undefined
})

describe('the model menu follows its trigger', () => {
  it('stays open while the conversation scrolls under a streaming reply, and renders again only when the trigger moves', async () => {
    // The chat chip sits in a sticky composer, so the conversation's scrolling leaves it in place.
    await open('top')
    expect(style()).toMatchObject({ left: 12, top: 792, maxHeight: 520 })
    expect(flushSync).not.toHaveBeenCalled()
    expect(menu.dataset.upwards).toBe('true')
    const rendered = commits.mock.calls.length
    scroll(conversation)
    nextFrame()
    expect(menus()).toHaveLength(1)
    expect(commits).toHaveBeenCalledTimes(rendered)
    box = { top: 700, bottom: 732, left: 100, right: 300 }
    scroll(conversation)
    nextFrame()
    expect(menus()).toHaveLength(1)
    expect(style()).toMatchObject({ left: 12, top: 692 })
    expect(commits.mock.calls.length).toBeGreaterThan(rendered)
    // A frame's new position commits before that frame paints; the first one is already inside the layout effect.
    expect(flushSync).toHaveBeenCalledTimes(1)
    // Repositioning leaves focus where the user put it; only opening focuses the search box.
    expect(search.focus).toHaveBeenCalledTimes(1)
  })

  it('keeps following a partly visible trigger and closes once it is out of the viewport or unmounted', async () => {
    // A settings row in a scrolling page opens downwards and moves with the page.
    box = { top: 100, bottom: 132, left: 100, right: 300 }
    await open('bottom')
    expect(style()).toMatchObject({ left: 100, top: 140 })
    box = { top: -20, bottom: 12, left: 100, right: 300 }
    scroll(conversation)
    nextFrame()
    expect(style()).toMatchObject({ top: 20 })
    box = { top: -40, bottom: 0, left: 100, right: 300 }
    scroll(conversation)
    nextFrame()
    expect(menus()).toHaveLength(0)

    box = { top: 100, bottom: 132, left: 100, right: 300 }
    await act(async () => { tree!.root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
    expect(menus()).toHaveLength(1)
    trigger.isConnected = false
    scroll(node({}))
    nextFrame()
    expect(menus()).toHaveLength(0)
  })

  it('closes once the trigger leaves the viewport sideways', async () => {
    for (const away of [{ left: 1200, right: 1400 }, { left: -200, right: 0 }]) {
      box = { top: 100, bottom: 132, left: 100, right: 300 }
      if (tree) act(() => tree!.unmount())
      await open('bottom')
      expect(menus()).toHaveLength(1)
      box = { top: 100, bottom: 132, ...away }
      scroll(conversation)
      nextFrame()
      expect(menus()).toHaveLength(0)
    }
  })

  it('closes once a scrolling ancestor clips the trigger away', async () => {
    await open('bottom')
    const observer = observing(trigger)
    expect(observer?.targets).toEqual([trigger])
    act(() => { observer!.report([{ isIntersecting: true }]) })
    expect(menus()).toHaveLength(1)
    act(() => { observer!.report([{ isIntersecting: false }]) })
    expect(menus()).toHaveLength(0)
    expect(observer!.disconnected).toBe(true)
    // A report the closed menu's observer had already queued leaves the reopened menu alone.
    await act(async () => { tree!.root.findByProps({ 'aria-haspopup': 'dialog' }).props.onClick() })
    act(() => { observer!.report([{ isIntersecting: false }]) })
    expect(menus()).toHaveLength(1)
  })

  it('checks only the viewport where IntersectionObserver is missing', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    try {
      await open('bottom')
      box = { top: 880, bottom: 912, left: 100, right: 300 }
      scroll(node({}))
      nextFrame()
      expect(menus()).toHaveLength(1)
      box = { top: 900, bottom: 932, left: 100, right: 300 }
      scroll(node({}))
      nextFrame()
      expect(menus()).toHaveLength(0)
    } finally {
      vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    }
  })

  it('ignores scrolls inside the menu', async () => {
    await open('bottom')
    const requested = requestFrame.mock.calls.length
    scroll(menuList)
    expect(requestFrame).toHaveBeenCalledTimes(requested)
    expect(menus()).toHaveLength(1)
  })

  it('measures and repositions once for several scrolls in one frame, and for a resize', async () => {
    await open('bottom')
    const measured = trigger.getBoundingClientRect.mock.calls.length
    const requested = requestFrame.mock.calls.length
    box = { top: 500, bottom: 532, left: 600, right: 800 }
    scroll(node({}))
    scroll(node({}))
    scroll(node({}))
    expect(requestFrame).toHaveBeenCalledTimes(requested + 1)
    nextFrame()
    expect(trigger.getBoundingClientRect).toHaveBeenCalledTimes(measured + 1)
    expect(style()).toMatchObject({ left: 600, top: 540 })
    Object.assign(window, { innerWidth: 700 })
    act(() => { for (const entry of listeners.filter(item => item.on === 'window' && item.type === 'resize')) entry.listener({}) })
    nextFrame()
    expect(style()).toMatchObject({ left: 328 })
  })

  it('cancels a pending frame and stops listening on unmount', async () => {
    await open('bottom')
    const requested = requestFrame.mock.calls.length
    scroll(node({}))
    expect(requestFrame).toHaveBeenCalledTimes(requested + 1)
    const pending = requestFrame.mock.results.at(-1)!.value as number
    expect(frames.has(pending)).toBe(true)
    act(() => tree!.unmount())
    tree = undefined
    expect(frames.has(pending)).toBe(false)
    expect(listeners.filter(entry => entry.type === 'scroll' || entry.type === 'resize')).toEqual([])
    expect(observing(trigger)?.disconnected).toBe(true)
  })
})

describe('menuPlacement', () => {
  const viewport = { width: 1200, height: 900 }
  it('opens towards the side with room, inside the viewport', () => {
    // A chat chip at the bottom opens upwards, right-aligned to it, and downwards near the top.
    expect(menuPlacement({ top: 800, bottom: 832, left: 900, right: 1000 }, viewport, 'top')).toEqual({ left: 640, top: 792, height: 520, upwards: true })
    expect(menuPlacement({ top: 100, bottom: 132, left: 900, right: 1000 }, viewport, 'top')).toEqual({ left: 640, top: 140, height: 520, upwards: false })
    // A settings row opens downwards, left-aligned to it, and upwards only when below is short and above is larger.
    expect(menuPlacement({ top: 100, bottom: 132, left: 900, right: 1000 }, viewport, 'bottom')).toEqual({ left: 828, top: 140, height: 520, upwards: false })
    expect(menuPlacement({ top: 700, bottom: 732, left: 40, right: 140 }, viewport, 'bottom')).toEqual({ left: 40, top: 692, height: 520, upwards: true })
    // A small viewport keeps the 12px margin and the 160px minimum height.
    expect(menuPlacement({ top: 100, bottom: 132, left: 0, right: 100 }, { width: 300, height: 260 }, 'bottom')).toEqual({ left: 12, top: 140, height: 160, upwards: false })
  })
})
