import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

function parentPid(pid) {
    try {
        // procfs is served from memory; this runs only on an explicit click.
        const [, bytes] = Gio.File.new_for_path(`/proc/${pid}/stat`).load_contents(null);
        const stat = new TextDecoder().decode(bytes);
        return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) || 0;
    } catch { return 0; }
}

/** Best effort: the window owning the agent's process tree, else one whose title names the session. */
export function focusAgentWindow(agent) {
    const windows = global.get_window_actors().map(actor => actor.meta_window)
        .filter(window => !window.skip_taskbar)
        .sort((a, b) => b.get_user_time() - a.get_user_time());
    let owned = [];
    for (let pid = agent.pid, depth = 0; pid > 1 && depth < 12 && !owned.length; pid = parentPid(pid), depth++)
        owned = windows.filter(window => window.get_pid() === pid);
    const titled = list => [agent.detail, agent.project].filter(Boolean)
        .map(text => list.find(window => window.title?.toLowerCase().includes(text.toLowerCase())))
        .find(Boolean);
    const window = titled(owned) ?? owned[0] ?? titled(windows);
    if (window) Main.activateWindow(window);
}
