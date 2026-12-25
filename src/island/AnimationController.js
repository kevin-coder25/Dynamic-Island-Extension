/** At most one transition per property; no loops or asynchronous completion hooks. */
export class AnimationController {
    constructor(actor, content, mode) {
        this._actor = actor;
        this._content = content;
        this._mode = mode;
    }

    update({width, height, expanded, duration}) {
        if (!this._actor)
            return;
        this._actor.remove_all_transitions();
        this._content.remove_all_transitions();
        this._actor.ease({width, height, duration, mode: this._mode});
        this._content.ease({opacity: expanded ? 255 : 0, duration, mode: this._mode});
    }

    destroy() {
        this._actor?.remove_all_transitions();
        this._content?.remove_all_transitions();
        this._actor = null;
        this._content = null;
    }
}

export function animationDuration(enabled, reducedMotion, shellAnimations, milliseconds) {
    return enabled && !reducedMotion && shellAnimations ? milliseconds : 0;
}

const WIDTH = {idle: 200, activity: 360, expanded: 400};
const BORDER = 1;

/**
 * Dimensions are stage pixels; keep margins on narrow or scaled monitors.
 * In the panel the island covers the clock; otherwise it floats below the panel.
 */
export function islandGeometry(monitor, {panelHeight, panelOffset = panelHeight, scale, inPanel = false,
    offset = 0, mode = 'idle', contentHeight = 0, clockWidth = 0}) {
    const margin = 8 * scale;
    const gap = inPanel ? 2 * scale : margin;
    const wanted = mode === 'idle' && inPanel ? Math.max(WIDTH.idle * scale, clockWidth) : WIDTH[mode] * scale;
    const width = Math.max(1, Math.min(wanted, monitor.width - 2 * margin));
    const y = monitor.y + (inPanel ? gap : Math.max(panelOffset, offset) + gap);
    const compact = inPanel ? Math.max(24 * scale, panelHeight - 2 * gap) : 36 * scale;
    const headerHeight = mode === 'expanded' ? Math.max(40 * scale, compact) : compact;
    const height = Math.max(1, Math.min(headerHeight + contentHeight + (mode === 'expanded' ? 2 * BORDER * scale : 0),
        monitor.y + monitor.height - y - margin));
    return {width, height, headerHeight, y, x: Math.round(monitor.x + (monitor.width - width) / 2)};
}
