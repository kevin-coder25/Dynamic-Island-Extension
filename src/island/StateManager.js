/** Pure interaction policy: preview on hover/focus, click to pin, Escape to dismiss. */
export class StateManager {
    constructor() {
        this.hovered = false;
        this.focused = false;
        this.pinned = false;
        this.suppressed = false;
    }

    get expanded() {
        return this.pinned || (!this.suppressed && (this.hovered || this.focused));
    }

    setPresence(kind, present) {
        if (kind !== 'hovered' && kind !== 'focused')
            throw new Error('Unknown presence kind');
        this[kind] = Boolean(present);
        if (!this.hovered && !this.focused)
            this.suppressed = false;
    }

    toggle() {
        if (this.pinned)
            this.dismiss();
        else {
            this.pinned = true;
            this.suppressed = false;
        }
    }

    dismiss() {
        this.pinned = false;
        // Keep it closed until the pointer/focus leaves, or an explicit click.
        this.suppressed = this.hovered || this.focused;
    }
}
