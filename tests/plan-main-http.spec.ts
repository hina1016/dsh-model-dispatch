import { describe, it, expect, vi } from 'vitest'
import { installPlanMainsHttp } from '../src/plan-main-http.ts'
import { PLAN_MAIN_MODELS_ROUTE } from '../src/plan-routes.ts'
import { ownerOnly } from '../src/route-http.ts'
const owner = { principal: { kind: 'owner' } }
const response = () => ({ status: 0, body: '', writeHead(value: number) { this.status = value }, end(value = '') { this.body = value } })
function setup(ready = async () => {}) {
  let route: any
  const snapshot = vi.fn(() => ({ s1: { provider: 'droid', model: 'sonnet', reasoningEffort: 'high' } }))
  installPlanMainsHttp({ get: () => ({ register: (value: any) => { route = value; return () => {} } }), effect: (fn: () => unknown) => fn() } as never, { ready, snapshot } as never, ownerOnly)
  return { route, snapshot }
}
describe('review model readout', () => {
  it('serves the stored original model and refuses writes', async () => {
    const { route } = setup()
    expect(route.path).toBe(PLAN_MAIN_MODELS_ROUTE)
    expect(route.auth).toBe('required')
    const read = response(); await route.handler({ method: 'GET' }, read, owner)
    expect(read.status).toBe(200); expect(JSON.parse(read.body).value.s1.model).toBe('sonnet')
    const write = response(); await route.handler({ method: 'POST' }, write, owner); expect(write.status).toBe(405)
  })
  it('serves the owner only, and fails closed when the host passes no peer', async () => {
    const { route, snapshot } = setup()
    const guest = response(); await route.handler({ method: 'GET' }, guest, { principal: { kind: 'guest' } })
    expect(guest.status).toBe(403)
    const bare = response(); await route.handler({ method: 'GET' }, bare)
    expect(bare.status).toBe(503); expect(JSON.parse(bare.body).error.message).toContain('webServer route handler peer')
    expect(snapshot).not.toHaveBeenCalled()
  })
  it('does not send an empty snapshot while initialization is pending', async () => {
    let release!: () => void
    const { route, snapshot } = setup(() => new Promise(resolve => { release = resolve }))
    const read = response(); const pending = route.handler({ method: 'GET' }, read, owner)
    expect(read.status).toBe(0); expect(snapshot).not.toHaveBeenCalled()
    release(); await pending; expect(read.status).toBe(200); expect(snapshot).toHaveBeenCalledOnce()
  })
  it('reports failed initialization explicitly instead of claiming an empty saved model', async () => {
    const { route, snapshot } = setup(async () => { throw new Error('corrupt storage') })
    const read = response(); await route.handler({ method: 'GET' }, read, owner)
    expect(read.status).toBe(503); expect(JSON.parse(read.body)).toMatchObject({ ok: false, error: { message: expect.any(String) } })
    expect(snapshot).not.toHaveBeenCalled()
  })
})
