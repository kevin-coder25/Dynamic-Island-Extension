import St from 'gi://St';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {GlassBackdrop} from './src/island/GlassBackdrop.js';
import {IslandWidget} from './src/island/IslandWidget.js';
import {NotificationManager} from './src/notifications/NotificationManager.js';
import {MediaManager} from './src/media/MediaManager.js';
import {AgentManager} from './src/agents/AgentManager.js';
import {SystemManager} from './src/system/SystemManager.js';
import {focusAgentWindow} from './src/agents/focusWindow.js';
import {PanelManager} from './src/panel/PanelManager.js';
import {Resources} from './src/utils/Resources.js';

export default class DynamicIslandExtension extends Extension {
    enable() {
        if (this._resources)
            return;
        this._resources = new Resources(code => console.error(`[fedora-dynamic-island] ${code}`));
        try {
            const island = new IslandWidget(this.getSettings());
            this._island = island;
            this._resources.add(() => {
                island.destroy();
                this._island = null;
            });
            island.onOpenNotifications = () => Main.panel.toggleCalendar();
            island.onOpenSettings = () => this.openPreferences();
            island.onActivateAgent = agent => focusAgentWindow(agent);
            Main.layoutManager.addChrome(island.actor, {affectsStruts: false, trackFullscreen: false});
            this._resources.add(() => Main.layoutManager.removeChrome(island.actor));
            const glass = new GlassBackdrop(island.actor);
            this._glass = glass;
            island.onExpandedChanged = expanded => glass.setLive(expanded);
            this._resources.add(() => {
                island.onExpandedChanged = null;
                glass.destroy();
                this._glass = null;
            });
            // Installed Shell 51 removes this group automatically on actor destruction.
            Main.ctrlAltTabManager.addGroup(island.actor, 'Dynamic Island', 'view-grid-symbolic');
            const position = () => this._updateMonitor();
            this._resources.connect(Main.layoutManager, 'monitors-changed', position);
            this._resources.connect(Main.overview, 'showing', () => this._syncVisibility());
            this._resources.connect(Main.overview, 'hidden', () => this._syncVisibility());
            this._resources.connect(global.display, 'in-fullscreen-changed', () => this._syncVisibility());
            this._resources.connect(island.actor, 'notify::width', () => island.position());
            this._resources.connect(Main.layoutManager.panelBox, 'notify::height', position);
            this._resources.connect(St.ThemeContext.get_for_stage(global.stage), 'notify::scale-factor', position);
            const panel = new PanelManager(this.getSettings(), () => this._updateMonitor());
            this._panel = panel;
            this._resources.add(() => {
                panel.destroy();
                this._panel = null;
            });
            const notifications = new NotificationManager(this.getSettings(), island);
            this._notifications = notifications;
            this._resources.add(() => {
                notifications.destroy();
                this._notifications = null;
            });
            const media = new MediaManager(this.getSettings(), island);
            this._media = media;
            this._resources.add(() => {
                media.destroy();
                this._media = null;
            });
            const agents = new AgentManager(this.getSettings(), island);
            this._agents = agents;
            this._resources.add(() => {
                agents.destroy();
                this._agents = null;
            });
            const system = new SystemManager(this.getSettings(), island);
            this._system = system;
            this._resources.add(() => {
                system.destroy();
                this._system = null;
            });
            this._resources.connect(Main.panel.statusArea.dateMenu.container, 'notify::width', position);
            this._updateMonitor();
        } catch (error) {
            this.disable();
            throw error;
        }
    }

    _updateMonitor() {
        this._island.setMonitor(Main.layoutManager.primaryMonitor, {
            panelHeight: Main.layoutManager.panelBox.height,
            panelOffset: this._panel?.panelOffset ?? Main.layoutManager.panelBox.height,
            scale: St.ThemeContext.get_for_stage(global.stage).scale_factor,
            clockWidth: Main.panel.statusArea.dateMenu.container.width,
        });
        this._syncVisibility();
    }

    _syncVisibility() {
        const monitor = Main.layoutManager.primaryMonitor;
        this._island.actor.visible = Boolean(monitor && !monitor.inFullscreen && !Main.overview.visible);
    }

    disable() {
        this._resources?.destroy();
        this._resources = null;
    }
}
