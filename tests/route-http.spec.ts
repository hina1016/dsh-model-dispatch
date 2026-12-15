import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { installRouteHttp, ownerOnly, ROUTE_PEER_SEAM } from '../src/route-http.ts'
import { HOST_SEAMS_PATH, ROUTE_CONFIRM_PATH, ROUTE_STATUS_PATH } from '../src/route-contract.ts'
const report = [{ capability: 'plan-switch', missing: ['sessionController.selectModel'], mismatched: [] }]
const owner = { principal: { kind: 'owner' } }
function setup() {
  const routes = new Map<string, { auth?: string; handler: Function }>()
  const authority = { status: vi.fn(async (sessionId: string) => ({ sessionId, state: 'locked' })), confirm: vi.fn(async () => {}) }
  const seams = { report: vi.fn(() => report) }
  const ctx = { inject: (_deps: unknown, fn: Function) => fn(ctx), effect: (fn: Function) => fn(),
    webServer: { register: (route: any) => { routes.set(route.path, route); return () => {} } } }
  installRouteHttp(ctx as never, authority as never, seams as never)
  /** Calls the handler as the host does: with the admitted Peer, or with whatever `peer` lists. */
  async function call(path: string, method: string, body?: unknown, ...peer: unknown[]) {
    const req = Object.assign(Readable.from(body === undefined ? [] : [JSON.stringify(body)]), { method, url: path + '?sessionId=child' })
    const res = { status: 0, value: undefined as any, writeHead(status: number) { this.status = status }, end(text: string) { this.value = JSON.parse(text) } }
    await routes.get(path)!.handler(req, res, ...peer.length ? peer : [owner]); return res
  }
  return { call, routes, authority, seams }
}
describe('owner-only routing routes', () => {
  it('lets the host authenticate every route first', () => {
    const h = setup()
    expect([...h.routes.values()].map(route => route.auth)).toEqual(['required', 'required', 'required'])
  })
  it('accepts only the owner principal of the Peer the host admitted', () => {
    expect(ownerOnly(owner)).toBeUndefined()
    expect(ownerOnly({ principal: { kind: 'viewer' } })).toBe(403)
    expect(ownerOnly({})).toBe(403)
    expect(ownerOnly(undefined)).toBe(503)
  })
  it('refuses other principals before reading or changing anything', async () => {
    const h = setup(); const viewer = { principal: { kind: 'viewer' } }
    expect((await h.call(ROUTE_STATUS_PATH, 'GET', undefined, viewer)).status).toBe(403)
    expect((await h.call(ROUTE_CONFIRM_PATH, 'POST', {}, viewer)).status).toBe(403)
    expect((await h.call(HOST_SEAMS_PATH, 'GET', undefined, viewer)).status).toBe(403)
    expect(h.authority.status).not.toHaveBeenCalled(); expect(h.authority.confirm).not.toHaveBeenCalled(); expect(h.seams.report).not.toHaveBeenCalled()
  })
  it('accepts only valid UI confirmation data and delegates ownership checking to the authority', async () => {
    const h = setup(); const body = { parentId: 'parent', childId: 'child', selection: { provider: 'glm', model: 'flash' } }
    expect((await h.call(ROUTE_CONFIRM_PATH, 'POST', body)).status).toBe(200)
    expect(h.authority.confirm).toHaveBeenCalledWith('parent', 'child', body.selection)
    h.authority.confirm.mockRejectedValueOnce(new Error('The child does not belong to this parent'))
    expect((await h.call(ROUTE_CONFIRM_PATH, 'POST', { ...body, parentId: 'other' })).status).toBe(409)
    expect((await h.call(ROUTE_CONFIRM_PATH, 'GET')).status).toBe(405)
    expect((await h.call(ROUTE_CONFIRM_PATH, 'POST', null)).status).toBe(409)
    expect((await h.call(ROUTE_CONFIRM_PATH, 'POST', { ...body, selection: { model: 'opus' } })).status).toBe(409)
  })
  it('serves the host seam report to the owner only, checked on each read', async () => {
    const h = setup()
    const read = await h.call(HOST_SEAMS_PATH, 'GET')
    expect(read).toMatchObject({ status: 200, value: { ok: true, value: report } })
    await h.call(HOST_SEAMS_PATH, 'GET'); expect(h.seams.report).toHaveBeenCalledTimes(2)
    expect((await h.call(HOST_SEAMS_PATH, 'POST', {})).status).toBe(405)
  })
  it('names the missing seam when the host passes no Peer', async () => {
    const h = setup()
    for (const path of [ROUTE_STATUS_PATH, HOST_SEAMS_PATH]) {
      const res = await h.call(path, 'GET', undefined, undefined)
      expect(res.status).toBe(503); expect(res.value.error.message).toContain(ROUTE_PEER_SEAM)
    }
    expect(h.authority.status).not.toHaveBeenCalled()
  })
})
