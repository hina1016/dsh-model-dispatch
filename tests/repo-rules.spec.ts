import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { beforeAll, describe, expect, it } from 'vitest'
import { PLUGIN_VERSION } from '../src/route-contract.ts'
import { byPosition, deprecatedDependencies } from './deprecated-dependencies.ts'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const json = (path: string) => JSON.parse(readFileSync(resolve(ROOT, path), 'utf8'))
const pkg = json('package.json')

function sources(dir = resolve(ROOT, 'src')): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? sources(path) : /\.tsx?$/.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
  })
}
function visit(node: ts.Node, each: (node: ts.Node) => void): void {
  each(node); ts.forEachChild(node, child => visit(child, each))
}
/** Every node of every source file under src/, with a `file:line` label. */
const nodes = sources().flatMap(path => {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  const found: { node: ts.Node; at: string }[] = []
  visit(file, node => found.push({ node, at: `${relative(ROOT, path).split(sep).join('/')}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}` }))
  return found
})

// ADR 0001: host seams, not DSH versions, decide whether the plugin runs.
describe('host compatibility is decided by seams, not DSH versions', () => {
  it('installs on any DSH version', () => {
    expect(pkg.engines.dsh).toBe('*')
  })

  it('keeps every DSH peer at * and optional', () => {
    const peers = Object.keys(pkg.peerDependencies).filter(name => name.startsWith('@deepseek-ai/dsh-'))
    expect(peers.filter(name => pkg.peerDependencies[name] !== '*'), 'DSH peers take no version range').toEqual([])
    expect(peers.filter(name => pkg.peerDependenciesMeta?.[name]?.optional !== true), 'mark these optional in peerDependenciesMeta').toEqual([])
  })

  it('has no version string in runtime code but the plugin version', () => {
    const literals = nodes.filter(({ node }) => ts.isStringLiteralLike(node) && /\b\d+\.\d+\.\d+/.test(node.text)
      && !(ts.isVariableDeclaration(node.parent) && node.parent.name.getText() === 'PLUGIN_VERSION'))
    expect(literals.map(({ node, at }) => `${at} ${node.getText()}`),
      'branch on host seams (HostSeams), not versions; versions are recorded only in docs/verified-versions.md').toEqual([])
  })

  it('treats every host service it reads as possibly absent', () => {
    // `ctx.get('x') as T` hides a missing service; the cast must keep `| undefined`.
    const unchecked = nodes.filter(({ node }) => ts.isAsExpression(node) && ts.isCallExpression(node.expression)
      && ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'get'
      && node.expression.arguments.length === 1 && ts.isStringLiteral(node.expression.arguments[0]!)
      && !(ts.isUnionTypeNode(node.type) && node.type.types.some(type => type.kind === ts.SyntaxKind.UndefinedKeyword)))
    expect(unchecked.map(({ node, at }) => `${at} ${node.getText().slice(0, 80)}`),
      'add `| undefined` and check the service at the call site, or register it in REQUIREMENTS').toEqual([])
  })

  it('requires only host services the plugin uses', () => {
    const seams = readFileSync(resolve(ROOT, 'src/host-seams.ts'), 'utf8')
    const required = new Set([...seams.matchAll(/'([A-Za-z]+)\.[A-Za-z]+'/g)].map(match => match[1]!))
    const used = new Set(nodes.flatMap(({ node, at }) => {
      if (at.startsWith('src/host-seams.ts') || !ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return []
      const method = node.expression.name.text
      const [first] = node.arguments
      if (method === 'get' && first && ts.isStringLiteral(first)) return [first.text]
      if (method === 'inject' && first && ts.isArrayLiteralExpression(first)) return first.elements.filter(ts.isStringLiteral).map(name => name.text)
      return []
    }))
    expect([...required].filter(service => !used.has(service)), 'REQUIREMENTS lists services no code reads').toEqual([])
  })
})

/**
 * Deprecated host events the plugin still listens to: the one file allowed to,
 * how many listeners it has there (the host keeps such an event for the
 * listeners already there, not for new ones), the event that file also listens
 * to so nothing depends on the deprecated one alone, and why.
 */
const DEPRECATED_EVENT_ALLOWANCES: Record<string, { file: string; listeners: number; backstop: string; reason: string }> = {
  'agent/request': {
    file: 'src/route-enforcer.ts',
    listeners: 1,
    backstop: 'llm/stream',
    reason: 'the host retains it for existing listeners, and the plugin also checks every request in llm/stream (installGuards in src/route-enforcer.ts)',
  },
}
/** What the host's @deprecated tags on each member reported say, one line per tag. */
const tagLines = (tags: Map<string, Set<string>>) =>
  [...tags].sort(([a], [b]) => a < b ? -1 : 1).flatMap(([member, notes]) => [...notes].map(note => `- ${member}, ${note}`))

/**
 * A host package the rule cases below run on instead of the installed DSH, so
 * that they keep testing the check when the host drops or adds a deprecation:
 * a service with a deprecated member and a registration handle whose member
 * of that name is not deprecated, a value with a deprecated member under
 * another, deprecated events, and a deprecated session event type. Each
 * `@deprecated` sits on a line of its own; TypeScript ignores one that shares
 * the line of `{` or of another member.
 */
const FIXTURE_FILES: Record<string, string> = {
  'node_modules/@deepseek-ai/rule-fixture/package.json': JSON.stringify({
    name: '@deepseek-ai/rule-fixture', version: '0.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts' } },
  }),
  'node_modules/@deepseek-ai/rule-fixture/index.d.ts': [
    "import type {} from '@deepseek-ai/cordis'",
    "import type {} from '@deepseek-ai/dsh-session'",
    'export interface FixtureHandle {',
    '  oldState(session: object): unknown',
    '}',
    'export interface FixtureRegistry {',
    '  current(session: object, keys?: readonly string[]): unknown',
    '  register(definition: object): Promise<FixtureHandle>',
    '  /**',
    '   * @deprecated Use `current(session, keys)`.',
    '   */',
    '  oldState(session: object, key: string): unknown',
    '  /**',
    '   * @deprecated Use `current(session)`.',
    '   */',
    '  oldSnapshot(): unknown',
    '}',
    'export interface FixtureSession {',
    '  header: unknown',
    '  /**',
    '   * @deprecated New calls are prohibited.',
    '   */',
    '  oldEventAt(seq: number): unknown',
    '}',
    'export interface FixtureAgent {',
    '  session: FixtureSession',
    '}',
    'export interface FixtureController {',
    '  oldEventAt(seq: number): unknown',
    '}',
    "declare module '@deepseek-ai/cordis' {",
    '  interface Context {',
    '    fixtureRegistry: FixtureRegistry',
    '    fixtureController: FixtureController',
    '  }',
    '  interface Events {',
    '    /**',
    "     * @deprecated Listen to 'fixture/next'.",
    '     */',
    "    'fixture/old'(payload: object, next: () => Promise<void>): Promise<void>",
    '    /**',
    "     * @deprecated Listen to 'fixture/next'.",
    '     */',
    "    'fixture/older'(payload: object): void",
    "    'fixture/next'(payload: object): void",
    '  }',
    '}',
    "declare module '@deepseek-ai/dsh-session/types' {",
    '  interface SessionEventMap {',
    '    /**',
    "     * @deprecated No writer records this event; read 'fixture/new-event'.",
    '     */',
    "    'fixture/old-event': { cwd: string }",
    "    'fixture/new-event': { cwd: string }",
    '  }',
    '}',
  ].join('\n'),
}
/** The imports every rule case below starts with: lines 1-3 of its file. */
const CASE_HEAD = [
  "import type { Context } from '@deepseek-ai/cordis'",
  "import type {} from '@deepseek-ai/rule-fixture'",
  "import type {} from '@deepseek-ai/dsh-session'",
]
/**
 * Ways around the deprecated-member check that it reports, each with every
 * `line what` entry it must produce, and look-alikes it must pass (no
 * entries), on the fixture host package above. Each is added as
 * `src/rule-case-<name>.ts`.
 */
const RULE_CASES: Record<string, { lines: string[]; reports: string[] }> = {
  'face-of-a-face': { lines: [
    'interface RegistryFace { current(session: object, keys: readonly string[]): unknown }',
    'export function read(scope: Context, session: object): unknown {',
    '  const registry = scope.fixtureRegistry as unknown as RegistryFace',
    "  return (registry as unknown as { oldState(session: object, key: string): unknown }).oldState(session, 'plan')",
    '}',
  ], reports: [
    '7 casts registry to a face naming oldState (scope.fixtureRegistry at src/rule-case-face-of-a-face.ts:6)',
    '7 reads oldState of (registry as unknown as { oldState(session: object, key: string): unknown }) (scope.fixtureRegistry at src/rule-case-face-of-a-face.ts:6)',
  ] },
  'any-cast': { lines: [
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any).oldState(session, 'plan')",
  ], reports: ['4 reads oldState of (scope.fixtureRegistry as any)'] },
  'any-alias': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  const registry: any = scope.fixtureRegistry',
    "  return registry.oldState(session, 'plan')",
    '}',
  ], reports: ['6 reads oldState of registry (scope.fixtureRegistry at src/rule-case-any-alias.ts:5)'] },
  'any-key': { lines: [
    "const KEY = 'oldState'",
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[KEY](session, 'plan')",
  ], reports: ['5 reads oldState of (scope.fixtureRegistry as any)'] },
  'destructuring': { lines: [
    'export function read(scope: Context, session: never): unknown {',
    '  const { oldState } = scope.fixtureRegistry',
    "  return oldState.call(scope.fixtureRegistry, session, 'plan')",
    '}',
  ], reports: ['5 destructures oldState from scope.fixtureRegistry', '5 oldState is deprecated (TypeScript 6385)'] },
  'destructuring-any': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  const { oldState: readState } = scope.fixtureRegistry as any',
    "  return readState.call(scope.fixtureRegistry, session, 'plan')",
    '}',
  ], reports: ['5 destructures oldState from scope.fixtureRegistry as any'] },
  'destructuring-parameter': { lines: [
    "const read = ({ oldState }: { oldState(session: object, key: string): unknown }, session: object): unknown => oldState(session, 'plan')",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [
    '4 destructures oldState (scope.fixtureRegistry at src/rule-case-destructuring-parameter.ts:5)',
    '5 passes scope.fixtureRegistry as a face naming oldState',
  ] },
  'destructuring-assignment': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  let oldState: unknown',
    '  ;({ oldState } = scope.fixtureRegistry as any)',
    "  return (oldState as (session: object, key: string) => unknown)(session, 'plan')",
    '}',
  ], reports: ['6 destructures oldState from scope.fixtureRegistry as any'] },
  'structural-parameter': { lines: [
    "const read = (registry: { oldState(session: never, key: string): unknown }, session: never): unknown => registry.oldState(session, 'plan')",
    'export const run = (scope: Context, session: never): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [
    '4 reads oldState of registry (scope.fixtureRegistry at src/rule-case-structural-parameter.ts:5)',
    '5 passes scope.fixtureRegistry as a face naming oldState',
  ] },
  'erased-parameter': { lines: [
    "const read = (registry: unknown, session: object): unknown => (registry as { oldState(session: object, key: string): unknown }).oldState(session, 'plan')",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [
    '4 casts registry to a face naming oldState (scope.fixtureRegistry at src/rule-case-erased-parameter.ts:5)',
    '4 reads oldState of (registry as { oldState(session: object, key: string): unknown }) (scope.fixtureRegistry at src/rule-case-erased-parameter.ts:5)',
  ] },
  'never-argument': { lines: [
    "const read = (registry: { oldState(session: object, key: string): unknown }, session: object): unknown => registry.oldState(session, 'plan')",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry as never, session)',
  ], reports: [
    '4 reads oldState of registry (scope.fixtureRegistry at src/rule-case-never-argument.ts:5)',
    '5 passes scope.fixtureRegistry as never as a face naming oldState',
  ] },
  'assigned-field': { lines: [
    'export class Reader {',
    '  private registry: any',
    '  constructor(scope: Context) { this.registry = scope.fixtureRegistry }',
    "  read(session: object): unknown { return this.registry.oldState(session, 'plan') }",
    '}',
  ], reports: ['7 reads oldState of this.registry (scope.fixtureRegistry at src/rule-case-assigned-field.ts:6)'] },
  'assigned-later': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  let registry: any',
    '  registry ??= scope.fixtureRegistry',
    "  return registry.oldState(session, 'plan')",
    '}',
  ], reports: ['7 reads oldState of registry (scope.fixtureRegistry at src/rule-case-assigned-later.ts:6)'] },
  'service-name': { lines: [
    'interface Face { oldState(session: object, key: string): unknown }',
    "const NAME: string = 'fixtureRegistry'",
    "export const read = (scope: Context, session: object): unknown => (scope.get(NAME) as Face | undefined)?.oldState(session, 'plan')",
  ], reports: ['6 casts scope.get(NAME) to a face naming oldState', '6 reads oldState of (scope.get(NAME) as Face | undefined)'] },
  'member-of-a-host-value': { lines: [
    "import type { FixtureAgent } from '@deepseek-ai/rule-fixture'",
    'export const read = (agent: FixtureAgent): unknown => (agent as unknown as { session: { oldEventAt(seq: number): unknown } }).session.oldEventAt(0)',
  ], reports: ['5 reads oldEventAt of (agent as unknown as { session: { oldEventAt(seq: number): unknown } }).session'] },
  'listener-constant': { lines: [
    "const EVENT = 'fixture/old' as const",
    'export const listen = (scope: Context): unknown => scope.on(EVENT, async (_payload, next) => next())',
  ], reports: ['5 listens to fixture/old'] },
  'listener-as-const': { lines: [
    "export const listen = (scope: Context): unknown => scope.on('fixture/old' as const, async (_payload, next) => next())",
  ], reports: ['4 listens to fixture/old'] },
  'seam-argument': { lines: [
    "import type { HostSeams } from './host-seams.ts'",
    "export const observe = (seams: HostSeams): void => seams.observe('plan-switch', 'fixtureRegistry.oldState', false)",
  ], reports: ["5 seam 'fixtureRegistry.oldState'"] },
  'seam-after-this': { lines: [
    'function watch(this: void, seam: string): string { return seam }',
    "export const watched = watch('fixtureRegistry.oldState')",
  ], reports: ["5 seam 'fixtureRegistry.oldState'"] },
  'seam-as-const': { lines: [
    "export const PLAN_READ_SEAM = 'fixtureRegistry.oldState' as const",
  ], reports: ["4 seam 'fixtureRegistry.oldState'"] },
  'names-through-properties': { lines: [
    "const NAMES = { member: 'oldState', event: 'fixture/old', seam: 'fixtureRegistry.oldState', service: 'fixtureRegistry' }",
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[NAMES.member](session, 'plan')",
    'export const listen = (scope: Context): unknown => scope.on(NAMES.event as never, (() => undefined) as never)',
    'export const PLAN_READ_SEAM = NAMES.seam',
    "export const viaGet = (scope: Context, session: object): unknown => (scope.get(NAMES.service) as any).oldState(session, 'plan')",
    "export const viaElementGet = (scope: Context, session: object): unknown => (scope['get'](NAMES.service) as any).oldState(session, 'plan')",
  ], reports: [
    '5 reads oldState of (scope.fixtureRegistry as any)',
    '6 listens to fixture/old',
    "7 seam 'fixtureRegistry.oldState'",
    '8 reads oldState of (scope.get(NAMES.service) as any)',
    "9 reads oldState of (scope['get'](NAMES.service) as any)",
  ] },
  'destructured-key-default': { lines: [
    "export function lookup(scope: Context, { key = 'oldState' }: { key?: string }) {",
    '  return (scope.fixtureRegistry as any)[key]',
    '}',
  ], reports: ['5 reads oldState of (scope.fixtureRegistry as any)'] },
  'name-paths': { lines: [
    'declare const flag: boolean',
    'declare const preferred: string | undefined',
    "const STATE: string = 'oldState'",
    "const KEY: string = flag ? STATE : 'current'",
    "export const FALLBACK: string = preferred ?? 'oldState'",
    "const { event }: { event: string } = { event: 'fixture/old' }",
    "let EVENT = 'fixture/next'",
    "export const setEvent = (): void => { EVENT = 'fixture/old' }",
    "const readKey = (registry: any, key: string, session: object): unknown => registry[key](session, 'plan')",
    "const TYPED = 'oldState' as const",
    "export const byConditional = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[KEY](session, 'plan')",
    "export const byNullish = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[FALLBACK](session, 'plan')",
    'export const byDestructuring = (scope: Context): unknown => scope.on(event as never, (() => undefined) as never)',
    'export const byAssignment = (scope: Context): unknown => scope.on(EVENT as never, (() => undefined) as never)',
    "export const byArgument = (scope: Context, session: object): unknown => readKey(scope.fixtureRegistry, 'oldState', session)",
    'export function byComputedKey(scope: Context): unknown { const { [FALLBACK]: read } = scope.fixtureRegistry as any; return read }',
    "export const byTypedKey = (scope: Context, session: never): unknown => scope.fixtureRegistry[TYPED](session, 'plan')",
  ], reports: [
    '12 reads oldState of registry (scope.fixtureRegistry at src/rule-case-name-paths.ts:18)',
    '14 reads oldState of (scope.fixtureRegistry as any)',
    '15 reads oldState of (scope.fixtureRegistry as any)',
    '16 listens to fixture/old',
    '17 listens to fixture/old',
    '19 destructures oldState from scope.fixtureRegistry as any',
    '20 calls scope.fixtureRegistry[TYPED]',
    '20 reads oldState of scope.fixtureRegistry',
    '20 oldState is deprecated (TypeScript 6387)',
  ] },
  'imported-name': { lines: [
    "import { FALLBACK } from './rule-case-name-paths.js'",
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[FALLBACK](session, 'plan')",
  ], reports: [
    '5 reads oldState of (scope.fixtureRegistry as any)',
  ] },
  'event-seam': { lines: [
    "export const REQUEST_SEAM = 'fixture/old data.model'",
  ], reports: [
    "4 seam 'fixture/old data.model'",
  ] },
  'listener-variants': { lines: [
    "const ON = 'on' as const",
    "export const viaOnce = (scope: Context): unknown => scope.once('fixture/old', async (_payload, next) => next())",
    "export const viaElement = (scope: Context): unknown => scope['on']('fixture/old', async (_payload, next) => next())",
    "export const viaConstant = (scope: Context): unknown => scope[ON]('fixture/old', async (_payload, next) => next())",
  ], reports: [
    '5 listens to fixture/old',
    '6 listens to fixture/old',
    '7 listens to fixture/old',
  ] },
  'value-paths': { lines: [
    "export const assertion = (scope: Context, session: object): unknown => (<any>scope.fixtureRegistry).oldState(session, 'plan')",
    "export const nonNull = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)!.oldState(session, 'plan')",
    "export const satisfied = (scope: Context, session: object): unknown => ((scope.fixtureRegistry as any) satisfies unknown).oldState(session, 'plan')",
    "export const nullish = (scope: Context, session: object, other: object): unknown => ((scope.fixtureRegistry as any) ?? other).oldState(session, 'plan')",
    "export const either = (scope: Context, session: object, flag: boolean): unknown => (flag ? scope.fixtureRegistry as any : undefined).oldState(session, 'plan')",
    "export const comma = (scope: Context, session: object): unknown => (String(session), scope.fixtureRegistry as any).oldState(session, 'plan')",
    "export function assigned(scope: Context, session: object): unknown { let registry: any; return (registry = scope.fixtureRegistry as any).oldState(session, 'plan') }",
    "export const element = (scope: Context, session: object): unknown => ((scope as any)['fixtureRegistry'] as any).oldState(session, 'plan')",
    "export function byDefault(scope: Context, session: object, registry: any = scope.fixtureRegistry): unknown { return registry.oldState(session, 'plan') }",
    "export function byShorthand(scope: Context, session: object): unknown { const registry = scope.fixtureRegistry as any; const deps = { registry }; return deps.registry.oldState(session, 'plan') }",
    'export function byNestedBinding(scope: Context): unknown { const { fixtureRegistry: { oldState } } = scope as any; return oldState }',
    "export function byRest(scope: Context, session: object): unknown { const { ...rest } = scope.fixtureRegistry as any; return rest.oldState(session, 'plan') }",
    "function readThis(this: void, registry: any, session: object): unknown { return registry.oldState(session, 'plan') }",
    'export const byThis = (scope: Context, session: object): unknown => readThis(scope.fixtureRegistry, session)',
  ], reports: [
    '4 reads oldState of (<any>scope.fixtureRegistry)',
    '5 reads oldState of (scope.fixtureRegistry as any)!',
    '6 reads oldState of ((scope.fixtureRegistry as any) satisfies unknown)',
    '7 reads oldState of ((scope.fixtureRegistry as any) ?? other)',
    '8 reads oldState of (flag ? scope.fixtureRegistry as any : undefined)',
    '9 reads oldState of (String(session), scope.fixtureRegistry as any)',
    '10 reads oldState of (registry = scope.fixtureRegistry as any)',
    "11 reads oldState of ((scope as any)['fixtureRegistry'] as any)",
    '12 reads oldState of registry (scope.fixtureRegistry at src/rule-case-value-paths.ts:12)',
    '13 reads oldState of deps.registry (scope.fixtureRegistry at src/rule-case-value-paths.ts:13)',
    '14 destructures oldState',
    '15 reads oldState of rest (scope.fixtureRegistry at src/rule-case-value-paths.ts:15)',
    '16 reads oldState of registry (scope.fixtureRegistry at src/rule-case-value-paths.ts:17)',
  ] },
  'hand-over-positions': { lines: [
    'interface Face { oldState(session: object, key: string): unknown }',
    'export function returned(scope: Context): Face { return scope.fixtureRegistry as never }',
    'export const arrow = (scope: Context): Face => scope.fixtureRegistry as never',
    'export function initialized(scope: Context): object { const face: Face = scope.fixtureRegistry as never; return face }',
    'export function assigned(scope: Context): object | undefined { let face: Face | undefined; face = scope.fixtureRegistry as never; return face }',
    'export const hidden = (scope: Context): unknown => scope.fixtureRegistry as unknown as Face as any',
  ], reports: [
    '5 passes scope.fixtureRegistry as never as a face naming oldState',
    '6 passes scope.fixtureRegistry as never as a face naming oldState',
    '7 passes scope.fixtureRegistry as never as a face naming oldState',
    '8 passes scope.fixtureRegistry as never as a face naming oldState',
    '9 casts scope.fixtureRegistry to a face naming oldState',
  ] },
  'overload': { lines: [
    'function read(registry: unknown, session: object): unknown',
    "function read(registry: any, session: object): unknown { return registry.oldState(session, 'plan') }",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [
    '5 reads oldState of registry (scope.fixtureRegistry at src/rule-case-overload.ts:6)',
  ] },
  'destructuring-own-object': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  const deps = { registry: scope.fixtureRegistry as any }',
    '  const { registry } = deps',
    "  return registry.oldState(session, 'plan')",
    '}',
  ], reports: ['7 reads oldState of registry (scope.fixtureRegistry at src/rule-case-destructuring-own-object.ts:5)'] },
  'destructuring-this': { lines: [
    'export class Reader {',
    '  private registry: any',
    '  constructor(scope: Context) { this.registry = scope.fixtureRegistry }',
    "  read(session: object): unknown { const { registry } = this; return registry.oldState(session, 'plan') }",
    '}',
  ], reports: ['7 reads oldState of registry (scope.fixtureRegistry at src/rule-case-destructuring-this.ts:6)'] },
  'options-parameter': { lines: [
    "function install(options: { registry: any }, session: object): unknown { return options.registry.oldState(session, 'plan') }",
    "function installDestructured({ registry }: { registry: any }, session: object): unknown { return registry.oldState(session, 'plan') }",
    'export const run = (scope: Context, session: object): unknown => [install({ registry: scope.fixtureRegistry }, session), installDestructured({ registry: scope.fixtureRegistry }, session)]',
    'interface Options { registry: unknown }',
    "function installTyped(options: Options, session: object): unknown { return (options.registry as { oldState(session: object, key: string): unknown }).oldState(session, 'plan') }",
    'export const runTyped = (scope: Context, session: object): unknown => installTyped({ registry: scope.fixtureRegistry }, session)',
  ], reports: [
    '4 reads oldState of options.registry (scope.fixtureRegistry at src/rule-case-options-parameter.ts:6)',
    '5 reads oldState of registry (scope.fixtureRegistry at src/rule-case-options-parameter.ts:6)',
    '8 casts options.registry to a face naming oldState (scope.fixtureRegistry at src/rule-case-options-parameter.ts:9)',
    '8 reads oldState of (options.registry as { oldState(session: object, key: string): unknown }) (scope.fixtureRegistry at src/rule-case-options-parameter.ts:9)',
  ] },
  'binding-default': { lines: [
    'export function read(scope: Context, session: object, deps: { registry?: any } = {}): unknown {',
    '  const { registry = scope.fixtureRegistry as any } = deps',
    "  return registry.oldState(session, 'plan')",
    '}',
  ], reports: ['6 reads oldState of registry (scope.fixtureRegistry at src/rule-case-binding-default.ts:5)'] },
  'destructuring-assignment-nested': { lines: [
    'export function read(scope: Context, deps: object): unknown {',
    '  let oldState: unknown',
    '  ;({ fixtureRegistry: { oldState } } = scope as any)',
    '  let other: unknown',
    '  ;({ registry: { oldState: other } = scope.fixtureRegistry as any } = deps as any)',
    '  return [oldState, other]',
    '}',
  ], reports: ['6 destructures oldState from scope as any', '8 destructures oldState from scope.fixtureRegistry as any'] },
  'cycle-after-a-read': { lines: [
    'export function read(scope: Context, session: object): unknown {',
    '  let x: any',
    '  let y: any',
    '  x = scope.fixtureRegistry ?? y',
    '  y = x',
    '  void x.oldEventAt',
    "  return y.oldState(session, 'plan')",
    '}',
  ], reports: ['10 reads oldState of y (scope.fixtureRegistry ?? y at src/rule-case-cycle-after-a-read.ts:7)'] },
  'self-updates': { lines: [
    'export class Holder {',
    '  private state: any',
    '  constructor(private readonly scope: Context) {}',
    ...Array.from({ length: 20 }, (_, i) => `  update${i}(): void { this.state = this.state ?? this.scope.fixtureRegistry }`),
    "  read(session: object): unknown { return this.state.oldState(session, 'plan') }",
    '}',
  ], reports: ['27 reads oldState of this.state (this.scope.fixtureRegistry at src/rule-case-self-updates.ts:26)'] },
  'session-event-type': { lines: [
    "const OLD = 'fixture/old-event'",
    'declare const flag: boolean',
    "export const listen = (scope: Context): unknown => scope.on('session/event', (_session, event): undefined => {",
    '  switch (event.type) {',
    '    case OLD: break',
    "    case 'fixture/new-event': break",
    '  }',
    "  if (event.type === 'fixture/old-event') console.log(event.data.cwd)",
    "  if (event.type === (flag ? OLD : 'fixture/new-event')) return",
    '  if ((event as any).type == OLD) return',
    '  if ((event as any).type != OLD) return',
    "  if (event.type !== 'fixture/old-event') return",
    '})',
    "export const CWD_SEAM = 'session/event fixture/old-event data.cwd'",
    "export const named = (kind: string): boolean => kind === 'fixture/old-event'",
  ], reports: [
    '8 compares with session event fixture/old-event',
    '11 compares with session event fixture/old-event',
    '12 compares with session event fixture/old-event',
    '13 compares with session event fixture/old-event',
    '14 compares with session event fixture/old-event',
    '15 compares with session event fixture/old-event',
    "17 seam 'session/event fixture/old-event data.cwd'",
    '18 compares with session event fixture/old-event',
  ] },
  'allowed-listener-added': { lines: [
    'export const first = (scope: Context): unknown => scope.on(\'fixture/old\', async (_payload, next) => next())',
    'export const second = (scope: Context): unknown => scope.on(\'fixture/old\', async (_payload, next) => next())',
  ], reports: ['4 listens to fixture/old (allowed: 1 in this file)', '5 listens to fixture/old (allowed: 1 in this file)'] },
  // Look-alikes.
  'local-handle': { lines: [
    'interface Handle { oldState(session: object): unknown }',
    'const read = (handle: Handle, session: object): unknown => handle.oldState(session)',
    'export const run = (handle: Handle, session: object): unknown => read(handle, session)',
  ], reports: [] },
  'registered-handle': { lines: [
    'interface Registry { register?(definition: object): PromiseLike<{ oldState(session: object): unknown }> }',
    'export function install(scope: Context, session: object): void {',
    '  const registry = scope.fixtureRegistry as unknown as Registry',
    '  void registry.register?.({})?.then(handle => handle.oldState(session))',
    '}',
  ], reports: [] },
  'assigned-handle': { lines: [
    'export class Reader {',
    '  private handle: { oldState(session: object): unknown } | undefined',
    '  async install(scope: Context): Promise<void> { this.handle = await scope.fixtureRegistry.register({}) }',
    '  read(session: object): unknown { return this.handle?.oldState(session) }',
    '}',
  ], reports: [] },
  'face-on-a-handle': { lines: [
    'interface Face { oldState(session: object): unknown; oldSnapshot(): unknown }',
    'export const read = async (scope: Context): Promise<unknown> => (await scope.fixtureRegistry.register({}) as unknown as Face).oldState({})',
  ], reports: [] },
  'face-of-a-handle-face': { lines: [
    'interface HandleFace { readerFor(session: object): () => unknown }',
    'export async function read(scope: Context, session: object): Promise<unknown> {',
    '  const handle = await scope.fixtureRegistry.register({}) as unknown as HandleFace',
    '  return (handle as unknown as { oldState(session: object): unknown }).oldState(session)',
    '}',
  ], reports: [] },
  'similar-names': { lines: [
    'interface Face { current(session: object, keys: readonly string[]): unknown; oldStatePlan?(): unknown; oldSnapshots?(): unknown }',
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as unknown as Face).current(session, ['plan'])",
    "export const SIMILAR_SEAM = 'fixtureRegistry.oldStatePlan'",
  ], reports: [] },
  'own-snapshot': { lines: [
    'class Store { oldSnapshot(): Record<string, string> { return {} } oldState(): unknown { return undefined } }',
    'export const read = (): unknown => [new Store().oldSnapshot(), new Store().oldState()]',
  ], reports: [] },
  'own-snapshot-assigned': { lines: [
    'class Store { oldSnapshot(): unknown { return {} } }',
    'export class Holder {',
    '  private store: any',
    '  constructor() { this.store = new Store() }',
    '  read(): unknown { return this.store.oldSnapshot() }',
    '}',
  ], reports: [] },
  'host-type-cast': { lines: [
    "import type { FixtureRegistry } from '@deepseek-ai/rule-fixture'",
    "export const read = (scope: Context, session: never): unknown => (scope.get('fixtureRegistry') as FixtureRegistry | undefined)?.current(session)",
  ], reports: [] },
  'any-other-member': { lines: [
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any).current(session, ['plan'])",
  ], reports: [] },
  'any-not-host': { lines: [
    'export const read = (text: string): unknown => (JSON.parse(text) as any).oldState()',
  ], reports: [] },
  'destructuring-other': { lines: [
    'export function read(scope: Context, session: never): unknown {',
    '  const { current } = scope.fixtureRegistry',
    "  return current.call(scope.fixtureRegistry, session, ['plan'])",
    '}',
  ], reports: [] },
  'structural-other': { lines: [
    'const read = (registry: { current(session: never, keys?: never): unknown }, session: never): unknown => registry.current(session)',
    'export const run = (scope: Context, session: never): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [] },
  'erased-other': { lines: [
    "const read = (registry: unknown, session: object): unknown => (registry as { current(session: object, keys: readonly string[]): unknown }).current(session, ['plan'])",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [] },
  'service-name-other': { lines: [
    'interface Face { current(session: object, keys: readonly string[]): unknown }',
    "const NAME: string = 'fixtureRegistry'",
    "export const read = (scope: Context, session: object): unknown => (scope.get(NAME) as Face | undefined)?.current(session, ['plan'])",
  ], reports: [] },
  'member-of-a-host-value-other': { lines: [
    "import type { FixtureAgent } from '@deepseek-ai/rule-fixture'",
    'export const read = (agent: FixtureAgent): unknown => (agent as unknown as { session: { header: unknown } }).session.header',
  ], reports: [] },
  'listener-other-constant': { lines: [
    "const EVENT = 'fixture/next' as const",
    'export const listen = (scope: Context): unknown => scope.on(EVENT, (): undefined => undefined)',
  ], reports: [] },
  'seam-argument-other': { lines: [
    "import type { HostSeams } from './host-seams.ts'",
    "export const observe = (seams: HostSeams): void => seams.observe('plan-switch', 'fixtureRegistry.current plan.active', false)",
  ], reports: [] },
  'seam-after-this-other': { lines: [
    'function watch(this: void, seam: string): string { return seam }',
    "export const watched = watch('fixtureRegistry.current other')",
  ], reports: [] },
  'names-through-properties-other': { lines: [
    "const NAMES = { member: 'current', event: 'fixture/next', seam: 'fixtureRegistry.current other', service: 'fixtureController' }",
    "export const read = (scope: Context, session: object): unknown => (scope.fixtureRegistry as any)[NAMES.member](session, ['plan'])",
    'export const listen = (scope: Context): unknown => scope.on(NAMES.event as never, (() => undefined) as never)',
    'export const OTHER_SEAM = NAMES.seam',
    'export const viaGet = (scope: Context): unknown => (scope.get(NAMES.service) as any).oldEventAt(0)',
  ], reports: [] },
  'overload-other': { lines: [
    'function read(registry: unknown, session: object): unknown',
    "function read(registry: any, session: object): unknown { return registry.current(session, ['plan']) }",
    'export const run = (scope: Context, session: object): unknown => read(scope.fixtureRegistry, session)',
  ], reports: [] },
  'rest-element-other': { lines: [
    'export function read(): unknown { const { ...rest } = { oldState: () => 1 } as any; return rest.oldState() }',
  ], reports: [] },
  'own-deprecated': { lines: [
    '/** @deprecated use next */',
    'function old(): number { return 1 }',
    'export const own = (): number => old()',
  ], reports: [] },
  'own-get': { lines: [
    'const store = new Map<string, any>()',
    "export const read = (session: object): unknown => store.get('fixtureRegistry').oldState(session, 'plan')",
  ], reports: [] },
  'session-event-type-other': { lines: [
    'declare const kind: string',
    "export const listen = (scope: Context): unknown => scope.on('session/event', (_session, event): undefined => {",
    "  switch (event.type) { case 'fixture/new-event': break }",
    "  if (event.type === 'fixture/new-event' || event.type === kind) return",
    '})',
    "export const CWD_SEAM = 'session/event fixture/new-event data.cwd'",
    "export const OTHER_SEAM = 'fixture/next fixture/old-event'",
  ], reports: [] },
  'allowed-listener': { lines: [
    "export const only = (scope: Context): unknown => scope.on('fixture/older', () => undefined)",
  ], reports: [] },
}
/** The rule cases' allowances: the plugin's own, and one deprecated listener in each of two cases. */
const CASE_ALLOWANCES = {
  ...DEPRECATED_EVENT_ALLOWANCES,
  'fixture/old': { file: 'src/rule-case-allowed-listener-added.ts', listeners: 1 },
  'fixture/older': { file: 'src/rule-case-allowed-listener.ts', listeners: 1 },
}

/** A client host package for the client cases below, like FIXTURE_FILES. */
const CLIENT_FIXTURE_FILES: Record<string, string> = {
  'node_modules/@deepseek-ai/rule-fixture-client/package.json': JSON.stringify({
    name: '@deepseek-ai/rule-fixture-client', version: '0.0.0', type: 'module', types: './index.d.ts', exports: { '.': { types: './index.d.ts' } },
  }),
  'node_modules/@deepseek-ai/rule-fixture-client/index.d.ts': [
    'export interface FixtureStore {',
    '  current(): string',
    '  /**',
    '   * @deprecated Use `current()`.',
    '   */',
    '  legacy(): string',
    '}',
    'export declare const fixtureStore: FixtureStore',
  ].join('\n'),
}
/** The import every client case starts with: line 1 of its file. */
const CLIENT_CASE_HEAD = ["import { fixtureStore } from '@deepseek-ai/rule-fixture-client'"]
/** Rule cases in client code, compiled with tsconfig.client.json; each is added as `src/client/rule-case-<name>.tsx`. */
const CLIENT_CASES: Record<string, { lines: string[]; reports: string[] }> = {
  'typed-read': { lines: [
    'export const Typed = () => <span>{fixtureStore.legacy()}</span>',
  ], reports: ['2 calls fixtureStore.legacy', '2 reads legacy', '2 legacy is deprecated (TypeScript 6387)'] },
  'any-read': { lines: [
    'export const ViaAny = () => <span>{(fixtureStore as any).legacy()}</span>',
  ], reports: ['2 reads legacy of (fixtureStore as any)'] },
  'jsx-attribute': { lines: [
    'interface LegacyFace { legacy(): string }',
    'const Label = ({ source }: { source: LegacyFace }) => <span>{source.legacy()}</span>',
    'export const Handed = () => <Label source={fixtureStore} />',
  ], reports: ['4 passes fixtureStore as a face naming legacy'] },
  // A look-alike.
  'jsx-attribute-other': { lines: [
    'interface CurrentFace { current(): string }',
    'const Label = ({ source }: { source: CurrentFace }) => <span>{source.current()}</span>',
    'export const Shown = () => <Label source={fixtureStore} />',
    "export const Own = () => <span>{({ legacy: () => 'own' }).legacy()}</span>",
  ], reports: [] },
}

// A member the host marks @deprecated goes in a later release; a seam built on
// it would switch a capability off then, so the plugin moves off it now. What
// the check covers, and what it does not, heads tests/deprecated-dependencies.ts.
describe('no dependence on host members the host marks deprecated', () => {
  it('requires, reads and listens to no host member the installed declarations mark @deprecated', () => {
    const { found, allowed, listens, tags } = deprecatedDependencies(DEPRECATED_EVENT_ALLOWANCES)
    expect(found, [
      "follow what the host's @deprecated tag says (listed below), or allow an event in DEPRECATED_EVENT_ALLOWANCES with its reason",
      ...tagLines(tags),
    ].join('\n')).toEqual([])
    expect(Object.keys(DEPRECATED_EVENT_ALLOWANCES).filter(event => !allowed.has(event)), 'drop allowances no deprecated listener needs').toEqual([])
    expect(Object.entries(DEPRECATED_EVENT_ALLOWANCES).filter(([, { file, backstop }]) => !listens.has(`${file} ${backstop}`)).map(([event]) => event),
      'an allowed deprecated listener keeps the backstop its reason names').toEqual([])
  }, 60_000)

  it('counts separate listeners on a single line only once per call site', () => {
    const path = CASE_ALLOWANCES['fixture/old'].file
    const listen = "scope.on('fixture/old', async (_payload, next) => next())"
    const source = [...CASE_HEAD, `export function add(scope: Context) { ${listen}; ${listen} }`].join('\n')
    const { found, diagnostics } = deprecatedDependencies(CASE_ALLOWANCES, { add: { ...FIXTURE_FILES, [path]: source } })
    expect(diagnostics).toEqual([])
    expect(found).toContain(`${path}:4 listens to fixture/old (allowed: 1 in this file)`)
  }, 60_000)

  it('still catches a deprecated requirement, a read through a face, a typed read and a new deprecated listener, and gives the tags', () => {
    const before = "['sessionProjections.getProjections'],"
    const { found, tags, diagnostics } = deprecatedDependencies(DEPRECATED_EVENT_ALLOWANCES, {
      edit: { 'src/host-seams.ts': text => {
        expect(text, 'the plan-switch requirement this check rewrites').toContain(before)
        return text.replace(before, `${before}\n    ['fixtureRegistry.oldState'],`)
      } },
      add: { ...FIXTURE_FILES, 'src/legacy-plan-read.ts': [
        ...CASE_HEAD,
        'interface RegistryFace { oldState(session: object, key: string): unknown }',
        "export const viaFace = (scope: Context, session: object): unknown => (scope.fixtureRegistry as unknown as RegistryFace).oldState(session, 'plan')",
        "export const typed = (scope: Context, session: never): unknown => scope.fixtureRegistry.oldState(session, 'plan')",
        'export const listen = (scope: Context): unknown => scope.on(\'fixture/old\', async (_payload, next) => next())',
      ].join('\n') },
    }, ['tsconfig.json'])
    expect(diagnostics, 'the edited and added files must compile').toEqual([])
    expect(found).toEqual(expect.arrayContaining([
      expect.stringMatching(/^src\/host-seams\.ts:\d+ seam 'fixtureRegistry\.oldState'$/),
      expect.stringMatching(/^src\/legacy-plan-read\.ts:5 casts scope\.fixtureRegistry to a face naming oldState$/),
      expect.stringMatching(/^src\/legacy-plan-read\.ts:6 calls scope\.fixtureRegistry\.oldState$/),
      expect.stringMatching(/^src\/legacy-plan-read\.ts:7 listens to fixture\/old$/),
    ]))
    expect(tagLines(tags)).toEqual([
      "- fixture/old, @deepseek-ai/rule-fixture: Listen to 'fixture/next'.",
      '- oldState, @deepseek-ai/rule-fixture: Use `current(session, keys)`.',
    ])
  }, 60_000)

  describe('reports each way around it and passes look-alikes', () => {
    const file = (name: string) => `src/rule-case-${name}.ts`
    // The installed host's own deprecations, checked once: the plugin's own face over the registry in
    // src/plan-model.ts, cast once more on a line added after it (the line, and the entry expected there),
    // and a comparison with a session event type that only a host package src/ imports nowhere declares.
    const SMOKE = 'src/rule-smoke.ts'
    const smokeEvent = 'working-directory/change'
    let castAgain = { at: '', entry: '' }
    const castFaceAgain = (text: string) => {
      const source = ts.createSourceFile('plan-model.ts', text, ts.ScriptTarget.Latest, true)
      const faces: { statement: ts.VariableStatement; name: string; service: ts.Expression }[] = []
      visit(source, node => {
        if (!ts.isVariableStatement(node)) return
        const [declaration] = node.declarationList.declarations
        let value = declaration?.initializer
        while (value !== undefined && (ts.isAsExpression(value) || ts.isParenthesizedExpression(value))) value = value.expression
        if (declaration !== undefined && ts.isIdentifier(declaration.name) && value !== undefined && ts.isPropertyAccessExpression(value) && value.name.text === 'sessionProjections') {
          faces.push({ statement: node, name: declaration.name.text, service: value })
        }
      })
      expect(faces.length, 'the face over sessionProjections in src/plan-model.ts this check casts again').toBeGreaterThan(0)
      const { statement, name, service } = faces[0]!
      const line = (position: number) => source.getLineAndCharacterOfPosition(position).line + 1
      castAgain = {
        at: `src/plan-model.ts:${line(statement.end) + 1}`,
        entry: `casts ${name} to a face naming stateOf (${service.getText()} at src/plan-model.ts:${line(service.getStart())})`,
      }
      return `${text.slice(0, statement.end)}\nvoid (${name} as unknown as { stateOf(session: object, key: string): unknown }).stateOf({}, 'plan')${text.slice(statement.end)}`
    }
    // REQUIREMENTS entries given through constants: the entries expected.
    let requiredThroughConstants: string[] = []
    const requireThroughConstant = (text: string) => {
      const entry = "['sessionProjections.getProjections'],"
      expect(text, 'the plan-switch requirement this check adds to').toContain(entry)
      expect(text, 'the REQUIREMENTS declaration this check puts constants before').toContain('const REQUIREMENTS')
      const constants = [
        "const STATE_OF = 'fixtureRegistry.oldState'",
        "const LEGACY = { oldState: 'fixtureRegistry.oldState' }",
        "const PLAN_READ: readonly string[] = ['fixtureRegistry.current', 'fixtureRegistry.oldState']",
      ]
      const entries = ['[STATE_OF],', '[LEGACY.oldState],', 'PLAN_READ,', '[...PLAN_READ],']
      const edited = text.replace('const REQUIREMENTS', `${constants.join('\n')}\nconst REQUIREMENTS`).replace(entry, [entry, ...entries].join('\n    '))
      const lines = edited.split('\n')
      requiredThroughConstants = entries.map(each => `src/host-seams.ts:${lines.findIndex(line => line.trim() === each) + 1} seam 'fixtureRegistry.oldState'`)
      return edited
    }
    let found: string[] = []
    let tags = new Map<string, Set<string>>()
    let smokeDiagnostics: string[] = []
    beforeAll(() => {
      const result = deprecatedDependencies(CASE_ALLOWANCES, {
        edit: { 'src/plan-model.ts': castFaceAgain, 'src/host-seams.ts': requireThroughConstant },
        add: {
          ...FIXTURE_FILES,
          ...Object.fromEntries(Object.entries(RULE_CASES).map(([name, { lines }]) => [file(name), [...CASE_HEAD, ...lines].join('\n')])),
          [SMOKE]: [
            "import type { Context } from '@deepseek-ai/cordis'",
            "import type {} from '@deepseek-ai/dsh-session'",
            `export const listen = (scope: Context): unknown => scope.on('session/event', (_session, event): undefined => { if (event.type === '${smokeEvent}') return })`,
          ].join('\n'),
        },
      }, ['tsconfig.json'])
      found = result.found
      tags = result.tags
      const smoke = (entry: string) => entry.startsWith(`${SMOKE}:`) || entry.startsWith('src/plan-model.ts:')
      smokeDiagnostics = result.diagnostics.filter(smoke)
      // A case that no longer compiles tests nothing; its entries would only look like the check's.
      expect(result.diagnostics.filter(entry => !smoke(entry)), 'the fixture, the rule cases and src/host-seams.ts as edited must compile').toEqual([])
    }, 60_000)

    it('reports on the installed host a face cast again in src/plan-model.ts and a comparison with a session event type of a package src/ imports nowhere', () => {
      const stale = `the installed host no longer marks sessionProjections.stateOf or the session event ${smokeEvent} @deprecated, or src/plan-model.ts changed: point this case at a deprecation the host has`
      expect(smokeDiagnostics, stale).toEqual([])
      expect(found, stale).toContain(`${castAgain.at} ${castAgain.entry}`)
      expect(found, stale).toContain(`${SMOKE}:3 compares with session event ${smokeEvent}`)
      expect([...tags.get('stateOf') ?? []].some(note => note.startsWith('@deepseek-ai/dsh-session-projection: ')), 'the host tag on stateOf, after its package').toBe(true)
    })
    it('reports REQUIREMENTS entries given through constants', () => {
      expect(requiredThroughConstants).toHaveLength(4)
      for (const entry of requiredThroughConstants) expect(found).toContain(entry)
    })
    for (const [name, { reports }] of Object.entries(RULE_CASES)) {
      it(`${reports.length > 0 ? 'reports' : 'passes'} ${name}`, () => {
        expect(found.filter(entry => entry.startsWith(`${file(name)}:`))).toEqual(reports.map(report => `${file(name)}:${report}`).sort(byPosition))
      })
    }
    it('lists entries by file, then by line', () => {
      const keys = found.map(entry => /^([^:]*):(\d+) /.exec(entry) ?? [entry, entry, '0']).map(([, path = '', line = '0']) => ({ path, line: Number(line) }))
      expect(keys.filter((key, index) => index > 0 && (key.path < keys[index - 1]!.path || (key.path === keys[index - 1]!.path && key.line < keys[index - 1]!.line))), 'out of order').toEqual([])
      expect(found.filter(entry => entry.startsWith(`${file('value-paths')}:`)).map(entry => Number(/:(\d+) /.exec(entry)?.[1])), 'value-paths in line order').toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
    })
    it('reports nothing else', () => {
      expect(found.filter(entry => !entry.startsWith('src/rule-case-') && !entry.startsWith(`${SMOKE}:`) && !entry.startsWith(`${castAgain.at} `) && !requiredThroughConstants.includes(entry))).toEqual([])
    })
  })

  describe('reports each way around it in client code', () => {
    const file = (name: string) => `src/client/rule-case-${name}.tsx`
    let found: string[] = []
    beforeAll(() => {
      const result = deprecatedDependencies(DEPRECATED_EVENT_ALLOWANCES, {
        add: { ...CLIENT_FIXTURE_FILES, ...Object.fromEntries(Object.entries(CLIENT_CASES).map(([name, { lines }]) => [file(name), [...CLIENT_CASE_HEAD, ...lines].join('\n')])) },
      }, ['tsconfig.client.json'])
      found = result.found
      expect(result.diagnostics, 'the client fixture and cases must compile').toEqual([])
    }, 60_000)

    for (const [name, { reports }] of Object.entries(CLIENT_CASES)) {
      it(`${reports.length > 0 ? 'reports' : 'passes'} ${name}`, () => {
        expect(found.filter(entry => entry.startsWith(`${file(name)}:`))).toEqual(reports.map(report => `${file(name)}:${report}`).sort(byPosition))
      })
    }
    it('reports nothing else', () => {
      expect(found.filter(entry => !entry.startsWith('src/client/rule-case-'))).toEqual([])
    })
  })
})

describe('one plugin version', () => {
  it('matches across package.json, package-lock.json and PLUGIN_VERSION', () => {
    const lock = json('package-lock.json')
    expect({ lock: lock.version, lockRoot: lock.packages[''].version, runtime: PLUGIN_VERSION })
      .toEqual({ lock: pkg.version, lockRoot: pkg.version, runtime: pkg.version })
  })
})

// preview/vite.config.ts aliases the DSH primitives package to a stand-in; a name it lacks leaves the preview page blank.
describe('the model menu preview', () => {
  it('stands in for every DSH primitive the client imports', () => {
    const PKG = '@deepseek-ai/dsh-client-ui-primitives'
    // The alias maps the bare specifier only, and a namespace import hides which names the stand-in needs.
    const unsupported: string[] = []
    const imported = new Set(nodes.flatMap(({ node, at }) => {
      if (!at.startsWith('src/client/') || !ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) || node.importClause?.isTypeOnly) return []
      const text = node.moduleSpecifier.text
      if (text !== PKG && !text.startsWith(`${PKG}/`)) return []
      if (text !== PKG) { unsupported.push(`${at}: ${text} (the preview alias maps only the bare specifier)`); return [] }
      const clause = node.importClause
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamespaceImport(bindings)) { unsupported.push(`${at}: import * as ${bindings.name.text} (name each primitive)`); return [] }
      const named = bindings && ts.isNamedImports(bindings)
        ? bindings.elements.filter(element => !element.isTypeOnly).map(element => (element.propertyName ?? element.name).text) : []
      return clause?.name ? ['default', ...named] : named
    }))
    expect(unsupported, 'import DSH primitives by name from the bare specifier').toEqual([])
    expect(imported.size, 'src/client imports no DSH primitives; drop the preview stand-in and this rule').toBeGreaterThan(0)
    const path = resolve(ROOT, 'preview/ui-primitives.tsx')
    const stub = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    const exported = new Set(stub.statements.flatMap(statement => {
      if (ts.isExportDeclaration(statement)) return statement.exportClause && ts.isNamedExports(statement.exportClause) ? statement.exportClause.elements.map(element => element.name.text) : []
      if (!ts.canHaveModifiers(statement) || !ts.getModifiers(statement)?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) return []
      if (ts.isVariableStatement(statement)) return statement.declarationList.declarations.flatMap(declaration => ts.isIdentifier(declaration.name) ? [declaration.name.text] : [])
      return (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name ? [statement.name.text] : []
    }))
    expect([...imported].filter(name => !exported.has(name)).sort(), 'export these from preview/ui-primitives.tsx').toEqual([])
  })
})
