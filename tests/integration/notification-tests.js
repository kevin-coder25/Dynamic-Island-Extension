import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Clutter from 'gi://Clutter';
function checkpoint(step) { GLib.file_set_contents(`${GLib.getenv('FDI_TEST_OUTPUT')}/notification-step.txt`, step); }
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';

function assert(condition, message) { if (!condition) throw new Error(message); }
function notify(title, body, replace = null) {
    const args = ['notify-send', '--app-name=FDI Integration', '--icon=dialog-information',
        '--hint=boolean:suppress-sound:true', '--expire-time=20000', '--print-id'];
    if (replace !== null)
        args.push(`--replace-id=${replace}`);
    args.push(title, body);
    checkpoint('spawning notify-send');
    const process = Gio.Subprocess.new(args, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    checkpoint('waiting for notify-send');
    return new Promise((resolve, reject) => process.communicate_utf8_async(null, null, (p, result) => {
        try {
            checkpoint('notify-send callback');
            const [, stdout] = p.communicate_utf8_finish(result);
            assert(p.get_successful(), 'notify-send command succeeds');
            assert(/^\d+$/.test(stdout.trim()), 'notify-send returns a notification ID');
            resolve(stdout.trim());
        } catch (error) { reject(error); }
    }));
}

export async function testNotifications(extension, wait, capture, key) {
    const manager = extension._notifications;
    const widget = extension._island;
    const settings = extension.getSettings();
    const desktop = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    const previousBanners = desktop.get_boolean('show-banners');
    const created = new Set();
    const sources = new Set();
    const find = title => Main.messageTray.getSources().flatMap(source => source.notifications)
        .find(notification => notification.title === title);
    const add = (source, title, body = 'Fixture message') => {
        const notification = new MessageTray.Notification({source, title, body});
        created.add(notification);
        source.addNotification(notification);
        return notification;
    };
    try {
        checkpoint('enable DND preference for tests');
        desktop.set_boolean('show-banners', true);
        settings.set_boolean('notifications-enabled', true);
        settings.set_boolean('notification-details', true);
        settings.set_int('notification-timeout', 6);
        widget._state.dismiss();
        global.stage.set_key_focus(null);
        const focusBefore = global.stage.key_focus;
        const id = await notify('FDI delivery', 'A real notification from notify-send');
        checkpoint('notify-send returned');
        await wait(450);
        const original = find('FDI delivery');
        assert(original, 'original notification retained in GNOME source');
        created.add(original);
        assert(manager._current === original && widget._notification, 'notify-send automatically expands island');
        assert(global.stage.key_focus === focusBefore, 'notification arrival does not steal focus');
        assert(widget._notificationCard._app.text === 'FDI Integration', 'application name shown');
        assert(widget._notificationCard._body.text === 'A real notification from notify-send', 'body shown');
        if (Main.messageTray.visible && Main.messageTray._banner) {
            const [, bannerY] = Main.messageTray._banner.get_transformed_position();
            const [, bannerHeight] = Main.messageTray._banner.get_transformed_size();
            assert(widget.actor.y >= bannerY + bannerHeight, 'island placed below native banner');
        }
        assert(!Main.messageTray._banner && Main.messageTray.queueCount === 0, 'no duplicate native banner');
        assert(original.acknowledged, 'acknowledged like a shown banner');
        checkpoint('capturing notification');
        await capture('notification');
        checkpoint('captured notification');
        await notify('FDI updated', '<b>Literal text</b> and a revised body', id);
        await wait(150);
        assert(manager._current === original, 'replacement updates same notification/card');
        assert(widget._notificationCard._title.text === 'FDI updated', 'title update shown');
        assert(widget._notificationCard._body.text.includes('<b>Literal text</b>'), 'markup displayed literally');
        assert(!widget._notificationCard._body.clutter_text.use_markup, 'markup rendering disabled');
        settings.set_boolean('notification-details', false);
        assert(widget._notificationCard._title.text === 'New notification', 'privacy title redacted immediately');
        assert(!widget._notificationCard._body.text.includes('revised'), 'private body removed immediately');
        settings.set_boolean('notification-details', true);
        assert(widget._notificationCard._title.text === 'FDI updated', 'details preference restored');
        widget._notificationCard._hide.grab_key_focus();
        key(Clutter.KEY_space);
        await wait(120);
        assert(!widget._notification && original.source.notifications.includes(original), 'hide preserves native notification');
        await notify('FDI redelivery', 'Replacement after island hide', id);
        await wait(150);
        assert(manager._current === original, 'fresh native replacement reappears after card hide');
        manager.clear();
        desktop.set_boolean('show-banners', false);
        await notify('FDI DND', 'Do not mirror this');
        await wait(150);
        const dnd = find('FDI DND');
        assert(dnd && !manager._current, 'DND blocks island without losing native history');
        created.add(dnd);
        desktop.set_boolean('show-banners', true);
        await wait(100);
        assert(!manager._current, 'DND changes do not replay missed notifications');

        const policy = new MessageTray.NotificationApplicationPolicy('fdi-integration-fixture');
        const app = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications.application',
            path: '/org/gnome/desktop/notifications/application/fdi-integration-fixture/'});
        app.set_boolean('enable-sound-alerts', false);
        const source = new MessageTray.Source({title: 'FDI native fixture',
            icon: new Gio.ThemedIcon({name: 'dialog-information-symbolic'}), policy});
        sources.add(source);
        Main.messageTray.add(source);
        app.set_boolean('show-banners', false);
        add(source, 'Per-app banners disabled');
        assert(!manager._current, 'per-app banner policy respected');
        app.set_boolean('show-banners', true);
        let current = add(source, 'Policy enabled', 'Visible now');
        assert(manager._current === current, 'policy-enabled source mirrored');
        app.set_boolean('show-banners', false);
        assert(!manager._current && !widget._notification, 'policy change clears current card');
        app.set_boolean('show-banners', true);
        settings.set_boolean('notifications-enabled', false);
        add(source, 'Mirror disabled');
        assert(!manager._current, 'feature toggle respected');
        settings.set_boolean('notifications-enabled', true);
        for (let i = 0; i < 20; i++)
            current = add(source, `Burst ${i}`, 'Bounded latest slot');
        assert(manager._current === current && widget._notificationCard._title.text === 'Burst 19', 'burst shows latest only');
        assert(manager._currentResources._cleanup.length < 16, 'only latest notification signals retained');
        current.title = 'title\n'.repeat(100);
        assert(!widget._notificationCard._title.text.includes('\n'), 'multiline title cannot overflow card');
        current.body = 'x'.repeat(10000);
        assert(widget._notificationCard._body.text.length === 600, 'native oversized text bounded');
        current.gicon = new Gio.FileIcon({file: Gio.File.new_for_uri('https://example.invalid/untrusted.png')});
        assert(widget._notificationCard._icon.icon_name === 'dialog-information-symbolic', 'only source themed icon used');
        desktop.set_boolean('show-banners', false);
        assert(!manager._current && widget._notificationCard._body.text === '', 'DND clears existing private strings');
        desktop.set_boolean('show-banners', true);
        current = add(source, 'Dismiss fixture');
        widget._notificationCard._dismiss.grab_key_focus();
        key(Clutter.KEY_Return);
        await wait(120);
        assert(!source.notifications.includes(current) && !manager._current, 'explicit dismiss removes native notification');
        global.stage.set_key_focus(null);
        widget._state.dismiss();
        current = add(source, 'Expiry fixture');
        settings.set_int('notification-timeout', 2);
        await wait(3300);
        assert(!manager._current && !widget._notification, 'timeout clears island');
        assert(!widget._state.expanded, 'idle island collapses after notification timeout');
        assert(source.notifications.includes(current), 'timeout preserves native notification');
        assert(manager._timer === 0, 'timeout source released');
        settings.set_int('notification-timeout', 6);
        let invoked = '';
        current = new MessageTray.Notification({source, title: 'Action fixture', body: 'Reply or open'});
        current.addAction('Reply', () => { invoked = 'reply'; });
        created.add(current);
        source.addNotification(current);
        await wait(300);
        assert(widget._notificationCard._actions[0].visible && widget._notificationCard._actions[0].label === 'Reply', 'action shown');
        await capture('notification-actions');
        widget._notificationCard._actions[0].grab_key_focus();
        key(Clutter.KEY_Return);
        await wait(150);
        assert(invoked === 'reply' && !manager._current, 'action invoked');
        current = add(source, 'Open fixture');
        current.connect('activated', () => { invoked = 'open'; });
        widget._notificationCard._open.grab_key_focus();
        key(Clutter.KEY_Return);
        await wait(150);
        assert(invoked === 'open', 'clicking the text opens the notification');
        global.stage.set_key_focus(null);
        widget._state.dismiss();
        current = new MessageTray.Notification({source, title: 'Transient', isTransient: true});
        source.addNotification(current);
        manager.clear();
        assert(!source.notifications.includes(current), 'claimed transient expires like a banner');
        current = new MessageTray.Notification({source, title: 'Critical', urgency: MessageTray.Urgency.CRITICAL});
        created.add(current);
        source.addNotification(current);
        assert(manager._current === current && manager._timer === 0, 'critical stays until handled');
        manager.dismiss();
        settings.set_boolean('replace-banners', false);
        current = add(source, 'Native banner fixture');
        await wait(400);
        assert(Main.messageTray._banner && manager._current === current, 'both shown when replacement is off');
        settings.set_boolean('replace-banners', true);
        current.destroy();
        await wait(400);
        current = add(source, 'Destroy fixture');
        current.destroy();
        assert(!manager._current, 'native destruction clears mirror');
        current = add(source, 'Disable fixture');
        manager.destroy();
        assert(manager._timer === 0 && manager._sources.size === 0 && manager._current === null,
            'manager teardown releases timers/source watches/current');
        assert(source.notifications.includes(current), 'teardown preserves native notification');
        assert(widget.onHideNotification === null, 'teardown removes widget callbacks');
        assert(widget._notificationCard._body.text === '', 'teardown clears UI payload');
    } finally {
        for (const notification of created) {
            if (!notification._destroyed)
                notification.destroy();
        }
        for (const source of sources) {
            if (source.notifications.length)
                source.destroy();
        }
        desktop.set_boolean('show-banners', previousBanners);
        settings.reset('notification-timeout');
        settings.reset('notification-details');
        settings.reset('notifications-enabled');
    }
}
