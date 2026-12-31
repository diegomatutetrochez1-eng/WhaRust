//! Settings → Appearance → visual theme, accent colour and font size.
//!
//! WhatsApp Web paints itself from CSS custom properties (`--WDS-*`, plus an
//! older set without prefix). This module turns the three settings into a
//! stylesheet that redefines them; `resources/appearance.js` puts it in the
//! page. Everything at its default yields an empty stylesheet, so WhatsApp
//! looks exactly as shipped.
//!
//! The stylesheet is built only from the constants below and from sanitized
//! values (a known preset, `#rrggbb`, a clamped integer): no free text from
//! settings.json reaches the page.

use std::fmt::Write;

pub const ORIGINAL: &str = "original";

pub const FONT_DEFAULT: u32 = 100;
pub const FONT_MIN: u32 = 80;
pub const FONT_MAX: u32 = 140;

type Rgb = [u8; 3];

/// Colours of one look. Presets are all dark; `Original` has no palette.
struct Palette {
    id: &'static str,
    /// Behind everything: chat list, conversation, wallpaper.
    base: Rgb,
    /// Navigation bar and side trays.
    panel: Rgb,
    /// Menus, dialogs, search field and message box.
    raised: Rgb,
    /// Selected and emphasized surfaces.
    high: Rgb,
    incoming: Rgb,
    text: Rgb,
    dim: Rgb,
    outline: Rgb,
    disabled: Rgb,
    /// Opacity of the white divider lines, in percent.
    divider: u8,
    /// Opacity of the wallpaper doodles, in percent.
    doodles: u8,
    accent: Rgb,
}

const PRESETS: [Palette; 3] = [
    Palette {
        id: "amoled",
        base: [0x00, 0x00, 0x00],
        panel: [0x00, 0x00, 0x00],
        raised: [0x14, 0x14, 0x14],
        high: [0x2b, 0x2b, 0x2b],
        incoming: [0x1a, 0x1a, 0x1a],
        text: [0xfa, 0xfa, 0xfa],
        dim: [0x9c, 0x9c, 0x9c],
        outline: [0x6e, 0x6e, 0x6e],
        disabled: [0x4a, 0x4a, 0x4a],
        divider: 12,
        doodles: 6,
        accent: [0x21, 0xc0, 0x63],
    },
    Palette {
        id: "minimal",
        base: [0x1b, 0x1c, 0x1e],
        panel: [0x1b, 0x1c, 0x1e],
        raised: [0x26, 0x27, 0x2a],
        high: [0x37, 0x39, 0x3d],
        incoming: [0x28, 0x2a, 0x2d],
        text: [0xe6, 0xe6, 0xe8],
        dim: [0xa0, 0xa1, 0xa6],
        outline: [0x6c, 0x6e, 0x74],
        disabled: [0x50, 0x52, 0x57],
        divider: 5,
        doodles: 0,
        accent: [0xa9, 0xb4, 0xc0],
    },
    Palette {
        id: "midnight",
        base: [0x0b, 0x14, 0x26],
        panel: [0x0e, 0x1a, 0x30],
        raised: [0x16, 0x23, 0x3d],
        high: [0x26, 0x39, 0x5c],
        incoming: [0x18, 0x27, 0x43],
        text: [0xe8, 0xee, 0xf9],
        dim: [0x97, 0xa8, 0xc7],
        outline: [0x5b, 0x70, 0x98],
        disabled: [0x3f, 0x50, 0x71],
        divider: 9,
        doodles: 5,
        accent: [0x4c, 0x9a, 0xff],
    },
];

fn palette(preset: &str) -> Option<&'static Palette> {
    PRESETS.iter().find(|p| p.id == preset)
}

/// Normalise a saved preset: anything unknown means `original`.
pub fn sanitize_preset(value: &str) -> String {
    palette(value).map_or(ORIGINAL, |p| p.id).to_string()
}

/// `#rrggbb` in lower case, or empty for "the theme's own colour".
pub fn sanitize_accent(value: &str) -> String {
    parse_hex(value.trim()).map(hex).unwrap_or_default()
}

/// Font size in percent, brought into range.
pub fn sanitize_font(percent: u32) -> u32 {
    percent.clamp(FONT_MIN, FONT_MAX)
}

/// Native light/dark theme to use (see `theme`). The presets are dark, so they
/// win over a "light" or "system" setting; otherwise WhatsApp would mix them
/// with its light icons and shadows.
pub fn native_theme<'a>(preset: &str, theme: &'a str) -> &'a str {
    if palette(preset).is_some() {
        crate::theme::DARK
    } else {
        theme
    }
}

fn parse_hex(value: &str) -> Option<Rgb> {
    let digits = value.strip_prefix('#')?;
    if digits.len() != 6 || !digits.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let n = u32::from_str_radix(digits, 16).ok()?;
    Some([(n >> 16) as u8, (n >> 8) as u8, n as u8])
}

fn hex([r, g, b]: Rgb) -> String {
    format!("#{r:02x}{g:02x}{b:02x}")
}

/// `share` percent of `a` over `b`.
fn mix(a: Rgb, b: Rgb, share: u32) -> Rgb {
    std::array::from_fn(|i| {
        ((u32::from(a[i]) * share + u32::from(b[i]) * (100 - share) + 50) / 100) as u8
    })
}

/// WCAG relative luminance.
fn luminance(c: Rgb) -> f64 {
    let [r, g, b] = c.map(|v| {
        let v = f64::from(v) / 255.0;
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    });
    0.2126 * r + 0.7152 * g + 0.0722 * b
}

/// WCAG contrast ratio, 1 to 21.
fn contrast(a: Rgb, b: Rgb) -> f64 {
    let (a, b) = (luminance(a), luminance(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}

/// The colour itself, or the closest step towards `text` that stands out from
/// `surface` by at least `min`: a black accent must not hide the buttons.
fn legible(color: Rgb, surface: Rgb, text: Rgb, min: f64) -> Rgb {
    (0..=100)
        .step_by(5)
        .map(|share| mix(text, color, share))
        .find(|c| contrast(*c, surface) >= min)
        .unwrap_or(text)
}

/// Own-message bubble: as much accent as the message text can stand on.
fn bubble(accent: Rgb, surface: Rgb, text: Rgb, start: u32) -> Rgb {
    (0..=start)
        .rev()
        .map(|share| mix(accent, surface, share))
        .find(|c| contrast(*c, text) >= 7.5)
        .unwrap_or(surface)
}

struct Css(String);

impl Css {
    /// WhatsApp reads most colours twice: whole, and as `r, g, b` for `rgba()`.
    fn token(&mut self, name: &str, c: Rgb) {
        self.raw(&format!("--WDS-{name}"), &hex(c));
        self.triplet(&format!("--WDS-{name}-RGB"), c);
    }
    fn veil(&mut self, name: &str, percent: u8) {
        self.raw(
            &format!("--WDS-{name}"),
            &format!("rgba(255, 255, 255, {})", f64::from(percent) / 100.0),
        );
        self.triplet(&format!("--WDS-{name}-RGB"), [255; 3]);
    }
    fn triplet(&mut self, name: &str, [r, g, b]: Rgb) {
        self.raw(name, &format!("{r}, {g}, {b}"));
    }
    fn raw(&mut self, name: &str, value: &str) {
        let _ = write!(self.0, "{name}:{value}!important;");
    }
}

fn surfaces(css: &mut Css, p: &Palette) {
    for name in [
        "surface-default",
        "background-wash-plain",
        "background-wash-inset",
        "background-elevated-wash-plain",
        "background-elevated-wash-inset",
        "systems-chat-background-wallpaper",
        "app-wash",
    ] {
        css.token(name, p.base);
    }
    for name in ["components-surface-nav-bar", "systems-chat-surface-tray"] {
        css.token(name, p.panel);
    }
    for name in [
        "surface-emphasized",
        "surface-elevated-default",
        "systems-chat-surface-composer",
        "systems-bubble-surface-system",
        "systems-bubble-surface-e2e",
        "systems-bubble-surface-business",
    ] {
        css.token(name, p.raised);
    }
    css.token("surface-elevated-emphasized", p.high);
    css.token("systems-bubble-surface-incoming", p.incoming);
    for name in ["content-default", "content-action-default"] {
        css.token(name, p.text);
    }
    css.token("content-deemphasized", p.dim);
    css.token("content-disabled", p.disabled);
    css.token("content-inverse", p.base);
    css.token("surface-inverse", p.text);
    css.token("lines-outline-default", p.outline);
    css.veil("systems-bubble-content-deemphasized", 65);
    css.veil("lines-divider", p.divider);
    css.veil("lines-outline-deemphasized", p.divider);
    css.veil("surface-highlight", 10);
    css.veil("surface-pressed", 18);
    css.veil("components-active-list-row", 10);
    css.veil("systems-chat-foreground-wallpaper", p.doodles);

    // The older names, still used by parts of the page. WhatsApp sets them on
    // <body>, which is why the rule covers it too.
    for name in [
        "--app-background-deeper",
        "--panel-background",
        "--panel-background-deep",
        "--background-document-with-captions",
        "--modal-backdrop-solid",
        "--comments-modal-background",
        "--transient-background",
        "--product-thumb-background",
    ] {
        css.raw(name, &hex(p.base));
    }
    for name in [
        "--panel-input-background",
        "--picker-background",
        "--empty-state-background",
        "--compose-panel-background-hover",
        "--pill-background",
        "--poll-modal-footer-background-color",
        "--notification-biz-background",
        "--notification-non-e2e-background",
        "--bot-suggestion-background-color",
        "--bot-command-pill-background-color",
    ] {
        css.raw(name, &hex(p.raised));
    }
    css.triplet("--background-default-rgb", p.base);
    css.triplet("--panel-background-rgb", p.base);
    css.triplet("--background-default-hover-rgb", p.raised);
}

/// Buttons, links, badges and own bubbles, for a page with these surfaces.
fn accents(css: &mut Css, accent: Rgb, surface: Rgb, text: Rgb, dark: bool) {
    let button = legible(accent, surface, text, 3.0);
    let link = legible(accent, surface, text, 4.5);
    let tint = bubble(accent, surface, text, if dark { 24 } else { 20 });
    let on_accent = if contrast(button, [0x0a; 3]) >= contrast(button, [0xff; 3]) {
        [0x0a; 3]
    } else {
        [0xff; 3]
    };
    for name in [
        "accent",
        "persistent-always-branded",
        "persistent-activity-indicator",
    ] {
        css.token(name, button);
    }
    css.token("accent-emphasized", mix(text, link, 45));
    css.token("accent-deemphasized", tint);
    css.token("components-filter-surface-selected", tint);
    css.token("content-on-accent", on_accent);
    css.token("content-action-emphasized", link);
    css.token("content-external-link", link);
    css.token(
        "systems-bubble-surface-outgoing",
        bubble(accent, surface, text, if dark { 42 } else { 28 }),
    );
    for name in [
        "--wa-accent",
        "--text-action",
        "--icon-high-emphasis",
        "--sender-superpower-title",
        "--badge-pending",
        "--status-ring-unread",
        "--qc-quantity-label-highlighted-background",
    ] {
        css.raw(name, &hex(button));
    }
}

/// The stylesheet for sanitized settings; empty when nothing is customised.
pub fn css(s: &crate::settings::Settings) -> String {
    let mut out = String::new();
    let accent = parse_hex(&s.accent_color);
    if let Some(p) = palette(&s.chat_theme) {
        let mut css = Css(String::new());
        surfaces(&mut css, p);
        accents(&mut css, accent.unwrap_or(p.accent), p.base, p.text, true);
        let _ = write!(out, ":root,:root body{{color-scheme:dark;{}}}", css.0);
    } else if let Some(accent) = accent {
        // The original look follows WhatsApp's own light or dark mode, which
        // it marks with a class on <body>.
        for (mode, surface, text, dark) in [
            (":not(.dark)", [0xff; 3], [0x0a; 3], false),
            (".dark", [0x16, 0x17, 0x17], [0xfa; 3], true),
        ] {
            let mut css = Css(String::new());
            accents(&mut css, accent, surface, text, dark);
            let _ = write!(out, ":root:has(>body{mode}),:root>body{mode}{{{}}}", css.0);
        }
    }
    if s.font_scale != FONT_DEFAULT {
        // WhatsApp sizes its text in rem.
        let _ = write!(out, ":root{{font-size:{}%!important}}", s.font_scale);
    }
    out
}

/// The script every account page starts with.
pub fn init_script(s: &crate::settings::Settings) -> String {
    include_str!("../resources/appearance.js").replace("__WHARUST_APPEARANCE_CSS__", &json(&css(s)))
}

/// Restyles a page that is already open.
pub fn update_script(s: &crate::settings::Settings) -> String {
    format!(
        "window.__wharustSetAppearance&&window.__wharustSetAppearance({});",
        json(&css(s))
    )
}

fn json(css: &str) -> String {
    serde_json::Value::from(css).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settings::Settings;

    fn settings(theme: &str, accent: &str, font: u32) -> Settings {
        Settings {
            chat_theme: theme.into(),
            accent_color: accent.into(),
            font_scale: font,
            ..Settings::default()
        }
        .sanitized()
    }

    /// Value of a custom property in the first rule that sets it.
    fn value(css: &str, name: &str) -> String {
        let start = css.find(&format!("{name}:")).expect(name) + name.len() + 1;
        css[start..].split("!important").next().unwrap().to_string()
    }

    fn color(css: &str, name: &str) -> Rgb {
        parse_hex(&value(css, name)).expect(name)
    }

    #[test]
    fn defaults_leave_whatsapp_untouched() {
        assert_eq!(css(&Settings::default()), "");
        assert_eq!(css(&settings("original", "", 100)), "");
        assert!(update_script(&Settings::default()).contains(r#"Appearance("")"#));
    }

    #[test]
    fn amoled_is_pure_black() {
        let css = css(&settings("amoled", "", 100));
        for name in [
            "--WDS-surface-default",
            "--WDS-systems-chat-background-wallpaper",
            "--WDS-components-surface-nav-bar",
            "--panel-background",
        ] {
            assert_eq!(value(&css, name), "#000000", "{name}");
        }
        assert_eq!(value(&css, "--WDS-surface-default-RGB"), "0, 0, 0");
    }

    #[test]
    fn hostile_values_never_reach_the_stylesheet() {
        for bad in [
            "red",
            "#fff",
            "#12345g",
            "#+12345",
            "#000000;}body{display:none",
            "url(https://x.example)",
        ] {
            assert_eq!(sanitize_accent(bad), "", "{bad}");
            assert_eq!(css(&settings("</style><script>", bad, 100)), "");
        }
        assert_eq!(sanitize_accent(" #AABBCC "), "#aabbcc");
        assert_eq!(sanitize_preset("AMOLED"), ORIGINAL);
        assert_eq!(sanitize_font(0), FONT_MIN);
        assert_eq!(sanitize_font(9999), FONT_MAX);
    }

    #[test]
    fn a_chosen_accent_colours_buttons_and_own_bubbles() {
        let green = css(&settings("midnight", "", 100));
        let pink = css(&settings("midnight", "#ff4f9a", 100));
        assert_eq!(value(&pink, "--WDS-accent"), "#ff4f9a");
        let own = "--WDS-systems-bubble-surface-outgoing";
        assert_ne!(value(&green, own), value(&pink, own));
        let [r, g, _] = color(&pink, own);
        assert!(r > g, "the bubble takes the accent's hue");
    }

    #[test]
    fn original_with_an_accent_covers_light_and_dark() {
        let css = css(&settings("original", "#8e44ad", 100));
        assert!(css.contains("body:not(.dark)") && css.contains("body.dark"));
        assert!(!css.contains("--WDS-surface-default"));
    }

    /// Any accent, however extreme, keeps messages and buttons readable.
    #[test]
    fn text_stays_legible_with_any_accent() {
        let steps = [0u8, 0x40, 0x80, 0xc0, 0xff];
        let light = ([0xff; 3], [0x0a; 3], false);
        let dark = ([0x16, 0x17, 0x17], [0xfa; 3], true);
        let looks = PRESETS
            .iter()
            .map(|p| (p.base, p.text, true))
            .chain([light, dark]);
        for (surface, text, is_dark) in looks {
            for accent in steps
                .iter()
                .flat_map(|r| steps.iter().map(move |g| (*r, *g)))
                .flat_map(|(r, g)| steps.iter().map(move |b| [r, g, *b]))
            {
                let mut out = Css(String::new());
                accents(&mut out, accent, surface, text, is_dark);
                let get = |n: &str| color(&out.0, n);
                let own = get("--WDS-systems-bubble-surface-outgoing");
                let button = get("--WDS-accent");
                assert!(contrast(own, text) >= 7.5, "{accent:?} bubble");
                assert!(contrast(button, surface) >= 3.0, "{accent:?} button");
                let label = get("--WDS-content-on-accent");
                assert!(contrast(label, button) >= 4.4, "{accent:?} label");
                let link = get("--WDS-content-external-link");
                assert!(contrast(link, surface) >= 4.5, "{accent:?} link");
            }
        }
        for p in &PRESETS {
            for surface in [p.base, p.panel, p.raised, p.incoming] {
                assert!(contrast(p.text, surface) >= 7.0, "{} text", p.id);
                assert!(contrast(p.dim, surface) >= 4.5, "{} dim", p.id);
            }
        }
    }

    #[test]
    fn font_size_is_a_percentage_of_the_root() {
        assert_eq!(
            css(&settings("original", "", 120)),
            ":root{font-size:120%!important}"
        );
    }

    #[test]
    fn dark_presets_force_the_dark_native_theme() {
        assert_eq!(native_theme("amoled", "light"), "dark");
        assert_eq!(native_theme(ORIGINAL, "light"), "light");
        assert_eq!(native_theme(ORIGINAL, "system"), "system");
    }

    #[test]
    fn the_script_carries_the_css_as_one_string_literal() {
        let script = init_script(&settings("amoled", "#ff0000", 110));
        assert!(!script.contains("__WHARUST_APPEARANCE_CSS__"));
        assert!(script.contains("#ff0000"));
    }

    /// The Settings page previews each preset and shows its default accent.
    #[test]
    fn the_settings_page_offers_every_preset_with_its_accent() {
        let html = include_str!("../../settings-ui/index.html");
        assert!(html.contains(r#"name="chat_theme" value="original""#));
        for p in &PRESETS {
            let input = format!(
                r#"name="chat_theme" value="{}" data-accent="{}""#,
                p.id,
                hex(p.accent)
            );
            assert!(html.contains(&input), "{input}");
        }
        assert!(html.contains(&format!(
            r#"id="font_scale" min="{FONT_MIN}" max="{FONT_MAX}""#
        )));
    }
}
