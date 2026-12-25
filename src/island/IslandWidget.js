import St from 'gi://St';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GnomeDesktop from 'gi://GnomeDesktop';
import Pango from 'gi://Pango';
import {AgentsWidget} from '../agents/AgentsWidget.js';
import {MediaWidget} from '../media/MediaWidget.js';
import {NotificationWidget} from '../notifications/NotificationWidget.js';
import {Resources} from '../utils/Resources.js';
import {StateManager} from './StateManager.js';
import {agentPeek, compactView} from './CompactView.js';
import {AnimationController, animationDuration, islandGeometry} from './AnimationController.js';

const PEEK_SECONDS = 5;
const PULSE_MS = 900;

export class IslandWidget {
    constructor(settings) {
        this._resources = new Resources(code => console.error(`[fedora-dynamic-island] ${code}`));
        this._settings = settings;
        this._state = new StateManager();
        this._hoverTimeout = 0;
        this._notification = false;
        this._mediaData = null;
        this._mediaPeek = false;
        this._mediaTimer = 0;
        this._agents = [];
        this._system = {battery: null, network: null};
        this._peek = null;
        this._peekTimer = 0;
        this._pulseTimer = 0;
        this._notificationOffset = 0;
        try {
            this.actor = new St.BoxLayout({
                style_class: 'fdi-island',
                orientation: Clutter.Orientation.VERTICAL,
                reactive: true,
                track_hover: true,
                clip_to_allocation: true,
                accessible_name: 'Dynamic Island',
            });
            this._resources.add(() => this.actor.destroy());
            this._buildHeader();
            this._content = new St.BoxLayout({
                style_class: 'fdi-content',
                orientation: Clutter.Orientation.VERTICAL,
                opacity: 0,
            });
            this._notificationCard = new NotificationWidget(this._resources, {
                hide: () => this.onHideNotification?.(),
                dismiss: () => this.onDismissNotification?.(),
                activate: () => this.onActivateNotification?.(),
                action: index => this.onNotificationAction?.(index),
            });
            this._content.add_child(this._notificationCard.actor);
            this._buildHome();
            this.actor.add_child(this._content);
            this._animations = new AnimationController(this.actor, this._content,
                Clutter.AnimationMode.EASE_OUT_CUBIC);
            this._resources.add(() => this._animations.destroy());
            this._resources.add(() => this._cancelHover());
            this._resources.add(() => this._cancelMediaPeek());
            this._resources.add(() => this._cancelPeek());
            this._resources.add(() => this._cancelPulse());
            this._clock = new GnomeDesktop.WallClock();
            this._resources.add(() => { this._clock.run_dispose(); this._clock = null; });
            this._resources.connect(this._clock, 'notify::clock', () => this._render());
            this._resources.connect(this.actor, 'notify::hover', () => this._queueHover());
            this._resources.connect(this._header, 'clicked', () => {
                this._cancelHover();
                this._state.setPresence('hovered', this.actor.hover);
                this._state.toggle();
                // Explicit activation owns keyboard focus; hover must never claim it.
                if (this._state.pinned)
                    this._header.grab_key_focus();
                else
                    this._closeCards();
                this._render();
            });
            this._resources.connect(global.stage, 'notify::key-focus', () => {
                const focus = global.stage.key_focus;
                this._focus(Boolean(focus && this.actor.contains(focus)));
            });
            const keys = new Clutter.KeyController();
            this._resources.connect(keys, 'key-press', () => {
                const [, symbol] = keys.get_key();
                if (symbol !== Clutter.KEY_Escape || !(this._state.expanded || this._notification || this._mediaPeek))
                    return Clutter.EVENT_PROPAGATE;
                this.collapse();
                return Clutter.EVENT_STOP;
            });
            this.actor.add_action(keys);
            this._resources.add(() => this.actor.remove_action(keys));
            this._resources.connect(settings, 'changed', () => {
                if (!settings.get_boolean('media-auto-expand')) this._cancelMediaPeek();
                this._render();
            });
            const stSettings = St.Settings.get();
            this._resources.connect(stSettings, 'notify::enable-animations', () => this._render());
            this._resources.connect(stSettings, 'notify::reduced-motion', () => this._render());
            // Reported once the collapse animation ends, so the glass does not change midway.
            this._resources.connect(this.actor, 'transitions-completed', () => this._reportExpanded());
            this._syncContent();
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    _buildHeader() {
        this._header = new St.Button({
            style_class: 'fdi-header',
            can_focus: true,
            x_expand: true,
            accessible_name: 'Expand Dynamic Island',
        });
        const row = new St.BoxLayout({style_class: 'fdi-heading', x_expand: true});
        this._headerDot = new St.Widget({style_class: 'fdi-dot', visible: false,
            y_align: Clutter.ActorAlign.CENTER});
        this._headerIcon = new St.Icon({style_class: 'fdi-symbol', visible: false});
        this._headerText = new St.Label({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._headerText.clutter_text.use_markup = false;
        this._headerText.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._headerTime = new St.Label({visible: false, y_align: Clutter.ActorAlign.CENTER});
        for (const child of [this._headerDot, this._headerIcon, this._headerText, this._headerTime])
            row.add_child(child);
        this._header.set_child(row);
        this.actor.add_child(this._header);
    }

    _buildHome() {
        this._home = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, style_class: 'fdi-home'});
        this._systemRow = new St.BoxLayout({style_class: 'fdi-system'});
        const status = () => {
            const box = new St.BoxLayout({style_class: 'fdi-system-item', visible: false});
            const icon = new St.Icon({style_class: 'fdi-symbol'});
            const label = new St.Label({style_class: 'fdi-hint', y_align: Clutter.ActorAlign.CENTER});
            label.clutter_text.use_markup = false;
            box.add_child(icon);
            box.add_child(label);
            this._systemRow.add_child(box);
            return {box, icon, label};
        };
        this._network = status();
        this._battery = status();
        this._home.add_child(this._systemRow);
        this._agentsCard = new AgentsWidget(agent => {
            this.collapse();
            this.onActivateAgent?.(agent);
        });
        this._home.add_child(this._agentsCard.actor);
        this._emptyHint = new St.Label({text: 'No AI agents running', style_class: 'fdi-hint'});
        this._home.add_child(this._emptyHint);
        this._mediaCard = new MediaWidget(this._resources,
            action => this.onMediaCommand?.(action), () => this.onNextPlayer?.());
        this._home.add_child(this._mediaCard.actor);
        const footer = new St.BoxLayout({style_class: 'fdi-footer'});
        const button = (label, callback) => {
            const actor = new St.Button({label, can_focus: true, style_class: 'fdi-button'});
            this._resources.connect(actor, 'clicked', () => {
                this.collapse();
                callback();
            });
            footer.add_child(actor);
            return actor;
        };
        this._notificationsButton = button('Notifications', () => this.onOpenNotifications?.());
        this._settingsButton = button('Settings', () => this.onOpenSettings?.());
        this._home.add_child(footer);
        this._content.add_child(this._home);
    }

    _closeCards() {
        this._cancelMediaPeek();
        this._cancelPeek();
        this.onHideNotification?.();
    }

    collapse() {
        this._state.dismiss();
        this._closeCards();
        this._render();
    }

    get engaged() {
        return this._state.pinned || this._state.focused || this.actor.hover;
    }

    _cancelMediaPeek() {
        if (this._mediaTimer) GLib.Source.remove(this._mediaTimer);
        this._mediaTimer = 0;
        this._mediaPeek = false;
    }

    _cancelPeek() {
        if (this._peekTimer) GLib.Source.remove(this._peekTimer);
        this._peekTimer = 0;
        this._peek = null;
    }

    /** Short collapsed message, e.g. an agent finishing or the charger being connected. */
    peek(view) {
        this._cancelPeek();
        this._peek = view;
        this._peekTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, PEEK_SECONDS, () => {
            this._peekTimer = 0;
            this._peek = null;
            this._render();
            return GLib.SOURCE_REMOVE;
        });
        this._render();
    }

    announceAgent(agent) {
        this.peek(agentPeek(agent));
    }

    announceBattery(battery) {
        this.peek({tone: battery.charging ? 'done' : 'idle', icon: battery.icon,
            text: `${battery.charging ? 'Charging' : 'On battery'} · ${battery.percent}%`});
    }

    setAgents(agents) {
        this._agents = agents;
        this._syncContent();
        this._render();
    }

    setSystem(system) {
        this._system = system;
        this._syncContent();
        this._render();
    }

    setMedia(data, announce = false) {
        this._mediaData = data;
        this._releaseFocus(!data, this._mediaCard.actor);
        this._mediaCard.update(data);
        if (!data) this._cancelMediaPeek();
        if (data && announce && !this._notification && this._settings.get_boolean('media-auto-expand')) {
            this._cancelMediaPeek();
            this._mediaPeek = true;
            this._mediaTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 4, () => {
                this._mediaTimer = 0;
                this._mediaPeek = false;
                this._render();
                return GLib.SOURCE_REMOVE;
            });
        }
        this._syncContent();
        this._render();
    }

    /** Move focus to the header before the card holding it disappears. */
    _releaseFocus(hiding, card) {
        const focus = global.stage.key_focus;
        if (hiding && focus && card.contains(focus)) this._header.grab_key_focus();
    }

    _syncContent() {
        this._home.visible = !this._notification;
        this._mediaCard.actor.visible = Boolean(this._mediaData);
        this._emptyHint.visible = !this._agents.length && !this._mediaData;
        const {battery, network} = this._system;
        this._network.box.visible = Boolean(network);
        if (network) {
            this._network.icon.icon_name = network.icon;
            this._network.label.text = network.name;
        }
        this._battery.box.visible = Boolean(battery);
        if (battery) {
            this._battery.icon.icon_name = battery.icon;
            this._battery.label.text = `${battery.percent}%`;
        }
        this._systemRow.visible = Boolean(network || battery);
    }

    setNotification(data) {
        this._notification = Boolean(data);
        if (data) this._cancelMediaPeek();
        this._releaseFocus(!data, this._notificationCard.actor);
        this._releaseFocus(Boolean(data), this._home);
        this._notificationCard.update(data);
        this._syncContent();
        this._render();
    }

    setNotificationOffset(offset) {
        if (this._notificationOffset === offset)
            return;
        this._notificationOffset = offset;
        this._render(true);
    }

    _focus(present) {
        this._state.setPresence('focused', present);
        this._render();
    }

    _cancelHover() {
        if (this._hoverTimeout) {
            GLib.Source.remove(this._hoverTimeout);
            this._hoverTimeout = 0;
        }
    }

    _queueHover() {
        this._cancelHover();
        const entered = this.actor.hover;
        this._hoverTimeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, entered ? 180 : 300, () => {
            this._hoverTimeout = 0;
            this._state.setPresence('hovered', this.actor.hover);
            this._render();
            return GLib.SOURCE_REMOVE;
        });
    }

    /** clockWidth is the native clock that the island must cover when placed in the top bar. */
    setMonitor(monitor, {panelHeight, panelOffset, scale, clockWidth}) {
        this._monitor = monitor;
        this._layout = {panelHeight, panelOffset, scale, clockWidth};
        this.actor.opacity = monitor ? 255 : 0;
        this.actor.reactive = Boolean(monitor);
        this._render(true);
    }

    get _expanded() {
        return this._state.expanded || this._notification || this._mediaPeek;
    }

    _geometry(wide) {
        return islandGeometry(this._monitor, {
            ...this._layout,
            inPanel: this._settings.get_string('placement') === 'top-bar',
            offset: this._notificationOffset,
            mode: this._expanded ? 'expanded' : wide ? 'activity' : 'idle',
            contentHeight: this._expanded ? this._contentHeight ?? 0 : 0,
        });
    }

    _duration() {
        const stSettings = St.Settings.get();
        return animationDuration(
            this._settings.get_boolean('animations-enabled'),
            stSettings.reduced_motion === St.ReducedMotion.REDUCE,
            stSettings.enable_animations,
            this._settings.get_int('animation-duration'));
    }

    _render(immediate = false) {
        if (!this._monitor || !this._clock)
            return;
        const expanded = this._expanded;
        const view = expanded ? null : compactView({peek: this._peek, agents: this._agents, media: this._mediaData});
        this._renderHeader(expanded, view);
        if (expanded && !this._notification) {
            this._agentsCard.update(this._agents);
            const count = this.countNotifications?.() ?? 0;
            this._notificationsButton.label = count ? `Notifications (${count})` : 'Notifications';
        }
        if (expanded && this.actor.get_stage()) {
            const width = this._geometry(false).width;
            [, this._contentHeight] = this._content.get_preferred_height(width);
        }
        const geometry = this._geometry(Boolean(view));
        // Before resizing: width changes call position(), and Clutter never settles on a NaN coordinate.
        this._y = geometry.y;
        this._header.height = geometry.headerHeight;
        this._animations.update({width: geometry.width, height: geometry.height, expanded,
            duration: immediate ? 0 : this._duration()});
        this.position();
        if (expanded || !this.actor.get_transition('height'))
            this._reportExpanded();
    }

    _reportExpanded() {
        this.onExpandedChanged?.(Boolean(this._expanded));
    }

    _renderHeader(expanded, view) {
        const now = GLib.DateTime.new_now_local();
        const twelveHour = this._clock.clock.match(/[AP]M/i);
        const time = now.format(twelveHour ? '%-l:%M %p' : '%H:%M');
        this._headerText.text = expanded ? now.format('%A, %-d %B') : view?.text ?? this._clock.clock;
        this._headerText.x_align = expanded || view ? Clutter.ActorAlign.START : Clutter.ActorAlign.CENTER;
        this._headerTime.visible = Boolean(expanded || view);
        this._headerTime.text = time;
        this._headerIcon.visible = Boolean(view?.icon);
        if (view?.icon) {
            this._headerIcon.icon_name = view.icon;
            this._headerIcon.style_class = `fdi-symbol fdi-text-${view.tone}`;
        }
        this._headerDot.visible = Boolean(view && !view.icon);
        if (view) this._headerDot.style_class = `fdi-dot fdi-tone-${view.tone}`;
        this._header.accessible_name = [this._state.pinned ? 'Collapse Dynamic Island' : 'Keep Dynamic Island open',
            view?.text].filter(Boolean).join(', ');
        this._syncPulse(this._headerDot.visible && this._duration() > 0);
    }

    /** Two-step blink: about one redraw a second instead of a continuous animation. */
    _syncPulse(active) {
        if (!active) {
            this._cancelPulse();
        } else if (!this._pulseTimer) {
            this._pulseTimer = GLib.timeout_add(GLib.PRIORITY_LOW, PULSE_MS, () => {
                this._headerDot.opacity = this._headerDot.opacity === 255 ? 90 : 255;
                return GLib.SOURCE_CONTINUE;
            });
        }
    }

    _cancelPulse() {
        if (this._pulseTimer) GLib.Source.remove(this._pulseTimer);
        this._pulseTimer = 0;
        this._headerDot.opacity = 255;
    }

    position() {
        if (!this._monitor || !Number.isFinite(this._y))
            return;
        this.actor.set_position(Math.round(this._monitor.x +
            (this._monitor.width - this.actor.width) / 2), this._y);
    }

    destroy() {
        this._resources.destroy();
    }
}
