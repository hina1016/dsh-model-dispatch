/** Temporarily draft with the planning model; restore main BEFORE execution. */
import type { Context } from '@deepseek-ai/cordis';
import { type Config, type ModelSelectionConfig } from './shared.ts';
import { type HostSeams } from './host-seams.ts';
import type { StoreLoadErrors } from './session-overrides.ts';
export interface PlanMainStore {
    ready?(): Promise<void>;
    get(id: string): ModelSelectionConfig | undefined;
    set(id: string, selection: ModelSelectionConfig | undefined): Promise<void>;
}
/**
 * How long the host's agent creation waits for the switch. Admitting the
 * planning model takes a model lookup at its provider, and the host's own
 * DeepSeek adapter gives a model listing 5 s before it fails. A provider still
 * silent after that would keep a fork, a side chat or a resume from opening,
 * so the switch goes on without holding them.
 */
export declare const CREATED_SWITCH_WAIT_MS = 5000;
/**
 * How long transitions wait for the handle the plan boundary's registration
 * delivers, counted once per scope from its start. DSH registers the unit
 * synchronously and hands the handle over a few microtasks later, with no I/O
 * or timer between, so a registration still pending after a second is stuck
 * rather than slow. Past it the switch goes on without the boundary, as when
 * the registration is refused: a main-session step waits at most this long,
 * once, and an agent creation keeps most of its own wait for the switch itself.
 */
export declare const BOUNDARY_HANDLE_WAIT_MS = 1000;
/** The file of the saved pre-plan main models, under the plugin's storage directory. */
export declare const PLAN_MAINS_FILE = "plan-main-models.json";
/** How the plan recovery store words a file it cannot load. */
export declare const PLAN_MAINS_LOAD_ERRORS: StoreLoadErrors;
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
export declare function installPlanModelSwitch(ctx: Context, current: () => Config, mains: PlanMainStore, seams: HostSeams): void;
