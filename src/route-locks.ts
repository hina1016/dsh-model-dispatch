/** One durable authority per child; unknown/corrupt records never become defaults. */
import { readFile } from 'node:fs/promises'
import { writeAtomicJson } from './atomic-json.ts'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { type RouteLock, type RouteSource } from './route-contract.ts'
import type { ModelSelectionConfig } from './shared.ts'
export function validSelection(value: unknown): value is ModelSelectionConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const row = value as ModelSelectionConfig
  return typeof row.provider === 'string' && row.provider.trim().length > 0
    && typeof row.model === 'string' && row.model.trim().length > 0
    && (row.reasoningEffort === undefined || (typeof row.reasoningEffort === 'string' && row.reasoningEffort.trim().length > 0))
}
const sources: RouteSource[] = ['session', 'default', 'follow-main', 'inherited-lock', 'user-confirmed']
function validLock(value: unknown, id: string): value is RouteLock {
  if (!value || typeof value !== 'object') return false
  const row = value as RouteLock
  return row.childId === id && typeof row.parentId === 'string' && row.parentId.length > 0
    && row.policyVersion === 1 && typeof row.revision === 'string' && row.revision.length > 0
    && sources.includes(row.source) && validSelection(row.selection)
}
export interface LockStore {
  ready(): Promise<void>
  get(id: string): RouteLock | undefined
  set(lock: RouteLock): Promise<void>
  /** Replace or remove a child's lock only while it still has the expected revision (none: no lock). */
  replace(childId: string, lock: RouteLock | undefined, expected: string | undefined): Promise<void>
}
export class RouteLockStore implements LockStore {
  private values = new Map<string, RouteLock>()
  private loading?: Promise<void>
  private writing: Promise<void> = Promise.resolve()
  constructor(private path = join(resolveDshHome(), 'storages/model-switch/child-route-locks.json')) {}
  ready(): Promise<void> { return this.loading ??= this.load() }
  get(id: string): RouteLock | undefined {
    const value = this.values.get(id)
    return value === undefined ? undefined : structuredClone(value)
  }
  async set(lock: RouteLock): Promise<void> {
    if (!validLock(lock, lock.childId)) throw new Error('Invalid child model lock')
    const detached = structuredClone(lock)
    await this.write(values => {
      if (values.has(detached.childId)) throw new Error('The child model is already locked; changing it requires a new child')
      values.set(detached.childId, detached)
    })
  }
  async replace(childId: string, lock: RouteLock | undefined, expected: string | undefined): Promise<void> {
    if (lock !== undefined && !validLock(lock, childId)) throw new Error('Invalid child model lock')
    const detached = lock === undefined ? undefined : structuredClone(lock)
    await this.write(values => {
      if (values.get(childId)?.revision !== expected) throw new Error('The child model lock changed concurrently; try again')
      if (detached === undefined) values.delete(childId); else values.set(childId, detached)
    })
  }
  /** One write at a time; memory changes only after the file does. */
  private async write(change: (values: Map<string, RouteLock>) => void): Promise<void> {
    await this.ready()
    const operation = this.writing.then(async () => {
      const next = new Map(this.values)
      change(next)
      await writeAtomicJson(this.path, { version: 1, locks: Object.fromEntries(next) })
      this.values = next
    })
    this.writing = operation.catch(() => {})
    await operation
  }
  private async load(): Promise<void> {
    let text: string
    try { text = await readFile(this.path, 'utf8') } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code === 'ENOENT') return
      throw new Error('Cannot read child model locks', { cause })
    }
    try {
      const data = JSON.parse(text)
      if (data?.version !== 1 || !data.locks || typeof data.locks !== 'object' || Array.isArray(data.locks)) throw new Error('invalid lock document')
      const next = new Map<string, RouteLock>()
      for (const [id, value] of Object.entries(data.locks)) {
        if (!validLock(value, id)) throw new Error('invalid lock entry')
        next.set(id, value)
      }
      this.values = next
    } catch (cause) { throw new Error('Child model locks are corrupt; generation is blocked', { cause }) }
  }
}
