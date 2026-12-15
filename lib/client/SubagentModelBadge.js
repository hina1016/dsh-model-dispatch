import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
/** Only host-acknowledged locks and admitted request facts are shown here. */
import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MenuPortalScope, ModelPicker, useMenuMount } from "./ModelPicker.js";
import { lockPaused, SeamNotice } from "./SeamNotice.js";
import css from './SubagentModelBadge.module.css';
/** Provider, model and effort ids of a route, or a dash without one. */
export const describeRoute = (value) => value ? `${value.provider}/${value.model}${value.reasoningEffort ? ' · ' + value.reasoningEffort : ''}` : '—';
/**
 * The open panel sits below the badge, right-aligned to it and kept 12px
 * inside the viewport. The header clips whatever overflows it, so the panel
 * floats in a document-level layer at fixed coordinates.
 */
export function badgePanelPosition(trigger, viewport) {
    const width = Math.min(400, Math.round(viewport.width * 0.85));
    const left = Math.max(12, Math.min(trigger.right - width, viewport.width - width - 12));
    const top = trigger.bottom + 6;
    return { left, top, width, maxHeight: Math.max(160, viewport.height - top - 12) };
}
export function SubagentModelBadge(props) {
    if (!props.routes || !props.access || !props.t)
        return null;
    return _jsx(MenuPortalScope, { standard: props, children: _jsx(Loaded, { ...props, routes: props.routes, access: props.access, t: props.t }) });
}
function Loaded({ sessionId, useSessions, routes, access, t }) {
    const origin = useSessions(state => state.byId[sessionId]?.origin);
    const snap = useSyncExternalStore(routes.subscribe, () => routes.get(sessionId));
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState(null);
    const triggerRef = useRef(null);
    // Set by a press anywhere in the panel's React tree, a nested picker menu in its own layer included.
    const pressedInside = useRef(false);
    const mount = useMenuMount();
    const panelId = useId();
    useEffect(() => origin === 'subagent' ? routes.watch(sessionId) : undefined, [routes, sessionId, origin]);
    useLayoutEffect(() => {
        if (!open)
            return;
        const place = () => {
            const trigger = triggerRef.current?.getBoundingClientRect();
            if (trigger !== undefined)
                setPosition(badgePanelPosition(trigger, { width: window.innerWidth, height: window.innerHeight }));
        };
        place();
        // Capture runs before React dispatches the press, the bubbling listener after it.
        const reset = () => { pressedInside.current = false; };
        const outside = (event) => {
            if (pressedInside.current || triggerRef.current?.contains(event.target))
                return;
            setOpen(false);
        };
        // A nested picker that handles Escape marks the event; only an unhandled one closes the panel.
        const escape = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented)
                return;
            setOpen(false);
            triggerRef.current?.focus();
        };
        document.addEventListener('pointerdown', reset, true);
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', escape);
        window.addEventListener('resize', place);
        return () => {
            document.removeEventListener('pointerdown', reset, true);
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('keydown', escape);
            window.removeEventListener('resize', place);
            setPosition(null);
        };
    }, [open]);
    if (origin !== 'subagent')
        return null;
    const status = snap.value;
    const source = status?.source;
    const sourceText = source ? t(source === 'session' ? 'sessionSource' : source === 'default' ? 'defaultSource' : source === 'follow-main' ? 'followingMain' : source === 'inherited-lock' ? 'routeInherited' : 'routeConfirmed') : '—';
    const label = snap.error ? t('routeUnavailable') : status?.state === 'blocked' ? t('routeBlocked') : status?.state === 'confirmation-required' ? t('routeConfirmRequired') : status?.state === 'locked' ? `${t('routeLocked')} · ${status.expected?.model}` : t('statusLoading');
    return _jsxs("span", { className: css.details, "data-model-switch-badge": "", children: [_jsx("button", { ref: triggerRef, type: "button", className: css.badge, "aria-haspopup": "dialog", "aria-expanded": open, "aria-controls": open ? panelId : undefined, onClick: () => { setOpen(value => !value); }, children: label }), open && position !== null && mount(_jsxs("div", { id: panelId, role: "dialog", "aria-label": label, className: css.panel, style: position, onPointerDown: () => { pressedInside.current = true; }, children: [_jsx(SeamNotice, { reports: status?.seams ?? [], t: t }), (snap.error || (status?.error && !lockPaused(status.seams))) && _jsx("p", { role: "alert", children: snap.error ?? status?.error }), status?.state === 'confirmation-required' && status.parentId && _jsx(ModelPicker, { sessionId: sessionId, access: access, value: undefined, onChange: selection => routes.confirm(status.parentId, sessionId, selection), roleLabel: t('routeConfirm'), scopeHint: t('routeConfirmHint'), t: t }), status?.expected && _jsxs(_Fragment, { children: [_jsxs("p", { children: [t('routeExpected'), ": ", describeRoute(status.expected)] }), _jsxs("p", { children: [t('routeActual'), ": ", status.actual ? describeRoute(status.actual) : t('routeNoRequest')] }), _jsxs("p", { children: [t('routeSource'), ": ", sourceText] })] }), status?.conflict && _jsxs("p", { children: [t('routeConflict'), ": ", describeRoute(status.conflict)] })] }))] });
}
