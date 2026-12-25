import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Resources} from '../utils/Resources.js';
import {animationDuration} from '../island/AnimationController.js';

/** GNOME 51 internal adapter. No global settings, monkey-patches or panel reparenting. */
export class PanelManager {
    constructor(settings, geometryChanged) {
        this._settings = settings;
        this._geometryChanged = geometryChanged;
        this._resources = new Resources(() => console.error('[fedora-dynamic-island] panel-cleanup-failed'));
        this._active = null;
        this._hideTimer = 0;
        this._failed = false;
        this._disposed = false;
        try {
            this._resources.connect(settings, 'changed::panel-auto-hide', () => {
                this._failed = false;
                this._guard(() => this._configure());
            });
            this._resources.connect(Main.layoutManager, 'startup-complete', () => this._guard(() => this._configure()));
            this._guard(() => this._configure());
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    get active() {
        return Boolean(this._active);
    }

    get panelOffset() {
        if (!this._active)
            return Main.layoutManager.panelBox.height;
        return Math.max(0, Main.layoutManager.panelBox.height + Main.panel.translation_y);
    }

    _guard(callback) {
        if (this._disposed)
            return;
        try {
            callback();
        } catch {
            this._failed = true;
            this._stop();
            console.error('[fedora-dynamic-island] panel-autohide-disabled-after-error');
        }
    }

    _configure() {
        if (!this._settings.get_boolean('panel-auto-hide')) {
            this._stop();
            return;
        }
        if (this._active || this._failed || Main.layoutManager._startingUp)
            return;
        const panel = Main.panel;
        const box = Main.layoutManager.panelBox;
        // Refuse an already translated/animated panel, rather than fighting another extension.
        if (!panel || panel.get_parent() !== box || panel.translation_y !== 0 ||
            panel.get_transition('translation-y') || !Array.isArray(panel.menuManager?._menus)) {
            console.warn('[fedora-dynamic-island] panel-autohide-unavailable');
            return;
        }
        const resources = new Resources(() => console.error('[fedora-dynamic-island] panel-restore-failed'));
        this._active = resources;
        const original = {
            translation: panel.translation_y,
            clip: box.clip_to_allocation,
            hover: panel.track_hover,
        };
        // Restore the child position before removing the parent's clipping boundary.
        resources.add(() => { box.clip_to_allocation = original.clip; });
        resources.add(() => {
            panel.remove_transition('translation-y');
            panel.translation_y = original.translation;
        });
        resources.add(() => { panel.track_hover = original.hover; });
        box.clip_to_allocation = true;
        panel.track_hover = true;
        const edge = new St.Widget({reactive: true, track_hover: true,
            accessible_name: 'Reveal top panel'});
        this._edge = edge;
        resources.add(() => { edge.destroy(); this._edge = null; });
        Main.layoutManager.addChrome(edge, {affectsStruts: false, trackFullscreen: true});
        resources.add(() => Main.layoutManager.removeChrome(edge));
        this._menus = new Set();
        resources.add(() => {
            for (const menu of this._menus)
                menu.disconnectObject(edge);
            this._menus.clear();
        });
        resources.add(() => this._cancelHide());
        const sync = () => this._guard(() => this._sync());
        resources.connect(panel, 'notify::hover', sync);
        resources.connect(edge, 'notify::hover', sync);
        resources.connect(global.stage, 'notify::key-focus', sync);
        resources.connect(Main.overview, 'showing', sync);
        resources.connect(Main.overview, 'hidden', sync);
        resources.connect(Main.layoutManager, 'monitors-changed', sync);
        resources.connect(global.display, 'in-fullscreen-changed', sync);
        resources.connect(panel, 'notify::height', sync);
        resources.connect(St.ThemeContext.get_for_stage(global.stage), 'notify::scale-factor', sync);
        resources.connect(this._settings, 'changed::animations-enabled', sync);
        resources.connect(St.Settings.get(), 'notify::reduced-motion', sync);
        resources.connect(St.Settings.get(), 'notify::enable-animations', sync);
        resources.connect(panel, 'notify::translation-y', () => this._guard(() => this._geometryChanged()));
        this._sync();
    }

    _watchMenus() {
        for (const menu of Main.panel.menuManager._menus) {
            if (this._menus.has(menu))
                continue;
            this._menus.add(menu);
            menu.connectObject(
                'open-state-changed', () => this._guard(() => this._sync()),
                'destroy', () => this._menus.delete(menu), this._edge);
        }
    }

    _mustShow() {
        const focus = global.stage.key_focus;
        return Main.overview.visible || Main.panel.hover || this._edge.hover ||
            Boolean(focus && Main.panel.contains(focus)) ||
            Boolean(Main.panel.menuManager.activeMenu) ||
            !Main.layoutManager.primaryMonitor;
    }

    _sync() {
        if (!this._active)
            return;
        this._watchMenus();
        const monitor = Main.layoutManager.primaryMonitor;
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        if (monitor) {
            // Leave corners to GNOME's native hot corners and monitor barriers.
            this._edge.set_position(monitor.x + 8 * scale, monitor.y);
            this._edge.set_size(Math.max(1, monitor.width - 16 * scale), 2 * scale);
        }
        this._cancelHide();
        if (this._mustShow()) {
            this._move(false);
        } else {
            this._hideTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                this._hideTimer = 0;
                this._guard(() => {
                    if (this._active)
                        this._move(!this._mustShow());
                });
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _move(hidden) {
        const panel = Main.panel;
        panel.remove_transition('translation-y');
        const st = St.Settings.get();
        // Reveal immediately so menus/keyboard access never wait for animation.
        const duration = hidden ? animationDuration(this._settings.get_boolean('animations-enabled'),
            st.reduced_motion === St.ReducedMotion.REDUCE, st.enable_animations,
            this._settings.get_int('animation-duration')) : 0;
        panel.ease({translation_y: hidden ? -panel.height : 0,
            duration, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
    }

    _cancelHide() {
        if (this._hideTimer) {
            GLib.Source.remove(this._hideTimer);
            this._hideTimer = 0;
        }
    }

    _stop() {
        const active = this._active;
        this._active = null;
        active?.destroy();
        try {
            this._geometryChanged();
        } catch {
            console.error('[fedora-dynamic-island] panel-geometry-update-failed');
        }
    }

    destroy() {
        this._disposed = true;
        this._resources.destroy();
        this._stop();
    }
}
