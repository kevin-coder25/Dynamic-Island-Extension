import Gio from 'gi://Gio';
import {operation} from '../utils/Files.js';
import {Resources} from '../utils/Resources.js';
import {batteryData, networkData} from './SystemData.js';

const report = () => console.error('[fedora-dynamic-island] system-cleanup-failed');
const NM = 'org.freedesktop.NetworkManager';

/** Read-only UPower and NetworkManager observation. A missing service simply hides its status. */
export class SystemManager {
    constructor(settings, widget) {
        this._settings = settings;
        this._widget = widget;
        this._resources = new Resources(report);
        this._active = null;
        this._disposed = false;
        this._resources.connect(settings, 'changed::system-status', () => this._configure());
        this._configure();
    }

    _configure() {
        this._stop();
        if (this._disposed || !this._settings.get_boolean('system-status')) return;
        const active = {cancel: new Gio.Cancellable(), resources: new Resources(report),
            connection: null, path: '', battery: null, network: null};
        this._active = active;
        this._proxy(active, active.resources, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', 'org.freedesktop.UPower.Device',
            proxy => this._battery(active, proxy));
        this._proxy(active, active.resources, NM, '/org/freedesktop/NetworkManager', NM,
            proxy => this._network(active, proxy));
    }

    async _proxy(active, resources, name, path, iface, update) {
        try {
            const proxy = new Gio.DBusProxy({g_connection: await systemBus(active.cancel), g_name: name,
                g_object_path: path, g_interface_name: iface,
                g_flags: Gio.DBusProxyFlags.DO_NOT_AUTO_START, g_default_timeout: 2000});
            await operation(proxy, 'init', 0, active.cancel);
            if (active !== this._active || resources.released) return;
            resources.connect(proxy, 'g-properties-changed', () => update(proxy));
            resources.connect(proxy, 'notify::g-name-owner', () => update(proxy));
            update(proxy);
        } catch { /* Service absent or cancelled: a valid state. */ }
    }

    _battery(active, proxy) {
        const read = key => proxy.get_cached_property(key)?.deep_unpack();
        const before = active.battery;
        active.battery = batteryData(read('IsPresent'), read('Percentage'), read('State'));
        this._publish(active);
        if (before && active.battery && before.charging !== active.battery.charging)
            this._widget.announceBattery(active.battery);
    }

    _network(active, proxy) {
        const path = proxy.get_cached_property('PrimaryConnection')?.deep_unpack() ?? '';
        if (path === active.path) return;
        active.path = path;
        if (active.connection) {
            active.connection.released = true;
            active.connection.destroy();
        }
        active.connection = null;
        active.network = proxy.g_name_owner ? networkData('', '') : null;
        this._publish(active);
        if (!path || path === '/') return;
        active.connection = new Resources(report);
        this._proxy(active, active.connection, NM, path, `${NM}.Connection.Active`, connection => {
            active.network = networkData(connection.get_cached_property('Id')?.deep_unpack(),
                connection.get_cached_property('Type')?.deep_unpack());
            this._publish(active);
        });
    }

    _publish(active) {
        if (active === this._active)
            this._widget.setSystem({battery: active.battery, network: active.network});
    }

    _stop() {
        const active = this._active;
        this._active = null;
        if (!active) return;
        active.cancel.cancel();
        active.connection?.destroy();
        active.resources.destroy();
        this._widget.setSystem({battery: null, network: null});
    }

    destroy() {
        this._disposed = true;
        this._resources.destroy();
        this._stop();
    }
}

function systemBus(cancel) {
    return new Promise((resolve, reject) => Gio.bus_get(Gio.BusType.SYSTEM, cancel, (_source, result) => {
        try { resolve(Gio.bus_get_finish(result)); } catch (error) { reject(error); }
    }));
}
