/** Read-only pre-plan selections for the review panel. */
import type { Context } from '@deepseek-ai/cordis';
import type { SessionOverrideStore } from './session-overrides.ts';
import { type OwnerCheck } from './route-http.ts';
/** Mount the read-only route; `gate` keeps the saved routes to the principals it admits. */
export declare function installPlanMainsHttp(ctx: Context, store: SessionOverrideStore, gate?: OwnerCheck): void;
