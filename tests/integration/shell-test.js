// Test-only entry point, copied into an isolated data directory. Never packaged.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import {PACKAGE_VERSION} from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {testNotifications} from './notification-tests.js';
import {testIsland} from './island-tests.js';
import DynamicIslandExtension from './implementation.js';

const output = GLib.getenv('FDI_TEST_OUTPUT');
function assert(condition, message) { if (!condition) throw new Error(message); }
function wait(ms) {
    return new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
        resolve();
        return GLib.SOURCE_REMOVE;
    }));
}
function save(name, value) {
    Gio.File.new_for_path(`${output}/${name}`).replace_contents(
        JSON.stringify(value, null, 2), null, false, Gio.FileCreateFlags.NONE, null);
}
async function capture(name) {
    const stream = Gio.File.new_for_path(`${output}/${name}.png`).replace(
        null, false, Gio.FileCreateFlags.NONE, null);
    try {
        await new Shell.Screenshot().screenshot_area(0, 0, 1280, 480, stream);
    } finally {
        stream.close(null);
    }
}

export default class TestExtension extends DynamicIslandExtension {
    enable() {
        super.enable();
        this.run().catch(error => {
            save('result.json', {status: 'FAILED', error: error.message, stack: error.stack});
            global.context.terminate();
        });
    }

    async run() {
        await wait(2000);
        Main.welcomeDialog?.close();
        Main.overview.hide();
        await wait(500);
        const widget = this._island;
        const actor = widget.actor;
        const seat = global.stage.context.get_backend().get_default_seat();
        const pointer = seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        const keyboard = seat.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE);
        const key = symbol => {
            keyboard.notify_keyval(GLib.get_monotonic_time(), symbol, Clutter.KeyState.PRESSED);
            keyboard.notify_keyval(GLib.get_monotonic_time(), symbol, Clutter.KeyState.RELEASED);
        };
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 400);
        await wait(350);
        Main.overview.hide();
        await wait(400);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        assert(actor.get_stage() === global.stage, 'actor attached to real Shell stage');
        assert(actor.mapped, 'island is mapped');
        assert(Math.abs(actor.width - 200 * scale) < 2, `compact width ${actor.width}`);
        await capture('compact');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), actor.x + actor.width / 2, actor.y + 20);
        await wait(500);
        assert(widget._state.hovered, 'real hover signal delivered by virtual pointer');
        assert(Math.abs(actor.width - 400 * scale) < 2, `expanded width ${actor.width}`);
        assert(actor.height > 100 * scale && actor.height < 300 * scale, `expanded height ${actor.height}`);
        await capture('expanded');
        // Regression: open with actual pointer input, without granting focus in the test.
        assert(global.stage.key_focus !== widget._header, 'hover does not steal keyboard focus');
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.PRESSED);
        pointer.notify_button(GLib.get_monotonic_time(), Clutter.BUTTON_PRIMARY, Clutter.ButtonState.RELEASED);
        await wait(100);
        assert(widget._state.pinned, 'mouse click pins island');
        assert(global.stage.key_focus === widget._header, 'mouse activation grants keyboard focus');
        key(Clutter.KEY_Escape);
        await wait(300);
        assert(!widget._state.expanded, 'Escape closes mouse-opened island');
        widget._header.grab_key_focus();
        key(Clutter.KEY_space);
        await wait(100);
        assert(widget._state.pinned, 'Space activates native button and pins island');
        key(Clutter.KEY_Return);
        await wait(300);
        assert(!widget._state.expanded, 'Return activates native button and collapses');
        key(Clutter.KEY_space);
        await wait(100);
        key(Clutter.KEY_Escape);
        await wait(300);
        assert(!widget._state.expanded, 'Escape key controller dismisses');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 400);
        await wait(350);
        for (let i = 0; i < 20; i++) {
            widget._state.toggle();
            widget._render();
            await wait(15);
        }
        widget._state.dismiss();
        widget._render();
        await wait(350);
        assert(Math.abs(actor.width - 200 * scale) < 2, 'rapid reversal settles compact');
        assert(!actor.get_transition('width'), 'width transition removed when complete');
        assert(!actor.get_transition('height'), 'height transition removed when complete');
        const settings = this.getSettings();
        settings.set_boolean('animations-enabled', false);
        widget._state.toggle();
        widget._render();
        assert(!actor.get_transition('width'), 'disabled animations settle immediately');
        Main.overview.show();
        await wait(400);
        assert(!actor.visible, 'island does not cover overview search');
        Main.overview.hide();
        await wait(400);
        assert(actor.visible, 'island returns after overview');
        await testIsland(this, wait, capture);
        await testNotifications(this, wait, capture, key);
        const panel = Main.panel;
        const box = Main.layoutManager.panelBox;
        const originalPanel = {translation: panel.translation_y, clip: box.clip_to_allocation,
            hover: panel.track_hover, visible: box.visible};
        assert(!this._panel.active, 'auto-hide disabled by default');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 400);
        global.stage.set_key_focus(null);
        settings.set_boolean('panel-auto-hide', true);
        await wait(800);
        assert(this._panel.active, 'auto-hide activates on setting change');
        assert(panel.translation_y === -panel.height, 'panel hides');
        assert(box.clip_to_allocation, 'panel cannot paint on monitor above');
        assert(actor.y < box.height, 'island moves to top while panel is hidden');
        await capture('panel-hidden');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 1);
        await wait(100);
        assert(panel.translation_y === 0, 'screen-edge pointer reveals panel');
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 15);
        await wait(650);
        assert(panel.translation_y === 0, 'hover keeps panel visible');
        const dateMenu = panel.statusArea.dateMenu.menu;
        dateMenu.open({animate: false});
        pointer.notify_absolute_motion(GLib.get_monotonic_time(), 100, 400);
        await wait(650);
        assert(panel.translation_y === 0, 'open native menu keeps panel visible');
        dateMenu.close({animate: false});
        global.stage.set_key_focus(null);
        await wait(650);
        assert(panel.translation_y === -panel.height, 'panel hides after menu close');
        panel.statusArea.dateMenu.grab_key_focus();
        await wait(100);
        assert(panel.translation_y === 0, 'keyboard focus reveals native panel');
        global.stage.set_key_focus(null);
        Main.overview.show();
        await wait(400);
        assert(panel.translation_y === 0, 'overview reveals panel');
        Main.overview.hide();
        await wait(800);
        assert(panel.translation_y === -panel.height, 'overview exit resumes auto-hide');
        const recovery = Gio.Subprocess.new(['sh', `${output}/panel-autohide.sh`, 'off'],
            Gio.SubprocessFlags.NONE);
        assert(recovery.wait_check(null), 'documented gsettings recovery command succeeds');
        await wait(400);
        assert(!this._panel.active, 'setting off removes auto-hide controller');
        assert(panel.translation_y === originalPanel.translation &&
            box.clip_to_allocation === originalPanel.clip && panel.track_hover === originalPanel.hover,
            'setting off restores original owned properties');
        assert(box.visible === originalPanel.visible, 'native visibility remains unchanged');
        panel.translation_y = 7;
        settings.set_boolean('panel-auto-hide', true);
        await wait(80);
        assert(!this._panel.active && panel.translation_y === 7,
            'incompatible existing panel translation is preserved');
        settings.set_boolean('panel-auto-hide', false);
        panel.translation_y = originalPanel.translation;
        settings.set_boolean('panel-auto-hide', true);
        await wait(650);
        // Fault injection exercises the same guarded path used by event callbacks.
        this._panel._guard(() => { throw new Error('test-only injected failure'); });
        assert(!this._panel.active && panel.translation_y === originalPanel.translation &&
            box.clip_to_allocation === originalPanel.clip, 'exception restores panel');
        settings.set_boolean('panel-auto-hide', false);
        settings.set_boolean('animations-enabled', true);
        settings.set_int('animation-duration', 500);
        settings.set_boolean('panel-auto-hide', true);
        await wait(600);
        assert(panel.get_transition('translation-y') !== null, 'panel hide is actively animating');
        widget._queueHover();
        const panelManager = this._panel;
        const glassActor = this._glass.actor;
        let glassDestroyed = false;
        glassActor.connect('destroy', () => { glassDestroyed = true; });
        this.disable();
        assert(panel.translation_y === originalPanel.translation &&
            box.clip_to_allocation === originalPanel.clip && panel.track_hover === originalPanel.hover,
            'disable restores panel');
        assert(panelManager._hideTimer === 0 && panelManager._edge === null,
            'disable removes panel timer and sensor');
        assert(!panel.get_transition('translation-y'), 'disable cancels panel transition');
        settings.set_boolean('animations-enabled', false);
        assert(widget._hoverTimeout === 0, 'pending hover timer cancelled on disable');
        assert(!Object.hasOwn(Main.messageTray, '_showNotification'), 'native banner method restored');
        assert(widget._pulseTimer === 0 && widget._peekTimer === 0, 'agent timers released');
        assert(glassDestroyed && this._glass === null, 'glass released on disable');
        assert(this._resources === null, 'extension releases resource registry');
        assert(!Main.ctrlAltTabManager._items.some(item => item.root === actor), 'focus group removed');
        for (let i = 0; i < 3; i++) {
            super.enable();
            assert(this._island.actor.get_stage() === global.stage, 're-enabled actor attached');
            await wait(650);
            assert(this._panel.active, 'auto-hide reactivates across lifecycle');
            this.disable();
            assert(panel.translation_y === originalPanel.translation && box.clip_to_allocation === originalPanel.clip,
                'each cycle restores original panel state');
            await wait(80);
        }
        settings.reset('panel-auto-hide');
        settings.reset('animation-duration');
        settings.reset('animations-enabled');
        save('result.json', {status: 'PASS', shell: PACKAGE_VERSION, scale,
            checks: ['glass alignment, stacking, live/static source and teardown', 'top-bar and below-panel placement', 'agent rows, waiting/working/finished pill', 'media card', 'banner replacement, actions, activation, critical, transient and restoration', 'notify-send delivery/update, literal bounded text and source icons',
                'DND, per-app policy, privacy, burst, timeout, explicit dismissal and teardown', 'native actor loading/mapping', 'compact and expanded dimensions',
                'mouse-open then Escape regression', 'hover remains unfocused',
                'virtual pointer hover and native Space/Return/Escape events', '20 rapid reversals', 'no settled size transitions', 'animation preference',
                'panel edge reveal, hover, native menu and keyboard focus',
                'panel overview behavior and setting-off restoration',
                'panel exception rollback and disable restoration', 'CLI recovery and disable during animation', 'safe fallback preserves existing panel translation', 'overview hiding/restoration', 'hover timer cancellation', 'focus group removal', 'three enable/disable cycles'],
            limitations: ['virtual input events tested; physical hardware input not tested',
                'isolated session with LIBGL_ALWAYS_SOFTWARE requested; actual GPU performance not measured']});
        global.context.terminate();
    }
}
