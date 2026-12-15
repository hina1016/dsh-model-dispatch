/** Patch a method on a host object so the plugin's unload can take the patch back. */
type Method = (...args: never[]) => unknown

/**
 * Install `replacement` as the own property `key` of `target` and return its
 * undo. A cordis Service proxy hands out a fresh shadow of a method on every
 * read, so `target[key] === replacement` never holds there; the undo reads the
 * own property descriptor, which the proxy passes through to the instance.
 * It puts back the own property that was there before, or deletes ours so the
 * prototype method shows again. Once someone else has replaced the method
 * after us it leaves theirs in place. Only the first call of the undo counts.
 */
export function patchMethod<T extends object, K extends keyof T>(target: T, key: K, replacement: Extract<T[K], Method>): () => void {
  const previous = Object.getOwnPropertyDescriptor(target, key)
  // Shaped like what it shadows: a class method is not enumerable.
  Object.defineProperty(target, key, { value: replacement, writable: true,
    enumerable: previous?.enumerable ?? false, configurable: previous?.configurable ?? true })
  let done = false
  return () => {
    if (done) return
    done = true
    if (Object.getOwnPropertyDescriptor(target, key)?.value !== replacement) return
    if (previous) Object.defineProperty(target, key, previous)
    else Reflect.deleteProperty(target, key)
  }
}
