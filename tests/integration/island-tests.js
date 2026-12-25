import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
function assert(condition, message) { if (!condition) throw new Error(message); }

export async function testIsland(extension, wait, capture) {
    const widget = extension._island;
    const settings = extension.getSettings();
    const {actor} = widget;
    const scale = widget._layout.scale;
    const panel = Main.layoutManager.panelBox;
    // Fixtures drive the widget directly; tests/integration/agents.js covers detection.
    extension._agents._stop();
    extension._system._stop();
    widget._state.dismiss();
    widget._render(true);
    await wait(100);
    assert(actor.y + actor.height <= panel.height, 'idle island fits in the top bar');
    assert(actor.width >= Main.panel.statusArea.dateMenu.container.width, 'native clock covered');
    assert(widget._headerText.text === widget._clock.clock, 'idle island is the clock');
    const now = Date.now();
    const agent = (id, name, state, project, detail = '') => ({id, agent: name, state, project, detail, pid: 0, since: now - 185000});
    const working = agent('claude:1', 'Claude', 'working', 'my-project', 'Fix login redirect');
    widget.setAgents([working]);
    await wait(150);
    assert(actor.width === 360 * scale && widget._headerDot.visible, 'working pill');
    assert(widget._headerText.text === 'Claude · my-project', 'working text');
    await capture('agent-working');
    widget.setAgents([agent('codex:1', 'Codex', 'waiting', 'web-app'), working]);
    await wait(150);
    assert(widget._headerText.text === 'Codex needs you' && !widget._pulseTimer, 'waiting takes priority');
    await capture('agent-waiting');
    widget.announceAgent(agent('claude:1', 'Claude', 'done', 'my-project'));
    await wait(150);
    assert(widget._headerText.text === 'Claude finished · my-project', 'finish announced');
    await capture('agent-done');
    widget._cancelPeek();
    widget.setSystem({battery: {percent: 89, charging: true, icon: 'battery-level-90-charging-symbolic'},
        network: {name: 'Home Wi-Fi', icon: 'network-wireless-signal-excellent-symbolic'}});
    widget.setAgents([agent('codex:1', 'Codex', 'waiting', 'web-app'), working, agent('r', 'Gemini', 'done', 'notes'),
        agent('s', 'Ollama', 'error', 'batch'), agent('t', 'Claude', 'idle', 'old'), agent('u', 'Claude', 'idle', 'older')]);
    widget._state.toggle();
    widget._render(true);
    await wait(150);
    assert(widget._agentsCard.actor.get_n_children() === 5, 'four rows and a remainder');
    await capture('home-agents');
    widget.setAgents([working]);
    widget.setMedia({player: 'Music', title: 'A track title', artist: 'An artist', status: 'Playing', artUri: '', count: 1,
        canPlay: true, canPause: true, canNext: true, canPrevious: true, busy: false, error: ''});
    await wait(150);
    assert(widget._mediaCard.actor.mapped, 'media card rendered beside agents');
    const [, buttonY] = widget._settingsButton.get_transformed_position();
    assert(buttonY + widget._settingsButton.height <= actor.y + actor.height, 'content is not clipped');
    await capture('home-media');
    let focused = null;
    widget.onActivateAgent = value => { focused = value.id; };
    widget._agentsCard.actor.get_first_child().emit('clicked', 1);
    assert(focused === 'claude:1' && !widget._state.expanded, 'agent row activates and collapses');
    widget.setMedia(null);
    widget.setAgents([]);
    settings.set_string('placement', 'below-panel');
    await wait(100);
    assert(actor.y > panel.height, 'below-panel placement');
    await capture('below-panel');
    settings.reset('placement');
    await wait(100);
    await testGlass(extension, wait, capture, working);
}

async function testGlass(extension, wait, capture, agent) {
    const widget = extension._island;
    const {actor} = widget;
    const glass = extension._glass;
    const {desktop} = glass.actor;
    const wallpaper = Main.layoutManager._backgroundGroup;
    const aligned = () => ['x', 'y', 'width', 'height'].every(key => Math.abs(glass.actor[key] - actor[key]) < 0.01);
    widget._state.dismiss();
    widget._render(true);
    await wait(100);
    assert(glass.actor.mapped && !glass.actor.reactive && aligned(), 'glass matches compact island');
    assert(glass.actor.get_next_sibling() === actor, 'glass directly behind island');
    assert(desktop.source === wallpaper, 'compact glass blurs only the wallpaper');
    // Windows are simulated by plain actors in the real window group.
    const fake = new Clutter.Actor({width: 1280, height: 800});
    global.window_group.add_child(fake);
    const color = value => Cogl.Color.from_string(value)[1];
    fake.background_color = color('#ffffff');
    widget.setAgents([agent, {...agent, id: 'w', state: 'waiting'}, {...agent, id: 'e', state: 'error'}]);
    widget._state.toggle();
    widget._render();
    await wait(400);
    assert(desktop.source === global.window_group, 'expanded glass blurs windows');
    assert(aligned(), 'glass matches expanded island');
    await capture('glass-white-window');
    ['#ff2d55', '#0a84ff', '#30d158', '#ffd60a'].forEach((value, i) => fake.add_child(new Clutter.Actor({
        x: 440 + i * 100, width: 100, height: 800, background_color: color(value)})));
    await wait(150);
    await capture('glass-color-window');
    fake.destroy();
    widget._state.dismiss();
    widget._render(true);
    await wait(100);
    assert(desktop.source === wallpaper, 'collapse returns to wallpaper');
    const a11y = St.Settings.get();
    const original = a11y.high_contrast;
    actor.hide();
    assert(!glass.actor.visible, 'glass hides with the island');
    actor.show();
    assert(glass.actor.visible === !original, 'glass returns with the island');
    widget.setAgents([]);
}
