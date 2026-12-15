import { jsx as _jsx } from "react/jsx-runtime";
/** The session's own model chip: native admission and live projection state, for a root session or a child. */
import { useSyncExternalStore } from 'react';
import { MenuPortalScope, ModelPicker } from "./ModelPicker.js";
export function SessionModelPicker({ access, mainStore, t, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }) {
    if (!access || !mainStore || !t)
        return null;
    return _jsx(MenuPortalScope, { standard: standard, children: _jsx(SessionModelPickerLoaded, { ...standard, access: access, mainStore: mainStore, t: t, child: child === true, select: select, missingSeam: missingSeam, renderNativeOptions: renderNativeOptions, renderNativePane: renderNativePane }) });
}
function SessionModelPickerLoaded({ access, mainStore, t, locked, child, select, missingSeam, renderNativeOptions, renderNativePane, ...standard }) {
    const { sessionId, useSessions } = standard;
    const projection = useSessions(state => state.projectionsBySession[sessionId]?.values.modelSelection ?? state.byId[sessionId]?.projectionValues?.modelSelection);
    const main = useSyncExternalStore(listener => mainStore.subscribe(listener), () => mainStore.getSnapshot());
    const chosen = projection?.next ?? projection?.lastUsed;
    const value = chosen ?? (child ? undefined : main.value);
    // Each native option decides for itself whether it applies to this session (Agent Teams skips children).
    return _jsx(ModelPicker, { compact: true, sessionId: sessionId, access: access, value: value, onChange: selection => select === undefined ? Promise.reject(new Error(t('childModelUnavailable'))) : select(selection), t: t, placement: "top", roleLabel: t(child ? 'chatChildRole' : 'chatMainRole'), disabled: locked || select === undefined, triggerHint: select === undefined && missingSeam !== undefined ? `${t('childModelUnavailable')}\n${t('seamMissing')}${missingSeam}` : undefined, scopeHint: t(child ? 'childScope' : 'mainScope'), sourceLabel: child ? undefined : t(chosen ? 'sessionSource' : 'defaultSource'), seed: false, renderOptions: renderNativeOptions === undefined ? undefined : controls => renderNativeOptions(standard, { ...controls, locked: locked || controls.locked }), renderPane: renderNativePane === undefined ? undefined : (paneKey, controls) => renderNativePane(standard, paneKey, { ...controls, locked: locked || controls.locked }) });
}
