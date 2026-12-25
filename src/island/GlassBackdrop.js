import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Resources} from '../utils/Resources.js';

const BLUR_RADIUS = 48;
const CORNER_RADIUS = 22; // Same as .fdi-island in stylesheet.css.

/**
 * Finishes the blurred copy: more saturation, a dark tint with a brightness ceiling so light text
 * stays readable over white windows, dithering against banding, and antialiased round corners.
 */
const GlassEffect = GObject.registerClass(class GlassEffect extends Clutter.ShaderEffect {
    vfunc_get_static_snippet() {
        const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, `
            uniform sampler2D tex;
            uniform vec2 target;
            uniform vec2 origin;
            uniform vec2 size;
            uniform float radius;`, null);
        snippet.set_replace(`
            vec2 uv = cogl_tex_coord_in[0].xy;
            vec3 color = texture2D(tex, uv).rgb;
            float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
            color = clamp(mix(vec3(luma), color, 2.2), 0.0, 1.0);
            color = vec3(0.05, 0.05, 0.06) + color * 0.30;
            color += (fract(sin(dot(uv * target, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 128.0;
            vec2 corner = abs(uv * target - origin - size * 0.5) - size * 0.5 + radius;
            float edge = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - radius;
            float mask = clamp(0.5 - edge, 0.0, 1.0);
            cogl_color_out = vec4(color, 1.0) * mask * cogl_color_in.a;`);
        return snippet;
    }

    vfunc_paint_target(node, paintContext) {
        const [known, targetWidth, targetHeight] = this.get_target_size();
        if (known) {
            const scale = this.actor.get_resource_scale();
            const [x, y] = this.actor.get_transformed_position();
            const {width, height} = this.actor;
            const radius = CORNER_RADIUS * St.ThemeContext.get_for_stage(global.stage).scale_factor;
            this.set_uniform_float('target', 2, [targetWidth, targetHeight]);
            // Mutter 51 pads offscreen textures by 3 unscaled px, ending at ceil(edge + 0.75).
            this.set_uniform_float('origin', 2, [
                (x - Math.ceil(x + width + 0.75)) * scale + targetWidth,
                (y - Math.ceil(y + height + 0.75)) * scale + targetHeight,
            ]);
            this.set_uniform_float('size', 2, [width * scale, height * scale]);
            this.set_uniform_float('radius', 1, [Math.min(radius, width / 2, height / 2) * scale]);
        }
        super.vfunc_paint_target(node, paintContext);
    }
});

/** Keeps the desktop copy aligned with the real desktop while the glass moves and resizes. */
const GlassLayer = GObject.registerClass(class GlassLayer extends St.Widget {
    _init(params) {
        super._init(params);
        this.rounded = new St.Widget({clip_to_allocation: true});
        this.blurred = new St.Widget({clip_to_allocation: true});
        this.desktop = new Clutter.Clone();
        this.blurred.add_child(this.desktop);
        this.rounded.add_child(this.blurred);
        this.add_child(this.rounded);
        this.margin = 0;
    }

    vfunc_allocate(box) {
        this.set_allocation(box);
        const [width, height] = box.get_size();
        this.rounded.allocate(new Clutter.ActorBox({x1: 0, y1: 0, x2: width, y2: height}));
        // Blur beyond the visible edge, but never past the stage, where there is nothing to sample.
        const x1 = Math.max(-this.margin, -box.x1);
        const y1 = Math.max(-this.margin, -box.y1);
        const x2 = Math.max(x1 + 1, Math.min(width + this.margin, global.stage.width - box.x1));
        const y2 = Math.max(y1 + 1, Math.min(height + this.margin, global.stage.height - box.y1));
        this.blurred.allocate(new Clutter.ActorBox({x1, y1, x2, y2}));
        this.desktop.translation_x = -(box.x1 + x1);
        this.desktop.translation_y = -(box.y1 + y1);
    }
});

/** Frosted glass drawn directly behind the island. Purely visual: it never receives input. */
export class GlassBackdrop {
    constructor(island) {
        this._resources = new Resources(code => console.error(`[fedora-dynamic-island] ${code}`));
        this._island = island;
        this._live = false;
        const layer = new GlassLayer({style_class: 'fdi-glass', reactive: false});
        this.actor = layer;
        this._resources.add(() => layer.destroy());
        this._blur = new Shell.BlurEffect({name: 'blur', mode: Shell.BlurMode.ACTOR, brightness: 1});
        layer.blurred.add_effect(this._blur);
        layer.rounded.add_effect(new GlassEffect({name: 'glass'}));
        layer.add_constraint(new Clutter.BindConstraint({source: island,
            coordinate: Clutter.BindCoordinate.ALL}));
        const theme = St.ThemeContext.get_for_stage(global.stage);
        const rescale = () => {
            this._blur.radius = BLUR_RADIUS * theme.scale_factor;
            layer.margin = BLUR_RADIUS * theme.scale_factor;
            layer.queue_relayout();
        };
        this._resources.connect(theme, 'notify::scale-factor', rescale);
        const settings = St.Settings.get();
        this._resources.connect(settings, 'notify::high-contrast', () => this._sync());
        this._resources.connect(island, 'notify::visible', () => this._sync());
        this._resources.connect(island, 'notify::opacity', () => this._sync());
        rescale();
        layer.desktop.source = Main.layoutManager._backgroundGroup;
        island.get_parent().insert_child_below(layer, island);
        this._sync();
    }

    _sync() {
        const enabled = !St.Settings.get().high_contrast;
        this.actor.visible = enabled && this._island.visible;
        this.actor.opacity = this._island.opacity;
        // High contrast keeps the original solid black island.
        if (enabled) this._island.add_style_class_name('fdi-translucent');
        else this._island.remove_style_class_name('fdi-translucent');
    }

    /**
     * Live glass shows windows but redraws whenever they do, so use it only while expanded.
     * Otherwise blur just the wallpaper, which costs nothing while it is unchanged.
     */
    setLive(live) {
        if (this._live === live)
            return;
        this._live = live;
        this.actor.desktop.source = live ? global.window_group : Main.layoutManager._backgroundGroup;
    }

    destroy() {
        this._resources.destroy();
    }
}
