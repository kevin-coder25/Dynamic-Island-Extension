import {claudeSession, codexHead, codexTail, elapsed, reportedAgent, sortAgents, transitions} from '../../src/agents/AgentData.js';
import {agentPeek, compactView} from '../../src/island/CompactView.js';
import {batteryData, networkData} from '../../src/system/SystemData.js';
function assert(value, message) { if (!value) throw new Error(message); }
const now = Date.parse('2026-12-25T12:00:00Z');
const claude = extra => claudeSession(JSON.stringify({pid: 42, cwd: '/home/u/My Project/', name: 'Title', procStart: '7',
    statusUpdatedAt: now, ...extra}));
assert(claude({status: 'busy'}).state === 'working' && claude({status: 'busy'}).project === 'My Project', 'busy');
assert(claude({status: 'idle'}).state === 'idle' && claude({status: 'future'}).state === 'idle', 'unknown status is idle');
assert(claude({status: 'waiting'}).state === 'waiting' && claude({status: 'busy', waitingFor: 'x'}).state === 'waiting', 'waiting');
for (const bad of ['', '{', '[]', 'null', '{"pid":"1; rm"}', '{"pid":-4}'])
    assert(claudeSession(bad) === null && reportedAgent(bad, now) === null, `rejects ${bad}`);
const reported = extra => reportedAgent(JSON.stringify({id: 'a', agent: 'x\n'.repeat(80), state: 'working', updated: now, ...extra}), now);
assert(reported({}).agent.length <= 40 && !reported({}).agent.includes('\n'), 'bounded single line');
assert(reported({state: 'bogus'}) === null, 'unknown reported state');
assert(reported({updated: now - 3600000}) === null && reported({updated: now - 3600000, pid: 9}), 'stale unless its process is alive');
assert(reported({state: 'done', updated: now - 3600000, pid: 9}) === null, 'finished reports expire');

const line = (type, at = now, extra = {}) => JSON.stringify({timestamp: new Date(at).toISOString(), type: 'event_msg', payload: {type, ...extra}});
const head = codexHead('{"timestamp":"x","payload":{"cwd":"/home/u/App \\"q\\"","base_instructions":"trunc');
assert(head.project === 'App "q"' && !head.subagent, 'cwd from truncated head');
assert(codexHead('{"thread_source":"subagent"}').subagent, 'subagent');
assert(codexTail(`cut{"a\n${line('task_complete', now - 9000)}\n${line('task_started')}\n`, now, now).state === 'working', 'working');
assert(codexTail(`${line('task_started')}\n${line('task_complete')}`, now, now).state === 'done', 'done');
assert(codexTail(line('task_started', now - 1e8), now - 1e8, now) === null, 'crashed turn expires');
const quoted = JSON.stringify({type: 'response_item', payload: {type: 'message', text: '"task_started"'}});
assert(codexTail(`${line('task_complete')}\n${quoted}`, now, now).state === 'done', 'conversation text cannot fake state');

const a = {id: 'claude:1', agent: 'Claude', project: 'P', state: 'working', since: 1};
const b = {id: 'codex:2', agent: 'Codex', project: 'Q', state: 'waiting', since: 0};
assert(sortAgents([a, b])[0] === b, 'waiting first');
assert(transitions(new Map(), [a, b]).length === 0, 'startup state is not announced');
assert(transitions(new Map([['claude:1', 'working']]), [{...a, state: 'idle'}])[0].state === 'done', 'Claude turn end');
assert(transitions(new Map([['claude:1', 'idle']]), [a]).length === 0, 'starting is silent');
assert(compactView({}) === null, 'clock by default');
assert(compactView({agents: [a, b]}).text === 'Codex needs you', 'waiting outranks working');
assert(compactView({agents: [a, {...a}]}).text === '2 agents working', 'count');
assert(compactView({agents: [a], media: {status: 'Playing', title: 'T'}}).tone === 'working', 'agent outranks media');
assert(compactView({peek: agentPeek({...a, state: 'done'}), agents: [b]}).text === 'Claude finished · P', 'peek first');
assert(elapsed(now - 90000, now) === '1m' && elapsed(0, now) === '' && elapsed(now + 5000, now) === 'now', 'elapsed');
assert(batteryData(false, 50, 1) === null && batteryData(true, NaN, 1) === null, 'no battery');
assert(batteryData(true, 89, 1).icon === 'battery-level-90-charging-symbolic' && !batteryData(true, 89, 2).charging, 'battery');
assert(networkData('', '').name === 'Offline' && networkData('Home', '802-11-wireless').name === 'Home', 'network');
print('PASS: agent parsing, expiry, transitions, compact priority, battery and network data');
