/**
 * Host seams each capability depends on, checked when the capability is used
 * or when someone asks. Nothing is polled or cached: only the last logged
 * result per capability and observed data-shape mismatches stay in memory.
 * A service method a capability cannot run safely without belongs in
 * REQUIREMENTS; optional seams are checked at their call site instead.
 */
import type { Context } from '@deepseek-ai/cordis';
import type { CapabilityId, CapabilityReport } from './route-contract.ts';
/** Event data observed at runtime; a mismatch keeps the capability on its conservative path. */
export declare const COMPACTION_ID_SEAM = "session/event compaction/start data.compactionId";
export declare const PLAN_APPROVED_SEAM = "tools/result exit_plan_mode value.approved";
/**
 * The dispatch waterfall around an exit tool call. The host awaits it before
 * the next step, for a direct call and one inside a PTC program alike; an
 * approval that skips it restores the main model one step late.
 */
export declare const PLAN_DISPATCH_SEAM = "tools/execute exit_plan_mode";
/**
 * How a `/plan` settled: the result kind of the execution `commands.execute`
 * resolves to, and the kind on its paired `command/done`. Without the
 * execution's kind the switch skips its switch at the command, so a bare or
 * in-turn /plan applies one step late; without the command/done kind it
 * settles the /plan from the execution instead; without both the /plan counts
 * as failed and the switch waits for the plan state to commit.
 */
export declare const PLAN_EXECUTE_SEAM = "commands.execute /plan result.kind";
export declare const PLAN_DONE_SEAM = "session/event command/done /plan data.kind";
/**
 * The client views of the host's plan and model-selection units, read in one
 * `getProjections` cut. A view of another shape holds every transition, so
 * the chat stays on its current model until the view reads again; it is never
 * taken for an inactive plan or for no model choice.
 */
export declare const PLAN_STATE_SEAM = "sessionProjections.getProjections plan.active";
export declare const PLAN_SELECTION_SEAM = "sessionProjections.getProjections modelSelection.next";
/**
 * The handle the plan boundary's registration delivers, within a bounded
 * wait. Without one the switch restores from saved routes and the session's
 * model choice only, as on a host that has not replayed the boundary.
 */
export declare const PLAN_BOUNDARY_SEAM = "sessionProjections.register modelSwitchPlanBoundary";
/**
 * The parent agent on a native start spec (`spec.parent`). No child can be
 * routed without it, so a start that carries none is stopped and reported as a
 * missing seam until a readable one arrives.
 */
export declare const START_PARENT_SEAM = "subagents.startActivation spec.parent";
/**
 * How a delegation backend runs its children: as local continuable Agents,
 * which the lock guards, or through its own start(). A provider that declares
 * neither means the host changed that contract; new starts stop and it is
 * reported as a missing seam until a readable provider arrives.
 */
export declare const PROVIDER_CONTRACT_SEAM = "subagents provider continuable or start";
/**
 * The parent's live model choice, which follow-main children inherit. Without
 * it new follow-main starts stop and it is reported as a missing seam;
 * children that already hold a lock keep running.
 */
export declare const PARENT_MODEL_SEAM = "agent.model.current";
export declare function degraded(report: CapabilityReport): boolean;
/** The request-boundary error while the model lock cannot take effect. */
export declare function lockPausedMessage(missing: readonly string[]): string;
export declare class HostSeams {
    private ctx;
    private mismatches;
    private logged;
    constructor(ctx: Context);
    /** Check one capability against the live host now. */
    check(capability: CapabilityId): CapabilityReport;
    /** Every degraded capability, checked now. */
    report(): CapabilityReport[];
    /**
     * Record whether the latest event or call carried the data shape a capability
     * relies on. `pauses` marks data the capability cannot work without: its
     * mismatch is reported as a missing seam, not as a conservative fallback.
     */
    observe(capability: CapabilityId, seam: string, matched: boolean, pauses?: boolean): void;
    private has;
    /** One host log line per change, never one per check. */
    private log;
}
