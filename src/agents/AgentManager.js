import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {listFiles, readText} from '../utils/Files.js';
import {Resources} from '../utils/Resources.js';
import {claudeSession, codexHead, codexTail, reportedAgent, sortAgents, transitions} from './AgentData.js';

const report = () => console.error('[fedora-dynamic-island] agent-cleanup-failed');
const SCAN_DELAY_MS = 250;
const LIVENESS_SECONDS = 15;

export function agentDirectories() {
    const home = GLib.get_home_dir();
    return {
        claude: `${GLib.getenv('CLAUDE_CONFIG_DIR') || `${home}/.claude`}/sessions`,
        codex: `${GLib.getenv('CODEX_HOME') || `${home}/.codex`}/sessions`,
        reports: `${GLib.get_user_runtime_dir()}/fedora-dynamic-island/agents`,
    };
}

/** Read-only watcher of agent state files. Has no Shell imports, so it is testable in plain GJS. */
export class AgentManager {
    constructor(settings, widget, directories = agentDirectories()) {
        this._settings = settings;
        this._widget = widget;
        this._directories = directories;
        this._resources = new Resources(report);
        this._active = null;
        this._scanTimer = 0;
        this._liveTimer = 0;
        this._disposed = false;
        try {
            this._resources.connect(settings, 'changed::agents-enabled', () => this._configure());
            this._configure();
        } catch (error) {
            this.destroy();
            throw error;
        }
    }

    _configure() {
        this._stop();
        if (this._disposed || !this._settings.get_boolean('agents-enabled')) return;
        this._active = {cancel: new Gio.Cancellable(), monitors: new Map(), heads: new Map(),
            states: null, scanning: false, again: false};
        GLib.mkdir_with_parents(this._directories.reports, 0o700);
        this._liveTimer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, LIVENESS_SECONDS, () => {
            // Catches killed processes, expiry and the date changing. Writes arrive by monitor.
            this._scan();
            return GLib.SOURCE_CONTINUE;
        });
        this._scan();
    }

    _codexDays(now) {
        // Threads keep writing to the folder of the day they were started.
        return [0, 1, 2].map(days => {
            const date = GLib.DateTime.new_from_unix_local(Math.floor(now / 1000)).add_days(-days);
            return `${this._directories.codex}/${date.format('%Y/%m/%d')}`;
        });
    }

    _watch(active, paths) {
        for (const [path, monitor] of active.monitors) {
            if (paths.includes(path)) continue;
            monitor.cancel();
            active.monitors.delete(path);
        }
        for (const path of paths) {
            if (active.monitors.has(path)) continue;
            // Existing folders only; the liveness scan picks up folders created later.
            if (!GLib.file_test(path, GLib.FileTest.IS_DIR)) continue;
            const monitor = Gio.File.new_for_path(path).monitor_directory(Gio.FileMonitorFlags.NONE, null);
            monitor.set_rate_limit(1000);
            monitor.connect('changed', () => this._queueScan());
            active.monitors.set(path, monitor);
        }
    }

    _queueScan() {
        if (this._scanTimer || !this._active) return;
        this._scanTimer = GLib.timeout_add(GLib.PRIORITY_LOW, SCAN_DELAY_MS, () => {
            this._scanTimer = 0;
            this._scan();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _scan() {
        const active = this._active;
        if (!active) return;
        if (active.scanning) { active.again = true; return; }
        active.scanning = true;
        try {
            const now = Date.now();
            const days = this._codexDays(now);
            this._watch(active, [this._directories.claude, this._directories.reports, ...days]);
            const found = await Promise.all([
                this._readAll(active, this._directories.claude, claudeSession),
                this._readAll(active, this._directories.reports, text => reportedAgent(text, now)),
                ...days.map(day => this._readCodex(active, day, now)),
            ]);
            if (active !== this._active) return;
            const agents = sortAgents(found.flat());
            const events = active.states ? transitions(active.states, agents) : [];
            active.states = new Map(agents.map(agent => [agent.id, agent.state]));
            this._widget.setAgents(agents);
            if (events.length && this._settings.get_boolean('agents-announce'))
                this._widget.announceAgent(sortAgents(events)[0]);
        } catch {
            if (active === this._active) console.warn('[fedora-dynamic-island] agent-scan-failed');
        } finally {
            active.scanning = false;
            if (active.again && active === this._active) {
                active.again = false;
                this._queueScan();
            }
        }
    }

    async _readAll(active, directory, parse) {
        const files = await listFiles(directory, '.json', 32, active.cancel);
        const agents = await Promise.all(files.map(async file => {
            try {
                const agent = parse(await readText(file.path, {cancel: active.cancel}));
                return agent && await this._running(active, agent) ? agent : null;
            } catch { return null; } // Removed between listing and reading.
        }));
        return agents.filter(Boolean);
    }

    async _running(active, {pid, procStart}) {
        if (!pid) return true;
        try {
            const stat = await readText(`/proc/${pid}/stat`, {count: 4096, cancel: active.cancel});
            // Start time distinguishes the agent from an unrelated process reusing its PID.
            const started = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
            return !/^\d+$/.test(procStart) || started === procStart;
        } catch { return false; }
    }

    async _readCodex(active, directory, now) {
        const files = (await listFiles(directory, '.jsonl', 12, active.cancel))
            .filter(file => now - file.modified < 30 * 60 * 1000);
        const agents = await Promise.all(files.map(async file => {
            try {
                let head = active.heads.get(file.path);
                if (!head) {
                    head = codexHead(await readText(file.path, {count: 8192, cancel: active.cancel}));
                    active.heads.set(file.path, head);
                }
                if (head.subagent) return null;
                const tail = codexTail(await readText(file.path, {offset: -131072, count: 131072,
                    cancel: active.cancel}), file.modified, now);
                return tail && {id: `codex:${file.path.split('/').pop()}`, agent: 'Codex', project: head.project,
                    detail: '', pid: 0, procStart: '', ...tail};
            } catch { return null; }
        }));
        return agents.filter(Boolean);
    }

    _stop() {
        const active = this._active;
        this._active = null;
        for (const timer of ['_scanTimer', '_liveTimer']) {
            if (this[timer]) GLib.Source.remove(this[timer]);
            this[timer] = 0;
        }
        if (!active) return;
        active.cancel.cancel();
        for (const monitor of active.monitors.values()) monitor.cancel();
        active.monitors.clear();
        this._widget.setAgents([]);
    }

    destroy() {
        this._disposed = true;
        this._resources.destroy();
        this._stop();
    }
}
