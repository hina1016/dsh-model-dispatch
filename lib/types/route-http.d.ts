/** Authenticated UI-only controls; model-facing tools never call confirmation. */
import type { Context } from '@deepseek-ai/cordis';
import { RouteEnforcer } from './route-enforcer.ts';
import type { HostSeams } from './host-seams.ts';
/** The host seam owner-only routes depend on, named in their 503 refusal. */
export declare const ROUTE_PEER_SEAM = "webServer route handler peer";
/**
 * The web server authenticates a request before the route runs (`auth:
 * 'required'`) and passes the admitted Peer as the handler's third argument.
 * Routing state belongs to the owner alone: authentication is not ownership,
 * so other principals get 403, and a handler called without a Peer means the
 * host lacks the seam, so it fails closed with 503.
 */
export type OwnerCheck = (peer: unknown) => number | undefined;
export declare const ownerOnly: OwnerCheck;
/** The 503 refusal body: names the missing seam instead of an anonymous error. */
export declare function missingPeerError(): {
    message: string;
};
export declare function installRouteHttp(ctx: Context, authority: RouteEnforcer, seams: Pick<HostSeams, 'report'>): void;
