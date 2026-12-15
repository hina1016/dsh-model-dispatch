import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import YAML from 'yaml'

/**
 * What the native-host contract test, scripts/verify-host.mjs, relies on
 * outside the script: the client bundle it requires the host to compose and
 * serve, and the CI job whose runs docs/verified-versions.md records.
 */
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n')
const pkg = JSON.parse(read('package.json'))
interface Step { name?: string; env?: Record<string, string>; run?: string; uses?: string; with?: Record<string, string> }
const workflow = YAML.parse(read('.github/workflows/regression.yml'))
const steps: Step[] = workflow.jobs['native-host'].steps
const phases = steps.filter(step => step.run?.includes('scripts/verify-host.mjs'))

describe('the client bundle the host composes', () => {
  // The host composes a client half only for a dsh.client declaration for
  // the web, and serves the file exports['./client'] names: a string, or the
  // default of a conditions object.
  it('is declared for the web in dsh.client', () => {
    expect(pkg.dsh?.client, 'package.json dsh.client').toBeTypeOf('object')
    expect(pkg.dsh.client.platform, 'package.json dsh.client.platform').toBe('web')
  })

  it("is exported as ./client from lib/client.js, which the build writes", () => {
    const client = pkg.exports?.['./client']
    expect(typeof client === 'string' ? client : client?.default, "package.json exports['./client']").toBe('./lib/client.js')
    expect(existsSync(resolve(ROOT, 'lib/client.js')), 'lib/client.js is missing: run `npm run build`').toBe(true)
  })
})

// docs/verified-versions.md: a verified version passed the initial, resume
// and historical phases, the later two on the initial phase's home and report.
describe('the native-host CI job', () => {
  it('runs the three phases of a verified version on one DSH home', () => {
    expect(phases.map(step => step.env?.DSH_TEST_PHASE ?? 'initial'), 'native-host steps running scripts/verify-host.mjs, by DSH_TEST_PHASE').toEqual(['initial', 'resume', 'historical'])
    const [initial, ...later] = phases
    expect(initial?.env?.DSH_TEST_HOME, 'the initial step sets the DSH_TEST_HOME the later phases reuse').toBeTruthy()
    expect(initial?.env?.DSH_TEST_REPORT, 'the initial step writes a report').toBeTruthy()
    for (const step of later) {
      expect(step.env?.DSH_TEST_HOME, `${step.name}: DSH_TEST_HOME`).toBe(initial?.env?.DSH_TEST_HOME)
      expect(step.env?.DSH_TEST_PREVIOUS_REPORT, `${step.name}: DSH_TEST_PREVIOUS_REPORT`).toBe(initial?.env?.DSH_TEST_REPORT)
    }
  })

  it('uploads the report of every phase', () => {
    const upload = steps.find(step => step.uses?.startsWith('actions/upload-artifact'))
    const paths = String(upload?.with?.path ?? '').split('\n').map(line => line.trim()).filter(Boolean)
    expect(paths, 'the upload-artifact paths').toEqual(phases.map(step => step.env?.DSH_TEST_REPORT))
  })

  it('is the run docs/verified-versions.md describes', () => {
    const docs = read('docs/verified-versions.md')
    expect(workflow.jobs['native-host'].strategy.matrix.os).toEqual(expect.arrayContaining(['windows-latest', 'macos-latest']))
    const example = /for example ([\w.-]+)/.exec(workflow.on.workflow_dispatch.inputs.dsh_version.description)?.[1]
    const ci = docs.split('\n').find(line => line.startsWith('- **CI**'))
    expect(ci, 'the CI line of docs/verified-versions.md').toContain(`\`${example}\``)
    // The versions the job runs without input are recorded as passed.
    const listed: string[] = JSON.parse(/\|\| '(\[[^']*\])'/.exec(workflow.jobs['native-host'].strategy.matrix.dsh)?.[1] ?? '[]')
    expect(listed.length, 'the versions the native-host job runs by default').toBeGreaterThan(0)
    for (const version of listed) expect(docs, `docs/verified-versions.md records ${version} as passed`).toContain(`### ${version}：通过`)
  })
})
