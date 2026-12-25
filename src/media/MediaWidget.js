import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import {loadArtwork} from './Artwork.js';
import {transportMethod} from './MediaData.js';

export class MediaWidget {
    constructor(resources, command, nextPlayer) {
        this.actor = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'fdi-media', visible: false});
        this._uri = '';
        this._generation = 0;
        this._player = new St.Button({style_class: 'fdi-media-player', x_align: Clutter.ActorAlign.START});
        resources.connect(this._player, 'clicked', nextPlayer);
        this.actor.add_child(this._player);
        const row = new St.BoxLayout({style_class: 'fdi-media-track'});
        this._cover = new St.Icon({icon_name: 'audio-x-generic-symbolic', style_class: 'fdi-media-cover'});
        row.add_child(this._cover);
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            style_class: 'fdi-media-text'});
        this._title = new St.Label({style_class: 'fdi-notification-title'});
        this._artist = new St.Label({style_class: 'fdi-hint'});
        this._status = new St.Label({style_class: 'fdi-hint'});
        for (const label of [this._title, this._artist, this._status]) {
            label.clutter_text.use_markup = false;
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            text.add_child(label);
        }
        row.add_child(text);
        this.actor.add_child(row);
        const controls = new St.BoxLayout({style_class: 'fdi-media-controls'});
        this._buttons = {};
        for (const [action, icon, label] of [['previous', 'media-skip-backward-symbolic', 'Previous track'],
            ['toggle', 'media-playback-start-symbolic', 'Play'], ['next', 'media-skip-forward-symbolic', 'Next track']]) {
            const button = new St.Button({style_class: 'fdi-media-control', can_focus: true,
                accessible_name: label, child: new St.Icon({icon_name: icon, style_class: 'fdi-symbol'})});
            this._buttons[action] = button;
            controls.add_child(button);
            resources.connect(button, 'clicked', () => command(action));
        }
        this.actor.add_child(controls);
        resources.add(() => { this._generation++; this._cancel?.cancel(); });
    }

    update(data) {
        this._title.text = data?.title ?? '';
        this._artist.text = data?.artist ?? '';
        this._status.text = data?.error || data?.status || '';
        this._player.label = data ? `${data.player}${data.count > 1 ? ' · Switch player' : ''}` : '';
        this._player.reactive = Boolean(data && data.count > 1);
        this._player.can_focus = this._player.reactive;
        for (const [action, button] of Object.entries(this._buttons)) {
            button.reactive = Boolean(transportMethod(data, action));
            button.can_focus = button.reactive;
            button.opacity = button.reactive ? 255 : 85;
        }
        const playing = data?.status === 'Playing';
        this._buttons.toggle.get_child().icon_name = playing ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        this._buttons.toggle.accessible_name = playing ? 'Pause' : 'Play';
        const uri = data?.artUri ?? '';
        if (uri === this._uri) return;
        this._uri = uri;
        const generation = ++this._generation;
        this._cancel?.cancel();
        this._cancel = new Gio.Cancellable();
        this._cover.gicon = null;
        this._cover.icon_name = 'audio-x-generic-symbolic';
        loadArtwork(uri, this._cancel).then(icon => {
            if (generation === this._generation && icon) this._cover.gicon = icon;
        });
    }
}
