// The repository files the client bundle is built from, and their hash.
// tsdown.config.ts appends the line to lib/client.js; tests/lib-fresh.spec.ts
// recomputes it, so a source change whose bundle was not rebuilt fails `npm test`.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export const BUNDLE_INPUTS_MARK = '//# dsh-bundle-inputs '

/** Repository-relative `/` paths of bundled modules; node_modules and virtual modules are left out. */
export function bundleInputPaths(root, moduleIds, virtualPath = id => id) {
  const paths = new Set()
  for (const id of moduleIds) {
    const path = virtualPath(id)
    if (path === undefined || path.startsWith('\0')) continue
    const rel = relative(root, resolve(root, path))
    if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('node_modules')) continue
    paths.add(rel.split(sep).join('/'))
  }
  return [...paths].sort()
}

/** Line endings are normalized so a Windows checkout hashes the same. */
export function bundleInputsHash(root, paths) {
  const hash = createHash('sha256')
  for (const path of [...paths].sort()) {
    hash.update(path).update('\0').update(readFileSync(resolve(root, path), 'utf8').replace(/\r\n/g, '\n')).update('\0')
  }
  return hash.digest('hex')
}

export function bundleInputsLine(root, paths) {
  const sorted = [...paths].sort()
  return `${BUNDLE_INPUTS_MARK}sha256=${bundleInputsHash(root, sorted)} files=${sorted.join(',')}`
}

/** The recorded inputs of a built bundle, or undefined when it carries none. */
export function parseBundleInputs(code) {
  const line = code.split('\n').find(text => text.startsWith(BUNDLE_INPUTS_MARK))
  const match = line?.match(/sha256=([0-9a-f]{64}) files=(\S+)/)
  return match ? { sha256: match[1], files: match[2].split(',') } : undefined
}
