import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import {elapsed, stateLabel} from './AgentData.js';

const MAX_ROWS = 4;

export class AgentsWidget {
    constructor(activate) {
        this._activate = activate;
        this._signature = '';
        this.actor = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'fdi-agents', visible: false});
    }

    update(agents, now = Date.now()) {
        this.actor.visible = agents.length > 0;
        const rows = agents.slice(0, MAX_ROWS).map(agent => [agent.id, agent.agent, agent.state,
            agent.project, agent.detail, elapsed(agent.since, now)]);
        const signature = JSON.stringify([rows, agents.length]);
        // Rebuilding would drop keyboard focus, so do it only when visible content changed.
        if (signature === this._signature) return;
        this._signature = signature;
        this.actor.destroy_all_children();
        for (const agent of agents.slice(0, MAX_ROWS)) this.actor.add_child(this._row(agent, now));
        if (agents.length > MAX_ROWS) {
            this.actor.add_child(new St.Label({style_class: 'fdi-hint',
                text: `+${agents.length - MAX_ROWS} more`}));
        }
    }

    _row(agent, now) {
        const label = (text, style, params = {}) => {
            const actor = new St.Label({text, style_class: style, y_align: Clutter.ActorAlign.CENTER, ...params});
            actor.clutter_text.use_markup = false;
            actor.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            return actor;
        };
        const status = [stateLabel(agent), elapsed(agent.since, now)].filter(Boolean).join(' · ');
        const row = new St.BoxLayout({style_class: 'fdi-agent-row', x_expand: true});
        row.add_child(new St.Widget({style_class: `fdi-dot fdi-tone-${agent.state}`,
            y_align: Clutter.ActorAlign.CENTER}));
        row.add_child(label(agent.agent, 'fdi-agent-name'));
        row.add_child(label(agent.detail || agent.project, 'fdi-hint', {x_expand: true}));
        const state = label(status, `fdi-agent-state fdi-text-${agent.state}`);
        state.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        row.add_child(state);
        const button = new St.Button({style_class: 'fdi-agent', can_focus: true, x_expand: true, child: row,
            accessible_name: `${agent.agent}, ${agent.project}, ${status}`});
        // The handler is released with the button when rows are rebuilt or the island is destroyed.
        button.connect('clicked', () => this._activate(agent));
        return button;
    }
}
