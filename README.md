# HattyObsidianEnv

A personal collection of [Obsidian](https://obsidian.md) customizations: two themes, a set of CSS snippets, and two community-style plugins. The repository is meant to be used as an Obsidian vault config folder (`.obsidian/`) or copied piece by piece into one.

## Contents

```
HattyObsidianEnv/
├── themes/
│   ├── HattyTheme/      Dark/light theme with Catppuccin-inspired colors
│   └── Lanterna/        "Calm" dark/light study theme with many tunable knobs
├── snippets/            Standalone CSS snippets
│   ├── bigger_width.css
│   ├── colored_bold.css
│   ├── colored_italic.css
│   ├── print.css
│   └── title_styling.css
└── plugins/
    ├── callout-sidebar/ Sidebar buttons that insert callouts
    └── fit/             Git-based file sync (third-party plugin, by joshuakto)
```

## Themes

### HattyTheme
A dark and light theme with a distinct color for each heading level (H1 red, H2 blue, H3 green, H4 orange, H5 purple, H6 teal in dark mode). Accent color and maximum page width are set through CSS variables at the top of `theme.css`.

- Minimum Obsidian version: `0.2.0`
- Author: HattyDoge

### Lanterna
A calmer study theme with a large set of configurable values grouped at the top of `theme.css`:

- `--lan-line-chars`: line length
- `--lan-line-height`: line spacing
- `--lan-h1-align` / `--lan-heading-align`: heading alignment
- `--lan-heading-font`: heading font stack
- `--lan-image-dim`: image dimming in dark mode
- `--lan-callout-bg`: callout background strength

The file also covers code, tables, math, editor comfort, and PDF export.

- Minimum Obsidian version: `1.4.0`
- Author: HattyDoge

To switch themes, open **Settings → Appearance** and pick the theme folder name.

## CSS snippets

Enable snippets in **Settings → Appearance → CSS snippets**.

| File | Purpose |
| --- | --- |
| `bigger_width.css` | Widens the reading column |
| `colored_bold.css` | Colors bold text |
| `colored_italic.css` | Colors italic text |
| `print.css` | Dark-themed print and PDF export, with a 10 mm page margin |
| `title_styling.css` | Centers H1 titles in reading and Live Preview modes and sets heading colors |

`title_styling.css` and `print.css` contain comments written in Italian.

## Plugins

### Callout Sidebar
Adds a vertical list of buttons to the sidebar. Each button inserts a callout, including any callouts defined by the active theme or CSS snippets.

- Version: `1.0.0`, minimum Obsidian `1.4.0`
- Works on mobile

### Fit (third-party)
A minimalist file sync plugin that uses GitHub to keep files in sync across desktop and mobile. This folder contains its build output and local data files. It is not authored in this repository.

- Version: `1.5.0`, minimum Obsidian `1.9.10`
- Author: [joshuakto](https://github.com/joshuakto)

> **Note:** `plugins/fit/data.json`, `debug.log`, and `debug.log.0` are runtime files that can contain local settings and paths. Consider adding them to `.gitignore` before pushing to a public remote.

## Installation

1. Clone the repository:
   ```bash
   git clone git@github.com:HattyDoge/HattyObsidianEnv.git
   ```
2. Copy the folders you want into your vault's `.obsidian/` directory:
   - `themes/<ThemeName>` → `.obsidian/themes/`
   - `snippets/*.css` → `.obsidian/snippets/`
   - `plugins/<plugin-name>` → `.obsidian/plugins/`
3. In Obsidian, enable community plugins under **Settings → Community plugins**, then enable the plugins you copied.
4. Select a theme and enable snippets as described above.

## Requirements

- Obsidian `1.4.0` or later (`1.9.10` for Fit)
- Desktop or mobile (Fit and Callout Sidebar are not desktop-only)

## License

No license file is included yet. Until one is added, all rights are reserved by the author. The Fit plugin remains under its own license from its author.
