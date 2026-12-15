/** Where a model menu sits beside its trigger, and how it follows the trigger while open. */
/** A box in viewport coordinates, as `getBoundingClientRect` reports it. */
export interface ViewportBox {
    top: number;
    bottom: number;
    left: number;
    right: number;
}
/** The menu's fixed position. An upward menu's `top` is its bottom edge: the stylesheet's translateY anchors it there. */
export interface MenuPlacement {
    left: number;
    top: number;
    height: number;
    upwards: boolean;
}
/**
 * The menu is up to 360px wide and 520px tall, at least 160px tall, 8px from
 * the trigger and 12px inside the viewport. `top` opens upwards when 240px or
 * more is free above, or more is free above than below; `bottom` opens
 * downwards unless less than 240px is free below and more is free above.
 */
export declare function menuPlacement(trigger: ViewportBox, viewport: {
    width: number;
    height: number;
}, placement: 'top' | 'bottom'): MenuPlacement;
export interface MenuAnchor {
    /** The trigger, or null once it has unmounted. */
    trigger: () => Element | null;
    /** The open menu: its own lists scroll without moving it. */
    menu: () => Node | null;
    placement: 'top' | 'bottom';
    /** Shows the menu at a placement: once on start, then only when the placement changes. */
    place: (next: MenuPlacement) => void;
    close: () => void;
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
export declare function followTrigger(anchor: MenuAnchor): () => void;
