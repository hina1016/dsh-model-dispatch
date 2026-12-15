import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({ IconCheckOutlineMedium: () => null, IconChevronDownOutlineMedium: () => null, IconChevronLeftOutlineMedium: () => null }))
import { SubagentPanelDetails } from '../src/client/SubagentPanelDetails.tsx'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en) => en[key]
let tree: ReactTestRenderer | undefined
afterEach(() => { if (tree) act(() => tree!.unmount()); tree = undefined })
function routesWith(snapshot: unknown) {
  const stop = vi.fn()
  return { stop, routes: { subscribe: () => () => {}, get: vi.fn(() => snapshot), watch: vi.fn(() => stop) } }
}
const text = () => JSON.stringify(tree!.toJSON())

describe('subagent hover details in the session panel', () => {
  it('shows the child’s locked model and polls its status only while the card is open', () => {
    const { routes, stop } = routesWith({ value: { state: 'locked', expected: { provider: 'deepseek', model: 'v4', reasoningEffort: 'max' } } })
    act(() => { tree = create(React.createElement(SubagentPanelDetails, { itemId: 'child-1', routes, t } as never)) })
    expect(routes.watch).toHaveBeenCalledWith('child-1')
    expect(routes.get).toHaveBeenCalledWith('child-1')
    expect(text()).toContain('deepseek/v4 · max')
    expect(text()).toContain(en.routeLocked)
    act(() => tree!.unmount()); tree = undefined
    expect(stop).toHaveBeenCalledOnce()
  })

  it.each([
    [{ value: { state: 'blocked', error: 'Blocked model mismatch: x' } }, [en.routeBlocked, 'Blocked model mismatch: x']],
    [{ value: { state: 'confirmation-required' } }, [en.routeConfirmRequired, '—']],
    [{ value: { state: 'missing' } }, [en.routeSessionMissing]],
    [{ error: 'HTTP 503' }, [en.routeUnavailable]],
    [{}, [en.statusLoading]],
  ])('describes the host status %j', (snapshot, parts) => {
    const { routes } = routesWith(snapshot)
    act(() => { tree = create(React.createElement(SubagentPanelDetails, { itemId: 'child-1', routes, t } as never)) })
    for (const part of parts) expect(text()).toContain(part)
  })

  it('renders nothing without its injected services', () => {
    act(() => { tree = create(React.createElement(SubagentPanelDetails, { itemId: 'child-1' } as never)) })
    expect(tree!.toJSON()).toBeNull()
  })
})
