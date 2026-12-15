import { HOST_SEAMS_PATH, ROUTE_CONFIRM_PATH, ROUTE_STATUS_PATH } from "./route-contract.js";
import { validSelection } from "./route-locks.js";
/** The host seam owner-only routes depend on, named in their 503 refusal. */
export const ROUTE_PEER_SEAM = 'webServer route handler peer';
export const ownerOnly = peer => {
    if (typeof peer !== 'object' || peer === null)
        return 503;
    return peer.principal?.kind === 'owner' ? undefined : 403;
};
/** The 503 refusal body: names the missing seam instead of an anonymous error. */
export function missingPeerError() {
    return { message: `DSH is missing the host seam ${ROUTE_PEER_SEAM}; the request cannot be authorized` };
}
function json(res, status, value) {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(value));
}
/** Owner-check refusals; a 503 means the host lacks the authentication seam itself. */
function refuse(res, status) {
    json(res, status, { ok: false, ...status === 503 ? { error: missingPeerError() } : {} });
}
async function body(req) {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
        const buffer = Buffer.from(chunk);
        length += buffer.length;
        if (length > 8192)
            throw new Error('Request too large');
        chunks.push(buffer);
    }
    return JSON.parse(Buffer.concat(chunks).toString());
}
export function installRouteHttp(ctx, authority, seams) {
    ctx.inject(['webServer'], scope => {
        scope.effect(() => scope.webServer.register({ kind: 'exact', path: ROUTE_STATUS_PATH, auth: 'required', handler: async (req, res, peer) => {
                const denied = ownerOnly(peer);
                if (denied) {
                    refuse(res, denied);
                    return;
                }
                if (req.method !== 'GET') {
                    json(res, 405, { ok: false });
                    return;
                }
                const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? '';
                json(res, 200, { ok: true, value: await authority.status(id) });
            } }), 'model-switch: protected route status');
        scope.effect(() => scope.webServer.register({ kind: 'exact', path: ROUTE_CONFIRM_PATH, auth: 'required', handler: async (req, res, peer) => {
                const denied = ownerOnly(peer);
                if (denied) {
                    refuse(res, denied);
                    return;
                }
                if (req.method !== 'POST') {
                    json(res, 405, { ok: false });
                    return;
                }
                try {
                    const data = await body(req);
                    if (!data || typeof data.parentId !== 'string' || typeof data.childId !== 'string' || !validSelection(data.selection))
                        throw new Error('Parent, child and a valid model selection are required');
                    await authority.confirm(data.parentId, data.childId, data.selection);
                    json(res, 200, { ok: true, value: await authority.status(data.childId) });
                }
                catch (cause) {
                    json(res, 409, { ok: false, error: { message: cause instanceof Error ? cause.message : String(cause) } });
                }
            } }), 'model-switch: owner-confirmed historical route');
        scope.effect(() => scope.webServer.register({ kind: 'exact', path: HOST_SEAMS_PATH, auth: 'required', handler: (req, res, peer) => {
                const denied = ownerOnly(peer);
                if (denied) {
                    refuse(res, denied);
                    return;
                }
                if (req.method !== 'GET') {
                    json(res, 405, { ok: false });
                    return;
                }
                json(res, 200, { ok: true, value: seams.report() });
            } }), 'model-switch: host seam report');
    });
}
