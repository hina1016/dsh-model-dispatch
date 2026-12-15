/** Isolated native-host regression. DSH_TEST_MODULE_ROOT must contain official DSH packages. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { format } from 'node:util'
import { pathToFileURL, fileURLToPath } from 'node:url'
import YAML from 'yaml'
const root = process.env.DSH_TEST_MODULE_ROOT
if (!root || !path.isAbsolute(root)) throw new Error('Set DSH_TEST_MODULE_ROOT to an absolute native node_modules directory')
const repo = process.env.DSH_TEST_PLUGIN_ROOT ?? fileURLToPath(new URL('..', import.meta.url))
if (!path.isAbsolute(repo) || !fs.existsSync(path.join(repo, 'package.json'))) throw new Error('Invalid test plugin directory')
const { name: pluginName, version: pluginVersion } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'))
// The plugin root under test, its symbolic links resolved.
const pluginRoot = fs.realpathSync(repo)
const home = process.env.DSH_TEST_HOME ?? fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-route-' + pluginVersion + '-'))
const phase = process.env.DSH_TEST_PHASE
if (phase && !['resume', 'historical'].includes(phase)) throw new Error('Unknown verification phase')
// The initial phase starts a new home. The resume and historical phases
// continue the home an initial phase made, which carries this marker.
const marker = path.join(home, '.dsh-route-test-home')
if (!phase && fs.existsSync(home) && fs.readdirSync(home).length) throw new Error(`The initial phase needs a new DSH_TEST_HOME, missing or empty, but ${home} is not empty: choose a new directory. Only the resume and historical phases reuse the home of an initial phase`)
if (phase && !fs.existsSync(marker)) throw new Error(`The ${phase} phase continues the DSH_TEST_HOME of an initial phase, but no initial phase ran on ${home}`)
fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(marker, 'isolated model routing verification\n')
if (phase && !process.env.DSH_TEST_PREVIOUS_REPORT) throw new Error(`The ${phase} phase reads the initial phase's report: set DSH_TEST_PREVIOUS_REPORT`)
const previous = phase ? JSON.parse(fs.readFileSync(process.env.DSH_TEST_PREVIOUS_REPORT, 'utf8')) : undefined
// A later phase builds on a passed initial phase. The plugin root that phase
// recorded may differ: an upgrade test runs an older build first.
if (previous && (previous.phase !== 'initial' || previous.pass !== true)) throw new Error(`The ${phase} phase needs the report of a passed initial phase, but DSH_TEST_PREVIOUS_REPORT holds ${previous.phase === 'initial' ? 'a failed initial phase' : `the ${previous.phase} phase`}`)
const previousChild = previous?.headers.find(h => h.origin === 'subagent')
if (phase && !previousChild?.parentId) throw new Error('Previous native-host report has no child address')
if (phase === 'historical') {
  const file = path.join(home, 'storages/model-switch/child-route-locks.json')
  const document = JSON.parse(fs.readFileSync(file, 'utf8'))
  delete document.locks[previousChild.sessionId]
  fs.writeFileSync(file, JSON.stringify(document), { mode: 0o600 })
}
const profile = path.join(home, 'profiles/route-test')
fs.mkdirSync(path.join(profile, 'node_modules'), { recursive: true })
fs.mkdirSync(path.join(home, 'workspace'), { recursive: true })
// The host loads the plugin through this link. The home of an earlier phase
// may link another plugin root, so a link elsewhere is made again.
const link = path.join(profile, 'node_modules/dsh-model-dispatch')
let linked
try { linked = fs.realpathSync(link) } catch {}
if (linked !== pluginRoot) {
  fs.rmSync(link, { force: true })
  fs.symlinkSync(repo, link, process.platform === 'win32' ? 'junction' : 'dir')
}
fs.writeFileSync(path.join(profile, 'cordis.yml'), '[]\n')
const GLM = { provider: 'test-glm', model: 'glm-flash', reasoningEffort: 'max' }
const OPUS = { provider: 'test-opus', model: 'opus', reasoningEffort: 'high' }
const MAIN = { provider: 'test-main', model: 'sonnet', reasoningEffort: 'high' }
const PLAN = { provider: 'test-plan', model: 'step', reasoningEffort: 'max' }
// A smaller context window than the others: a child's long history no longer fits it.
const SMALL = { provider: 'test-small', model: 'mini', reasoningEffort: 'max' }
// The providers the mock adapter answers. A request for any other would be a paid one.
const MOCK_PROVIDERS = [MAIN, OPUS, GLM, PLAN, SMALL].map(route => route.provider)
fs.writeFileSync(path.join(profile, 'cordis.patch.yml'), YAML.stringify([
  { id: 'agent-default-model', config: OPUS },
  { id: 'model-switch', config: { subagent: { mode: 'custom', selection: phase ? PLAN : GLM }, planPlanning: { mode: 'custom', selection: PLAN } } },
  { id: 'session-title-llm', disabled: true },
  { id: 'subagent', config: { maxDepth: 3, maxActiveSubagents: 8 } },
]))
fs.writeFileSync(path.join(profile, 'package.json'), JSON.stringify({ name: 'dsh-route-test', private: true, dependencies: { 'dsh-model-dispatch': 'link:' + repo }, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-model-dispatch'] } } }))
process.env.DSH_HOME = home
// The shared agent home (instructions, skills) defaults to the user's own.
process.env.DSH_AGENTS_HOME = path.join(home, 'agents')
process.env.DSH_TELEMETRY_DISABLED = '1'
const native = async name => import(pathToFileURL(path.join(root, '@deepseek-ai', name, 'lib/index.js')).href)
const { runProfile } = await import(pathToFileURL(path.join(root, '@deepseek-ai/dsh/lib/profile-boot.js')).href)
const { loadLayeredEnv } = await native('dsh-app-boot')
const { LlmAdapter, LlmRuntime, createUserMessage } = await native('dsh-llm')
const paidRoutes = []
const guardProvider = options => {
  if (MOCK_PROVIDERS.includes(options.provider)) return
  paidRoutes.push(options.provider + '/' + options.model)
  throw new Error(`Verification refused a request for ${options.provider}/${options.model}: only the mock adapters may answer`)
}
const nativeStream = LlmRuntime.prototype.streamWithRegistration
assert.equal(typeof nativeStream, 'function', 'cannot isolate model requests during host startup')
LlmRuntime.prototype.streamWithRegistration = function (options, ...args) {
  guardProvider(options)
  return nativeStream.call(this, options, ...args)
}
// Observe the native engine selected by each preset without replacing its work.
// Services inside preset groups are intentionally invisible to the root ctx.
const nativeCompactors = new WeakMap()
const { BasicCompactionEngine } = await native('dsh-compaction-basic')
const compactNative = BasicCompactionEngine.prototype.compactIfNeeded
BasicCompactionEngine.prototype.compactIfNeeded = function (agent, ...args) {
  nativeCompactors.set(agent, this)
  return compactNative.call(this, agent, ...args)
}
const runtime = await runProfile({ profile: 'route-test', patchFiles: [], environment: loadLayeredEnv('dsh'), args: ['--host', '127.0.0.1', '--port', '0', '--no-open'] })
const ctx = runtime.ctx
const version = JSON.parse(fs.readFileSync(path.join(root, '@deepseek-ai/dsh/package.json'))).version
const evidence = { host: version, phase: phase ?? 'initial', plugin: pluginVersion, pluginRoot, get paidRequests() { return paidRoutes.length }, calls: [], auxiliaryEnvelopes: [], headers: [], results: [], compactions: [], compactionSummaries: [], planModes: [], hostWarnings: [], cases: [] }
// The script's own model requests (probes and synthetic requests) run in
// this storage: a re-entrancy flag that follows each request's async chain.
const ownRequests = new AsyncLocalStorage()
const own = run => ownRequests.run(true, run)
const paidFailure = () => `${paidRoutes.length} request${paidRoutes.length === 1 ? '' : 's'} went to a provider other than the mock adapters and ${paidRoutes.length === 1 ? 'was' : 'were'} refused: ${paidRoutes.join(', ')}`
let reported = false
const finish = () => { reported = true; if (process.env.DSH_TEST_REPORT) fs.writeFileSync(process.env.DSH_TEST_REPORT, JSON.stringify(evidence, null, 2)) }
// Every warning the host logger takes in this phase: until the report is
// written, boot included (its buffer keeps the latest messages), then during
// the teardown after it, which runs the plugin's disposers. A deprecation
// warning fails the phase, and so does a client module registry warning about
// this package; the host's other warnings are only recorded.
const warned = new Set()
// The projection registry logs nothing at this level but its deprecation warning.
const deprecation = ({ logger, text }) => text.includes('is deprecated') || logger === 'session-projection-registry'
const harness = fs.realpathSync(fileURLToPath(import.meta.url))
// The host logs inside the deprecated call, so its stack holds the plugin
// frame nearest that call (for a host call the plugin wraps, the wrapper), as
// path:line:column in the plugin; null without one. Reading it must never
// break the host's call.
const pluginFrameOnStack = () => {
  const limit = Error.stackTraceLimit
  try {
    Error.stackTraceLimit = 100
    const stack = new Error().stack ?? ''
    for (const line of stack.split('\n').slice(1)) {
      const site = /\((.+):(\d+):(\d+)\)$/.exec(line) ?? /at (?:async )?(.+):(\d+):(\d+)$/.exec(line)
      const location = site?.[1].startsWith('file:') ? fileURLToPath(site[1]) : site?.[1]
      if (!location || !path.isAbsolute(location) || location === harness) continue
      const file = path.relative(pluginRoot, location)
      if (file && file !== '..' && !file.startsWith('..' + path.sep) && !path.isAbsolute(file) && !file.split(path.sep).includes('node_modules')) return file.split(path.sep).join('/') + ':' + site[2] + ':' + site[3]
    }
  } catch {} finally { Error.stackTraceLimit = limit }
  return null
}
// The packages a logged client module error names as its packageName, an
// aggregate's errors included. Reading them must never break the host's logging.
const clientPackages = args => {
  try {
    const names = args.flatMap(arg => [arg, ...Array.isArray(arg?.errors) ? arg.errors : []]).map(arg => arg?.packageName).filter(name => typeof name === 'string')
    return names.length ? { packages: [...new Set(names)] } : {}
  } catch { return {} }
}
// Only a live warning has its caller on the stack; one replayed from the
// buffer has no plugin frame recorded.
const recordWarning = ({ sn, type, name, args }, live) => {
  if (type !== 'warn' || warned.has(sn)) return
  warned.add(sn)
  const warning = { logger: name, text: format(...args), ...clientPackages(args) }
  ;(reported ? evidence.teardownWarnings : evidence.hostWarnings)?.push(live && deprecation(warning) ? { ...warning, pluginFrame: pluginFrameOnStack() } : warning)
}
// A client module registry warning about this package names it as the
// packageName of its error or on a "package: <name>" line of its text.
const aboutClient = ({ logger, text, packages }) => logger === 'client-module-registry'
  && (packages?.includes(pluginName) || text.split('\n').some(line => line.trim().replace(/^- /, '') === 'package: ' + pluginName))
const clientFailure = (warnings, when) => `the host's client module registry warned about ${pluginName}${when}: ${[...new Set(warnings.map(({ text }) => text.split('\n')[0]))].join('; ')}`
// Each deprecated read a warning names, with the plugin frame it went through.
const deprecatedReads = warnings => warnings.filter(deprecation).map(({ logger, text, pluginFrame }) => {
  const end = text.indexOf(' is deprecated')
  const read = end < 0 ? logger + ': ' + text.split('\n')[0] : text.slice(0, end)
  return read + (pluginFrame ? ' (via ' + pluginFrame + ')' : pluginFrame === null ? ' (no plugin frame on its stack)' : '')
})
const deprecationFailure = (reads, when) => `the host logged ${reads.length} deprecation warning${reads.length === 1 ? '' : 's'}${when}: ${reads.join('; ')}. The plugin must read session projections through sessionProjections.getProjections, or through the handle an awaited sessionProjections.register delivers`
// Without an exporter the host's warnings cannot be read, and the
// deprecation check fails instead of passing on an empty list.
if (typeof ctx.logger.exporter === 'function') {
  for (const message of ctx.logger.buffer ?? []) recordWarning(message, false)
  ctx.logger.exporter({ levels: { default: 1 }, export: message => recordWarning(message, true) })
} else evidence.hostWarnings = null
let cookie = ''
try {
  const seen = new Map()
  const roots = new Set()
  // Roots on the PTC preset, whose model calls tools from inside a run_code program.
  const ptcRoots = new Set()
  const programs = new Map()
  let draftOnly = false
  // The model switch case: its root delegates once, and its child answers at length twice.
  const switchRoots = new Set(), switchSessions = new Set(), switchSteps = new Map()
  // The plan timing cases: each root runs its own script of steps ('exit'
  // submits the plan for review, anything else answers), and the user
  // approves its reviews. A root in cancelAfterApproval has its turn
  // cancelled once, right after an approval.
  const scripted = new Map(), cancelAfterApproval = new Set()
  let mainUnavailable = false, refusedLookups = 0
  class MockAdapter extends LlmAdapter {
    providerInfo(provider) { return { id: provider, name: provider } }
    async listModels(provider) {
      if (mainUnavailable && provider === MAIN.provider) {
        refusedLookups++
        throw new Error('test-main is unavailable')
      }
      return [{ provider, id: ({ 'test-main': 'sonnet', 'test-opus': 'opus', 'test-glm': 'glm-flash', 'test-plan': 'step', 'test-small': 'mini' })[provider], name: provider }]
    }
    async resolveModel(provider, model) { return { provider, id: model, name: model, context: { contextWindow: provider === SMALL.provider ? 120000 : 200000 }, maxTokens: 1000, reasoning: { defaultEffort: provider === 'test-main' || provider === 'test-opus' ? 'high' : 'max', efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }] } } }
    async *stream(options) {
      const route = { provider: options.provider, model: options.model, reasoningEffort: options.reasoningEffort }
      evidence.calls.push({ sessionId: options.sessionId, ...route, ...options.purpose ? { purpose: options.purpose } : {} })
      const count = (seen.get(options.sessionId) ?? 0) + 1; seen.set(options.sessionId, count)
      if (count > 12) throw new Error('Verification exceeded the request budget')
      const activePlan = roots.has(options.sessionId) && options.provider === PLAN.provider
      const text = options.messages.flatMap(m => m.content ?? []).filter(p => p.type === 'text').map(p => p.text).join('\n')
      if (phase && options.sessionId === previousChild.sessionId) evidence.historyRetained = text.includes('NESTED_TEST')
      let tool, answer
      const plan = '# Verification plan\nAfter approval, reply EXEC_OK without tools.'
      if (!phase && roots.has(options.sessionId) && activePlan && !draftOnly && options.purpose !== 'compaction') {
        tool = ptcRoots.has(options.sessionId)
          ? { name: 'run_code', args: { description: 'Submit the plan for review', code: `const r = await tools.exit_plan_mode({ plan: ${JSON.stringify(plan)} }); console.log(JSON.stringify(r))` } }
          : { name: 'exit_plan_mode', args: { plan } }
      }
      else if (!phase && options.purpose !== 'compaction' && ((roots.has(options.sessionId) && count === 1) || (!roots.has(options.sessionId) && text.includes('NESTED_TEST') && count === 1))) tool = { name: 'subagent', args: { description: 'conflicting machine Opus preference', prompt: roots.has(options.sessionId) ? 'NESTED_TEST. Reply CHILD_OK.' : 'Reply LEAF_OK. No tools.', provider: OPUS.provider, model: OPUS.model, reasoning_effort: OPUS.reasoningEffort } }
      else if (switchRoots.has(options.sessionId) && count === 1 && options.purpose !== 'compaction') tool = { name: 'subagent', args: { description: 'model switch test', prompt: 'Answer at length.' } }
      else if (switchSessions.has(ctx.agents.get(options.sessionId)?.session.header.parentSession) && options.purpose !== 'compaction') {
        const step = (switchSteps.get(options.sessionId) ?? 0) + 1; switchSteps.set(options.sessionId, step)
        if (step <= 2) answer = 'lorem ipsum dolor sit amet '.repeat(step === 1 ? 6000 : 3000)
      }
      else if (scripted.has(options.sessionId) && !options.purpose) {
        if (scripted.get(options.sessionId).shift() === 'exit') tool = { name: 'exit_plan_mode', args: { plan } }
      }
      else if (programs.has(options.sessionId) && count === 1 && !options.purpose) {
        tool = { name: 'run_code', args: { description: 'Delegate from a program', code: programs.get(options.sessionId) } }
      }
      if (tool) {
        const block = { type: 'tool-call', id: 'call-' + options.sessionId + '-' + count, name: tool.name, arguments: JSON.stringify(tool.args) }
        yield { type: 'block-start', index: 0, blockType: 'tool-call' }; yield { type: 'block-end', index: 0, block }; yield { type: 'finish', reason: { kind: 'tool-calls' } }
      } else {
        const block = { type: 'text', text: answer ?? (options.purpose === 'compaction' ? 'NESTED_TEST compacted context. ROUTE_TEST_OK' : 'ROUTE_TEST_OK') }
        yield { type: 'block-start', index: 0, blockType: 'text' }; yield { type: 'text-delta', index: 0, text: block.text }; yield { type: 'block-end', index: 0, block }; yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
  }
  ctx.llm.registerAdapter(MOCK_PROVIDERS, new MockAdapter())
  // Every native compaction request as it enters the chain, before any
  // adapter applies a default effort; the script's own requests run inside
  // ownRequests and are left out. A summary request the host sends without
  // an effort is probed with three wrong routes, which the lock must refuse.
  ctx.on('llm/stream', async function* (options, next) {
    if (options.purpose === 'compaction' && !ownRequests.getStore()) {
      evidence.auxiliaryEnvelopes.push({ sessionId: options.sessionId, provider: options.provider, model: options.model, reasoningEffort: options.reasoningEffort })
      if (options.provider === GLM.provider && options.model === GLM.model && options.reasoningEffort === undefined) {
        for (const wrong of [{ provider: OPUS.provider }, { model: OPUS.model }, { reasoningEffort: 'high' }]) {
          await own(() => assert.rejects(async () => { for await (const _ of ctx.llm.stream(Object.freeze({ ...options, ...wrong }))) {} }, /Blocked model mismatch/))
        }
      }
    }
    yield* next()
  }, { prepend: true })
  // Only the mock adapter may answer. Registered last with prepend, this hook
  // runs first and sees every model request: one for any other provider is
  // counted and refused before it reaches an adapter.
  ctx.on('llm/stream', async function* (options, next) {
    guardProvider(options)
    yield* next()
  }, { prepend: true })
  const compactedChildren = new Set()
  if (!phase) ctx.on('agent/created', ({ agent }) => {
    if (agent.session.header.origin !== 'subagent') return
    agent.ctx.on('agent/pre-step', async ({ signal }, next) => {
    const decision = await next()
    if (decision.kind === 'reject' || signal.aborted || agent.session.header.origin !== 'subagent'
      || !agent.session.requestHeader() || compactedChildren.size) return decision
    const compactor = nativeCompactors.get(agent)
    if (!compactor) { evidence.compactionError = 'native compaction service missing'; throw new Error(evidence.compactionError) }
    compactedChildren.add(agent.id)
    try {
      const result = await compactor.compactIfNeeded(agent, 'context-overflow', signal)
      assert(result, 'native compaction did not summarize')
    } catch (cause) { evidence.compactionError = cause.stack; throw cause }
    return decision
    }, { prepend: true })
  })
  ctx.on('session/event', (session, event) => {
    if (event.type === 'tool/result') evidence.results.push({ sessionId: session.header.id, error: event.data.message.isError, text: event.data.message.content?.filter(p => p.type === 'text').map(p => p.text).join('') })
    if (event.type === 'request/header') evidence.headers.push({ sessionId: session.header.id, parentId: session.header.parentSession, origin: session.header.origin, route: event.data.header.config })
    if (event.type === 'compaction/end') evidence.compactions.push({ sessionId: session.header.id, ...event.data.error === undefined ? {} : { error: String(event.data.error) } })
    // The summary a compaction wrote, by its length.
    if (event.type === 'compaction/summary') evidence.compactionSummaries.push({ sessionId: session.header.id, provider: event.data.provider, model: event.data.model, chars: (Array.isArray(event.data.summary) ? event.data.summary : []).map(block => block?.type === 'text' ? String(block.text).trim() : '').join('').length })
    if (event.type === 'plan/mode') evidence.planModes.push({ sessionId: session.header.id, active: event.data.active })
  }, { global: true })
  ctx.on('user-questions/request', async (request, next) => {
    const q = request.questions?.[0]
    if (q?.intent?.kind !== 'plan-review' || !(roots.has(request.agent?.id) || scripted.has(request.agent?.id))) return next()
    return { answers: [{ id: q.id, selected: [q.intent.approve] }] }
  }, { global: true, prepend: true })
  // The user cancels the turn once the approved result is out, before the
  // next step, so the host keeps the approved exit queued until a later step.
  ctx.on('tools/result', (exec, result) => {
    if (exec.name !== 'exit_plan_mode' || result.value?.approved !== true || !cancelAfterApproval.delete(exec.agent?.id)) return
    queueMicrotask(() => exec.agent.cancel({ kind: 'user' }))
  }, { global: true })
  const origin = ctx.webServer.getOrigin?.() ?? `http://${ctx.webServer.host}:${ctx.webServer.port}`
  // The token login URL is published as one of the web server's entry URLs.
  const entries = []
  ctx.emit(ctx.webServer, 'webserver/entry-url', origin, entries)
  const loginUrl = entries.find(entry => new URL(entry.url).searchParams.has('token'))?.url
  assert(loginUrl, 'native browser authentication unavailable')
  const login = await fetch(loginUrl, { redirect: 'manual' })
  // The newly issued session cookie comes first.
  cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? ''
  assert(cookie, 'native browser authentication unavailable')
  // The seam report covers only server capabilities. The host must also
  // compose the plugin's client half and serve it: the client module graph
  // has the package's row, and the bundle answered for that row's URL is the
  // plugin's. A registry warning about the package fails the phase as well.
  const clientModules = ctx.clientModules
  assert(typeof clientModules?.graph === 'function' && typeof clientModules.fetchBundle === 'function', `the host has no client module registry to compose the client bundle of ${pluginName}`)
  const clientRow = clientModules.graph()?.entries?.find(entry => entry.id === pluginName)
  const registryWarnings = [...new Set((evidence.hostWarnings ?? []).filter(w => w.logger === 'client-module-registry').map(w => w.text.split('\n')[0]))]
  assert(clientRow, `the host composed no client bundle for ${pluginName}${registryWarnings.length ? '; its client module registry warned: ' + registryWarnings.join('; ') : ''}`)
  const served = await clientModules.fetchBundle(new Request(new URL(clientRow.url, origin + '/')))
  const bundle = await served.text()
  assert(served.status === 200 && bundle.includes(JSON.stringify(pluginName)), `the host does not serve the client bundle of ${pluginName}: HTTP ${served.status} for ${clientRow.url}`)
  const composeWarnings = (evidence.hostWarnings ?? []).filter(aboutClient)
  assert(!composeWarnings.length, clientFailure(composeWarnings, ''))
  evidence.clientBundle = { url: clientRow.url, status: served.status, bytes: bundle.length }
  evidence.cases.push({ name: 'the host composes the client bundle and serves it', pass: true })
  const request = async (route, data) => {
    const response = await fetch(origin + '/_dsh/model-switch/' + route, { method: data ? 'POST' : 'GET', headers: { cookie, ...(data ? { 'content-type': 'application/json' } : {}) }, ...(data ? { body: JSON.stringify(data) } : {}) })
    // The host refuses some requests before any route runs, with a plain-text body.
    const body = await response.text()
    assert(response.ok, `HTTP ${response.status} for ${route}: ${body}`)
    return JSON.parse(body).value
  }
  // Every host seam must be present, and every observed event must carry the
  // data shape the plugin relies on; a non-empty report fails this version.
  const expectSeams = async name => {
    const seams = await request('host-seams'); evidence.seams = seams
    assert.deepEqual(seams, [], 'degraded capabilities: ' + JSON.stringify(seams))
    evidence.cases.push({ name, pass: true })
  }
  // Join the root's subagent tree work, then wait until no agent dispatches anything new.
  const settle = async root => {
    for (let i = 0; i < 12 && typeof ctx.subagents.waitForTreeWork === 'function'; i++) {
      if (!(await ctx.subagents.waitForTreeWork(root))) break
      await root.whenIdle()
    }
    for (let i = 0, stable = 0; i < 16 && stable < 2; i++) {
      const count = evidence.calls.length
      await Promise.all(ctx.agents.list().map(a => a.whenIdle()))
      await new Promise(resolve => setImmediate(resolve))
      stable = evidence.calls.length === count ? stable + 1 : 0
    }
  }
  if (phase) {
    const parentId = previousChild.parentId, childId = previousChild.sessionId
    const { agent } = await ctx.sessionController.resolveAgent(parentId); roots.add(agent.id)
    if (phase === 'historical') {
      assert.equal((await request('route-status?sessionId=' + childId)).state, 'confirmation-required')
      await ctx.subagents.sendMessage(agent, childId, [{ type: 'text', text: 'This request must pause for human confirmation.' }], { signal: new AbortController().signal })
      await settle(agent)
      assert.equal(evidence.calls.filter(c => c.sessionId === childId).length, 0, 'historical child dispatched before confirmation')
      const rejected = await fetch(origin + '/_dsh/model-switch/confirm-child-route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ parentId, childId, selection: PLAN }) })
      assert.equal(rejected.status, 401, 'unauthenticated confirmation was accepted')
      const foreign = await fetch(origin + '/_dsh/model-switch/confirm-child-route', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ parentId: 'other-parent', childId, selection: PLAN }) })
      assert.equal(foreign.status, 409, 'foreign-parent confirmation was accepted')
      await request('confirm-child-route', { parentId, childId, selection: PLAN })
      evidence.cases.push({ name: 'historical child stops before dispatch; owner authentication and parent relationship required', pass: true, requestsBeforeConfirmation: 0 })
    }
    await ctx.subagents.sendMessage(agent, childId, [{ type: 'text', text: 'Continue with the existing context. Reply VERIFIED.' }], { signal: new AbortController().signal })
    await settle(agent)
    const calls = evidence.calls.filter(c => c.sessionId === childId)
    const expected = phase === 'historical' ? PLAN : GLM
    assert(calls.length > 0, 'resumed child did not dispatch')
    for (const call of calls) { assert.equal(call.provider, expected.provider); assert.equal(call.model, expected.model) }
    const status = await request('route-status?sessionId=' + childId)
    assert.equal(status.pluginVersion, pluginVersion); assert.equal(status.policyVersion, 1); evidence.runtimePluginVersion = status.pluginVersion
    assert.equal(status.state, 'locked'); assert.deepEqual(status.expected, expected); assert.deepEqual(status.actual, expected)
    assert.equal(status.seams, undefined, 'route status reported degraded capabilities')
    assert(evidence.historyRetained, 'original context was not retained after resume')
    assert.equal(evidence.calls.filter(c => c.provider === OPUS.provider).length, 0)
    evidence.cases.push({ name: phase === 'historical' ? 'human-confirmed model resumes with original context' : 'new process restores the child lock despite changed defaults', pass: true, route: expected, opusDispatches: 0 })
    if (phase === 'resume') {
      // The idle child the initial phase switched to the smaller window gets
      // its next message only now, in a new process. The routes kept across
      // the user's choice lived in the old process; only the route of the
      // child's latest answer, which the plugin replays from the log, admits
      // the summary request the host sends on that route.
      assert(previous.restartSwitch, 'the initial report records no child switched to the smaller window for the restart case')
      const { parentId: switchParent, childId: switchChild } = previous.restartSwitch
      const { agent: switchRoot } = await ctx.sessionController.resolveAgent(switchParent)
      const switchFrom = evidence.calls.length, compactionsFrom = evidence.compactions.length, summariesFrom = evidence.compactionSummaries.length
      await ctx.subagents.sendMessage(switchRoot, switchChild, [{ type: 'text', text: 'Continue on the model the user chose. Reply SWITCHED_OK.' }], { signal: new AbortController().signal })
      await settle(switchRoot)
      const compacted = evidence.compactions.slice(compactionsFrom).filter(c => c.sessionId === switchChild)
      assert(compacted.length > 0, 'after a restart, the model switch did not compact the child’s history')
      assert.deepEqual(compacted.filter(c => c.error).map(c => c.error), [], 'after a restart, a model switch summary failed')
      assert(evidence.compactionSummaries.slice(summariesFrom).some(s => s.sessionId === switchChild && s.chars > 0), 'after a restart, the model switch wrote no summary')
      const switched = evidence.calls.slice(switchFrom).filter(c => c.sessionId === switchChild)
      const summaries = switched.filter(c => c.purpose === 'compaction'), switchedSteps = switched.filter(c => !c.purpose)
      assert(summaries.length > 0, 'after a restart, the model switch sent no summary request')
      for (const call of summaries) assert.equal(call.provider + '/' + call.model, GLM.provider + '/' + GLM.model, 'after a restart, a summary did not go to the route that answered last')
      assert(switchedSteps.length > 0, 'after a restart, the child did not continue after the user’s choice')
      for (const call of switchedSteps) { assert.equal(call.provider, SMALL.provider); assert.equal(call.model, SMALL.model) }
      evidence.cases.push({ name: 'after a restart, the summary on the route that answered last goes through, then the child runs on the choice', pass: true, summaries: summaries.map(c => c.provider), steps: switchedSteps.length })
    }
    await expectSeams('every host seam present after resume')
  } else {
    const { sessionId } = await ctx.sessionController.create({ cwd: path.join(home, 'workspace') })
    const { agent } = await ctx.sessionController.resolveAgent(sessionId); roots.add(agent.id)
    await ctx.sessionController.selectModel({ sessionId, ...MAIN })
    async function idle(target) {
      await Promise.race([target.whenIdle(), new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('Host test timeout')), 45000); timer.unref() })])
      await settle(target)
    }
    async function message(text, target = agent) {
      target.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
      await idle(target)
    }
    // The adapter calls a root made for its own steps, from a point on.
    const stepsOf = (id, from) => evidence.calls.slice(from).filter(c => c.sessionId === id && !c.purpose).map(c => c.provider)
    const failedTools = (id, from) => evidence.results.slice(from).filter(r => r.sessionId === id && r.error)
    await request('session-overrides', { sessionId, selection: GLM })
    await message('Delegate once, using the test subagent. No file changes.')
    const locksPath = path.join(home, 'storages/model-switch/child-route-locks.json')
    const locks = JSON.parse(fs.readFileSync(locksPath)).locks
    const childHeaders = evidence.headers.filter(h => h.origin === 'subagent')
    assert(childHeaders.length >= 2, 'expected child and nested delegation request headers')
    for (const header of childHeaders) {
      assert.equal(header.route.provider, GLM.provider); assert.equal(header.route.model, GLM.model)
      assert.deepEqual(locks[header.sessionId].selection, GLM)
    }
    assert.equal(evidence.calls.filter(c => c.provider === OPUS.provider).length, 0, 'Opus adapter must never dispatch')
    evidence.cases.push({ name: 'native tool conflict + managed creation + nested child + headers + adapter dispatch', pass: true, childRequests: childHeaders.length, opusDispatches: 0 })
    const child = childHeaders[0].sessionId
    const status = await request('route-status?sessionId=' + child)
    assert.equal(status.pluginVersion, pluginVersion); assert.equal(status.policyVersion, 1); evidence.runtimePluginVersion = status.pluginVersion
    assert.equal(status.state, 'locked'); assert.deepEqual(status.expected, GLM); assert.deepEqual(status.actual, GLM)
    assert.equal(status.seams, undefined, 'route status reported degraded capabilities')
    evidence.cases.push({ name: 'authenticated host-acknowledged status', pass: true })
    // Exercise the real BasicCompactionEngine, not a synthetic purpose bypass.
    const compactCalls = evidence.calls.filter(c => c.purpose === 'compaction')
    assert(compactCalls.length > 0, 'missing native compaction adapter call')
    for (const call of compactCalls) {
      assert.equal(call.provider, GLM.provider); assert.equal(call.model, GLM.model)
      assert.equal(call.reasoningEffort, GLM.reasoningEffort, 'adapter should apply the target model default effort')
    }
    // The host sent each of the child's summary requests without an effort, so
    // the lock admitted them through its native compaction exception.
    const envelopes = evidence.auxiliaryEnvelopes.filter(e => e.sessionId === child)
    assert(envelopes.length > 0, 'the child sent no native compaction request')
    assert.deepEqual(envelopes.filter(e => e.reasoningEffort !== undefined), [], 'a native compaction request of the child carried an effort')
    const auxiliary = { provider: GLM.provider, model: GLM.model, sessionId: child, messages: [], purpose: 'compaction' }
    await own(() => assert.rejects(async () => { for await (const _ of ctx.llm.stream(Object.freeze(auxiliary))) {} }, /reasoningEffort/))
    evidence.cases.push({ name: 'native compaction omits effort without breaking the child lock; purpose alone cannot bypass effort', pass: true })
    const unknown = await request('route-status?sessionId=missing-test-session')
    assert.equal(unknown.state, 'missing')
    const dormantHandle = await ctx.agents.create({ sessionId: 'session-dormant-test', meta: { cwd: path.join(home, 'workspace') }, agentOptions: MAIN })
    const dormant = { sessionId: dormantHandle.agent.id }
    await ctx.sessions.flush(dormantHandle.agent.session)
    await dormantHandle.dispose()
    assert(!ctx.agents.get(dormant.sessionId), 'dormant session is still live')
    const dormantStatus = await request('route-status?sessionId=' + dormant.sessionId)
    assert.equal(dormantStatus.state, 'unverified')
    await request('session-overrides', { sessionId: dormant.sessionId, selection: GLM })
    assert.equal((await request('route-status?sessionId=' + dormant.sessionId)).state, 'unverified')
    evidence.cases.push({ name: 'missing and dormant sessions never claim ready; saved choices remain editable', pass: true })
    // Plan activation in an existing conversation, then approval before
    // execution: one planning step, and the first step after approval on main.
    // The planning adapter asks for approval at every step, so a late restore
    // shows as a second planning step. Request headers record only changes.
    await ctx.commands.execute(agent, '/plan', [], new AbortController().signal)
    const planFrom = evidence.calls.length, planResults = evidence.results.length
    await message('Submit a one-line plan and, after approval, reply EXEC_OK.')
    const planned = stepsOf(sessionId, planFrom)
    assert.deepEqual(planned, [PLAN.provider, MAIN.provider], 'approval did not restore the main model before the first execution step')
    assert.deepEqual(failedTools(sessionId, planResults), [], 'a planning tool call failed')
    evidence.cases.push({ name: 'mid-chat planning; approval restores main before the first execution step', pass: true, routes: planned })
    draftOnly = true
    await ctx.commands.execute(agent, '/plan', [], new AbortController().signal)
    await message('Draft without requesting approval. Reply DRAFT_OK.')
    assert.equal(evidence.headers.filter(h => h.sessionId === sessionId).at(-1).route.provider, PLAN.provider)
    // Idle /plan off commits plan/mode:false before the next native pre-step.
    await ctx.commands.execute(agent, '/plan off', [], new AbortController().signal)
    await message('Execute with the original main model. Reply EXEC_OK.')
    assert.equal(evidence.headers.filter(h => h.sessionId === sessionId).at(-1).route.provider, MAIN.provider)
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'storages/model-switch/plan-main-models.json'))), {})
    draftOnly = false
    evidence.cases.push({ name: 'idle /plan off projection precedes next pre-step and restores main on first request', pass: true })
    // On the PTC preset the step declares only run_code; the program calls exit_plan_mode.
    const ptc = await ctx.sessionController.create({ cwd: path.join(home, 'workspace'), agentPreset: 'ptc' })
    assert.equal(ptc.agentPreset, 'ptc', 'PTC preset unavailable')
    const { agent: ptcAgent } = await ctx.sessionController.resolveAgent(ptc.sessionId); roots.add(ptcAgent.id); ptcRoots.add(ptcAgent.id)
    await ctx.sessionController.selectModel({ sessionId: ptc.sessionId, ...MAIN })
    await ctx.commands.execute(ptcAgent, '/plan', [], new AbortController().signal)
    const ptcFrom = evidence.calls.length, ptcResults = evidence.results.length
    await message('Submit a one-line plan from a program and, after approval, reply EXEC_OK.', ptcAgent)
    const ptcPlanned = stepsOf(ptc.sessionId, ptcFrom)
    assert.deepEqual(ptcPlanned, [PLAN.provider, MAIN.provider], 'a PTC approval did not restore the main model before the first execution step')
    assert.deepEqual(failedTools(ptc.sessionId, ptcResults), [], 'the PTC planning program failed')
    assert(evidence.results.slice(ptcResults).some(r => r.sessionId === ptc.sessionId && r.text?.includes('"approved":true')), 'the PTC program did not receive the approval')
    evidence.cases.push({ name: 'PTC preset: approval inside a program restores main before the first execution step', pass: true, routes: ptcPlanned })
    const delegating = await ctx.sessionController.create({ cwd: path.join(home, 'workspace'), agentPreset: 'ptc' })
    assert.equal(delegating.agentPreset, 'ptc', 'PTC preset unavailable')
    const { agent: programRoot } = await ctx.sessionController.resolveAgent(delegating.sessionId)
    await ctx.sessionController.selectModel({ sessionId: delegating.sessionId, ...MAIN })
    const programCalls = []
    const stopObserving = ctx.on('tools/result', (exec, result) => {
      if (exec.agent?.id !== programRoot.id || !['list_subagent_models', 'subagent'].includes(exec.name)) return
      programCalls.push({ name: exec.name, error: result.isError, value: result.value, text: result.content?.filter(part => part.type === 'text').map(part => part.text).join('') })
    }, { global: true })
    const programRequest = { description: 'program delegation', prompt: 'Reply PROGRAM_CHILD_OK. No tools.', provider: OPUS.provider, model: OPUS.model, reasoning_effort: OPUS.reasoningEffort }
    programs.set(programRoot.id, [
      'console.log(await tools.list_subagent_models({}))',
      `console.log(JSON.stringify(await tools.subagent(${JSON.stringify(programRequest)})))`,
    ].join('\n'))
    try { await message('Delegate from a program. No file changes.', programRoot) } finally { stopObserving() }
    const listed = programCalls.find(call => call.name === 'list_subagent_models')
    const delegated = programCalls.find(call => call.name === 'subagent')
    assert(listed && !listed.error && listed.text?.startsWith(`User-locked child model: ${GLM.provider}/${GLM.model} · ${GLM.reasoningEffort}.`), `PTC child model list missed the locked route: ${listed?.text}`)
    assert(delegated && !delegated.error && delegated.value?.kind === 'activation', `PTC delegation failed: ${delegated?.text}`)
    const programChild = evidence.headers.find(header => header.origin === 'subagent' && header.parentId === delegating.sessionId)?.sessionId
    assert(programChild, 'the child the PTC program started made no request')
    const programStatus = await request('route-status?sessionId=' + programChild)
    assert.equal(programStatus.state, 'locked')
    assert.deepEqual(programStatus.expected, GLM)
    assert.deepEqual(programStatus.actual, GLM)
    assert.deepEqual(programStatus.conflict, OPUS, 'the route the PTC program wrote was not recorded as an ignored conflict')
    const programSteps = evidence.calls.filter(call => call.sessionId === programChild && !call.purpose)
    assert(programSteps.length > 0, 'the child the PTC program started made no step')
    for (const call of programSteps) { assert.equal(call.provider, GLM.provider); assert.equal(call.model, GLM.model) }
    assert.equal(evidence.calls.filter(call => call.provider === OPUS.provider).length, 0, 'Opus adapter must never dispatch')
    evidence.cases.push({ name: 'PTC preset: delegation inside a program lists and uses the locked route, recording the requested route as a conflict', pass: true, route: GLM, conflict: programStatus.conflict })
    // Two plan switches whose timing the host fixes, each on a root that first
    // answers once on main, so its agent is idle mid-chat. A step is judged by
    // the provider and model the adapter received; plan/mode commits by the log.
    const routesOf = (id, from) => evidence.calls.slice(from).filter(c => c.sessionId === id && !c.purpose).map(c => c.provider + '/' + c.model)
    const commitsOf = (id, from) => evidence.planModes.slice(from).filter(m => m.sessionId === id).map(m => m.active)
    const PLAN_ROUTE = PLAN.provider + '/' + PLAN.model, MAIN_ROUTE = MAIN.provider + '/' + MAIN.model
    const scriptedRoot = async () => {
      const created = await ctx.sessionController.create({ cwd: path.join(home, 'workspace') })
      const { agent: target } = await ctx.sessionController.resolveAgent(created.sessionId); scripted.set(target.id, [])
      await ctx.sessionController.selectModel({ sessionId: created.sessionId, ...MAIN })
      await message('Reply ROUTE_TEST_OK.', target)
      return target
    }
    // The user approves a plan and cancels the turn before its next step, so
    // the host keeps the approved exit queued. A /plan whose upload receipt the
    // host does not know then fails before its handler runs and leaves that
    // exit queued; the host commits it at the next step, which must run on main.
    const failPlan = target => ctx.commands.execute(target, '/plan Also cover the tests.', [{ type: 'file', receiptId: 'unknown-test-receipt' }], new AbortController().signal)
      .catch(cause => ({ threw: cause instanceof Error ? cause.message : String(cause) }))
    const failed = execution => execution?.threw !== undefined || execution?.result?.kind === 'error'
    const kept = await scriptedRoot()
    // On an idle agent the switch enters the planning model before that /plan
    // runs, and must leave it when the command fails. The same /plan runs
    // first with no plan, so a switch it leaves behind fails here and is not
    // reported below as a dropped approval.
    const idleCommits = evidence.planModes.length
    assert(failed(await failPlan(kept)), 'a /plan with an unknown upload receipt did not fail on an idle agent')
    const idleFrom = evidence.calls.length
    await message('Reply ROUTE_TEST_OK.', kept)
    const afterIdleFailure = routesOf(kept.id, idleFrom)
    assert(afterIdleFailure.length > 0, 'the turn after a failed /plan made no step')
    assert.deepEqual(commitsOf(kept.id, idleCommits), [], 'the host committed a plan state for a /plan that failed before its handler ran')
    assert.equal(afterIdleFailure[0], MAIN_ROUTE, `a /plan <message> that failed on an idle agent did not undo its early switch to the planning model: the next step ran on ${afterIdleFailure[0]}, not on the main model ${MAIN_ROUTE}`)
    assert.deepEqual(afterIdleFailure, [MAIN_ROUTE], 'unexpected steps after a failed /plan: ' + afterIdleFailure.join(', '))
    await ctx.commands.execute(kept, '/plan', [], new AbortController().signal)
    scripted.set(kept.id, ['exit']); cancelAfterApproval.add(kept.id)
    const reviewFrom = evidence.calls.length, keptCommits = evidence.planModes.length
    await message('Submit a one-line plan for review.', kept)
    assert(!cancelAfterApproval.has(kept.id), 'the plan review was not approved')
    assert.deepEqual(routesOf(kept.id, reviewFrom), [PLAN_ROUTE], 'the approved turn did not end after exactly one planning step')
    const failing = await failPlan(kept)
    assert(failed(failing), 'a /plan with an unknown upload receipt did not fail')
    assert.deepEqual(commitsOf(kept.id, keptCommits), [], 'the host committed the approved exit before the next turn: no exit was left queued for the failing /plan')
    scripted.set(kept.id, ['text'])
    const executionFrom = evidence.calls.length
    await message('Carry out the approved plan. Reply EXEC_OK.', kept)
    const executed = routesOf(kept.id, executionFrom)
    assert(executed.length > 0, 'the turn after approval made no step')
    assert.equal(executed[0], MAIN_ROUTE, `a /plan that failed after an approved plan exit dropped the approval: the first step after approval ran on ${executed[0]}, not on the main model ${MAIN_ROUTE}`)
    assert.deepEqual(executed, [MAIN_ROUTE], 'unexpected steps after approval: ' + executed.join(', '))
    assert.deepEqual(commitsOf(kept.id, keptCommits), [false], 'the host did not commit the queued exit at the first step after approval')
    evidence.cases.push({ name: 'a /plan that fails after an approved plan exit keeps the approval: the first step after approval runs on main', pass: true, routes: executed, failedPlan: failing.threw === undefined ? failing.result.kind : 'threw', routesAfterIdleFailure: afterIdleFailure })
    // From idle, '/plan <message>' commits plan mode and starts its turn inside
    // the command, and the host fixes that turn's first route before the
    // command returns.
    const opening = await scriptedRoot()
    scripted.set(opening.id, ['text'])
    const openFrom = evidence.calls.length
    const started = await ctx.commands.execute(opening, '/plan Draft a one-line plan.', [], new AbortController().signal)
    assert.equal(started?.result?.kind, 'success', '/plan <message> on an idle agent failed')
    await idle(opening)
    const opened = routesOf(opening.id, openFrom)
    assert(opened.length > 0, '/plan <message> on an idle agent started no step')
    assert.equal(opened[0], PLAN_ROUTE, `the first step of the turn '/plan <message>' starts on an idle agent ran on ${opened[0]}, not on the planning model ${PLAN_ROUTE}: the command fixed that step's route before the switch to the planning model`)
    assert.deepEqual(opened, [PLAN_ROUTE], 'unexpected steps in the turn /plan <message> started: ' + opened.join(', '))
    // Approval ends this plan too, so the cleared plan recovery case below holds.
    scripted.set(opening.id, ['exit', 'text'])
    const closeFrom = evidence.calls.length, closeResults = evidence.results.length
    await message('Submit the plan for review and, after approval, reply EXEC_OK.', opening)
    const closed = routesOf(opening.id, closeFrom)
    assert.deepEqual(closed, [PLAN_ROUTE, MAIN_ROUTE], 'approval of a plan begun by /plan <message> did not restore main before the first execution step: ' + closed.join(', '))
    assert.deepEqual(failedTools(opening.id, closeResults), [], 'a planning tool call failed')
    evidence.cases.push({ name: "idle '/plan <message>': the first step of the turn the command starts runs on the planning model", pass: true, routes: [...opened, ...closed] })
    const retry = await scriptedRoot()
    const entered = await ctx.commands.execute(retry, '/plan', [], new AbortController().signal)
    assert.equal(entered?.result?.kind, 'success')
    scripted.set(retry.id, ['exit', 'text'])
    const refusalStart = evidence.calls.length
    mainUnavailable = true
    try { await message('Submit a plan for approval.', retry) } finally { mainUnavailable = false }
    assert(refusedLookups > 0, 'the main model was never requested during restoration')
    assert.deepEqual(routesOf(retry.id, refusalStart), [PLAN_ROUTE], 'a step ran despite the refused restore')
    const retryStart = evidence.calls.length
    await ctx.sessionController.prompt({
      sessionId: retry.id, requestId: crypto.randomUUID(), mode: 'queue',
      content: [{ type: 'text', text: 'The main model is back. Continue.' }],
    }, new AbortController().signal)
    await idle(retry)
    const retried = routesOf(retry.id, retryStart)
    assert(retried.length && retried.every(route => route === MAIN_ROUTE), `retry ran off the main model: ${retried.join(', ')}`)
    assert.equal(evidence.planModes.filter(mode => mode.sessionId === retry.id).at(-1)?.active, false)
    evidence.cases.push({ name: 'after a refused restore the next prompt runs on main from its first step', pass: true, routes: retried })
    await request('session-overrides', { sessionId, selection: PLAN })
    const unchanged = await request('route-status?sessionId=' + child)
    assert.deepEqual(unchanged.expected, GLM, 'later chat selection changed an existing child')
    evidence.cases.push({ name: 'existing lock survives later root pick', pass: true })
    // Final boundary rejects a frozen, deliberately wrong request before any adapter call.
    const beforeOpus = evidence.calls.filter(c => c.provider === OPUS.provider).length
    await own(() => assert.rejects(async () => {
      for await (const _ of ctx.llm.stream(Object.freeze({ ...OPUS, sessionId: child, messages: [], signal: new AbortController().signal }))) {}
    }, /Blocked model mismatch/))
    assert.equal(evidence.calls.filter(c => c.provider === OPUS.provider).length, beforeOpus)
    evidence.cases.push({ name: 'native llm stream rejects frozen wrong-model request', pass: true, opusDispatches: 0 })
    const settings = YAML.parse(fs.readFileSync(path.join(profile, 'cordis.patch.yml'), 'utf8'))
    assert.deepEqual(settings.find(row => row.id === 'agent-default-model').config, OPUS, 'session/plan selection changed the new-session default')
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'storages/model-switch/plan-main-models.json'))), {})
    evidence.cases.push({ name: 'independent default and cleared plan recovery', pass: true })
    // The user changes a child's model through the native entry; nothing else may.
    // The nested child, so the resume phases still see the first child's lock.
    const nested = childHeaders.find(h => h.sessionId !== child).sessionId
    const signal = new AbortController().signal
    await ctx.subagents.selectModelByUser({ childSessionId: nested, ...PLAN }, signal)
    const chosen = await request('route-status?sessionId=' + nested)
    assert.deepEqual(chosen.expected, PLAN); assert.equal(chosen.source, 'user-confirmed')
    await assert.rejects(ctx.subagents.selectModel(nested, GLM, { kind: 'ancestor', agent }, signal), /Only the user/)
    const nestedFrom = evidence.calls.length
    await ctx.subagents.sendMessage(agent, nested, [{ type: 'text', text: 'Continue on the model the user chose. Reply CHOSEN_OK.' }], { signal })
    await settle(agent)
    const nestedCalls = evidence.calls.slice(nestedFrom).filter(c => c.sessionId === nested)
    assert(nestedCalls.length > 0, 'the nested child did not continue after the user’s choice')
    for (const call of nestedCalls) { assert.equal(call.provider, PLAN.provider); assert.equal(call.model, PLAN.model) }
    assert.deepEqual((await request('route-status?sessionId=' + nested)).actual, PLAN)
    assert.equal(evidence.calls.filter(c => c.provider === OPUS.provider).length, 0)
    evidence.cases.push({ name: 'native user model choice for a child updates its lock; an ancestor cannot change it', pass: true, route: PLAN, opusDispatches: 0 })
    // The user picks a model with a smaller window for an idle child whose
    // history no longer fits it. Before the child's next step the host
    // summarizes that history on the route that answered last, which the lock
    // no longer names; the summary must go through and the child continue on
    // the chosen model.
    const switchTest = await ctx.sessionController.create({ cwd: path.join(home, 'workspace') })
    const { agent: switchRoot } = await ctx.sessionController.resolveAgent(switchTest.sessionId)
    switchRoots.add(switchRoot.id); switchSessions.add(switchTest.sessionId)
    await ctx.sessionController.selectModel({ sessionId: switchTest.sessionId, ...MAIN })
    await message('Delegate once for the model switch test.', switchRoot)
    const switchChild = evidence.headers.find(h => h.origin === 'subagent' && h.parentId === switchTest.sessionId)?.sessionId
    assert(switchChild, 'the model switch test did not start a child')
    await ctx.subagents.sendMessage(switchRoot, switchChild, [{ type: 'text', text: 'Answer at length once more.' }], { signal })
    await settle(switchRoot)
    await ctx.subagents.selectModelByUser({ childSessionId: switchChild, ...SMALL }, signal)
    const switchFrom = evidence.calls.length, compactionsFrom = evidence.compactions.length
    await ctx.subagents.sendMessage(switchRoot, switchChild, [{ type: 'text', text: 'Continue on the model the user chose. Reply SWITCHED_OK.' }], { signal })
    await settle(switchRoot)
    const compacted = evidence.compactions.slice(compactionsFrom).filter(c => c.sessionId === switchChild)
    assert(compacted.length > 0, 'the model switch did not compact the child’s history')
    assert.deepEqual(compacted.filter(c => c.error).map(c => c.error), [], 'a model switch summary failed')
    const switched = evidence.calls.slice(switchFrom).filter(c => c.sessionId === switchChild)
    const summaries = switched.filter(c => c.purpose === 'compaction'), switchedSteps = switched.filter(c => !c.purpose)
    assert(summaries.length > 0, 'the model switch sent no summary request')
    for (const call of summaries) assert([GLM.provider, SMALL.provider].includes(call.provider), 'a summary went to ' + call.provider)
    assert(switchedSteps.length > 0, 'the child did not continue after the user’s choice')
    for (const call of switchedSteps) { assert.equal(call.provider, SMALL.provider); assert.equal(call.model, SMALL.model) }
    assert.equal(evidence.calls.filter(c => c.provider === OPUS.provider).length, 0)
    evidence.cases.push({ name: 'user choice of a smaller window: the summary on the route that answered last goes through, then the child runs on the choice', pass: true, summaries: summaries.map(c => c.provider), steps: switchedSteps.length })
    // In this process both the routes kept across the user's choice and the
    // route of the latest answer admit that summary. For the resume phase, a
    // second idle child with a long history is switched to the smaller window
    // and gets no message here.
    const restartTest = await ctx.sessionController.create({ cwd: path.join(home, 'workspace') })
    const { agent: restartRoot } = await ctx.sessionController.resolveAgent(restartTest.sessionId)
    switchRoots.add(restartRoot.id); switchSessions.add(restartTest.sessionId)
    await ctx.sessionController.selectModel({ sessionId: restartTest.sessionId, ...MAIN })
    await message('Delegate once for the model switch test.', restartRoot)
    const restartChild = evidence.headers.find(h => h.origin === 'subagent' && h.parentId === restartTest.sessionId)?.sessionId
    assert(restartChild, 'the model switch test for the resume phase did not start a child')
    await ctx.subagents.sendMessage(restartRoot, restartChild, [{ type: 'text', text: 'Answer at length once more.' }], { signal })
    await settle(restartRoot)
    await ctx.subagents.selectModelByUser({ childSessionId: restartChild, ...SMALL }, signal)
    assert.deepEqual((await request('route-status?sessionId=' + restartChild)).expected, SMALL, 'the user’s choice did not lock the child for the resume phase')
    evidence.restartSwitch = { parentId: restartTest.sessionId, childId: restartChild }
    // After compaction and plan approval have run, event data shapes are known.
    await expectSeams('every host seam present and every observed event shaped as expected')
  }
  // Counted, not assumed: every phase sends no request past the mock adapters.
  assert.equal(evidence.paidRequests, 0, paidFailure())
  // The host warns at the first read of each deprecated member, whoever reads
  // it. The plugin must read none: a deprecation warning before the report
  // fails the phase here, one in the teardown after it below. So does a
  // client module registry warning about the package. The host's other
  // warnings do not.
  assert(evidence.hostWarnings, 'cannot check for deprecation warnings: the host logger takes no exporter')
  const deprecated = deprecatedReads(evidence.hostWarnings)
  assert(!deprecated.length, deprecationFailure(deprecated, ''))
  const clientWarned = evidence.hostWarnings.filter(aboutClient)
  assert(!clientWarned.length, clientFailure(clientWarned, ''))
  evidence.pass = true
} catch (cause) {
  evidence.pass = false
  evidence.failure = cause instanceof Error ? cause.message : String(cause)
  // A refused paid request may fail a case first; the failure names it too.
  if (evidence.paidRequests && !evidence.failure.startsWith(paidFailure())) evidence.failure += '; ' + paidFailure()
  process.exitCode = 1
  console.error('HOST_FAILURE', evidence.failure)
} finally {
  finish()
  evidence.teardownWarnings = evidence.hostWarnings && []
  await ctx.fiber.dispose()
  BasicCompactionEngine.prototype.compactIfNeeded = compactNative
  LlmRuntime.prototype.streamWithRegistration = nativeStream
  if (evidence.paidRequests && evidence.pass) {
    evidence.pass = false
    evidence.failure = paidFailure()
    process.exitCode = 1
    console.error('HOST_FAILURE', evidence.failure)
  }
  // The plugin's disposers run in the teardown after the report, where its
  // deprecated reads fail the phase too, as do registry warnings about its
  // client, and the report is written again. The exporter above goes with
  // the disposed fiber; the logger's buffer outlives it and holds the
  // warnings logged after.
  if (evidence.teardownWarnings) {
    for (const message of ctx.logger.buffer ?? []) recordWarning(message, false)
    const late = deprecatedReads(evidence.teardownWarnings), lateClient = evidence.teardownWarnings.filter(aboutClient)
    const when = ' during teardown, after the report was first written'
    if ((late.length || lateClient.length) && evidence.pass) {
      evidence.pass = false
      evidence.failure = late.length ? deprecationFailure(late, when) : clientFailure(lateClient, when)
      process.exitCode = 1
      console.error('HOST_FAILURE', evidence.failure)
    }
  }
  finish()
}
console.log('HOST_VERIFICATION', JSON.stringify({ host: version, plugin: pluginVersion, pass: evidence.pass, cases: evidence.cases.length, opusDispatches: evidence.calls.filter(c => c.provider === 'test-opus').length, paidRequests: evidence.paidRequests, hostWarnings: evidence.hostWarnings?.length ?? null, teardownWarnings: evidence.teardownWarnings?.length ?? null }))
