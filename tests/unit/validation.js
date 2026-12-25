import {plainText, singleLine, themedIconName} from '../../src/utils/Validation.js';
function assert(condition, message) { if (!condition) throw new Error(message); }
assert(plainText('<b>literal</b>') === '<b>literal</b>', 'markup stays literal');
assert(plainText('a\u0000\u202eb\nline') === 'ab\nline', 'remove control and bidi override characters');
assert(plainText('x'.repeat(100000), 160).length === 160, 'bound input before further processing');
assert(plainText(null) === '' && plainText({}) === '', 'reject non-string payloads');
assert(themedIconName(['https://attacker.invalid/icon', '/etc/passwd', '../icon']) === 'dialog-information-symbolic', 'reject URI and file icons');
assert(themedIconName(['application-x-executable-symbolic']) === 'application-x-executable-symbolic', 'allow themed icon identifiers');
assert(singleLine('title\n\n\nwith\ttabs', 160) === 'title with tabs', 'title/app text cannot grow with newlines');
print('PASS: bounded literal text, control characters, invalid values and safe themed icons');
