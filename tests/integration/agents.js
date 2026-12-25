// Real files, monitors and processes in a temporary directory. No Shell needed.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {AgentManager} from '../../src/agents/AgentManager.js';
function assert(value, message) { if (!value) throw new Error(message); }
const loop = GLib.MainLoop.new(null, false);
const wait = ms => new Promise(resolve => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { resolve(); return false; }));
async function until(check, message) {
    for (let i = 0; i < 60; i++) { if (check()) return; await wait(100); }
    throw new Error(`timed out: ${message}`);
}
const root = GLib.dir_make_tmp('fdi-agents-XXXXXX');
GLib.setenv('XDG_RUNTIME_DIR', root, true);
const day = `${root}/codex/${GLib.DateTime.new_now_local().format('%Y/%m/%d')}`;
const directories = {claude: `${root}/claude`, codex: `${root}/codex`, reports: `${root}/fedora-dynamic-island/agents`};
for (const path of [directories.claude, day]) GLib.mkdir_with_parents(path, 0o700);
const source = Gio.SettingsSchemaSource.new_from_directory(`${GLib.get_current_dir()}/schemas`, null, false);
const settings = new Gio.Settings({settings_schema: source.lookup('org.gnome.shell.extensions.fedora-dynamic-island', false)});
let agents = [];
const events = [];
const widget = {setAgents: list => { agents = list; }, announceAgent: agent => events.push(`${agent.agent}:${agent.state}`)};
const state = name => agents.find(agent => agent.agent === name)?.state;
const cli = (args, input = null) => new Promise((resolve, reject) => Gio.Subprocess.new(['python3', 'scripts/island-agent', ...args],
    Gio.SubprocessFlags.STDIN_PIPE).communicate_utf8_async(input, null, (p, r) => {
    try { p.communicate_utf8_finish(r); resolve(p.get_exit_status()); } catch (e) { reject(e); }
}));
async function run() {
    const sleeper = Gio.Subprocess.new(['sleep', '60'], Gio.SubprocessFlags.NONE);
    const pid = Number(sleeper.get_identifier());
    const stat = new TextDecoder().decode(GLib.file_get_contents(`/proc/${pid}/stat`)[1]);
    const procStart = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    const claude = (status, start = procStart) => GLib.file_set_contents(`${directories.claude}/${pid}.json`,
        JSON.stringify({pid, procStart: start, cwd: '/x/demo', status, statusUpdatedAt: Date.now()}));
    claude('busy');
    const manager = new AgentManager(settings, widget, directories);
    await until(() => state('Claude') === 'working', 'Claude found at startup');
    assert(events.length === 0, 'startup is silent');
    claude('idle');
    await until(() => events.includes('Claude:done'), 'Claude finish announced');
    claude('busy', '1');
    await until(() => !state('Claude'), 'reused PID rejected');
    claude('waiting');
    await until(() => state('Claude') === 'waiting', 'Claude waiting');

    const rollout = `${day}/rollout-test.jsonl`;
    const event = type => `${JSON.stringify({timestamp: new Date().toISOString(), type: 'event_msg', payload: {type}})}\n`;
    const meta = `${JSON.stringify({type: 'session_meta', payload: {cwd: '/x/codexapp'}})}\n`;
    GLib.file_set_contents(rollout, meta + event('task_started'));
    await until(() => state('Codex') === 'working', 'Codex working');
    GLib.file_set_contents(rollout, meta + event('task_started') + event('task_complete'));
    await until(() => events.includes('Codex:done'), 'Codex finish announced');

    const task = cli(['run', '--name', 'Demo', '--', 'sleep', '3']);
    await until(() => state('Demo') === 'working', 'wrapped command working');
    assert(await task === 0, 'exit code kept');
    await until(() => events.includes('Demo:done'), 'wrapped command finished');
    assert(await cli(['run', '--name', 'Bad', '--', 'sh', '-c', 'exit 3']) === 3, 'failure code kept');
    const hook = name => cli(['hook', 'Gemini'], JSON.stringify({hook_event_name: name, session_id: '../../x', cwd: '/x/gem'}));
    await hook('BeforeAgent');
    await until(() => state('Gemini') === 'working', 'hook working');
    await hook('AfterAgent');
    await until(() => state('Gemini') === 'done', 'hook done');
    assert(await cli(['hook', 'Gemini'], 'not json') === 0, 'bad hook input never fails the agent');

    settings.set_boolean('agents-enabled', false);
    assert(!agents.length && !manager._active && !manager._liveTimer, 'setting stops everything');
    settings.set_boolean('agents-enabled', true);
    await until(() => state('Claude') === 'waiting', 'setting resumes');
    sleeper.force_exit();
    await wait(300);
    manager._scan();
    await until(() => !state('Claude'), 'killed agent removed');
    manager.destroy();
    manager.destroy();
    assert(!manager._active && !manager._scanTimer && !manager._liveTimer && !agents.length, 'teardown');
    print('PASS: Claude, Codex, wrapper CLI and hooks through real files, monitors and processes');
}
let failed = 0;
run().catch(error => { printerr(`FAIL: ${error.message}\n${error.stack}`); failed = 1; }).finally(() => {
    Gio.Subprocess.new(['rm', '-rf', '--', root], Gio.SubprocessFlags.NONE).wait(null);
    loop.quit();
});
loop.run();
imports.system.exit(failed);
