/**
 * Host half of dsh-model-dispatch: persist settings and inject subagent model routes.
 */
import { ConfigSchema, MODEL_SWITCH_SETTINGS_NAMESPACE } from "./config.js";
import { installSessionOverridesHttp, SessionOverrideStore } from "./session-overrides.js";
import { installPlanMainsHttp } from "./plan-main-http.js";
import { installPlanModelSwitch, PLAN_MAINS_FILE, PLAN_MAINS_LOAD_ERRORS } from "./plan-model.js";
import { installSessionModelScope } from "./session-model-scope.js";
import { modelRouteResolver } from "./model-route.js";
import { installSubagentRouting } from "./subagent-routing.js";
import { assertCatalogRoute, installSubagentCatalog } from "./subagent-catalog.js";
import { RouteLockStore } from "./route-locks.js";
import { RouteEnforcer } from "./route-enforcer.js";
import { installRouteHttp, ownerOnly } from "./route-http.js";
import { HostSeams } from "./host-seams.js";
export { resolveCustomSelection, } from "./shared.js";
export { ConfigSchema, MODEL_SWITCH_SETTINGS_NAMESPACE };
export { SESSION_OVERRIDES_ROUTE } from "./session-overrides.js";
/** Schemastery Config export expected by DSH plugin loaders. */
export const Config = ConfigSchema;
export const name = 'model-switch';
// No plugin-level `inject`: a missing service must not stop the guards from
// mounting. Each capability injects or checks its own host seams (ADR 0001).
/**
 * Wrap subagent start paths with model routes from live plugin config.
 *
 * Settings persistence lives in the plugin's Config schema (volatile
 * fields in the profile entry); the resolved values arrive as
 * self-updating volatile references, so `current()` reads them lazily at
 * each call instead of tracking a separate settings source.
 *
 * Precedence for one delegation: the parent session's composer override
 * (per-thread pick) beats the settings default.
 *
 * @param ctx - host plugin context.
 * @param config - composition-entry defaults.
 */
export async function apply(ctx, config = {}) {
    const current = () => config;
    installSessionModelScope(ctx);
    const overrides = new SessionOverrideStore();
    const resolver = modelRouteResolver(ctx);
    const admit = async (route) => {
        await assertCatalogRoute(ctx, route);
        return resolver(route);
    };
    const seams = new HostSeams(ctx);
    const authority = new RouteEnforcer(ctx, current, overrides, new RouteLockStore(), admit, seams);
    // Mount fail-closed boundaries before touching disk. Initialization failure
    // must not dispose the protection and leave native inheritance running.
    authority.installGuards();
    installSubagentRouting(ctx, authority);
    installSubagentCatalog(ctx, authority);
    installRouteHttp(ctx, authority, seams);
    installSessionOverridesHttp(ctx, overrides, async (route) => { await admit(route); }, ownerOnly);
    // A load failure names the plan recovery file, and a fixed or removed file
    // takes effect at the next request.
    const planMains = new SessionOverrideStore(PLAN_MAINS_FILE, { errors: PLAN_MAINS_LOAD_ERRORS, retryFailedLoad: true });
    // Keep plan storage failures visible at the request boundary, too.
    installPlanMainsHttp(ctx, planMains, ownerOnly);
    installPlanModelSwitch(ctx, current, planMains, seams);
    await authority.initialize();
    try {
        await planMains.ready();
    }
    catch (cause) {
        ctx.logger.error('Model switch: cannot initialize plan recovery storage', cause);
    }
}
