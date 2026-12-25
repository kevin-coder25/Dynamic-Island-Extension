import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Resources} from '../utils/Resources.js';
import {mediaData, transportMethod} from './MediaData.js';

const PREFIX = 'org.mpris.MediaPlayer2.';
const PATH = '/org/mpris/MediaPlayer2';
const IFACE = 'org.mpris.MediaPlayer2.Player';
const DBUS = 'org.freedesktop.DBus';
const DBUS_PATH = '/org/freedesktop/DBus';
const report = () => console.error('[fedora-dynamic-island] media-cleanup-failed');

function call(bus, owner, path, iface, method, parameters, cancellable) {
    return new Promise((resolve, reject) => bus.call(owner, path, iface, method, parameters,
        null, Gio.DBusCallFlags.NO_AUTO_START, 2000, cancellable, (connection, result) => {
            try { resolve(connection.call_finish(result)); } catch (error) { reject(error); }
        }));
}
function proxyFor(bus, owner, iface, cancellable) {
    const proxy = new Gio.DBusProxy({g_connection: bus, g_name: owner,
        g_object_path: PATH, g_interface_name: iface,
        g_flags: Gio.DBusProxyFlags.DO_NOT_AUTO_START, g_default_timeout: 2000});
    return new Promise((resolve, reject) => proxy.init_async(GLib.PRIORITY_DEFAULT, cancellable, (object, result) => {
        try { object.init_finish(result); resolve(proxy); } catch (error) { proxy.run_dispose(); reject(error); }
    }));
}

export class MediaManager {
    constructor(settings, widget) {
        this._settings = settings;
        this._widget = widget;
        this._resources = new Resources(report);
        this._entries = new Map();
        this._generation = 0;
        this._subscription = 0;
        this._selected = null;
        this._signature = '';
        this._disposed = false;
        widget.onMediaCommand = action => this.command(action);
        widget.onNextPlayer = () => this.nextPlayer();
        try {
            this._resources.connect(settings, 'changed::media-enabled', () => this._configure());
            this._configure();
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    _configure() {
        this._stop();
        if (this._disposed || !this._settings.get_boolean('media-enabled'))
            return;
        this._bus = Gio.DBus.session;
        this._lifetime = new Gio.Cancellable();
        const generation = this._generation;
        this._subscription = this._bus.signal_subscribe(DBUS, DBUS, 'NameOwnerChanged', DBUS_PATH,
            null, Gio.DBusSignalFlags.NONE, (_bus, _sender, _path, _iface, _signal, params) => {
                if (generation !== this._generation) return;
                const [name, , owner] = params.deep_unpack();
                if (!name.startsWith(PREFIX)) return;
                this._remove(name);
                if (owner) this._add(name, owner, generation);
            });
        call(this._bus, DBUS, DBUS_PATH, DBUS, 'ListNames', null, this._lifetime).then(reply => {
            if (generation !== this._generation) return;
            for (const name of reply.deep_unpack()[0].filter(n => n.startsWith(PREFIX)).sort().slice(0, 16)) {
                call(this._bus, DBUS, DBUS_PATH, DBUS, 'GetNameOwner', new GLib.Variant('(s)', [name]), this._lifetime)
                    .then(result => this._add(name, result.deep_unpack()[0], generation)).catch(() => {});
            }
        }).catch(() => {
            if (generation === this._generation)
                console.warn('[fedora-dynamic-island] media-discovery-unavailable');
        });
    }

    _alive(entry) {
        return !this._disposed && this._entries.get(entry.name) === entry;
    }

    _add(name, owner, generation) {
        if (generation !== this._generation || this._disposed || this._entries.has(name) ||
            this._entries.size >= 16 || !Gio.dbus_is_unique_name(owner)) return;
        const entry = {name, owner, cancel: new Gio.Cancellable(), resources: new Resources(report),
            identity: name.slice(PREFIX.length).split('.')[0], data: null, busy: false, error: ''};
        this._entries.set(name, entry);
        proxyFor(this._bus, owner, IFACE, entry.cancel).then(proxy => {
            if (!this._alive(entry)) { proxy.run_dispose(); return; }
            entry.proxy = proxy;
            entry.resources.add(() => proxy.run_dispose());
            entry.resources.connect(proxy, 'g-properties-changed', () => {
                entry.error = '';
                this._update(entry);
            });
            this._update(entry);
        }).catch(() => { if (this._alive(entry)) this._remove(name); });
        proxyFor(this._bus, owner, 'org.mpris.MediaPlayer2', entry.cancel).then(proxy => {
            if (!this._alive(entry)) { proxy.run_dispose(); return; }
            entry.resources.add(() => proxy.run_dispose());
            const update = () => {
                entry.identity = proxy.get_cached_property('Identity')?.deep_unpack() ?? entry.identity;
                this._update(entry);
            };
            entry.resources.connect(proxy, 'g-properties-changed', update);
            update();
        }).catch(() => {});
    }

    _update(entry) {
        if (!this._alive(entry) || !entry.proxy) return;
        try {
            entry.data = mediaData(key => entry.proxy.get_cached_property(key), entry.identity);
            this._render();
        } catch {
            entry.data = null;
            this._render();
            console.warn('[fedora-dynamic-island] media-metadata-invalid');
        }
    }

    _players() {
        return [...this._entries.values()].filter(entry => entry.data).sort((a, b) =>
            Number(b.data.status === 'Playing') - Number(a.data.status === 'Playing') || a.name.localeCompare(b.name));
    }

    _render() {
        const players = this._players();
        const entry = players.find(p => p.name === this._selected) ?? players[0];
        this._current = entry ?? null;
        if (!entry) {
            this._signature = '';
            this._widget.setMedia(null);
            return;
        }
        const data = {...entry.data, id: entry.name, count: players.length, busy: entry.busy, error: entry.error};
        const signature = JSON.stringify([entry.name, data.title, data.artist, data.status]);
        const announce = signature !== this._signature && data.status === 'Playing';
        this._signature = signature;
        this._widget.setMedia(data, announce);
    }

    nextPlayer() {
        const players = this._players();
        if (players.length < 2) return;
        const index = players.indexOf(this._current);
        this._selected = players[(index + 1) % players.length].name;
        this._render();
    }

    command(action) {
        const entry = this._current;
        if (!entry || !this._alive(entry)) return;
        const method = transportMethod({...entry.data, busy: entry.busy}, action);
        if (!method) return;
        entry.busy = true;
        entry.error = '';
        this._render();
        // Unique owner prevents a replacement player receiving stale controls.
        call(this._bus, entry.owner, PATH, IFACE, method, null, entry.cancel).catch(() => {
            if (this._alive(entry)) entry.error = 'Control unavailable';
        }).finally(() => {
            if (!this._alive(entry)) return;
            entry.busy = false;
            this._render();
        });
    }

    _remove(name) {
        const entry = this._entries.get(name);
        if (!entry) return;
        this._entries.delete(name);
        entry.cancel.cancel();
        entry.resources.destroy();
        if (this._selected === name) this._selected = null;
        this._render();
    }

    _stop() {
        this._generation++;
        this._lifetime?.cancel();
        if (this._subscription) this._bus.signal_unsubscribe(this._subscription);
        this._subscription = 0;
        for (const entry of this._entries.values()) {
            entry.cancel.cancel();
            entry.resources.destroy();
        }
        this._entries.clear();
        this._selected = null;
        this._current = null;
        this._signature = '';
        this._widget.setMedia(null);
    }

    destroy() {
        this._disposed = true;
        this._resources.destroy();
        this._stop();
        this._widget.onMediaCommand = null;
        this._widget.onNextPlayer = null;
    }
}
