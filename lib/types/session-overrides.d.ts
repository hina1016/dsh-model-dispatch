/**
 * Per-session subagent-model overrides + HTTP readout.
 *
 * The composer picker writes one session's override; the subagent-start wrap
 * reads it back at delegation time (session override > settings default).
 * Overrides live in memory and persist to a JSON file under the DSH home so a
 * thread's pick survives host restarts.
 */
import type { Context } from '@deepseek-ai/cordis';
import { SESSION_OVERRIDES_ROUTE } from './route-contract.ts';
import type { ModelSelectionConfig } from './shared.ts';
import type { RouteValidator } from './model-route.ts';
import { type OwnerCheck } from './route-http.ts';
export { SESSION_OVERRIDES_ROUTE };
/**
 * How one use of the store words a file it cannot load: what the file is,
 * what the failure blocks and what to do. `path` is the file's full path.
 */
export interface StoreLoadErrors {
    /** The file exists but cannot be read. Without it the read error itself is thrown. */
    unreadable?(path: string, cause: unknown): Error;
    /** The file is not JSON. */
    corrupt(path: string, cause: unknown): Error;
    /** The JSON is not an object of session IDs to selections; `session` names the entry at fault. */
    invalid(path: string, session?: string): Error;
}
export interface StoreOptions {
    /** Defaults to the subagent selections' wording. */
    errors?: StoreLoadErrors;
    /** Load the file again at the next read after a failed load, so a fixed or removed file takes effect without a restart. */
    retryFailedLoad?: boolean;
}
/** In-memory + on-disk map of sessionId → model selection, one file per use. */
export declare class SessionOverrideStore {
    private readonly values;
    private readonly path;
    private readonly errors;
    private readonly retryFailedLoad;
    constructor(filename?: string, options?: StoreOptions);
    private loading;
    private writing;
    get(sessionId: string): ModelSelectionConfig | undefined;
    snapshot(): Record<string, ModelSelectionConfig>;
    /** Both host activation and HTTP reads wait for this shared initialization. */
    ready(): Promise<void>;
    set(sessionId: string, selection: ModelSelectionConfig | undefined): Promise<void>;
    private load;
    private writeOnce;
}
/**
 * Mount GET/POST session-overrides when a web server is available.
 * @param ctx - host context.
 * @param store - override map.
 */
export declare function installSessionOverridesHttp(ctx: Context, store: SessionOverrideStore, validate?: RouteValidator, gate?: OwnerCheck): void;
