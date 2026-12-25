import {singleLine} from '../utils/Validation.js';

/** Pure parsing and policy. Prompts, replies and tool output are never extracted. */
export const STATES = ['waiting', 'working', 'error', 'done', 'idle'];
const FINISHED_VISIBLE_MS = 10 * 60 * 1000;
const STALE_WORK_MS = 30 * 60 * 1000;

const folder = path => typeof path === 'string'
    ? singleLine(path.replace(/\/+$/, '').split('/').pop() ?? '', 60) : '';
const time = value => Number.isFinite(value) && value > 0 ? value : 0;
const validPid = pid => Number.isInteger(pid) && pid > 1 ? pid : 0;

function object(text) {
    try {
        const value = JSON.parse(text);
        return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch { return null; } // Partially written file; the next change event retries.
}

/** ~/.claude/sessions/<pid>.json, maintained by Claude Code itself. */
export function claudeSession(text) {
    const data = object(text);
    const pid = validPid(data?.pid);
    if (!pid) return null;
    const state = data.status === 'waiting' || data.waitingFor ? 'waiting'
        : data.status === 'busy' ? 'working' : 'idle';
    return {id: `claude:${pid}`, agent: 'Claude', state, project: folder(data.cwd),
        detail: singleLine(data.name, 80), pid, procStart: String(data.procStart ?? ''),
        since: time(data.statusUpdatedAt) || time(data.updatedAt)};
}

/** $XDG_RUNTIME_DIR/fedora-dynamic-island/agents/*.json, written by scripts/island-agent. */
export function reportedAgent(text, now) {
    const data = object(text);
    if (!data || typeof data.id !== 'string' || !data.id || !STATES.includes(data.state)) return null;
    const since = time(data.since);
    const pid = validPid(data.pid);
    const finished = data.state === 'done' || data.state === 'error' || data.state === 'idle';
    if (now - time(data.updated) > (finished ? FINISHED_VISIBLE_MS : STALE_WORK_MS) && (finished || !pid))
        return null;
    return {id: `report:${data.id.slice(0, 128)}`, agent: singleLine(data.agent, 40) || 'Agent', state: data.state,
        project: singleLine(data.project, 60), detail: singleLine(data.detail, 80),
        pid: finished ? 0 : pid, procStart: '', since};
}

/** Start of a Codex rollout. Its first record is large, so match only the leading fields. */
export function codexHead(text) {
    const line = text.split('\n', 1)[0];
    const cwd = line.match(/"cwd":("(?:[^"\\]|\\.)*")/)?.[1];
    let path = '';
    try { path = cwd ? JSON.parse(cwd) : ''; } catch { /* unusable path */ }
    return {project: folder(path), subagent: /"thread_source":"subagent"|"source":\{"subagent"/.test(line)};
}

/** Last turn boundary in the end of a rollout. */
export function codexTail(text, modified, now) {
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
        if (!/"(task_started|task_complete|turn_aborted)"/.test(lines[i])) continue;
        const event = object(lines[i]);
        const type = event?.type === 'event_msg' ? event.payload?.type : null;
        const since = time(Date.parse(event?.timestamp)) || modified;
        if (type === 'task_started')
            return now - modified < STALE_WORK_MS ? {state: 'working', since} : null;
        if (type === 'task_complete' || type === 'turn_aborted')
            return now - since < FINISHED_VISIBLE_MS ? {state: type === 'task_complete' ? 'done' : 'idle', since} : null;
    }
    // A long turn pushed its start out of the tail: recent writes mean it is still running.
    return now - modified < 2 * 60 * 1000 ? {state: 'working', since: 0} : null;
}

export function sortAgents(agents) {
    return [...agents].sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
        b.since - a.since || a.id.localeCompare(b.id));
}

/** Announce only observed changes, never the state found at startup. */
export function transitions(previous, agents) {
    const events = [];
    for (const agent of agents) {
        const before = previous.get(agent.id);
        if (!before || before === agent.state) continue;
        if (agent.state === 'waiting' || agent.state === 'error')
            events.push(agent);
        else if (agent.state === 'done' || (agent.state === 'idle' && before === 'working' && agent.id.startsWith('claude:')))
            events.push({...agent, state: 'done'});
    }
    return events;
}

export function stateLabel(agent) {
    return {working: 'Working', waiting: 'Needs you', done: 'Done', error: 'Failed', idle: 'Idle'}[agent.state];
}

export function elapsed(since, now) {
    if (!since) return '';
    const minutes = Math.max(0, Math.floor((now - since) / 60000));
    if (minutes < 1) return 'now';
    return minutes < 60 ? `${minutes}m` : minutes < 1440 ? `${Math.floor(minutes / 60)}h` : `${Math.floor(minutes / 1440)}d`;
}
