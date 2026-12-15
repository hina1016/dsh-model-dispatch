import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import css from './ModelPicker.module.css';
export function TeamworkSwitch({ enabled, locked, confirmDisable, requestDisableConfirmation, selectTeamMode, team, t }) {
    const [pending, setPending] = useState(false);
    const [failure, setFailure] = useState(null);
    const row = useRef(null);
    const descriptionId = useId();
    const title = team('command.title');
    const description = team('mode.description');
    const needsConfirmation = enabled && confirmDisable;
    useLayoutEffect(() => {
        if (!pending && row.current && document.activeElement === row.current) {
            row.current.querySelector('button')?.focus({ preventScroll: true });
        }
    }, [pending]);
    const change = async (next) => {
        if (locked || pending)
            return;
        if (!next && needsConfirmation) {
            requestDisableConfirmation();
            return;
        }
        if (row.current?.contains(document.activeElement))
            row.current.focus({ preventScroll: true });
        setFailure(null);
        setPending(true);
        try {
            setFailure(await selectTeamMode(next));
        }
        catch (error) {
            setFailure(error instanceof Error ? error.message : String(error));
        }
        finally {
            setPending(false);
        }
    };
    return _jsxs(_Fragment, { children: [_jsxs("div", { ref: row, className: css.teamRow, tabIndex: -1, "aria-busy": pending, children: [_jsx("span", { className: css.teamLabel, children: title }), _jsxs("span", { id: descriptionId, className: css.teamHint, children: [pending ? t('statusSaving') : t(needsConfirmation ? 'teamConfirmOff' : 'teamImmediate'), _jsxs("span", { className: css.visuallyHidden, children: [" ", description] })] }), _jsx(Switch, { className: css.teamToggle, checked: enabled, disabled: locked || pending, label: title, describedBy: descriptionId, title: description, onChange: change })] }), failure !== null && _jsx("p", { role: "alert", className: css.optionError, children: team('mode.failed', { message: failure }) })] });
}
