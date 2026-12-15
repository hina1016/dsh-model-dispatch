/**
 * The route that produced a session's latest answer, replayed from its log.
 * With no summary model configured, DSH's native compaction summarizes on that
 * route; for a fork child it is the parent's turn the child inherited. That
 * route already answered in this conversation. The summary request may also
 * carry the fork prompt and the child's own instructions, exactly as DSH sends
 * it without the plugin. The plugin folds its own copy instead of reading the
 * host-only projection, and the log replays it for sessions open before the
 * plugin loaded and after a restart.
 */
import type { Context } from '@deepseek-ai/cordis';
import { z } from 'zod';
import type { HostSeams } from './host-seams.ts';
export declare const ANSWERED_ROUTE_KEY = "modelSwitchAnsweredRoute";
/** The answer's route. While it cannot be read, a child's summary must match its lock or a kept route. */
export declare const ANSWERED_ROUTE_SEAM = "session/event assistant/message data.message.source";
/** The registry that replays the route from the session log; without it the same strict check applies. */
export declare const ANSWERED_ROUTE_REGISTRY_SEAM = "sessionProjections.register";
export interface AnsweredRoute {
    provider: string;
    model: string;
}
/** `null` before the first answer; `false` when the latest answer names no readable route. */
export type AnsweredState = AnsweredRoute | false | null;
interface SessionEventLike {
    type: string;
    data?: unknown;
}
/** The provider and model an `assistant/message` event records, or undefined when they cannot be read. */
export declare function answeredRoute(event: SessionEventLike): AnsweredRoute | undefined;
/** The plugin's own fold of every `assistant/message` source, mirroring the host's answered route. */
export declare const answeredRouteDefinition: {
    key: string;
    stateVersion: number;
    stateSchema: z.ZodNullable<z.ZodUnion<readonly [z.ZodObject<{
        provider: z.ZodString;
        model: z.ZodString;
    }, z.core.$strict>, z.ZodLiteral<false>]>>;
    init: () => AnsweredState;
    apply(state: AnsweredState, event: SessionEventLike): AnsweredState;
};
/** Each session's answered route while the projection is registered. */
export declare class AnsweredRoutes {
    private reader?;
    /** Register whenever the host provides `sessionProjections`; its loss leaves no reader. */
    install(ctx: Context, seams: HostSeams): void;
    /** The session's answered route, or undefined while the projection cannot be read. */
    of(session: object): AnsweredState | undefined;
}
export {};
