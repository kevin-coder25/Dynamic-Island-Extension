/**
 * GNOME 51 internal adapter. Shadows MessageTray._showNotification on the single tray instance, the point
 * where a queued notification becomes a banner. Unclaimed notifications continue to the native method.
 */
export class BannerReplacement {
    constructor(tray, claim) {
        this._tray = tray;
        const original = tray._showNotification;
        if (typeof original !== 'function' || !Array.isArray(tray._notificationQueue) ||
            Object.hasOwn(tray, '_showNotification')) {
            console.warn('[fedora-dynamic-island] banner-replacement-unavailable');
            return;
        }
        this._replacement = () => {
            let claimed = false;
            while (tray._notificationQueue.length && claim(tray._notificationQueue[0])) {
                tray._notificationQueue.shift();
                claimed = true;
            }
            if (claimed) tray.emit('queue-changed');
            if (tray._notificationQueue.length) original.call(tray);
        };
        tray._showNotification = this._replacement;
    }

    destroy() {
        // Never remove a wrapper installed later by someone else.
        if (this._replacement && this._tray._showNotification === this._replacement)
            delete this._tray._showNotification;
        this._replacement = null;
    }
}
