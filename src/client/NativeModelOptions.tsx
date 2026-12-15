/** Render native model options and their detail panes without taking ownership of their declared slots. */
import { Component, createElement, useLayoutEffect, useMemo, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import type { OwnerOf, StoredEntry } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { LocaleKey } from './locales.ts'
import type { MenuControls, MenuOptionControls, MenuPaneRef } from './ModelPicker.tsx'
import css from './ModelPicker.module.css'

const OPTIONS = 'conversation.input.model.options'
const PANES = 'conversation.input.model.pane'
type NativeSlot = typeof OPTIONS | typeof PANES
/** The dictionary namespace the client entry registers this plugin's copy under. */
const OWN_LOCALE = 'model-switch'

/** Compiles only while `From` is assignable to `To`. */
type Assignable<To, From extends To> = From
// The host's model selection declares both slots with their owner types; its
// client entry exports no names for them, so read them from the declarations.
type HostControls = OwnerOf<typeof PANES>
type HostOptionControls = OwnerOf<typeof OPTIONS>
type HostPaneRef = Parameters<HostOptionControls['openPane']>[0]
type OptionControls = Omit<MenuOptionControls, 'reportPresence'>
/**
 * The owner props both slots declare, checked both ways against the ones the
 * plugin's menu passes: a change on either side fails the typecheck here
 * instead of reaching a native entry at runtime.
 */
type OwnerContract = [
  Assignable<MenuControls, HostControls>, Assignable<HostControls, MenuControls>,
  Assignable<MenuPaneRef, HostPaneRef>, Assignable<HostPaneRef, MenuPaneRef>,
  Assignable<OptionControls, HostOptionControls>, Assignable<HostOptionControls, OptionControls>,
]

/** The slot registry reads this bridge uses; each is checked before use. */
export interface NativeSlotsFace {
  entriesOfSlot?(key: NativeSlot): readonly StoredEntry[] | undefined
  getVersion?(key: NativeSlot): number
  subscribe?(key: NativeSlot, listener: () => void): () => void
}
export interface NativeModelOptionsHost {
  options: () => readonly StoredEntry[]
  panes: () => readonly StoredEntry[]
  subscribe: (listener: () => void) => () => void
  translate: (namespace: string) => (key: string) => string
}
export type NativeModelOptionsOwner = MenuOptionControls

const EMPTY_ENTRIES: readonly StoredEntry[] = []
const SLOT_READS = ['entriesOfSlot', 'getVersion', 'subscribe'] as const

/** The registry reads `slots` lacks. Without any one of them this bridge shows no native entry. */
export function missingSlotReads(slots: NativeSlotsFace): string[] {
  return SLOT_READS.filter(read => typeof slots[read] !== 'function')
}

/**
 * The stock picker remains the declarer of the options and pane slots. A
 * shadowing entry cannot declare them again (one declarer per slot). Read the
 * entries each slot renders instead of replacing native components or their
 * services.
 */
export function nativeModelOptionsHost(slots: NativeSlotsFace, translate: (namespace: string) => (key: string) => string): NativeModelOptionsHost | undefined {
  if (missingSlotReads(slots).length > 0) return undefined
  const { entriesOfSlot, getVersion, subscribe } = slots as Required<NativeSlotsFace>
  // A fresh list per read, so keep one per registry version for useSyncExternalStore.
  const cache = new Map<NativeSlot, { version: number; entries: readonly StoredEntry[] }>()
  const read = (key: NativeSlot): readonly StoredEntry[] => {
    const version = getVersion.call(slots, key)
    const hit = cache.get(key)
    if (hit?.version === version) return hit.entries
    const entries = entriesOfSlot.call(slots, key) ?? EMPTY_ENTRIES
    const kept = entries.length === 0 ? EMPTY_ENTRIES : entries
    cache.set(key, { version, entries: kept })
    return kept
  }
  return {
    options: () => read(OPTIONS),
    panes: () => read(PANES),
    subscribe: listener => {
      const options = subscribe.call(slots, OPTIONS, listener)
      const panes = subscribe.call(slots, PANES, listener)
      return () => { options(); panes() }
    },
    translate,
  }
}

/**
 * Whether this bridge can render the entry. Only the host renderer gives an
 * entry `renderSlot` for the children it declares and `useStore`/`actions`
 * for its store, so such entries stay with the native menu.
 */
function renderable(entry: StoredEntry): boolean {
  return typeof entry.component === 'function' && entry.children === undefined && entry.store === undefined
}
/** The props an entry's own registration supplies, or none when it injects hooks only the host renderer binds. */
function injected(entry: StoredEntry, sessionId: string): Record<string, unknown> | undefined {
  const value = entry.inject === undefined ? {} : (entry.inject as (sessionId: string) => Record<string, unknown>)(sessionId)
  // Hook-valued slot injection belongs to the host renderer, not this bridge.
  if (value.hooks !== undefined || value.keyedHooks !== undefined) return undefined
  return value
}

/** Registrations whose failure was already logged: one warning each. */
const reported = new WeakSet<StoredEntry>()
/**
 * A React key per registration, as the host keys its own list entries: a new
 * registration under the same id or pane key gets a fresh boundary instead of
 * the failed state of the one it replaced.
 */
const entryKeys = new WeakMap<StoredEntry, number>()
let nextEntryKey = 0
function entryKey(entry: StoredEntry): number {
  let key = entryKeys.get(entry)
  if (key === undefined) { key = nextEntryKey++; entryKeys.set(entry, key) }
  return key
}
/**
 * One native entry's crash boundary. The entry's inject runs inside it too,
 * so a throw from the registration shows `fallback` in its place and leaves
 * the rest of the menu, and the plugin's seat, standing.
 */
class EntryBoundary extends Component<{ slot: NativeSlot; entry: StoredEntry; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }
  override componentDidCatch(error: unknown): void {
    const { slot, entry } = this.props
    if (reported.has(entry)) return
    reported.add(entry)
    console.warn(`model-switch: native entry "${entry.options.id ?? entry.options.key}" in ${slot} failed`, error)
  }
  override render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
/** An entry with the props a native menu gives it: standard, then its own inject, then the owner's controls. */
function NativeEntry({ host, entry, sessionId, standard, controls }: { host: NativeModelOptionsHost; entry: StoredEntry; sessionId: string; standard: Record<string, unknown>; controls: object }): ReactNode {
  const value = useMemo(() => injected(entry, sessionId), [entry, sessionId])
  if (value === undefined) return null
  return createElement(entry.component as ComponentType<Record<string, unknown>>, {
    ...standard,
    ...value,
    ...controls,
    ...entry.locale === undefined ? {} : { t: host.translate(entry.locale) },
  })
}

export function NativeModelOptions({ host, sessionId, standard, reportPresence, ...controls }: { host: NativeModelOptionsHost; sessionId: string; standard: Record<string, unknown> } & NativeModelOptionsOwner): ReactNode {
  const entries = useSyncExternalStore(host.subscribe, host.options)
  // The order a native list slot shows: registry sequence, then each entry's `order` (a stable sort).
  const options = useMemo(() => entries.filter(renderable).sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0)), [entries])
  // Counts entries: one may still render nothing for this session, which leaves the group empty and hidden.
  // Reported before paint, so the first frame of an opened menu already has the options layout.
  useLayoutEffect(() => { reportPresence(options.length > 0) }, [reportPresence, options.length])
  return options.map(entry => <EntryBoundary key={entryKey(entry)} slot={OPTIONS} entry={entry} fallback={null}>
    <NativeEntry host={host} entry={entry} sessionId={sessionId} standard={standard} controls={controls} />
  </EntryBoundary>)
}

/** The pane registered under `paneKey`, given the same controls a native menu passes. */
export function NativeModelPane({ host, sessionId, standard, paneKey, ...controls }: { host: NativeModelOptionsHost; sessionId: string; standard: Record<string, unknown>; paneKey: string } & MenuControls): ReactNode {
  const entries = useSyncExternalStore(host.subscribe, host.panes)
  const entry = entries.find(candidate => candidate.options.key === paneKey)
  if (entry === undefined || !renderable(entry)) return null
  const t: (key: LocaleKey) => string = host.translate(OWN_LOCALE)
  return <EntryBoundary key={entryKey(entry)} slot={PANES} entry={entry} fallback={<p className={css.optionError} role="alert">{t('nativePaneFailed')}</p>}>
    <NativeEntry host={host} entry={entry} sessionId={sessionId} standard={standard} controls={controls} />
  </EntryBoundary>
}
