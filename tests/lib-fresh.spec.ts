import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { bundleInputsHash, parseBundleInputs } from '../scripts/bundle-inputs.mjs'

/**
 * lib/ is committed: users install the plugin straight from GitHub, so every
 * change under src/ ships only after `npm run build` and in the same commit.
 */
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const REBUILD = 'lib/ is out of date with src/: run `npm run build` and commit lib/ together with the source change'
const BUNDLE = 'lib/client.js'
const normalize = (text: string) => text.replace(/\r\n/g, '\n')
const repoPath = (path: string) => relative(ROOT, path).split(sep).join('/')

function emit(project: string): Map<string, string> {
  const host: ts.ParseConfigFileHost = {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: diagnostic => { throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')) },
  }
  const config = ts.getParsedCommandLineOfConfigFile(resolve(ROOT, project), undefined, host)!
  const files = new Map<string, string>()
  ts.createProgram({ rootNames: config.fileNames, options: config.options })
    .emit(undefined, (file, text) => { files.set(repoPath(file), normalize(text)) })
  return files
}

function libFiles(dir = resolve(ROOT, 'lib')): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? libFiles(join(dir, entry.name)) : [repoPath(join(dir, entry.name))])
}

describe('committed build output', () => {
  // Both tsc projects, in build order: the client project rewrites the shared files.
  const emitted = new Map([...emit('tsconfig.json'), ...emit('tsconfig.client.json')])

  it('matches what tsc emits from src/ today', () => {
    const stale = [...emitted].filter(([path, text]) =>
      !existsSync(resolve(ROOT, path)) || normalize(readFileSync(resolve(ROOT, path), 'utf8')) !== text).map(([path]) => path)
    expect(stale, REBUILD).toEqual([])
  })

  it('has no output left over from deleted sources', () => {
    const orphans = libFiles().filter(path => !emitted.has(path) && path !== BUNDLE && path !== `${BUNDLE}.map`)
    expect(orphans, 'delete these from lib/: their sources are gone').toEqual([])
  })

  it('bundles the current client build', () => {
    const inputs = parseBundleInputs(readFileSync(resolve(ROOT, BUNDLE), 'utf8'))
    expect(inputs, `${BUNDLE} carries no input hash: ${REBUILD}`).toBeDefined()
    expect(inputs!.files).toContain('lib/client/index.js')
    const missing = inputs!.files.filter(path => !existsSync(resolve(ROOT, path)))
    expect(missing, REBUILD).toEqual([])
    expect(bundleInputsHash(ROOT, inputs!.files), REBUILD).toBe(inputs!.sha256)
  })
})
