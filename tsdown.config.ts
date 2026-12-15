/**
 * Browser client bundle for dsh-model-switch (DeepSeek Harness clientBundle protocol).
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, relative, resolve as resolvePath, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { transform } from 'lightningcss'
import { defineConfig, type UserConfig } from 'tsdown'
import { bundleInputPaths, bundleInputsLine } from './scripts/bundle-inputs.mjs'

// Module ids the host module system supplies: React through its provides,
// the rest as package entries (`<package>` and `<package>/client` name the same entry).
const PLATFORM_MODULES = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
]

// The official question/plan-review carrier. Only its types are imported
// today; listing it keeps a runtime import external, loaded by the host
// through package.json `dsh.client.inject`.
const QUESTIONS_CARRIER = '@deepseek-ai/dsh-client-ui-user-questions/client'
const CLIENT_EXTERNALS: readonly string[] = [...PLATFORM_MODULES, QUESTIONS_CARRIER]
const INLINE_SAFE = /^@deepseek-ai\/dsh-(host-apiproxy|session|llm|tools|brand)(\/|$)/
const VENDORED_LIBRARY = /^@deepseek-ai\/(cosmokit|schemastery)(\/|$)/
const GENERATED_REMOTE = /^@deepseek-ai\/dsh-[a-z0-9]+(?:-[a-z0-9]+)*\/remote$/
const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

const PLUGIN_ID: string = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
).name
// Module ids and CSS-module hashes use paths relative to the repository, so
// the bundle is the same wherever it is built and carries no local path.
const ROOT = dirname(fileURLToPath(import.meta.url))
const repoPath = (path: string): string => relative(ROOT, path).split(sep).join('/')

// CSS of the bundled CSS modules, by path within the package. The bundle's
// registration hands it to the host as `meta().stylesheets`; the host renderer
// installs, replaces and removes the style elements, so the code never does.
const stylesheets = new Map<string, string>()
function registrationMeta(): string {
  const entries = [...stylesheets].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([path, css]) => `${JSON.stringify(path)}: { text: () => ${JSON.stringify(css)} }`)
  return `meta: () => ({ stylesheets: { ${entries.join(', ')} } })`
}

const config: UserConfig = {
  name: `${PLUGIN_ID}/client`,
  entry: { client: 'lib/client/index.js' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  dts: false,
  sourcemap: true,
  clean: false,
  external: [...CLIENT_EXTERNALS],
  define: {
    'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env.MODE': JSON.stringify(process.env.NODE_ENV ?? 'production'),
    'import.meta.env': JSON.stringify({ MODE: process.env.NODE_ENV ?? 'production' }),
  },
  noExternal: (id: string) => (CLIENT_EXTERNALS.includes(id) ? undefined : true),
  plugins: [{
    name: 'dsh-client-bundle-purity',
    resolveId(source: string) {
      if (!source.startsWith('@deepseek-ai/')) return null
      if (CLIENT_EXTERNALS.includes(source)) return null
      if (VENDORED_LIBRARY.test(source)) return null
      if (INLINE_SAFE.test(source) || GENERATED_REMOTE.test(source)) return null
      throw new Error(
        `client bundle purity: "${source}" is not allowed — collaborate through cordis services`,
      )
    },
  }, {
    name: 'dsh-css-modules-meta',
    buildStart() { stylesheets.clear() },
    resolveId(source: string, importer: string | undefined) {
      if (!source.endsWith('.module.css')) return null
      const abs = importer !== undefined ? sourceAssetPath(source, importer) : source
      return CSS_VIRTUAL_PREFIX + (isAbsolute(abs) ? repoPath(abs) : abs) + CSS_VIRTUAL_SUFFIX
    },
    async load(virtualId: string) {
      if (!virtualId.startsWith(CSS_VIRTUAL_PREFIX)) return null
      const cssPath = virtualId.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
      const fileId = resolvePath(ROOT, cssPath)
      this.addWatchFile(fileId)
      const source = readFileSync(fileId)
      const { code, exports: cssExports } = transform({
        filename: cssPath,
        code: source,
        cssModules: { pattern: '[hash]_[local]' },
        minify: true,
      })
      const classMap: Record<string, string> = {}
      const sorted = Object.entries(cssExports ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      for (const [local, exp] of sorted) classMap[local] = exp.name
      stylesheets.set(cssPath, code.toString())
      return `export default ${JSON.stringify(classMap)};`
    },
  }, {
    name: 'dsh-bundle-inputs',
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue
        const paths = bundleInputPaths(ROOT, chunk.moduleIds, (id: string) =>
          id.startsWith(CSS_VIRTUAL_PREFIX) ? id.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length) : id)
        chunk.code += `\n${bundleInputsLine(ROOT, [...paths, 'tsdown.config.ts'])}\n`
      }
    },
  }],
  outputOptions: {
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
    footer: () => `return module.exports; }, ${registrationMeta()} });`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
  },
}

function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolvePath(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const marker = `${sep}lib${sep}`
  const srcIndex = emitted.indexOf(marker)
  if (srcIndex !== -1) {
    const srcPath = `${emitted.slice(0, srcIndex)}${sep}src${sep}${emitted.slice(srcIndex + marker.length)}`
    if (existsSync(srcPath)) return srcPath
  }
  return source
}

export default config
