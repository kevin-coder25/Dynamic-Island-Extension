import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const ROOT = `<node><interface name="org.mpris.MediaPlayer2"><property name="Identity" type="s" access="read"/></interface></node>`;
const PLAYER = `<node><interface name="org.mpris.MediaPlayer2.Player">
<method name="Play"/><method name="Pause"/><method name="Next"/><method name="Previous"/>
<property name="PlaybackStatus" type="s" access="read"/><property name="Metadata" type="a{sv}" access="read"/>
<property name="CanControl" type="b" access="read"/><property name="CanPlay" type="b" access="read"/>
<property name="CanPause" type="b" access="read"/><property name="CanGoNext" type="b" access="read"/>
<property name="CanGoPrevious" type="b" access="read"/></interface></node>`;

export class MprisFixture {
    constructor(name, identity = 'Fixture player', status = 'Playing') {
        this.name = name;
        this.identity = identity;
        this.status = status;
        this.title = 'Fixture track';
        this.art = '';
        this.canControl = true;
        this.canNext = true;
        this.canPrevious = true;
        this.canPause = true;
        this.calls = [];
        this.connection = Gio.DBusConnection.new_for_address_sync(GLib.getenv('DBUS_SESSION_BUS_ADDRESS'),
            Gio.DBusConnectionFlags.AUTHENTICATION_CLIENT | Gio.DBusConnectionFlags.MESSAGE_BUS_CONNECTION, null, null);
        this.root = Gio.DBusExportedObject.wrapJSObject(ROOT, this);
        this.player = Gio.DBusExportedObject.wrapJSObject(PLAYER, this);
        this.root.export(this.connection, '/org/mpris/MediaPlayer2');
        this.player.export(this.connection, '/org/mpris/MediaPlayer2');
        this.connection.call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
            'RequestName', new GLib.Variant('(su)', [name, 0]), null, Gio.DBusCallFlags.NONE, 2000, null);
    }
    get Identity() { return this.identity; }
    get PlaybackStatus() { return this.status; }
    get Metadata() {
        return {'xesam:title': new GLib.Variant('s', this.title),
            'xesam:artist': new GLib.Variant('as', ['Fixture artist']),
            'mpris:trackid': new GLib.Variant('o', '/fixture/track'),
            'mpris:artUrl': new GLib.Variant('s', this.art)};
    }
    get CanControl() { return this.canControl; }
    get CanPlay() { return true; }
    get CanPause() { return this.canPause; }
    get CanGoNext() { return this.canNext; }
    get CanGoPrevious() { return this.canPrevious; }
    emit(property, type, value) { this.player.emit_property_changed(property, new GLib.Variant(type, value)); }
    Play() { this.calls.push('Play'); this.status = 'Playing'; this.emit('PlaybackStatus', 's', this.status); }
    Pause() { this.calls.push('Pause'); this.status = 'Paused'; this.emit('PlaybackStatus', 's', this.status); }
    NextAsync(_parameters, invocation) {
        this.calls.push('Next');
        if (this.holdNext) { this.pending = invocation; return; }
        this.title = 'Next fixture track';
        this.emit('Metadata', 'a{sv}', this.Metadata);
        invocation.return_value(null);
    }
    Previous() { this.calls.push('Previous'); this.title = 'Previous fixture track'; this.emit('Metadata', 'a{sv}', this.Metadata); }
    close() {
        if (!this.connection) return;
        this.pending?.return_dbus_error('org.mpris.MediaPlayer2.Error.Failed', 'Fixture closed');
        this.pending = null;
        this.root.unexport();
        this.player.unexport();
        this.connection.close_sync(null);
        this.connection = null;
    }
}
