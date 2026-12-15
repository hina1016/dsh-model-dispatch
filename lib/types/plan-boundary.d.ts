/** Replayable plan boundary: the selection in force when the plan began, for restoration after a restart or in a fork. */
import { z } from 'zod';
import type { ModelSelectionConfig } from './shared.ts';
export declare const PLAN_BOUNDARY_KEY = "modelSwitchPlanBoundary";
/** The selection in force when a plan began, and the one logged right before it, if any. */
export interface Begin {
    selection?: ModelSelectionConfig;
    prior?: ModelSelectionConfig;
}
/**
 * No approval is folded here. The host holds an approved exit only in memory
 * until its next step commits it, so after a restart, or in a fork of the
 * Session, a logged approval outlives the exit while the plan stays active.
 *
 * A plan's `main` is the selection in force when the /plan that began it
 * ran, since the switch logs the planning model before the host logs
 * plan/mode for a /plan queued during a turn. For a `/plan <message>` (or a
 * /plan with attachments) that starts its turn between turns, the switch logs
 * it right before that /plan runs, so a selection logged right before such a
 * /plan is kept as its `prior`: the plugin takes that when `main` is its own
 * planning model. A bare /plan is never switched ahead, so it keeps no prior.
 */
export interface BoundaryState {
    active: boolean;
    current?: ModelSelectionConfig;
    atExit?: ModelSelectionConfig;
    /** The selection in force before `current`, while no other event follows the selection that set it. */
    recent?: ModelSelectionConfig;
    main?: ModelSelectionConfig;
    prior?: ModelSelectionConfig;
    /**
     * The latest /plan command until it settles: `input` once it carried a
     * message or attachments, `begun` once the plan it selected began while it ran.
     */
    command?: Begin & {
        id: string;
        wanted: boolean;
        input?: boolean;
        begun?: boolean;
    };
    /** The first successful /plan that selected plan mode since a plan state committed or a /plan off succeeded. */
    intent?: Begin;
    /** An intent the host dropped at a fork or restore, until a model selection, a plan state or another /plan follows. */
    orphan?: Begin;
    /** A turn is open: the switch never logs a selection ahead of a /plan run inside one. */
    turn?: boolean;
}
interface BoundaryEvent {
    type: string;
    data: any;
}
export declare const planBoundaryDefinition: {
    key: string;
    stateVersion: number;
    stateSchema: z.ZodObject<{
        active: z.ZodBoolean;
        current: z.ZodOptional<z.ZodObject<{
            provider: z.ZodString;
            model: z.ZodString;
            reasoningEffort: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        recent: z.ZodOptional<z.ZodObject<{
            provider: z.ZodString;
            model: z.ZodString;
            reasoningEffort: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        atExit: z.ZodOptional<z.ZodObject<{
            provider: z.ZodString;
            model: z.ZodString;
            reasoningEffort: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        main: z.ZodOptional<z.ZodObject<{
            provider: z.ZodString;
            model: z.ZodString;
            reasoningEffort: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        prior: z.ZodOptional<z.ZodObject<{
            provider: z.ZodString;
            model: z.ZodString;
            reasoningEffort: z.ZodOptional<z.ZodString>;
        }, z.core.$strip>>;
        command: z.ZodOptional<z.ZodObject<{
            selection: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
            prior: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
            id: z.ZodString;
            wanted: z.ZodBoolean;
            input: z.ZodOptional<z.ZodBoolean>;
            begun: z.ZodOptional<z.ZodBoolean>;
        }, z.core.$strip>>;
        intent: z.ZodOptional<z.ZodObject<{
            selection: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
            prior: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
        orphan: z.ZodOptional<z.ZodObject<{
            selection: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
            prior: z.ZodOptional<z.ZodObject<{
                provider: z.ZodString;
                model: z.ZodString;
                reasoningEffort: z.ZodOptional<z.ZodString>;
            }, z.core.$strip>>;
        }, z.core.$strip>>;
        turn: z.ZodOptional<z.ZodBoolean>;
    }, z.core.$strip>;
    init: () => BoundaryState;
    apply(state: BoundaryState, event: BoundaryEvent): BoundaryState;
};
export {};
