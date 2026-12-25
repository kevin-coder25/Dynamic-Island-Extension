import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
function assert(condition, message) { if (!condition) throw new Error(message); }
const source = Gio.SettingsSchemaSource.new_from_directory(`${GLib.get_current_dir()}/schemas`,
    Gio.SettingsSchemaSource.get_default(), false);
const schema = source.lookup('org.gnome.shell.extensions.fedora-dynamic-island', false);
const settings = new Gio.Settings({settings_schema: schema});
assert(settings.get_boolean('notifications-enabled'), 'notification mirror default');
assert(settings.get_int('notification-timeout') === 6, 'notification timeout default');
assert(!schema.get_key('notification-timeout').range_check(new GLib.Variant('i', 31)), 'excessive timeout rejected');
assert(settings.get_string('placement') === 'top-bar' && settings.get_boolean('agents-enabled'), 'new defaults');
assert(!schema.get_key('placement').range_check(new GLib.Variant('s', 'left')), 'unknown placement rejected');
assert(!settings.get_boolean('panel-auto-hide'), 'panel auto-hide is opt-in');
assert(settings.get_boolean('animations-enabled'), 'animations enabled by default');
assert(settings.get_int('animation-duration') === 220, 'default duration');
const durationKey = schema.get_key('animation-duration');
assert(!durationKey.range_check(new GLib.Variant('i', -1)), 'negative duration rejected');
assert(!durationKey.range_check(new GLib.Variant('i', 501)), 'excessive duration rejected');
assert(durationKey.range_check(new GLib.Variant('i', 0)), 'instant duration allowed');
settings.set_boolean('animations-enabled', false);
const second = new Gio.Settings({settings_schema: schema});
assert(!second.get_boolean('animations-enabled'), 'setting shared between instances');
settings.reset('animations-enabled');
print('PASS: schema defaults, range validation and settings propagation (memory backend)');
