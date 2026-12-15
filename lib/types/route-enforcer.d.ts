import type { Context } from '@deepseek-ai/cordis';
import { type LlmCallConfig } from '@deepseek-ai/dsh-llm';
import type { AgentOptions } from '@deepseek-ai/dsh-agent';
import { type Config, type ModelSelectionConfig } from './shared.ts';
import { type LockStore } from './route-locks.ts';
import { type RouteLock, type RouteSource, type RouteStatus } from './route-contract.ts';
import { type HostSeams } from './host-seams.ts';
export declare class RouteBlocked extends Error {
    readonly code: string;
    constructor(code: string, message: string);
}
export interface RoutingAgent {
    id: string;
    options?: AgentOptions;
    model?: {
        current?(): unknown;
        select?(selection: ModelSelectionConfig): void;
    };
    session: {
        header: {
            origin?: string;
            parentSession?: string;
        };
    };
}
export interface RouteDecision {
    selection: ModelSelectionConfig;
    source: RouteSource;
}
export type RouteAdmission = (route: ModelSelectionConfig) => Promise<ModelSelectionConfig>;
interface Overrides {
    ready(): Promise<void>;
    get(id: string): ModelSelectionConfig | undefined;
}
export declare class RouteEnforcer {
    private ctx;
    private current;
    private overrides;
    readonly locks: LockStore;
    private admit;
    private seams;
    private state;
    private failure?;
    private initialization?;
    private creation;
    private compactions;
    private actual;
    private blocked;
    private attached;
    private requestGuards;
    private conflicts;
    /**
     * Routes a running child's step may still use after the user's latest
     * choice: a step the host prepared before the choice keeps its model.
     * `replaced` is the revision of the lock that choice replaced; a dispatch
     * on that lock, while the new one is still being written, keeps them.
     * Cleared once the child dispatches with a later lock.
     */
    private previous;
    /** One native model choice per child at a time, so each reads the lock the last one left. */
    private selecting;
    /** Children whose lock holds a user's choice the host has not confirmed yet. */
    private unconfirmed;
    /** The route of each session's latest answer, which DSH's native summarizer targets. */
    private answered;
    constructor(ctx: Context, current: () => Config, overrides: Overrides, locks: LockStore, admit: RouteAdmission, seams: HostSeams);
    /** Checked at every use: a missing seam pauses children until the host provides it again. */
    private requireSeams;
    /**
     * A native start request whose parent cannot be read stops that start and is
     * reported as a missing seam until a readable request arrives.
     */
    admitStart(readable: boolean): asserts readable;
    /** Call after installing guards. Errors are contained so guards stay mounted. */
    initialize(): Promise<void>;
    fail(cause: unknown): void;
    ready(): Promise<void>;
    decision(parent: RoutingAgent): Promise<RouteDecision>;
    resolve(parent: RoutingAgent): Promise<RouteDecision>;
    delegate<T>(providerName: string, parent: RoutingAgent, requested: AgentOptions | undefined, run: (options: AgentOptions) => Promise<T>): Promise<T>;
    created(agent: RoutingAgent): Promise<void>;
    requireLock(agent: RoutingAgent): RouteLock;
    request(agent: RoutingAgent, seed: LlmCallConfig): Promise<LlmCallConfig>;
    /**
     * Whether a step runs on the lock's route. A step on a route kept across the
     * user's latest choice is admitted too; any other step is refused.
     */
    private admitStep;
    /** A dispatch on a lock later than the one the user's choice replaced ends the kept routes. */
    private settle;
    /**
     * Optional seam `subagents.selectModel`: a native model choice for a child.
     * The user's choice replaces the lock before the host records it, so the
     * guards never see the two disagree; any other authority cannot change it.
     */
    select<T>(childId: string, selection: ModelSelectionConfig, authority: unknown, run: (selection: ModelSelectionConfig) => Promise<T>): Promise<T>;
    private selectNow;
    /** Optional seam `subagentModelSelection.defaultRoute`: the Host child default is not a model's request. */
    private hostDefault;
    verify(options: {
        sessionId?: string;
        provider: string;
        model: string;
        reasoningEffort?: string;
        purpose?: string;
    }): Promise<void>;
    /**
     * Whether a request uses the route of the session's latest answer, replayed
     * from its log so it holds after a restart. A route that cannot be read is
     * reported and allows nothing.
     */
    private answeredBy;
    /** Saved session override or settings default, without a live agent; not live-verified. */
    private savedRoute;
    private agent;
    header(id: string): Promise<RoutingAgent['session']['header'] | undefined>;
    confirm(parentId: string, childId: string, selection: ModelSelectionConfig): Promise<RouteLock>;
    /**
     * `agent.model.select`: the host fixes a step's route from the recorded
     * choice before `agent/request`, so record the lock there first. Without
     * the method the request guard blocks the mismatching step instead.
     */
    private align;
    status(id: string): Promise<RouteStatus>;
    private attachRequestGuard;
    installGuards(): void;
}
export {};
