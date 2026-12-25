/** Pure choice of what the collapsed island shows. Null means the plain clock. */
export function compactView({peek = null, agents = [], media = null} = {}) {
    if (peek) return peek;
    const name = agent => [agent.agent, agent.project].filter(Boolean).join(' · ');
    const waiting = agents.filter(agent => agent.state === 'waiting');
    if (waiting.length) {
        return {tone: 'waiting', icon: 'dialog-question-symbolic',
            text: waiting.length === 1 ? `${waiting[0].agent} needs you` : `${waiting.length} agents need you`};
    }
    const working = agents.filter(agent => agent.state === 'working');
    if (working.length) {
        return {tone: 'working', icon: null,
            text: working.length === 1 ? name(working[0]) : `${working.length} agents working`};
    }
    if (media?.status === 'Playing')
        return {tone: 'media', icon: 'audio-x-generic-symbolic', text: media.title};
    return null;
}

export function agentPeek(agent) {
    const text = {waiting: `${agent.agent} needs you`, error: `${agent.agent} failed`}[agent.state] ?? `${agent.agent} finished`;
    return {tone: agent.state, icon: {waiting: 'dialog-question-symbolic', error: 'dialog-error-symbolic'}[agent.state] ??
        'object-select-symbolic', text: agent.project ? `${text} · ${agent.project}` : text};
}
