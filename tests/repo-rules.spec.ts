import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { PLUGIN_VERSION } from '../src/route-contract.ts'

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

describe('one plugin version', () => {
  it('matches across package.json, package-lock.json and PLUGIN_VERSION', () => {
    const lock = json('package-lock.json')
    expect({ lock: lock.version, lockRoot: lock.packages[''].version, runtime: PLUGIN_VERSION })
      .toEqual({ lock: pkg.version, lockRoot: pkg.version, runtime: pkg.version })
  })
})
