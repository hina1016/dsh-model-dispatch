import { jsx as _jsx } from "react/jsx-runtime";
/** Render native model options and their detail panes without taking ownership of their declared slots. */
import { Component, createElement, useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import css from './ModelPicker.module.css';
const OPTIONS = 'conversation.input.model.options';
const PANES = 'conversation.input.model.pane';
/** The dictionary namespace the client entry registers this plugin's copy under. */
const OWN_LOCALE = 'model-switch';
const EMPTY_ENTRIES = [];
const SLOT_READS = ['entriesOfSlot', 'getVersion', 'subscribe'];
/** The registry reads `slots` lacks. Without any one of them this bridge shows no native entry. */
export function missingSlotReads(slots) {
    return SLOT_READS.filter(read => typeof slots[read] !== 'function');
}
/**
 * The stock picker remains the declarer of the options and pane slots. A
 * shadowing entry cannot declare them again (one declarer per slot). Read the
 * entries each slot renders instead of replacing native components or their
 * services.
 */
export function nativeModelOptionsHost(slots, translate) {
    if (missingSlotReads(slots).length > 0)
        return undefined;
    const { entriesOfSlot, getVersion, subscribe } = slots;
    // A fresh list per read, so keep one per registry version for useSyncExternalStore.
    const cache = new Map();
    const read = (key) => {
        const version = getVersion.call(slots, key);
        const hit = cache.get(key);
        if (hit?.version === version)
            return hit.entries;
        const entries = entriesOfSlot.call(slots, key) ?? EMPTY_ENTRIES;
        const kept = entries.length === 0 ? EMPTY_ENTRIES : entries;
        cache.set(key, { version, entries: kept });
        return kept;
    };
    return {
        options: () => read(OPTIONS),
        panes: () => read(PANES),
        subscribe: listener => {
            const options = subscribe.call(slots, OPTIONS, listener);
            const panes = subscribe.call(slots, PANES, listener);
            return () => { options(); panes(); };
        },
        translate,
    };
}
/**
 * Whether this bridge can render the entry. Only the host renderer gives an
 * entry `renderSlot` for the children it declares and `useStore`/`actions`
 * for its store, so such entries stay with the native menu.
 */
function renderable(entry) {
    return typeof entry.component === 'function' && entry.children === undefined && entry.store === undefined;
}
/** The props an entry's own registration supplies, or none when it injects hooks only the host renderer binds. */
function injected(entry, sessionId) {
    const value = entry.inject === undefined ? {} : entry.inject(sessionId);
    // Hook-valued slot injection belongs to the host renderer, not this bridge.
    if (value.hooks !== undefined || value.keyedHooks !== undefined)
        return undefined;
    return value;
}
/** Registrations whose failure was already logged: one warning each. */
const reported = new WeakSet();
/**
 * A React key per registration, as the host keys its own list entries: a new
 * registration under the same id or pane key gets a fresh boundary instead of
 * the failed state of the one it replaced.
 */
const entryKeys = new WeakMap();
let nextEntryKey = 0;
function entryKey(entry) {
    let key = entryKeys.get(entry);
    if (key === undefined) {
        key = nextEntryKey++;
        entryKeys.set(entry, key);
    }
    return key;
}
/**
 * One native entry's crash boundary. The entry's inject runs inside it too,
 * so a throw from the registration shows `fallback` in its place and leaves
 * the rest of the menu, and the plugin's seat, standing.
 */
class EntryBoundary extends Component {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error) {
        const { slot, entry } = this.props;
        if (reported.has(entry))
            return;
        reported.add(entry);
        console.warn(`model-switch: native entry "${entry.options.id ?? entry.options.key}" in ${slot} failed`, error);
    }
    render() {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}
/** An entry with the props a native menu gives it: standard, then its own inject, then the owner's controls. */
function NativeEntry({ host, entry, sessionId, standard, controls }) {
    const value = useMemo(() => injected(entry, sessionId), [entry, sessionId]);
    if (value === undefined)
        return null;
    return createElement(entry.component, {
        ...standard,
        ...value,
        ...controls,
        ...entry.locale === undefined ? {} : { t: host.translate(entry.locale) },
    });
}
export function NativeModelOptions({ host, sessionId, standard, reportPresence, ...controls }) {
    const entries = useSyncExternalStore(host.subscribe, host.options);
    // The order a native list slot shows: registry sequence, then each entry's `order` (a stable sort).
    const options = useMemo(() => entries.filter(renderable).sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0)), [entries]);
    // Counts entries: one may still render nothing for this session, which leaves the group empty and hidden.
    // Reported before paint, so the first frame of an opened menu already has the options layout.
    useLayoutEffect(() => { reportPresence(options.length > 0); }, [reportPresence, options.length]);
    return options.map(entry => _jsx(EntryBoundary, { slot: OPTIONS, entry: entry, fallback: null, children: _jsx(NativeEntry, { host: host, entry: entry, sessionId: sessionId, standard: standard, controls: controls }) }, entryKey(entry)));
}
/** The pane registered under `paneKey`, given the same controls a native menu passes. */
export function NativeModelPane({ host, sessionId, standard, paneKey, ...controls }) {
    const entries = useSyncExternalStore(host.subscribe, host.panes);
    const entry = entries.find(candidate => candidate.options.key === paneKey);
    if (entry === undefined || !renderable(entry))
        return null;
    const t = host.translate(OWN_LOCALE);
    return _jsx(EntryBoundary, { slot: PANES, entry: entry, fallback: _jsx("p", { className: css.optionError, role: "alert", children: t('nativePaneFailed') }), children: _jsx(NativeEntry, { host: host, entry: entry, sessionId: sessionId, standard: standard, controls: controls }) }, entryKey(entry));
}
