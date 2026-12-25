import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const PLACEMENTS = ['top-bar', 'below-panel'];

export default class DynamicIslandPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage();
        const group = title => {
            const actor = new Adw.PreferencesGroup({title});
            page.add(actor);
            return actor;
        };
        const toggle = (parent, key, title, subtitle = '') => {
            const row = new Adw.SwitchRow({title, subtitle});
            settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
            parent.add(row);
        };
        const number = (parent, key, title, subtitle, lower, upper, step) => {
            const row = new Adw.SpinRow({title, subtitle,
                adjustment: new Gtk.Adjustment({lower, upper, step_increment: step})});
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            parent.add(row);
        };

        const island = group('Island');
        const placement = new Adw.ComboRow({title: 'Position',
            model: Gtk.StringList.new(['In the top bar', 'Below the top bar'])});
        const sync = () => { placement.selected = PLACEMENTS.indexOf(settings.get_string('placement')); };
        sync();
        const id = settings.connect('changed::placement', sync);
        placement.connect('notify::selected', () => settings.set_string('placement', PLACEMENTS[placement.selected]));
        window.connect('close-request', () => { settings.disconnect(id); return false; });
        island.add(placement);
        toggle(island, 'system-status', 'Battery and network');
        toggle(island, 'animations-enabled', 'Animations');
        number(island, 'animation-duration', 'Animation length', 'Milliseconds', 0, 500, 10);
        toggle(island, 'panel-auto-hide', 'Hide the top bar automatically', 'Move to the top edge to reveal it');

        const agents = group('AI agents');
        toggle(agents, 'agents-enabled', 'Show agent status', 'Claude Code, Codex and anything using island-agent');
        toggle(agents, 'agents-announce', 'Announce changes', 'When an agent finishes or needs you');

        const notifications = group('Notifications');
        toggle(notifications, 'notifications-enabled', 'Show notifications');
        toggle(notifications, 'replace-banners', 'Replace GNOME banners', 'Turn off to see both');
        toggle(notifications, 'notification-details', 'Show title and message');
        number(notifications, 'notification-timeout', 'Display time', 'Seconds', 2, 30, 1);

        const media = group('Media');
        toggle(media, 'media-enabled', 'Show media players');
        toggle(media, 'media-auto-expand', 'Expand when the track changes');
        window.add(page);
    }
}
