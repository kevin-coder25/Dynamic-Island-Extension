import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import {BannerReplacement} from './BannerReplacement.js';
import {Resources} from '../utils/Resources.js';
import {plainText, singleLine, themedIconName} from '../utils/Validation.js';

const reportCleanup = () => console.error('[fedora-dynamic-island] notification-cleanup-failed');

const MAX_ACTIONS = 3;

/**
 * Shows eligible notifications in the island. History stays in GNOME. A notification is destroyed only by an
 * explicit user action, or when it is transient and the island stood in for the banner that would expire it.
 */
export class NotificationManager {
    constructor(settings, widget) {
        this._settings = settings;
        this._widget = widget;
        this._resources = new Resources(reportCleanup);
        this._sources = new Map();
        this._current = null;
        this._currentResources = null;
        this._timer = 0;
        this._claimed = false;
        this._superseded = 0;
        this._banner = null;
        this._bannerResources = new Resources(reportCleanup);
        this._disposed = false;
        try {
            this._desktopSettings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
            widget.onHideNotification = () => this.clear();
            widget.onDismissNotification = () => this.dismiss();
            widget.onActivateNotification = () => this._invoke(notification => notification.activate());
            widget.onNotificationAction = index => this._invoke(notification => notification.actions[index]?.activate());
            widget.countNotifications = () => Main.messageTray.getSources()
                .reduce((total, source) => total + source.notifications.length, 0);
            const banners = new BannerReplacement(Main.messageTray, notification => this._claim(notification));
            this._resources.add(() => banners.destroy());
            this._resources.connect(Main.messageTray, 'source-added', (_tray, source) => this._safe(() => this._watch(source)));
            this._resources.connect(Main.messageTray, 'source-removed', (_tray, source) => this._unwatch(source));
            this._resources.connect(this._desktopSettings, 'changed::show-banners', () => this._refreshPolicy());
            this._resources.connect(settings, 'changed::notifications-enabled', () => this._refreshPolicy());
            this._resources.connect(settings, 'changed::notification-details', () => this._safe(() => this._update()));
            this._resources.connect(settings, 'changed::notification-timeout', () => this._armTimeout());
            this._resources.connect(Main.sessionMode, 'updated', () => this.clear());
            this._resources.connect(Main.overview, 'showing', () => this.clear());
            this._resources.connect(global.display, 'in-fullscreen-changed', () => this._refreshPolicy());
            this._resources.connect(Main.messageTray, 'notify::visible', () => this._safe(() => this._place()));
            this._resources.connect(Main.layoutManager, 'monitors-changed', () => this._refreshPolicy());
            // Observe future additions only. Never replay private notification history.
            for (const source of Main.messageTray.getSources())
                this._watch(source);
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    _safe(callback) {
        if (this._disposed)
            return;
        try {
            callback();
        } catch {
            this.clear();
            console.error('[fedora-dynamic-island] notification-adapter-error');
        }
    }

    _watch(source) {
        if (this._sources.has(source))
            return;
        const resources = new Resources(reportCleanup);
        this._sources.set(source, resources);
        resources.connect(source, 'notification-added', (_source, notification) => this._safe(() => this._show(notification)));
        // A replaced notification can request a fresh banner after our card expired.
        // GNOME may acknowledge it before this observer runs; the request is new delivery.
        resources.connect(source, 'notification-request-banner', (_source, notification) =>
            this._safe(() => this._show(notification, true)));
        resources.connect(source, 'notify::policy', () => {
            this._unwatch(source);
            this._safe(() => this._watch(source));
        });
        resources.connect(source.policy, 'notify', () => this._refreshPolicy());
    }

    _unwatch(source) {
        const resources = this._sources.get(source);
        this._sources.delete(source);
        resources?.destroy();
        if (this._current?.source === source) {
            this._claimed = false;
            this.clear();
        }
    }

    _eligible(notification) {
        return this._settings.get_boolean('notifications-enabled') &&
            this._desktopSettings.get_boolean('show-banners') &&
            Main.sessionMode.currentMode === 'user' && !Main.overview.visible &&
            Boolean(Main.layoutManager.primaryMonitor) && !Main.layoutManager.primaryMonitor.inFullscreen &&
            notification.source.policy.enable && notification.source.policy.showBanners &&
            notification.urgency !== MessageTray.Urgency.LOW;
    }

    /** Take over a native banner. False leaves it to GNOME, so nothing is lost. */
    _claim(notification) {
        if (this._disposed || !this._settings.get_boolean('replace-banners') || !this._eligible(notification))
            return false;
        this._show(notification, true);
        if (this._current !== notification)
            return false;
        this._claimed = true;
        // The same bookkeeping GNOME performs when it displays a banner.
        notification.acknowledged = true;
        notification.playSound();
        return true;
    }

    _invoke(callback) {
        const notification = this._current;
        if (!notification)
            return;
        // Activation normally destroys the notification, so release our reference first.
        this._claimed = false;
        this.clear();
        this._widget.collapse();
        this._safe(() => callback(notification));
    }

    _show(notification, requested = false) {
        if (!this._eligible(notification) || (!requested && notification.acknowledged))
            return;
        if (this._current === notification) {
            this._update();
            return;
        }
        const superseded = this._current ? this._superseded + 1 : 0;
        this._release();
        this._superseded = superseded;
        this._current = notification;
        const resources = new Resources(reportCleanup);
        this._currentResources = resources;
        resources.connect(notification, 'destroy', () => {
            this._claimed = false;
            this.clear();
        });
        for (const property of ['title', 'body', 'gicon', 'privacy-scope', 'urgency'])
            resources.connect(notification, `notify::${property}`, () => this._safe(() => this._update()));
        for (const signal of ['action-added', 'action-removed'])
            resources.connect(notification, signal, () => this._safe(() => this._update()));
        resources.connect(notification.source, 'notify::title', () => this._safe(() => this._update()));
        resources.connect(notification.source, 'notify::icon', () => this._safe(() => this._update()));
        this._update();
    }

    _update() {
        const notification = this._current;
        if (!notification)
            return;
        if (!this._eligible(notification)) {
            this.clear();
            return;
        }
        const details = this._settings.get_boolean('notification-details');
        const icon = notification.source.icon instanceof Gio.ThemedIcon
            ? notification.source.icon : notification.gicon;
        this._widget.setNotification({
            app: singleLine(notification.source.title, 80) || 'Application',
            title: details ? singleLine(notification.title, 160) : 'New notification',
            body: details ? plainText(notification.body, 600) : 'Notification details are hidden',
            icon: themedIconName(icon instanceof Gio.ThemedIcon ? icon.get_names() : []),
            actions: details ? notification.actions.slice(0, MAX_ACTIONS)
                .map(action => singleLine(action.label, 40) || 'Open') : [],
            more: this._superseded,
        });
        this._armTimeout();
        this._place();
    }

    _refreshPolicy() {
        this._safe(() => {
            if (this._current && !this._eligible(this._current))
                this.clear();
            else
                this._place();
        });
    }

    _armTimeout() {
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
        // GNOME keeps critical notifications on screen until they are handled.
        if (!this._current || this._disposed || this._current.urgency === MessageTray.Urgency.CRITICAL)
            return;
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT,
            this._settings.get_int('notification-timeout'), () => {
                this._timer = 0;
                if (this._widget.engaged)
                    this._armTimeout();
                else
                    this.clear();
                return GLib.SOURCE_REMOVE;
            });
    }

    _place() {
        const tray = Main.messageTray;
        const banner = this._current && tray.visible ? tray._banner : null;
        if (banner !== this._banner) {
            this._bannerResources.destroy();
            this._banner = banner;
            if (banner) {
                this._bannerResources.connect(banner, 'notify::height', () => this._safe(() => this._place()));
                this._bannerResources.connect(banner, 'destroy', () => {
                    this._bannerResources.destroy();
                    this._banner = null;
                    this._widget.setNotificationOffset(0);
                });
            }
        }
        const monitor = Main.layoutManager.primaryMonitor;
        let offset = 0;
        if (banner && monitor) {
            // Read allocated properties only: transformed geometry forces allocation
            // and can recursively re-enter this height-notify handler.
            const y = tray.y;
            const height = banner.height;
            offset = Math.max(0, y + height - monitor.y + 8 * St.ThemeContext.get_for_stage(global.stage).scale_factor);
        }
        this._widget.setNotificationOffset(offset);
    }

    clear() {
        this._release();
        this._superseded = 0;
        this._widget.setNotification(null);
        this._widget.setNotificationOffset(0);
    }

    _release() {
        const expired = this._claimed && !this._disposed && this._current?.isTransient ? this._current : null;
        this._claimed = false;
        this._current = null;
        this._currentResources?.destroy();
        this._currentResources = null;
        if (this._timer)
            GLib.Source.remove(this._timer);
        this._timer = 0;
        this._bannerResources.destroy();
        this._banner = null;
        // No banner exists to expire a claimed transient notification.
        expired?.destroy(MessageTray.NotificationDestroyedReason.EXPIRED);
    }

    dismiss() {
        const notification = this._current;
        this._claimed = false;
        this.clear();
        // Default GNOME reason is DISMISSED. Never destroy on timeout or disable.
        if (notification)
            this._safe(() => notification.destroy());
    }

    destroy() {
        this._disposed = true;
        this._resources.destroy();
        this.clear();
        for (const resources of this._sources.values())
            resources.destroy();
        this._sources.clear();
        this._widget.onHideNotification = null;
        this._widget.onDismissNotification = null;
        this._widget.onActivateNotification = null;
        this._widget.onNotificationAction = null;
        this._widget.countNotifications = null;
    }
}
