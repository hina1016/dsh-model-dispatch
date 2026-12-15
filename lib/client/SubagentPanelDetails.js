import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
/** Hover-card body of one child row in the session panel: the child's model lock as the host reports it. */
import { useEffect, useSyncExternalStore } from 'react';
import { describeRoute } from "./SubagentModelBadge.js";
import css from './SubagentPanelDetails.module.css';
export function SubagentPanelDetails({ itemId, routes, t }) {
    if (!routes || !t)
        return null;
    return _jsx(ChildRoute, { childId: itemId, routes: routes, t: t });
}
/** The lock state in words; the host status decides, never a local guess. */
export function lockState(snap, t) {
    if (snap.error !== undefined)
        return t('routeUnavailable');
    switch (snap.value?.state) {
        case undefined: return t('statusLoading');
        case 'locked': return t('routeLocked');
        case 'confirmation-required': return t('routeConfirmRequired');
        case 'missing': return t('routeSessionMissing');
        case 'blocked': return t('routeBlocked');
        default: return t('routeUnverifiedShort');
    }
}
function ChildRoute({ childId, routes, t }) {
    const snap = useSyncExternalStore(routes.subscribe, () => routes.get(childId));
    // The hover card mounts its body only while it shows, so the poll lasts as long as the card.
    useEffect(() => routes.watch(childId), [routes, childId]);
    const status = snap.value;
    return _jsxs("dl", { className: css.details, "data-model-switch-details": "", children: [_jsxs("div", { className: css.row, children: [_jsx("dt", { children: t('panelModel') }), _jsx("dd", { children: describeRoute(status?.expected) })] }), _jsxs("div", { className: css.row, children: [_jsx("dt", { children: t('panelLock') }), _jsx("dd", { children: lockState(snap, t) })] }), status?.state === 'blocked' && status.error !== undefined && _jsx("p", { className: css.error, children: status.error })] });
}
