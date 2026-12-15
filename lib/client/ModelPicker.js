import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/** One searchable, keyboard-accessible model menu shared by every surface. */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { IconCheckOutlineMedium, IconChevronDownOutlineMedium, IconChevronLeftOutlineMedium } from '@deepseek-ai/dsh-client-ui-primitives';
import { sameSelection } from "../shared.js";
import { effortOf, favoriteRows, hasFavorite, isFavorite, MAX_FAVORITES, modelKey, modelPreferences, recentRows, startingEffort } from "./model-preferences.js";
import { followTrigger } from "./menu-position.js";
import { rowLabels } from "./model-labels.js";
import css from './ModelPicker.module.css';
const MenuPortalContext = createContext(undefined);
/**
 * Optional seam `useDocumentPortal`, a standard prop of slot components: the
 * pickers under a slot component mount their menus through it. Without it the
 * menus mount straight into the document body.
 */
export function MenuPortalScope({ standard, children }) {
    const provide = standard.useDocumentPortal;
    // The renderer gives every slot component the same props for its lifetime, so this branch never changes.
    const portal = typeof provide === 'function' ? provide() : undefined;
    return _jsx(MenuPortalContext.Provider, { value: portal, children: children });
}
/** Mounts a floating layer through the enclosing scope's document portal, or straight into the body. */
export function useMenuMount() {
    const portal = useContext(MenuPortalContext);
    return layer => {
        if (portal === undefined)
            return createPortal(layer, document.body);
        const Portal = portal;
        return _jsx(Portal, { children: layer });
    };
}
const withEffort = (provider, model, effort) => ({ provider, model, ...effort === undefined ? {} : { reasoningEffort: effort } });
/** Star lighting: a short critically damped settle, skipped under reduced motion. */
function settle(element) {
    if (element === null || typeof element.animate !== 'function')
        return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        return;
    element.animate([{ transform: 'scale(0.85)' }, { transform: 'scale(1)' }], { duration: 250, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
}
export function ModelPicker({ sessionId, access, value, onChange, t, disabled, className, placement = 'bottom', fallbackLabel, requireSession = false, roleLabel, controlLabel, triggerHint, stretch = false, scopeHint, sourceLabel, onClear, clearLabel, compact = false, renderOptions, renderPane }) {
    const mount = useMenuMount();
    const [catalog, setCatalog] = useState(null);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [draft, setDraft] = useState();
    const [inherit, setInherit] = useState(false);
    const [notice, setNotice] = useState(null);
    const [optionError, setOptionError] = useState(null);
    const [optionsLayout, setOptionsLayout] = useState();
    const reportPresence = useCallback((present, layout = 'menu') => {
        setOptionsLayout(present ? layout : undefined);
    }, []);
    const hasOptions = renderOptions !== undefined && optionsLayout !== undefined;
    const hasInlineSwitch = hasOptions && optionsLayout === 'inline';
    const interrupted = useRef(null);
    const [announcement, setAnnouncement] = useState('');
    const [pane, setPane] = useState(null);
    // The option that opened the pane gets focus back when the pane closes.
    const paneOpener = useRef(null);
    const paneRef = useRef(null);
    // Favorites removed while this menu is open keep their place as hollow chips: one tap restores them.
    const [ghosts, setGhosts] = useState([]);
    const savingRef = useRef(false);
    const [position, setPosition] = useState({ left: 0, top: 0, height: 480 });
    const triggerRef = useRef(null);
    const menuRef = useRef(null);
    const searchRef = useRef(null);
    const starRef = useRef(null);
    const loadRevision = useRef(0);
    const preferences = useSyncExternalStore(modelPreferences.subscribe, modelPreferences.getSnapshot);
    const shown = useMemo(() => {
        const kept = ghosts.filter(item => !hasFavorite(preferences, item.provider, item.model, item.effort));
        return kept.length === 0 ? preferences : { ...preferences, favorites: [...preferences.favorites, ...kept] };
    }, [preferences, ghosts]);
    const id = useId();
    const blocked = disabled || saving;
    const load = () => {
        const revision = ++loadRevision.current;
        setLoading(true);
        setError(null);
        void access.loadCatalog().then(next => {
            if (revision === loadRevision.current) {
                setCatalog(next);
                setLoading(false);
            }
        }).catch((cause) => {
            if (revision === loadRevision.current) {
                setError(cause instanceof Error ? cause.message : String(cause));
                setLoading(false);
            }
        });
    };
    useEffect(() => { load(); return () => { loadRevision.current += 1; }; }, [access]);
    const choices = useMemo(() => catalog?.groups.flatMap(group => group.models.map(model => ({
        ...model, provider: group.id, providerName: group.name, model: model.id,
    }))) ?? [], [catalog]);
    const labels = useMemo(() => rowLabels(choices), [choices]);
    const selected = choices.find(row => row.provider === value?.provider && row.model === value.model);
    const reasoning = selected?.reasoning;
    const effectiveEffort = value?.reasoningEffort ?? reasoning?.defaultEffort;
    const effortLabel = reasoning?.efforts.find(row => row.id === effectiveEffort)?.name ?? (effectiveEffort || undefined);
    const modelLabel = selected?.name ?? value?.model ?? fallbackLabel ?? t('triggerFallback');
    const fullLabel = [controlLabel ?? roleLabel, modelLabel, effortLabel].filter(Boolean).join(' · ');
    const draftModel = choices.find(row => row.provider === draft?.provider && row.model === draft.model);
    const draftReasoning = draftModel?.reasoning;
    // The editor names the exact combination the star saves.
    const draftEffortName = draft !== undefined && draftReasoning !== undefined && draftReasoning.efforts.length > 0
        ? draftReasoning.efforts.find(level => level.id === draft.reasoningEffort)?.name ?? draft.reasoningEffort ?? t('effortDefault')
        : undefined;
    const draftTitle = [draftModel?.name ?? draft?.model, draftEffortName].filter(Boolean).join(' · ');
    const draftFavorite = draft !== undefined && isFavorite(preferences, draft);
    const favoritesFull = !draftFavorite && preferences.favorites.length >= MAX_FAVORITES;
    // Applying an untouched draft would silently pin an inherited route, so Apply waits for a change.
    const unchanged = !inherit && sameSelection(draft, value);
    const close = (focus = false) => {
        if (savingRef.current)
            return;
        setOpen(false);
        setPane(null);
        if (focus)
            triggerRef.current?.focus();
    };
    const dismissForConfirmation = () => {
        if (sessionId && draft && !unchanged)
            interrupted.current = { sessionId, value, draft };
        close(true);
    };
    const toggleMenu = () => {
        if (open) {
            close();
            return;
        }
        const previous = interrupted.current;
        interrupted.current = null;
        const next = previous && previous.sessionId === sessionId && sameSelection(previous.value, value) ? previous.draft : value;
        setDraft(next === undefined ? undefined : { ...next });
        setQuery('');
        setInherit(false);
        setError(null);
        setNotice(null);
        setOptionError(null);
        setAnnouncement('');
        setGhosts([]);
        setPane(null);
        setOpen(true);
        load();
    };
    const leavePane = () => { paneOpener.current = pane?.key ?? null; setPane(null); };
    useLayoutEffect(() => {
        if (pane !== null) {
            // A pane places its own initial focus; otherwise the pane surface takes it.
            if (!paneRef.current?.contains(document.activeElement))
                paneRef.current?.focus();
            return;
        }
        const key = paneOpener.current;
        paneOpener.current = null;
        if (key !== null)
            menuRef.current?.querySelector(`[data-model-menu-pane=${JSON.stringify(key)}]`)?.focus();
    }, [pane]);
    useLayoutEffect(() => {
        if (!open)
            return;
        // The first placement runs inside this effect. Later ones come from a
        // scroll or resize frame and commit at once, so a moving trigger is never
        // painted a frame ahead of its menu, nor flipped over by a stale position.
        let starting = true;
        const stop = followTrigger({
            trigger: () => triggerRef.current,
            menu: () => menuRef.current,
            placement,
            place: ({ upwards, ...next }) => {
                // Menu occupies only its contents; translateY preserves bottom anchoring.
                if (starting)
                    setPosition(next);
                else
                    flushSync(() => { setPosition(next); });
                if (menuRef.current)
                    menuRef.current.dataset.upwards = String(upwards);
            },
            close,
        });
        starting = false;
        searchRef.current?.focus();
        const outside = (event) => {
            if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target))
                close();
        };
        document.addEventListener('pointerdown', outside);
        return () => { stop(); document.removeEventListener('pointerdown', outside); };
    }, [open, placement]);
    useEffect(() => { if (disabled && !saving)
        close(); }, [disabled, saving]);
    const commit = (action, next) => {
        if (blocked || savingRef.current)
            return;
        savingRef.current = true;
        setSaving(true);
        setError(null);
        void Promise.resolve().then(action).then(() => {
            if (next)
                modelPreferences.remember(next);
            savingRef.current = false;
            setSaving(false);
            close(true);
        }).catch((cause) => { savingRef.current = false; setSaving(false); setError(cause instanceof Error ? cause.message : String(cause)); });
    };
    /** A model name: keep the effort already chosen for it here, else its last applied effort, else the default. */
    const pick = (row) => {
        if (blocked)
            return;
        const current = inherit ? value : draft;
        const next = current?.provider === row.provider && current.model === row.model
            ? { ...current }
            : value?.provider === row.provider && value.model === row.model
                ? { ...value }
                : withEffort(row.provider, row.model, startingEffort(preferences, row));
        setDraft(next);
        setInherit(false);
        setNotice(null);
    };
    /** An effort chip: exactly that combination, or the default when the saved effort is gone. */
    const pickChip = (row, chip) => {
        if (blocked)
            return;
        if (chip.stale) {
            setDraft(withEffort(row.provider, row.model, row.reasoning?.defaultEffort));
            setNotice(t('staleEffort').replace('{effort}', chip.name));
        }
        else {
            setDraft(withEffort(row.provider, row.model, chip.effort ?? undefined));
            setNotice(null);
        }
        setInherit(false);
    };
    /** One star toggle for the editor, chip badges, and model-only rows; a removal leaves a restorable placeholder. */
    const toggleChoice = (provider, model, effort, title, star) => {
        const adding = !hasFavorite(preferences, provider, model, effort);
        if (!modelPreferences.toggleFavorite(withEffort(provider, model, effort ?? undefined)))
            return;
        const same = (item) => item.provider === provider && item.model === model && item.effort === effort;
        setGhosts(current => adding ? current.filter(item => !same(item)) : [...current.filter(item => !same(item)), { provider, model, effort }]);
        setAnnouncement(t(adding ? 'favoriteAdded' : 'favoriteRemoved').replace('{name}', title));
        if (adding)
            settle(star);
    };
    const toggleFavorite = () => {
        if (draft === undefined || draftModel === undefined)
            return;
        toggleChoice(draft.provider, draft.model, effortOf(draft), draftTitle, starRef.current);
    };
    const apply = () => {
        if (inherit && onClear !== undefined)
            commit(onClear);
        else if (!unchanged && draft !== undefined && draftModel !== undefined)
            commit(() => onChange(draft), draft);
    };
    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            if (pane)
                leavePane();
            else
                close(true);
            return;
        }
        if (event.key === 'Tab') {
            const items = Array.from(menuRef.current?.querySelectorAll('input, button:not(:disabled), [role="switch"][tabindex="0"]') ?? []);
            const at = items.indexOf(document.activeElement);
            if ((!event.shiftKey && at === items.length - 1) || (event.shiftKey && at === 0)) {
                event.preventDefault();
                items[event.shiftKey ? items.length - 1 : 0]?.focus();
            }
            return;
        }
        const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const row = active?.closest('[data-model-row]');
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            // Left/right walks one row: its model name, then its effort chips.
            if (!row)
                return;
            const items = Array.from(row.querySelectorAll('[data-model-option]:not(:disabled), [data-effort-chip]:not(:disabled)'));
            const at = items.indexOf(active);
            if (at < 0)
                return;
            event.preventDefault();
            items[event.key === 'ArrowRight' ? Math.min(at + 1, items.length - 1) : Math.max(at - 1, 0)]?.focus();
            return;
        }
        // A switch in a pane keeps its keys; one among the menu's native options is walked past like a row.
        if (active?.closest('[role="switch"]') && pane)
            return;
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key))
            return;
        if (event.target === searchRef.current && ['Home', 'End'].includes(event.key))
            return;
        event.preventDefault();
        // Native options' menu items follow the model rows, as they follow the cells of the host's own menu.
        const items = Array.from(menuRef.current?.querySelectorAll('[data-model-option]:not(:disabled), [role="menu"] [role^="menuitem"]:not(:disabled), [data-model-options] [role="switch"]:not(:disabled)') ?? []);
        const at = items.indexOf((row?.querySelector('[data-model-option]') ?? active));
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : event.key === 'ArrowDown' ? (at + 1) % items.length : at <= 0 ? items.length - 1 : at - 1;
        items[next]?.focus();
    };
    const normalized = query.trim().toLocaleLowerCase();
    // Each word of the query may match a different field: "bedrock 120b" finds that provider's model.
    const words = normalized.split(/\s+/).filter(Boolean);
    const visible = choices.filter(row => {
        const text = [row.name, row.model, row.description ?? '', row.providerName, row.provider].join('\n').toLocaleLowerCase();
        return words.every(word => text.includes(word));
    });
    const plain = (rows) => rows.map(choice => ({ choice, chips: [] }));
    // Search keeps the provider headings, so one-line rows still show where each match belongs.
    const byProvider = (rows) => catalog?.groups.map(group => ({ id: `provider:${group.id}`, label: group.name, shortcut: false, rows: plain(rows.filter(row => row.provider === group.id)) })) ?? [];
    const sections = (normalized ? byProvider(visible) : [
        { id: 'favorites', label: t('favorites'), shortcut: true, rows: favoriteRows(shown, choices, t('effortDefaultShort')) },
        { id: 'recent', label: t('recentModels'), shortcut: true, rows: recentRows(shown, choices, t('effortDefaultShort')) },
        ...byProvider(choices),
    ]).map(section => ({ ...section, labelOf: labels(section.rows.map(item => item.choice), section.shortcut) }));
    const draftEffort = draft === undefined ? undefined : effortOf(draft);
    if (requireSession && sessionId === undefined)
        return _jsx("p", { className: css.muted, children: t('noSession') });
    return (_jsxs("div", { className: [css.root, compact ? css.compact : undefined, stretch ? css.stretch : undefined, className].filter(Boolean).join(' '), children: [_jsxs("button", { ref: triggerRef, type: "button", className: css.trigger, "aria-label": fullLabel, "aria-haspopup": "dialog", "aria-expanded": open, "aria-controls": open ? id : undefined, title: triggerHint ? `${fullLabel}\n${triggerHint}` : fullLabel, disabled: blocked, onClick: toggleMenu, children: [roleLabel && _jsx("span", { className: css.role, children: roleLabel }), _jsx("span", { className: css.triggerLabel, children: modelLabel }), effortLabel && _jsx("span", { className: css.triggerEffort, children: effortLabel }), _jsx(IconChevronDownOutlineMedium, { className: css.chevron })] }), open && mount(_jsxs("div", { ref: menuRef, id: id, role: "dialog", "aria-modal": "true", "aria-label": controlLabel ?? roleLabel ?? t('menuAria'), className: hasOptions ? `${css.menu} ${css.menuWithNativeOptions}` : css.menu, style: { left: position.left, top: position.top, maxHeight: position.height }, onKeyDown: onKeyDown, children: [!pane && _jsxs("header", { className: css.menuHeader, children: [_jsx("span", { children: controlLabel ?? roleLabel ?? t('menuAria') }), sourceLabel && _jsx("span", { className: css.source, children: sourceLabel })] }), pane ? _jsxs("section", { ref: paneRef, className: css.pane, "aria-label": pane.title, tabIndex: -1, onBlur: event => {
                            if (event.relatedTarget !== null)
                                return;
                            const surface = event.currentTarget;
                            queueMicrotask(() => {
                                if (surface.isConnected && document.activeElement === document.body)
                                    surface.focus({ preventScroll: true });
                            });
                        }, children: [_jsxs("div", { className: css.paneHeader, children: [_jsx("button", { type: "button", className: css.paneBack, "aria-label": t('paneBack'), title: t('paneBack'), onClick: leavePane, children: _jsx(IconChevronLeftOutlineMedium, {}) }), _jsx("span", { className: css.paneTitle, children: pane.title })] }), _jsx("div", { className: css.paneBody, children: renderPane?.(pane.key, { locked: blocked, dismiss: () => { close(true); }, reportFailure: setOptionError }) }), optionError && _jsx("p", { className: css.optionError, role: "alert", children: optionError })] }) : _jsxs(_Fragment, { children: [_jsx("input", { ref: searchRef, className: css.search, value: query, onChange: event => { setQuery(event.target.value); }, placeholder: t('searchPlaceholder'), "aria-label": t('searchPlaceholder') }), error && _jsxs("div", { className: css.error, role: "alert", children: [_jsx("span", { children: error }), _jsx("button", { type: "button", className: css.retry, onClick: load, children: t('retry') })] }), catalog && value && !selected && !loading && _jsxs("div", { className: css.warning, role: "alert", children: [t('routeMissing'), " (", value.provider, "/", value.model, ")"] }), catalog?.failures.length ? _jsxs("div", { className: css.warning, children: [t('catalogPartial'), ": ", catalog.failures.map(row => row.name).join(', ')] }) : null, _jsxs("div", { className: css.groups, "aria-busy": loading || saving, children: [loading && !catalog && _jsx("div", { className: css.status, children: t('statusLoading') }), sections.filter(section => section.rows.length).map(section => _jsxs("section", { className: css.group, "aria-label": section.label, children: [_jsx("h4", { className: css.groupTitle, children: section.label }), section.rows.map(({ choice: row, chips, modelFavorite }) => {
                                                const current = !inherit && row.provider === draft?.provider && row.model === draft.model;
                                                const favorites = section.id === 'favorites';
                                                /** The badge star for one saved combination: filled while saved, hollow once removed in this menu. */
                                                const star = (effort, title, className) => {
                                                    const saved = hasFavorite(preferences, row.provider, row.model, effort);
                                                    const label = t(saved ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', title);
                                                    const full = !saved && preferences.favorites.length >= MAX_FAVORITES;
                                                    return _jsx("button", { type: "button", tabIndex: -1, "data-favorite-star": true, className: className, "aria-pressed": saved, "aria-label": label, title: full ? t('favoritesFull') : label, disabled: full, onClick: event => { toggleChoice(row.provider, row.model, effort, title, event.currentTarget.firstElementChild); }, children: _jsx("span", { className: css.star, "aria-hidden": "true", children: saved ? '★' : '☆' }) });
                                                };
                                                // Delete or Backspace on a focused favorite toggles it, as in a macOS token field.
                                                const removeKey = (effort, title) => (event) => {
                                                    if (!favorites || (event.key !== 'Delete' && event.key !== 'Backspace'))
                                                        return;
                                                    event.preventDefault();
                                                    toggleChoice(row.provider, row.model, effort, title, null);
                                                };
                                                const modelGhost = modelFavorite === true && !hasFavorite(preferences, row.provider, row.model, null);
                                                // One line, the name; a second only when the name alone is ambiguous in this list.
                                                const rowLabel = section.labelOf(row);
                                                return _jsxs("div", { className: css.modelRow, "data-model-row": true, "data-ghost": favorites && modelGhost ? 'true' : undefined, children: [_jsxs("button", { type: "button", "data-model-option": true, className: [css.option, current ? css.selected : ''].filter(Boolean).join(' '), "aria-pressed": current, "aria-label": rowLabel.spoken, disabled: blocked, title: rowLabel.title, onClick: () => { pick(row); }, onKeyDown: favorites && modelFavorite ? removeKey(null, rowLabel.spoken) : undefined, children: [_jsxs("span", { className: css.optionCopy, children: [_jsx("span", { className: css.modelName, children: row.name }), rowLabel.detail && _jsx("span", { className: css.description, children: rowLabel.detail })] }), current && _jsx(IconCheckOutlineMedium, { className: css.check })] }), favorites && modelFavorite && star(null, rowLabel.spoken, css.rowStar), chips.length > 0 && _jsx("div", { className: css.rowChips, children: chips.map(chip => {
                                                                const label = `${rowLabel.spoken} · ${chip.name}`;
                                                                const ghost = favorites && !hasFavorite(preferences, row.provider, row.model, chip.effort);
                                                                return _jsxs("span", { className: css.chipWrap, "data-ghost": ghost ? 'true' : undefined, children: [_jsx("button", { type: "button", "data-effort-chip": true, "data-stale": chip.stale ? 'true' : undefined, className: [css.effort, css.rowChip].join(' '), "aria-pressed": current && !chip.stale && draftEffort === chip.effort, "aria-label": chip.stale ? `${label} · ${t('staleEffortChip')}` : label, "aria-keyshortcuts": favorites ? 'Delete' : undefined, title: chip.stale ? t('staleEffortChip') : label, disabled: blocked, onClick: () => { pickChip(row, chip); }, onKeyDown: removeKey(chip.effort, label), children: chip.name }), favorites && star(chip.effort, label, css.chipStar)] }, chip.effort ?? '\u0000default');
                                                            }) })] }, modelKey(row));
                                            })] }, section.id)), !loading && visible.length === 0 && _jsx("div", { className: css.empty, children: t(normalized ? 'noResults' : 'emptyModels') })] }), renderOptions && _jsx("div", { "data-model-options": true, className: hasOptions ? css.nativeOptions : undefined, role: hasOptions ? hasInlineSwitch ? 'group' : 'menu' : undefined, "aria-label": hasOptions ? t('modelOptionsLabel') : undefined, children: renderOptions({ locked: blocked, dismiss: () => { close(true); }, dismissForConfirmation, reportFailure: setOptionError, reportPresence, openPane: next => { setOptionError(null); setPane(next); } }) }), renderOptions && hasOptions && optionError && _jsx("p", { className: css.optionError, role: "alert", children: optionError }), onClear && _jsxs("button", { className: css.clear, type: "button", "aria-pressed": inherit, disabled: blocked, onClick: () => { setInherit(true); setNotice(null); }, children: [clearLabel ?? t('modeFollow'), inherit && _jsx(IconCheckOutlineMedium, { className: css.check })] }), _jsxs("div", { className: css.selectionEditor, children: [_jsxs("div", { className: css.draftSummary, children: [_jsxs("div", { className: css.draftCopy, children: [_jsx("span", { className: css.modelName, children: inherit ? clearLabel ?? t('modeFollow') : draft === undefined ? t('triggerFallback') : draftTitle }), !inherit && draftModel && _jsx("span", { className: css.description, children: `${draftModel.providerName} · ${draftModel.model}` })] }), !inherit && draft && draftModel && _jsx("button", { type: "button", className: css.favoriteToggle, "aria-pressed": draftFavorite, "aria-label": t(draftFavorite ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', draftTitle), title: favoritesFull ? t('favoritesFull') : t(draftFavorite ? 'unfavoriteChoice' : 'favoriteChoice').replace('{name}', draftTitle), disabled: favoritesFull, onClick: toggleFavorite, children: _jsx("span", { ref: starRef, className: css.star, "aria-hidden": "true", children: draftFavorite ? '★' : '☆' }) })] }), notice && !inherit && _jsx("p", { className: css.notice, role: "status", children: notice }), !inherit && draftModel && (draftReasoning && draftReasoning.efforts.length > 0 ? _jsxs("section", { className: css.effortSection, "aria-label": t('effortLabel'), children: [_jsx("span", { className: css.groupTitle, children: t('effortLabel') }), _jsx("div", { className: css.efforts, children: [{ id: undefined, name: t('effortDefault'), description: undefined }, ...draftReasoning.efforts].map(level => _jsx("button", { type: "button", className: css.effort, "aria-pressed": draft?.reasoningEffort === level.id, disabled: blocked, title: level.description, onClick: () => {
                                                        if (draft === undefined)
                                                            return;
                                                        setDraft(withEffort(draft.provider, draft.model, level.id));
                                                        setNotice(null);
                                                    }, children: level.name }, level.id ?? 'default')) })] }) : _jsx("p", { className: css.effortUnavailable, children: t('emptyEfforts') })), _jsx("div", { className: css.confirmActions, children: hasInlineSwitch && unchanged && !saving
                                            ? _jsx("button", { type: "button", className: css.cancel, onClick: () => { close(true); }, children: t('done') })
                                            : _jsxs(_Fragment, { children: [_jsx("button", { type: "button", className: css.cancel, disabled: saving, onClick: () => { close(true); }, children: t('cancel') }), _jsx("button", { type: "button", className: hasInlineSwitch ? `${css.apply} ${css.applyModel}` : css.apply, disabled: blocked || unchanged || !(inherit ? onClear !== undefined : draftModel !== undefined), onClick: apply, children: saving ? t('statusSaving') : t(hasInlineSwitch ? 'applyModel' : 'applySelection') })] }) })] })] }), _jsx("span", { className: css.visuallyHidden, role: "status", "aria-live": "polite", children: announcement }), scopeHint && !pane && _jsx("footer", { className: css.scopeHint, children: scopeHint })] }))] }));
}
