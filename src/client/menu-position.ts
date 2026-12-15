/** Where a model menu sits beside its trigger, and how it follows the trigger while open. */

/** A box in viewport coordinates, as `getBoundingClientRect` reports it. */
export interface ViewportBox { top: number; bottom: number; left: number; right: number }
/** The menu's fixed position. An upward menu's `top` is its bottom edge: the stylesheet's translateY anchors it there. */
export interface MenuPlacement { left: number; top: number; height: number; upwards: boolean }

/**
 * The menu is up to 360px wide and 520px tall, at least 160px tall, 8px from
 * the trigger and 12px inside the viewport. `top` opens upwards when 240px or
 * more is free above, or more is free above than below; `bottom` opens
 * downwards unless less than 240px is free below and more is free above.
 */
export function menuPlacement(trigger: ViewportBox, viewport: { width: number; height: number }, placement: 'top' | 'bottom'): MenuPlacement {
  const width = Math.min(360, viewport.width - 24)
  const above = trigger.top - 12
  const below = viewport.height - trigger.bottom - 12
  const upwards = placement === 'top' ? above >= 240 || above > below : below < 240 && above > below
  const height = Math.min(520, upwards ? above : below)
  const left = Math.max(12, Math.min(placement === 'top' ? trigger.right - width : trigger.left, viewport.width - width - 12))
  return { left, top: upwards ? trigger.top - 8 : trigger.bottom + 8, height: Math.max(160, height), upwards }
}

export interface MenuAnchor {
  /** The trigger, or null once it has unmounted. */
  trigger: () => Element | null
  /** The open menu: its own lists scroll without moving it. */
  menu: () => Node | null
  placement: 'top' | 'bottom'
  /** Shows the menu at a placement: once on start, then only when the placement changes. */
  place: (next: MenuPlacement) => void
  close: () => void
}

/**
 * Places an open menu beside its trigger and keeps it there. A scroll outside
 * the menu or a resize repositions it, once per animation frame; a scroll alone
 * never closes it, since the conversation scrolls itself while a reply streams.
 * It closes once the trigger has unmounted, is outside the viewport, or is
 * clipped away by a scrolling ancestor; an IntersectionObserver reports the
 * last, and without one only the viewport counts. Returns the cleanup, which
 * also cancels a pending frame.
 */
export function followTrigger(anchor: MenuAnchor): () => void {
  let shown: MenuPlacement | undefined
  let frame: number | undefined
  let observer: IntersectionObserver | undefined
  // Entries queued before the observer disconnects can still arrive.
  let stopped = false
  const show = (box: ViewportBox, viewport: { width: number; height: number }): void => {
    const next = menuPlacement(box, viewport, anchor.placement)
    if (shown !== undefined && next.left === shown.left && next.top === shown.top && next.height === shown.height && next.upwards === shown.upwards) return
    shown = next
    anchor.place(next)
  }
  const update = (): void => {
    frame = undefined
    const trigger = anchor.trigger()
    const box = trigger?.isConnected ? trigger.getBoundingClientRect() : undefined
    const viewport = { width: window.innerWidth, height: window.innerHeight }
    if (box === undefined || box.bottom <= 0 || box.top >= viewport.height || box.right <= 0 || box.left >= viewport.width) anchor.close()
    else show(box, viewport)
  }
  const schedule = (): void => { if (frame === undefined) frame = requestAnimationFrame(update) }
  const scrolled = (event: Event): void => { if (!anchor.menu()?.contains(event.target as Node | null)) schedule() }
  const trigger = anchor.trigger()
  if (trigger !== null) {
    show(trigger.getBoundingClientRect(), { width: window.innerWidth, height: window.innerHeight })
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver(entries => { if (!stopped && entries.at(-1)?.isIntersecting === false) anchor.close() })
      observer.observe(trigger)
    }
  }
  document.addEventListener('scroll', scrolled, true)
  window.addEventListener('resize', schedule)
  return () => {
    stopped = true
    if (frame !== undefined) cancelAnimationFrame(frame)
    observer?.disconnect()
    document.removeEventListener('scroll', scrolled, true)
    window.removeEventListener('resize', schedule)
  }
}
