/** Authenticated UI-only controls; model-facing tools never call confirmation. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HOST_SEAMS_PATH, ROUTE_CONFIRM_PATH, ROUTE_STATUS_PATH } from './route-contract.ts'
import { RouteEnforcer } from './route-enforcer.ts'
import type { HostSeams } from './host-seams.ts'
import { validSelection } from './route-locks.ts'
/** The host seam owner-only routes depend on, named in their 503 refusal. */
export const ROUTE_PEER_SEAM = 'webServer route handler peer'
/**
 * The web server authenticates a request before the route runs (`auth:
 * 'required'`) and passes the admitted Peer as the handler's third argument.
 * Routing state belongs to the owner alone: authentication is not ownership,
 * so other principals get 403, and a handler called without a Peer means the
 * host lacks the seam, so it fails closed with 503.
 */
export type OwnerCheck = (peer: unknown) => number | undefined
export const ownerOnly: OwnerCheck = peer => {
  if (typeof peer !== 'object' || peer === null) return 503
  return (peer as { principal?: { kind?: unknown } }).principal?.kind === 'owner' ? undefined : 403
}
/** The 503 refusal body: names the missing seam instead of an anonymous error. */
export function missingPeerError(): { message: string } {
  return { message: `DSH is missing the host seam ${ROUTE_PEER_SEAM}; the request cannot be authorized` }
}
function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}
/** Owner-check refusals; a 503 means the host lacks the authentication seam itself. */
function refuse(res: ServerResponse, status: number): void {
  json(res, status, { ok: false, ...status === 503 ? { error: missingPeerError() } : {} })
}
async function body(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []; let length = 0
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk); length += buffer.length
    if (length > 8192) throw new Error('Request too large')
    chunks.push(buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString())
}
export function installRouteHttp(ctx: Context, authority: RouteEnforcer, seams: Pick<HostSeams, 'report'>): void {
  ctx.inject(['webServer'], scope => {
    scope.effect(() => scope.webServer.register({ kind: 'exact', path: ROUTE_STATUS_PATH, auth: 'required', handler: async (req, res, peer) => {
      const denied = ownerOnly(peer); if (denied) { refuse(res, denied); return }
      if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
      const id = new URL(req.url ?? '/', 'http://localhost').searchParams.get('sessionId') ?? ''
      json(res, 200, { ok: true, value: await authority.status(id) })
    } }), 'model-switch: protected route status')
    scope.effect(() => scope.webServer.register({ kind: 'exact', path: ROUTE_CONFIRM_PATH, auth: 'required', handler: async (req, res, peer) => {
      const denied = ownerOnly(peer); if (denied) { refuse(res, denied); return }
      if (req.method !== 'POST') { json(res, 405, { ok: false }); return }
      try {
        const data = await body(req) as { parentId?: unknown; childId?: unknown; selection?: unknown }
        if (!data || typeof data.parentId !== 'string' || typeof data.childId !== 'string' || !validSelection(data.selection)) throw new Error('Parent, child and a valid model selection are required')
        await authority.confirm(data.parentId, data.childId, data.selection)
        json(res, 200, { ok: true, value: await authority.status(data.childId) })
      } catch (cause) { json(res, 409, { ok: false, error: { message: cause instanceof Error ? cause.message : String(cause) } }) }
    } }), 'model-switch: owner-confirmed historical route')
    scope.effect(() => scope.webServer.register({ kind: 'exact', path: HOST_SEAMS_PATH, auth: 'required', handler: (req, res, peer) => {
      const denied = ownerOnly(peer); if (denied) { refuse(res, denied); return }
      if (req.method !== 'GET') { json(res, 405, { ok: false }); return }
      json(res, 200, { ok: true, value: seams.report() })
    } }), 'model-switch: host seam report')
  })
}
