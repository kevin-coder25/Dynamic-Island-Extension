import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';

export class NotificationWidget {
    constructor(resources, {hide, dismiss, activate, action}) {
        this.actor = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL,
            style_class: 'fdi-notification', visible: false});
        const row = new St.BoxLayout({style_class: 'fdi-notification-header'});
        this._icon = new St.Icon({style_class: 'fdi-notification-icon', icon_name: 'dialog-information-symbolic'});
        this._app = new St.Label({style_class: 'fdi-hint', x_expand: true,
            y_align: Clutter.ActorAlign.CENTER});
        this._more = new St.Label({style_class: 'fdi-hint', visible: false, y_align: Clutter.ActorAlign.CENTER});
        this._hide = new St.Button({style_class: 'fdi-notification-close', can_focus: true,
            accessible_name: 'Hide island notification',
            child: new St.Icon({icon_name: 'window-close-symbolic', style_class: 'fdi-symbol'})});
        for (const child of [this._icon, this._app, this._more, this._hide]) row.add_child(child);
        const text = new St.BoxLayout({orientation: Clutter.Orientation.VERTICAL, x_expand: true,
            style_class: 'fdi-notification-text'});
        this._title = new St.Label({style_class: 'fdi-notification-title'});
        this._body = new St.Label({style_class: 'fdi-notification-body'});
        for (const label of [this._app, this._title, this._body]) {
            label.clutter_text.use_markup = false;
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        }
        this._body.clutter_text.line_wrap = true;
        this._body.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        text.add_child(this._title);
        text.add_child(this._body);
        this._open = new St.Button({style_class: 'fdi-notification-open', can_focus: true, x_expand: true, child: text});
        const buttons = new St.BoxLayout({style_class: 'fdi-footer'});
        this._actions = [0, 1, 2].map(index => {
            const button = new St.Button({can_focus: true, visible: false, style_class: 'fdi-button fdi-button-primary'});
            resources.connect(button, 'clicked', () => action(index));
            buttons.add_child(button);
            return button;
        });
        this._dismiss = new St.Button({label: 'Dismiss', can_focus: true, style_class: 'fdi-button',
            accessible_name: 'Dismiss notification from GNOME and the island'});
        buttons.add_child(this._dismiss);
        this.actor.add_child(row);
        this.actor.add_child(this._open);
        this.actor.add_child(buttons);
        resources.connect(this._hide, 'clicked', hide);
        resources.connect(this._dismiss, 'clicked', dismiss);
        resources.connect(this._open, 'clicked', activate);
    }

    update(data) {
        this.actor.visible = Boolean(data);
        // Remove payload strings on expiry, policy change and disable.
        this._app.text = data?.app ?? '';
        this._title.text = data?.title ?? '';
        this._body.text = data?.body ?? '';
        this._body.visible = Boolean(data?.body);
        this._open.accessible_name = data ? `Open: ${data.title}` : '';
        this._icon.icon_name = data?.icon ?? 'dialog-information-symbolic';
        this._more.visible = Boolean(data?.more);
        this._more.text = data?.more ? `+${data.more} earlier` : '';
        this._actions.forEach((button, index) => {
            const label = data?.actions?.[index] ?? '';
            button.visible = Boolean(label);
            button.label = label;
        });
    }
}
