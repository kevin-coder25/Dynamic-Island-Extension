import {StateManager} from '../../src/island/StateManager.js';
import {AnimationController, animationDuration, islandGeometry} from '../../src/island/AnimationController.js';
function assert(value, message) { if (!value) throw new Error(message); }
const state = new StateManager();
assert(!state.expanded, 'idle compact');
state.setPresence('hovered', true);
assert(state.expanded, 'hover preview');
state.toggle();
state.setPresence('hovered', false);
assert(state.expanded && state.pinned, 'pin survives pointer exit');
state.setPresence('hovered', true);
state.toggle();
assert(!state.expanded, 'second click stays closed under pointer');
state.setPresence('focused', true);
assert(!state.expanded, 'focus does not undo explicit dismissal');
state.setPresence('hovered', false);
state.setPresence('focused', false);
state.setPresence('focused', true);
assert(state.expanded, 'fresh keyboard focus previews');
state.dismiss();
assert(!state.expanded, 'Escape dismisses keyboard preview');
state.toggle();
assert(state.expanded, 'explicit activation reopens');
for (let i = 0; i < 1000; i++) {
    state.toggle();
    state.dismiss();
    assert(!state.expanded, 'burst dismissal remains deterministic');
}
assert(animationDuration(true, false, true, 220) === 220, 'normal motion');
assert(animationDuration(false, false, true, 220) === 0, 'extension animation preference');
assert(animationDuration(true, true, true, 220) === 0, 'reduced motion');
assert(animationDuration(true, false, false, 220) === 0, 'system animation preference');
for (const scale of [1, 2, 3]) {
    const monitor = {x: -1920, y: 200, width: 800, height: 600};
    for (const [mode, inPanel] of [['idle', true], ['activity', true], ['expanded', true], ['idle', false], ['expanded', false]]) {
        const g = islandGeometry(monitor, {panelHeight: 32 * scale, scale, mode, inPanel, contentHeight: 5000, clockWidth: 5000});
        assert(inPanel ? g.y < monitor.y + 32 * scale : g.y > monitor.y + 32 * scale, 'placement');
        if (inPanel && mode !== 'expanded')
            assert(g.y + g.headerHeight <= monitor.y + 32 * scale, 'compact island stays inside the panel');
        assert(g.x >= monitor.x && g.x + g.width <= monitor.x + monitor.width,
            'scaled width stays inside negative-coordinate monitor');
        assert(g.y + g.height <= monitor.y + monitor.height, 'height fits monitor');
    }
}
function actor() {
    return {active: 0, max: 0,
        remove_all_transitions() { this.active = 0; },
        ease(properties) { this.active++; this.max = Math.max(this.active, this.max); this.last = properties; },
    };
}
const root = actor();
const content = actor();
const animation = new AnimationController(root, content, 1);
for (let i = 0; i < 1000; i++)
    animation.update({width: 380, height: 152, expanded: i % 2 === 0, duration: 220});
assert(root.max === 1 && content.max === 1, 'replace previous animation before starting next');
animation.destroy();
animation.destroy();
assert(root.active === 0 && content.active === 0, 'disable cancels both actors');
animation.update({width: 1, height: 1, expanded: true, duration: 0});
assert(root.active === 0, 'late updates cannot revive destroyed animations');
print('PASS: interaction, 1000 rapid changes, motion preferences, scaled geometry, animation cancellation');
