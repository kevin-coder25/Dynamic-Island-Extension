import {Resources} from '../../src/utils/Resources.js';
function assert(condition, message) {
    if (!condition)
        throw new Error(message);
}
let disconnected = 0;
let errors = 0;
const order = [];
const resources = new Resources(() => errors++);
resources.add(() => order.push('actor'));
resources.add(() => order.push('chrome'));
resources.connect({
    connect() { return 42; },
    disconnect(id) {
        assert(id === 42, 'disconnect original signal ID');
        disconnected++;
    },
}, 'changed', () => {});
resources.add(() => { throw new Error('simulated failure'); });
resources.destroy();
resources.destroy();
assert(errors === 1, 'report one failure');
assert(disconnected === 1, 'disconnect once despite cleanup failure');
assert(order.join(',') === 'chrome,actor', 'reverse ownership order');
print('PASS: reverse cleanup, failure isolation, signal ownership, idempotent disable');
