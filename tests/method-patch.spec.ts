import { Context, Service } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { patchMethod } from '../src/method-patch.ts'

class Host { run() { return 'native' } }
/** A host service as cordis hands it out: methods on the class, every read through the cordis proxy. */
class Runtime extends Service {
  selectModel(childId: string) { return `native:${childId}` }
  /** The host's own call path, which reads the method through `this`. */
  selectModelByUser(childId: string) { return this.selectModel(childId) }
}
function service() {
  const root = new Context()
  new Runtime(root, 'subagents')
  const read = () => root.get('subagents') as unknown as Runtime
  return { runtime: read(), read }
}

describe('patchMethod', () => {
  it('replaces an own method of a plain object and puts the same property back', () => {
    const original = () => 'native'
    const hidden = Object.defineProperty({}, 'run', { value: original, writable: false, enumerable: false, configurable: true })
    for (const target of [{ run: original }, hidden] as { run(): string }[]) {
      const before = Object.getOwnPropertyDescriptor(target, 'run')
      const restore = patchMethod(target, 'run', () => 'patched')
      expect(target.run()).toBe('patched')
      restore()
      expect(Object.getOwnPropertyDescriptor(target, 'run')).toEqual(before)
    }
  })

  it('deletes its own property when the method was inherited, so the prototype method shows again', () => {
    const host = new Host()
    const restore = patchMethod(host, 'run', () => 'patched')
    expect(Object.getOwnPropertyDescriptor(host, 'run')).toMatchObject({ writable: true, enumerable: false, configurable: true })
    expect(host.run()).toBe('patched')
    restore()
    expect(Object.hasOwn(host, 'run')).toBe(false)
    expect(host.run()).toBe('native')
  })

  it('takes the patch off a cordis Service, whose proxy returns a fresh method on every read', () => {
    const { runtime, read } = service()
    const replacement = (childId: string) => `patched:${childId}`
    const restore = patchMethod(runtime, 'selectModel', replacement)
    // Why identity cannot tell: the proxy shadows every method it hands out.
    expect(runtime.selectModel).not.toBe(replacement)
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')?.value).toBe(replacement)
    expect(read().selectModelByUser('c1')).toBe('patched:c1')
    restore()
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')).toBeUndefined()
    expect(read().selectModelByUser('c1')).toBe('native:c1')
  })

  it('leaves a method someone else replaced after us in place', () => {
    const host = new Host(); const theirs = () => 'theirs'
    const restore = patchMethod(host, 'run', () => 'ours')
    host.run = theirs
    restore()
    expect(host.run).toBe(theirs)

    // On a cordis Service a plain assignment lands on the instance through the proxy.
    const { runtime, read } = service()
    const undo = patchMethod(runtime, 'selectModel', () => 'ours')
    runtime.selectModel = (childId: string) => `theirs:${childId}`
    undo()
    expect(read().selectModelByUser('c1')).toBe('theirs:c1')

    // Undone out of order, ours never takes a later patch off.
    const other = new Host()
    const first = patchMethod(other, 'run', () => 'first')
    patchMethod(other, 'run', () => 'second')
    first()
    expect(other.run()).toBe('second')
  })

  it('takes stacked patches off in reverse order and counts only the first call of an undo', () => {
    const host = new Host()
    const first = patchMethod(host, 'run', () => 'first')
    const second = patchMethod(host, 'run', () => 'second')
    second()
    expect(host.run()).toBe('first')
    first()
    expect(Object.hasOwn(host, 'run')).toBe(false)

    const replacement = () => 'patched'
    const stale = patchMethod(host, 'run', replacement)
    stale()
    const current = patchMethod(host, 'run', replacement)
    // A spent undo must not take the newer patch of the same function off.
    stale()
    expect(host.run()).toBe('patched')
    current()
    expect(host.run()).toBe('native')
  })

  it('patches a cordis Service again after the undo without stacking on the old patch', () => {
    const { runtime, read } = service()
    const calls: string[] = []
    for (const round of ['load', 'reload']) {
      // Read the way a wrapper reads its original: through the proxy.
      const original = runtime.selectModel
      const restore = patchMethod(runtime, 'selectModel', (childId: string) => { calls.push(round); return original.call(runtime, childId) })
      expect(read().selectModelByUser('c1')).toBe('native:c1')
      restore()
    }
    expect(calls).toEqual(['load', 'reload'])
    expect(Object.getOwnPropertyDescriptor(runtime, 'selectModel')).toBeUndefined()
  })
})
