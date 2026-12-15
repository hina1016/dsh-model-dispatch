import React from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../src/client/ModelPicker.tsx', () => ({ ModelPicker: () => null, MenuPortalScope: ({ children }: { children?: unknown }) => children }))
import { SettingsSection } from '../src/client/SettingsSection.tsx'
import { en } from '../src/client/locales.ts'
const subscribe = () => () => {}
let tree: ReactTestRenderer | undefined
afterEach(() => { if (tree) act(() => tree!.unmount()); tree = undefined })
// useSyncExternalStore needs identity-stable snapshots.
const settings = { status: 'ready', value: {}, error: null }
const main = { status: 'ready', value: undefined, error: null }
function props(seams: () => Promise<unknown>) {
  return { store: { subscribe, getSnapshot: () => settings },
    mainStore: { subscribe, getSnapshot: () => main },
    access: { currentSelection: () => undefined }, t: (key: keyof typeof en) => en[key], seams } as never
}
const text = () => JSON.stringify(tree!.toJSON())
describe('settings banner for degraded capabilities', () => {
  it('lists each degraded capability with its missing seams, read once per opening', async () => {
    const seams = vi.fn(async () => ({ reports: [
      { capability: 'plan-switch', missing: ['sessionController.selectModel'], mismatched: [] },
      { capability: 'chat-controls', missing: ['remote.models'], mismatched: [] },
    ] }))
    await act(async () => { tree = create(React.createElement(SettingsSection, props(seams))) })
    for (const part of [en.seamPlanOff, 'sessionController.selectModel', en.seamChatOff, 'remote.models', en.seamHint]) expect(text()).toContain(part)
    await act(async () => { tree!.update(React.createElement(SettingsSection, props(seams))) })
    expect(seams).toHaveBeenCalledTimes(1)
  })
  it('shows nothing when every seam is available and names a failed check', async () => {
    await act(async () => { tree = create(React.createElement(SettingsSection, props(async () => ({ reports: [] })))) })
    expect(text()).not.toContain(en.seamHint); expect(text()).not.toContain(en.seamsUnavailable)
    act(() => tree!.unmount())
    await act(async () => { tree = create(React.createElement(SettingsSection, props(async () => { throw new Error('HTTP 503') }))) })
    expect(text()).toContain(en.seamsUnavailable); expect(text()).toContain('HTTP 503')
  })
  it('keeps what the client found when the host check fails', async () => {
    const reports = [{ capability: 'child-model', missing: ['remote.subagents.selectModelByUser'], mismatched: [] }]
    await act(async () => { tree = create(React.createElement(SettingsSection, props(async () => ({ reports, error: 'HTTP 503' })))) })
    for (const part of [en.seamChildModelOff, 'remote.subagents.selectModelByUser', en.seamsUnavailable, 'HTTP 503']) expect(text()).toContain(part)
  })
})
