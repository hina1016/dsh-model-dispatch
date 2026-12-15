import { readRoute, resolveCustomSelection } from "./config.js";
import { sameSelection } from "./shared.js";
import { planBoundaryDefinition } from "./plan-boundary.js";
import { PLAN_APPROVED_SEAM, PLAN_BOUNDARY_SEAM, PLAN_DISPATCH_SEAM, PLAN_DONE_SEAM, PLAN_EXECUTE_SEAM, PLAN_SELECTION_SEAM, PLAN_STATE_SEAM, } from "./host-seams.js";
import { patchMethod } from "./method-patch.js";
/** The host units one transition reads together, at one log position. */
const CUT_KEYS = ['plan', 'modelSelection'];
const recordOf = (value) => typeof value === 'object' && value !== null ? value : undefined;
const isPlanView = (value) => typeof recordOf(value)?.active === 'boolean';
const isSelection = (value) => {
    const { provider, model, reasoningEffort } = recordOf(value) ?? {};
    return typeof provider === 'string' && typeof model === 'string' && (reasoningEffort === undefined || typeof reasoningEffort === 'string');
};
const isSelectionView = (value) => {
    const view = recordOf(value);
    return view !== undefined && 'next' in view && (view.next === null || isSelection(view.next));
};
/**
 * How long the host's agent creation waits for the switch. Admitting the
 * planning model takes a model lookup at its provider, and the host's own
 * DeepSeek adapter gives a model listing 5 s before it fails. A provider still
 * silent after that would keep a fork, a side chat or a resume from opening,
 * so the switch goes on without holding them.
 */
export const CREATED_SWITCH_WAIT_MS = 5_000;
/**
 * How long transitions wait for the handle the plan boundary's registration
 * delivers, counted once per scope from its start. DSH registers the unit
 * synchronously and hands the handle over a few microtasks later, with no I/O
 * or timer between, so a registration still pending after a second is stuck
 * rather than slow. Past it the switch goes on without the boundary, as when
 * the registration is refused: a main-session step waits at most this long,
 * once, and an agent creation keeps most of its own wait for the switch itself.
 */
export const BOUNDARY_HANDLE_WAIT_MS = 1_000;
/**
 * Plan intent state shared by every instance of this plugin in the process,
 * so a reload keeps it. A restart or a new Session object (a fork, a side
 * chat, a Session resumed again) starts without it, like the host's own
 * record of an approved exit or a queued /plan, which lives only in memory
 * per Session object until the next step commits it. cordis runs a waterfall
 * with the listeners it had when the call started, so after a reload during
 * a review only the old instance sees that call, and the new one must still
 * know what it did.
 */
function processWide(name, create) {
    const shared = globalThis;
    return shared[Symbol.for(`dsh-model-dispatch.${name}`)] ??= create();
}
/** The canonical review outcome, or undefined when the result has no boolean `approved`. */
function approvalOf(value) {
    if (typeof value !== 'object' || value === null || Array.isArray(value))
        return undefined;
    const approved = value.approved;
    return typeof approved === 'boolean' ? approved : undefined;
}
/** The trimmed input of a `/plan` line as the host parses it, or undefined for any other line. */
function planInput(line) {
    if (typeof line !== 'string')
        return undefined;
    const match = /^\/plan(?=$|[\t\n\r ])/u.exec(line);
    return match === null ? undefined : line.slice(match[0].length).trim();
}
/** The result kind of the execution `commands.execute` settled a command with, if it has one. */
function resultKind(execution) {
    const result = typeof execution === 'object' && execution !== null ? execution.result : undefined;
    return typeof result === 'object' && result !== null ? result.kind : undefined;
}
/** The host settles a command as a success or an error; any other kind is a shape the switch cannot read. */
const readableKind = (kind) => kind === 'success' || kind === 'error';
/** A route as the plugin's messages name it. */
const routeLabel = (route) => `${route.provider}/${route.model}${route.reasoningEffort === undefined ? '' : ' · ' + route.reasoningEffort}`;
/** Two choices of one model, whatever their reasoning effort. */
const sameModel = (a, b) => a === b || (a !== undefined && b !== undefined && a.provider === b.provider && a.model === b.model);
/** What a failure said, for a sentence that goes on after it. */
const reasonOf = (cause) => (cause instanceof Error ? cause.message : String(cause)).replace(/[\s.]+$/u, '');
/** The file of the saved pre-plan main models, under the plugin's storage directory. */
export const PLAN_MAINS_FILE = 'plan-main-models.json';
/**
 * Every main-session step waits for the saved pre-plan routes, so a file the
 * store cannot load blocks them; the store reads it again at the next step.
 * Without a saved route, the switch takes up a plan in progress as after a
 * restart: it saves the main model the plan boundary logged when the plan
 * began, or the session's model choice then where none is logged, and
 * restores that at the exit.
 */
const PLAN_MAINS_BLOCKED = 'Requests in main sessions are blocked until the file is fixed or removed. Removing it drops the pre-plan models saved for plans in progress: such a plan then restores the model its session log recorded when the plan began, or keeps its current model where the log has none.';
/** How the plan recovery store words a file it cannot load. */
export const PLAN_MAINS_LOAD_ERRORS = {
    unreadable: (path, cause) => new Error(`Cannot read the plan recovery file ${path}: ${reasonOf(cause)}. ${PLAN_MAINS_BLOCKED}`),
    corrupt: (path, cause) => new Error(`The plan recovery file ${path} is not valid JSON: ${reasonOf(cause)}. ${PLAN_MAINS_BLOCKED}`),
    invalid: (path, session) => new Error(`The plan recovery file ${path} ${session === undefined ? 'is not an object of session IDs to saved models' : `holds an invalid saved model for session ${session}`}. ${PLAN_MAINS_BLOCKED}`),
};
/**
 * `agentDefaultModel` is required with the controller: without the default
 * protection the native selection would save the planning model as the
 * new-chat default, so the switch stays off whenever that protection is.
 *
 * A host may fix a step's route before prompt assembly, so a selection made
 * there applies only from the next step. The switch therefore also runs when
 * the intent happens, inside `/plan` and an approved exit tool call, which the
 * host awaits before the next step, and when the host creates an agent.
 * Assembly remains the fallback: for an agent created before this plugin
 * loaded, after an early switch failed or outlasted its wait, and for hosts
 * without those seams.
 */
export function installPlanModelSwitch(ctx, current, mains, seams) {
    ctx.inject(['sessionProjections', 'sessionController', 'agentDefaultModel'], (scope) => {
        const modes = new WeakMap();
        const missingPlanRecord = new WeakSet();
        // Sessions with an approved exit the host has not committed: from the
        // waterfall (or the tool result without it) until plan/mode commits the
        // exit or a successful /plan cancels it. Only an approval seen in this
        // process counts; one in the log alone may have outlived its exit.
        const approvals = processWide('plan-exit-approved', () => new WeakSet());
        // Approved exit calls whose approval a waterfall took.
        const handled = processWide('plan-exit-handled', () => new WeakSet());
        // Exit calls that went through a `tools/execute` waterfall.
        const dispatched = processWide('plan-exit-dispatched', () => new WeakSet());
        // The latest logged /plan command per Session, until it settles.
        const running = processWide('plan-commands', () => new WeakMap());
        // A /plan whose command/done carried no readable kind, until the execution
        // that `commands.execute` resolves to settles it. DSH appends command/done
        // right before that execution resolves; a plan state, an approval or
        // another /plan that still comes between them is newer and drops the run.
        // Keyed by the Session object the run was logged in, which the agent that
        // ran the command keeps: a fork or a restore makes a new one without it.
        const unread = processWide('plan-commands-unread', () => new WeakMap());
        // The plan state the last successful /plan selected, until plan/mode
        // commits a state. The host queues that selection in memory during a
        // turn; its projection's `wanted` outlives it after a restart or in a
        // fork, and a failed /plan resets it while the host still holds it.
        const wanted = processWide('plan-wanted', () => new WeakMap());
        // A `/plan <message>` on an idle agent whose handler may commit plan mode
        // and start the turn before the command returns.
        const starting = new WeakSet();
        // Sessions whose plan switch the host refused, the planning model at an
        // entry or the saved main model at an exit, with the model choice in
        // force at the refusal: a model the user picks after it is theirs. Kept
        // until the planning model is in place, the exit completes or a /plan
        // selects plan mode again, per Session object for the process, so a
        // reload keeps it. A restart drops it along with the host's approved exit
        // or queued /plan off, which live in memory as well: the log then has the
        // plan active again, on its saved route.
        const refused = processWide('plan-switch-refused', () => new WeakMap());
        // Plans entered without a planning model: nothing was saved or
        // switched, so their exit restores nothing, whatever the configuration
        // says by then. Kept per Session object for the process, so a reload
        // keeps it; a restart forgets it, and the switch then takes the plan up
        // like any other it first sees active.
        const unswitched = processWide('plan-unswitched', () => new WeakSet());
        // /plan commands logged per Session, so an execution that settles without
        // a readable result is told apart from a line that ran no command.
        const runs = new WeakMap();
        const projections = scope.sessionProjections;
        // The plugin's own boundary is read through the handle its registration
        // delivers. Delivery is asynchronous, so a transition waits for it, but
        // only until BOUNDARY_HANDLE_WAIT_MS after this scope began; a handle
        // that arrives later is used from then on, and one that arrives after
        // this scope ended is not used. Without one the switch restores from
        // saved routes and the selection only.
        let live = true;
        let boundaryOf;
        // Ends the wait at once: when the registration settles, and when this
        // scope ends, so a transition already waiting goes on instead of hanging.
        let stopWaiting = () => { };
        scope.effect(() => () => { live = false; stopWaiting(); }, 'model-switch: plan boundary');
        const registered = typeof projections.register !== 'function'
            ? Promise.resolve()
            : Promise.resolve(projections.register(planBoundaryDefinition)).then(handle => {
                if (!live)
                    return;
                const stateOf = recordOf(handle)?.stateOf;
                boundaryOf = typeof stateOf === 'function' ? (session) => stateOf.call(handle, session) : undefined;
                seams.observe('plan-switch', PLAN_BOUNDARY_SEAM, boundaryOf !== undefined);
            }, (cause) => {
                if (!live)
                    return;
                scope.logger?.warn('Model switch: cannot register the plan boundary projection', cause);
                seams.observe('plan-switch', PLAN_BOUNDARY_SEAM, false);
            });
        const waited = new Promise(resolve => {
            const timer = setTimeout(() => {
                if (live) {
                    scope.logger?.warn(`Model switch: the plan boundary projection did not register within ${BOUNDARY_HANDLE_WAIT_MS / 1000} s; plan model switches go on without it until it does`);
                    seams.observe('plan-switch', PLAN_BOUNDARY_SEAM, false);
                }
                resolve();
            }, BOUNDARY_HANDLE_WAIT_MS);
            stopWaiting = () => { clearTimeout(timer); resolve(); };
        });
        const boundaryReady = Promise.race([registered, waited]).finally(stopWaiting);
        /**
         * One unit's client view in a cut: undefined while the host registers no
         * unit under the key, as the registry-level read was, and a unit whose
         * fold stopped throws what it threw, as that read did. A view or a cut of
         * another shape is reported under `seam` and reads as null.
         */
        const viewIn = (cut, session, key, seam, readable) => {
            const values = recordOf(recordOf(cut)?.values);
            const status = recordOf(recordOf(recordOf(cut)?.meta)?.[key]);
            // A cut reports only the first stopped unit's value; a read of the key alone has its own.
            if (status?.error === true)
                throw recordOf(projections.getProjections(session, [key]))?.error;
            const value = values?.[key];
            if (values !== undefined && value === undefined && status === undefined)
                return undefined;
            const matched = readable(value);
            seams.observe('plan-switch', seam, matched, true);
            return matched ? value : null;
        };
        // An approval is newer than any /plan still waiting to settle.
        const approve = (session) => { approvals.add(session); unread.delete(session); };
        // Like the host's plan projection, a /plan intent counts once its command
        // settles successfully: it selects its plan state, and one that selects
        // plan mode drops an approved exit the host still queues. One that fails
        // before or inside its handler leaves the host's approved exit and queued
        // selection as they were, and so the records here.
        const settle = (session, run, kind) => {
            if (kind !== 'success')
                return;
            wanted.set(session, run.wanted);
            // The exit is no longer due, nor a refusal of its restore.
            if (run.wanted) {
                approvals.delete(session);
                refused.delete(session);
            }
        };
        // The canonical outcome is independent of translated/rendered tool copy.
        // Dismissing a review can succeed with approved:false and end the turn, so
        // success alone must never restore the main model. Without a boolean
        // value, restoration waits for the plan-mode exit instead.
        scope.on('tools/result', (exec, result) => {
            if (exec.name !== 'exit_plan_mode' || !exec.agent || result.isError)
                return;
            const approved = approvalOf(result.value);
            seams.observe('plan-switch', PLAN_APPROVED_SEAM, approved !== undefined);
            if (approved !== true)
                return;
            seams.observe('plan-switch', PLAN_DISPATCH_SEAM, dispatched.has(exec));
            // Only an approval no waterfall took: one it took may have been
            // cleared since by a new plan intent, which must stand.
            if (!handled.has(exec))
                approve(exec.agent.session);
        });
        scope.on('session/event', (session, event) => {
            // A committed plan state ends an approval and a selection either way.
            if (event.type === 'plan/mode') {
                approvals.delete(session);
                wanted.delete(session);
                unread.delete(session);
                return;
            }
            if (event.type === 'command/run') {
                if (event.data.name === 'plan' && typeof event.data.args === 'string') {
                    running.set(session, { commandId: event.data.commandId, wanted: event.data.args.trim() !== 'off' });
                    runs.set(session, (runs.get(session) ?? 0) + 1);
                    unread.delete(session);
                }
                return;
            }
            if (event.type !== 'command/done')
                return;
            const run = running.get(session);
            if (run?.commandId !== event.data.commandId)
                return;
            running.delete(session);
            const kind = event.data.kind;
            seams.observe('plan-switch', PLAN_DONE_SEAM, readableKind(kind));
            // Without a readable kind, the execution that `commands.execute`
            // resolves to may still tell how this /plan settled.
            if (readableKind(kind))
                settle(session, run, kind);
            else
                unread.set(session, run);
        }, { global: true });
        const planning = () => resolveCustomSelection(readRoute(current().planPlanning));
        // The main model a logged plan beginning records, for a Session without a
        // saved route: a fork, or one whose saved route was lost. A planning
        // model the switch logged right before the plan began is not it.
        const mainOf = (begun) => {
            if (begun?.selection === undefined || begun.prior === undefined)
                return begun?.selection;
            return sameSelection(begun.selection, planning()) ? begun.prior : begun.selection;
        };
        const loggedMain = (boundary) => mainOf(boundary === undefined ? undefined : { ...boundary.main ? { selection: boundary.main } : {}, ...boundary.prior ? { prior: boundary.prior } : {} });
        // modes tracks the route transition we applied, not the native projection.
        // A pre-step may already observe plan/mode:false before this runs.
        // `forkedFrom` names the Session a new side chat or rewind child came from.
        const apply = async (agent, { signal, forkedFrom, resuming, prepared }) => {
            if (agent.session.header.origin === 'subagent')
                return;
            // Switched off, not paused: the chat continues on its current model and
            // a pending transition is applied once the seams return.
            if (seams.check('plan-switch').missing.some(seam => seam !== PLAN_STATE_SEAM && seam !== PLAN_SELECTION_SEAM))
                return;
            const session = agent.session;
            await boundaryReady;
            // A scope that ended meanwhile reaches no host service; the scope that
            // replaced it makes the switch, at its next transition.
            if (!live)
                return;
            // One cut of the host's plan state and model choice, and the boundary
            // read beside it, so the three describe one log position.
            const cut = projections.getProjections(session, CUT_KEYS);
            const logged = viewIn(cut, session, 'plan', PLAN_STATE_SEAM, isPlanView);
            // No plan unit, or a plan state of another shape: nothing to apply.
            if (logged === undefined || logged === null)
                return;
            const boundary = boundaryOf?.(session);
            try {
                await mains.ready?.();
            }
            catch (cause) {
                if (logged.active && planning() !== undefined && !unswitched.has(session))
                    missingPlanRecord.add(session);
                throw cause;
            }
            const mode = scope.get('planMode')?.get(agent);
            // A selection the host queues precedes its plan/mode, which the host
            // logs at its next step even when the preset isolates its planMode
            // service: an approved exit, or the state a /plan selected.
            const approved = approvals.has(session);
            const active = starting.has(session) || (mode?.pending ?? (approved ? false : mode?.active ?? wanted.get(session) ?? logged.active));
            const previous = modes.get(session);
            if (previous === active && (active || mains.get(agent.id) === undefined))
                return;
            const selection = viewIn(cut, session, 'modelSelection', PLAN_SELECTION_SEAM, isSelectionView);
            // A model choice of another shape tells neither the main model to keep
            // nor whether a switch is due.
            if (selection === null)
                return;
            const selected = selection?.next;
            const planningRoute = planning();
            // The planning model a /plan selected before a fork or a restart dropped
            // its queued plan state: the plan never began, so no exit restores main.
            // Only the switch's own selection is undone; a model picked since stands.
            const orphaned = !active && !logged.active && boundary?.orphan !== undefined && planningRoute !== undefined && sameSelection(selected, planningRoute);
            // A side chat or a rewind child starts from its source's log, and the
            // source's saved pre-plan route is exact where that log is not. Only
            // one whose log leaves a plan to close needs it, and only a route that
            // log names: the source may have begun another plan since the cut.
            if (forkedFrom !== undefined && mains.get(agent.id) === undefined && (logged.active || orphaned)) {
                const saved = mains.get(forkedFrom);
                const named = logged.active ? [boundary?.main, boundary?.prior] : [boundary?.orphan?.selection, boundary?.orphan?.prior];
                if (saved !== undefined && (boundary === undefined || named.some(route => route !== undefined && sameSelection(route, saved))))
                    await mains.set(agent.id, saved);
            }
            const entering = active && previous !== true;
            const leaving = !active && (previous === true || logged.active || mains.get(agent.id) !== undefined || orphaned || missingPlanRecord.has(session));
            if (!entering && !leaving) {
                if (!active)
                    unswitched.delete(session);
                modes.set(session, active);
                return;
            }
            let route;
            if (entering) {
                // Resume an active plan with its durable original selection, never
                // overwrite it with the temporary planning model after a restart, or
                // after a reload while the host still queues the plan state.
                const recovering = previous === undefined && (logged.active || mains.get(agent.id) !== undefined);
                // Without a planning model the plan runs on the session's own model:
                // nothing is saved or switched, and a route an earlier entry saved
                // (before the configuration changed) stays for the exit to restore.
                // A plan entered so is resumed so.
                if (planningRoute === undefined || (recovering && unswitched.has(session) && mains.get(agent.id) === undefined))
                    unswitched.add(session);
                else {
                    const resumedPick = resuming && selected && !sameModel(selected, planningRoute) ? selected : undefined;
                    const original = recovering ? mains.get(agent.id) ?? resumedPick ?? loggedMain(boundary) ?? selected : selected;
                    const options = agent.options;
                    const fallback = typeof options.provider === 'string' && typeof options.model === 'string'
                        ? { provider: options.provider, model: options.model, ...options.reasoningEffort === undefined ? {} : { reasoningEffort: options.reasoningEffort } }
                        : undefined;
                    const main = original ?? fallback;
                    if (main === undefined)
                        throw new Error('Cannot determine the main model before planning');
                    // Persist before admitting any temporary model; write failure is retryable.
                    await mains.set(agent.id, main);
                    unswitched.delete(session);
                    route = planningRoute;
                }
            }
            else {
                // An exit restores the route its plan saved. Without one, only a
                // switch this instance made when the plan began is left to undo: an
                // instance before a reload cleared the route it restored, a plan
                // entered without a planning model switched nothing, and any
                // selection made since stands.
                const switched = previous === true && !unswitched.has(session);
                const recoverFromLog = switched || (missingPlanRecord.has(session) && sameModel(selected ?? undefined, planningRoute));
                route = mains.get(agent.id) ?? (recoverFromLog ? loggedMain(boundary) : orphaned ? mainOf(boundary?.orphan) : undefined);
                if (route === undefined && switched)
                    throw new Error('Cannot restore the main model: no saved pre-plan selection');
                // A refused restore leaves the exit due, and each transition retries
                // it, /plan off included: execution never runs on the planning model
                // because a restore failed. A model the user picked since the
                // refusal, neither the one in force then nor the planning model (in
                // any reasoning effort), ends the exit without the restore; the saved
                // route goes with it, so a main model that becomes available again
                // never replaces that pick. After a refused planning model the
                // session never left the user's model, so such a pick stands at the
                // exit as well.
                const atExit = previous === undefined && !logged.active && !orphaned ? boundary?.atExit : undefined;
                const refusal = refused.get(session) ?? (atExit && { selection: atExit });
                if (refusal !== undefined && selected && !sameModel(selected, refusal.selection) && !sameModel(selected, planningRoute))
                    route = undefined;
            }
            signal?.throwIfAborted();
            const retryingExit = leaving && refused.has(session);
            if (route !== undefined && !sameSelection(route, selected)) {
                const controller = scope.sessionController;
                try {
                    await controller.selectModel({
                        sessionId: agent.id, provider: route.provider, model: route.model,
                        ...route.reasoningEffort === undefined ? {} : { reasoningEffort: route.reasoningEffort },
                    });
                }
                catch (cause) {
                    refused.set(session, { selection: selected ?? undefined });
                    // The host's reason goes into the text once: it renders a `cause`
                    // after the whole message, past the way out.
                    if (entering)
                        throw new Error(`Cannot switch to the planning model ${routeLabel(route)}: ${reasonOf(cause)}. Change the planning model in the plugin settings, or leave the plan with /plan off.`);
                    throw new Error(`Cannot restore the pre-plan main model ${routeLabel(route)}: ${reasonOf(cause)}. Pick another model to continue.`);
                }
            }
            if (entering && route !== undefined)
                refused.delete(session);
            missingPlanRecord.delete(session);
            if (leaving) {
                // An exit with no saved route writes nothing.
                if (mains.get(agent.id) !== undefined)
                    await mains.set(agent.id, undefined);
                refused.delete(session);
                unswitched.delete(session);
                // The host exits even when the pipeline turns the approved result into
                // an error afterwards, so until plan/mode commits the exit, the
                // approval keeps the logged plan state from reading as active again.
                // A plan state of another shape keeps it as well.
                const after = viewIn(projections.getProjections(session, ['plan']), session, 'plan', PLAN_STATE_SEAM, isPlanView);
                if (after !== null && after?.active !== true)
                    approvals.delete(session);
            }
            // Record only after admission succeeds; a failed restore must retry.
            modes.set(session, active);
            if (retryingExit && prepared && route && !sameSelection(prepared, route)) {
                throw new Error(`Restored the main model ${routeLabel(route)} after this step was prepared. Please retry to continue on that model.`);
            }
        };
        // One transition at a time per session: a command, the exit tool and an
        // assembly may overlap, and each must see the previous one's result.
        const queue = new WeakMap();
        const sync = (agent, transition = {}) => {
            const settled = (queue.get(agent.session) ?? Promise.resolve()).catch(() => { });
            const run = settled.then(() => apply(agent, transition));
            queue.set(agent.session, run);
            return run;
        };
        // At an intent the switch is an early start: a failure is logged and the
        // next assembly retries it, where an error reaches the request as before.
        const early = async (agent, transition) => {
            try {
                await sync(agent, transition);
            }
            catch (cause) {
                scope.logger?.warn('Model switch: plan model switch will retry at the next request', cause);
            }
        };
        scope.effect(() => {
            const controller = scope.sessionController;
            const prompt = controller.prompt;
            if (typeof prompt !== 'function')
                return () => { };
            const retryBeforePrompt = async (request, signal) => {
                const registry = scope.get('agents');
                const agent = registry?.get?.(request.sessionId);
                if (agent && refused.has(agent.session))
                    await sync(agent, { signal });
                return prompt.call(controller, request, signal);
            };
            return patchMethod(controller, 'prompt', retryBeforePrompt);
        }, 'model-switch: retry a refused plan switch before input');
        // Optional seam `commands.execute`: a successful /plan or /plan off
        // commits or queues the plan state, then the switch runs before the caller
        // sends the next message. A failed one changed no plan intent.
        scope.inject(['commands'], command => {
            const commands = command.commands;
            command.effect(() => {
                const execute = commands.execute;
                if (typeof execute !== 'function')
                    return () => { };
                const wrapped = async (agent, line, ...rest) => {
                    const input = planInput(line);
                    if (input === undefined)
                        return execute.call(commands, agent, line, ...rest);
                    // From idle, `/plan <message>` commits plan mode and starts its turn
                    // inside the handler, whose first step fixes its route before this
                    // call returns: enter the planning route first, and leave it again
                    // when the command fails.
                    const attachments = rest[0];
                    const ahead = input !== 'off' && (input !== '' || (Array.isArray(attachments) && attachments.length > 0)) && agent.status === 'idle';
                    if (ahead) {
                        starting.add(agent.session);
                        await early(agent);
                    }
                    const logged = runs.get(agent.session) ?? 0;
                    let success = false;
                    try {
                        const execution = await execute.call(commands, agent, line, ...rest);
                        // A /plan that ran settles as `{ commandId, result: { kind } }`;
                        // `undefined` means the line ran no command.
                        const kind = resultKind(execution);
                        if (execution !== undefined || (runs.get(agent.session) ?? 0) !== logged)
                            seams.observe('plan-switch', PLAN_EXECUTE_SEAM, readableKind(kind));
                        // The host appends command/done right before the execution
                        // resolves. One whose kind the listener could not read settles
                        // from this result instead: once, only for its own command, and
                        // before the switch below reads the intent.
                        const kept = unread.get(agent.session);
                        if (kept !== undefined && kept.commandId === recordOf(execution)?.commandId) {
                            unread.delete(agent.session);
                            settle(agent.session, kept, kind);
                        }
                        success = kind === 'success';
                        return execution;
                    }
                    finally {
                        if (ahead)
                            starting.delete(agent.session);
                        if (success || ahead)
                            await early(agent);
                    }
                };
                return patchMethod(commands, 'execute', wrapped);
            }, 'model-switch: plan switch at /plan');
        });
        // Optional seam `tools/execute`: the host awaits the dispatch waterfall
        // before the next step, both for a direct call and for one a PTC program
        // makes, whose step declares only the program tool. An approval restores
        // main there; one that skips it is reported by `tools/result`, and the
        // assembly fallback restores from the step after.
        scope.on('tools/execute', async (exec, next) => {
            const result = await next();
            if (exec.name !== 'exit_plan_mode' || !exec.agent)
                return result;
            dispatched.add(exec);
            if (!result.isError && approvalOf(result.value) === true) {
                handled.add(exec);
                approve(exec.agent.session);
                await early(exec.agent);
            }
            return result;
        });
        // A restarted process, or a new Session object such as a fork, has no
        // record of an approved exit or of a queued /plan, and neither has the
        // host: an active plan in the log stays active, and a planning model a
        // dropped /plan selected goes. A created agent holds its queued input
        // until this settles, so its first step already uses the right model.
        // Past the wait the agent opens while the switch goes on: a step that
        // starts before the switch lands keeps the route it fixed, and assembly
        // holds that step until the switch settles, so it applies from the next.
        // Only a new Session (`startup`) takes its source's saved route.
        scope.on('agent/created', async ({ agent, source }) => {
            const switching = early(agent, source === 'startup' ? { forkedFrom: agent.session.header.parentSession } : { resuming: true });
            let timer;
            const waited = new Promise(resolve => { timer = setTimeout(() => resolve(false), CREATED_SWITCH_WAIT_MS); });
            const settled = await Promise.race([switching.then(() => true), waited]);
            clearTimeout(timer);
            if (!settled)
                scope.logger?.warn(`Model switch: the plan model switch for a new or resumed session did not finish within ${CREATED_SWITCH_WAIT_MS / 1000} s; it continues while the session opens, and the first step may still use the previous model`);
        });
        scope.on('system-prompt/assemble', async (_assembly, context, next) => {
            const agent = context.agent;
            if (agent === undefined || agent.session.header.origin === 'subagent')
                return next();
            await sync(agent, { signal: context.signal, prepared: context.modelSelection });
            context.signal?.throwIfAborted();
            return next();
        }, { prepend: true });
    });
}
