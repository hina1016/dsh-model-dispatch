import { PLAN_MAIN_MODELS_ROUTE } from "./plan-routes.js";
import { missingPeerError } from "./route-http.js";
/** Mount the read-only route; `gate` keeps the saved routes to the principals it admits. */
export function installPlanMainsHttp(ctx, store, gate) {
    let mounted = false;
    const mount = (web) => {
        if (mounted)
            return;
        mounted = true;
        ctx.effect(() => web.register({ kind: 'exact', path: PLAN_MAIN_MODELS_ROUTE, auth: 'required', handler: async (req, res, peer) => {
                const denied = gate?.(peer);
                if (denied !== undefined) {
                    res.writeHead(denied, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, ...denied === 503 ? { error: missingPeerError() } : {} }));
                    return;
                }
                if (req.method !== 'GET') {
                    res.writeHead(405, { allow: 'GET' });
                    res.end();
                    return;
                }
                try {
                    await store.ready();
                    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                    res.end(JSON.stringify({ ok: true, value: store.snapshot() }));
                }
                catch {
                    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
                    res.end(JSON.stringify({ ok: false, error: { message: 'Cannot load the saved pre-plan model' } }));
                }
            } }), 'model-switch: pre-plan models');
    };
    const web = ctx.get('webServer');
    if (web !== undefined)
        mount(web);
    else
        ctx.inject(['webServer'], scope => mount(scope.webServer));
}
