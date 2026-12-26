'use strict';

const { Plugin, ItemView, MarkdownView, PluginSettingTab, Setting, Notice, Menu, setIcon, debounce } = require('obsidian');

const VIEW_TYPE = 'callout-sidebar-view';

const BUILTINS = ['note', 'abstract', 'info', 'todo', 'tip', 'success', 'question',
  'warning', 'failure', 'danger', 'bug', 'example', 'quote'];

// Obsidian's built-in alternative names, hidden unless the theme styles them differently.
const ALIASES = {
  summary: 'abstract', tldr: 'abstract', hint: 'tip', important: 'tip',
  check: 'success', done: 'success', help: 'question', faq: 'question',
  caution: 'warning', attention: 'warning', fail: 'failure', missing: 'failure',
  error: 'danger', cite: 'quote',
};

const DEFAULT_SETTINGS = {
  side: 'right',
  showLabels: true,
  order: [],
  hidden: [],
  custom: [], // { name, icon, color }
};

const normalize = (name) => String(name).trim().toLowerCase();

/* ---------- Detection ---------- */

function namesFromSelector(selector, found) {
  const re = /\[data-callout\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s\]"']+))(?:\s+[is])?\s*\]/g;
  let m;
  while ((m = re.exec(selector))) {
    const name = normalize((m[1] || m[2] || m[3]).replace(/\\/g, ''));
    if (name) found.add(name);
  }
}

function walkRules(rules, found) {
  for (const rule of Array.from(rules || [])) {
    if (rule.selectorText) namesFromSelector(rule.selectorText, found);
    if (rule.styleSheet) walkSheet(rule.styleSheet, found); // @import
    if (rule.cssRules) walkRules(rule.cssRules, found); // @media, @supports, nesting
  }
}

function walkSheet(sheet, found) {
  try {
    walkRules(sheet.cssRules, found);
  } catch (e) {
    // Cross-origin stylesheets cannot be read; skip them.
  }
}

/** Ask the browser which icon and color each callout ends up with. */
function probe(names) {
  const host = document.body.createDiv({ cls: 'markdown-rendered markdown-preview-view csb-probe' });
  const styles = new Map();
  for (const name of names) {
    const el = host.createDiv({ cls: 'callout', attr: { 'data-callout': name } });
    const css = getComputedStyle(el);
    styles.set(name, {
      icon: css.getPropertyValue('--callout-icon').trim(),
      color: css.getPropertyValue('--callout-color').trim(),
    });
  }
  host.remove();
  return styles;
}

/* ---------- Insertion ---------- */

/**
 * Works out the text change needed to add a callout.
 * lines: document lines; from/to: selection as {line, ch}.
 */
function buildCalloutEdit(lines, from, to, type, fold = '') {
  const header = `> [!${type}]${fold}`;
  const hasSelection = from.line !== to.line || from.ch !== to.ch;
  let start = from.line;
  let end = to.line;
  if (hasSelection && to.ch === 0 && end > start) end--;

  let block;
  let replaceFrom;
  let replaceTo;
  const isQuote = (i) => /^\s*>/.test(lines[i] || '');
  const filled = (i) => i >= 0 && i < lines.length && lines[i].trim() !== '';

  if (hasSelection) {
    // Wrap whole lines. Already quoted lines become a nested callout.
    block = [header, ...lines.slice(start, end + 1).map((l) => `> ${l}`)];
    replaceFrom = { line: start, ch: 0 };
    replaceTo = { line: end, ch: lines[end].length };
  } else if (!filled(start)) {
    block = [header, '> '];
    end = start;
    replaceFrom = { line: start, ch: 0 };
    replaceTo = { line: start, ch: lines[start].length };
  } else {
    // Never split a paragraph or a quote: add the callout after it (or after this line).
    if (isQuote(start)) while (isQuote(start + 1)) start++;
    end = start;
    block = [header, '> '];
    replaceFrom = replaceTo = { line: start, ch: lines[start].length };
  }

  const after = !hasSelection && filled(from.line);
  const prefix = [];
  const suffix = [];
  if (after) prefix.push('', ''); // end of the current line + one blank line
  else if (filled(start - 1)) prefix.push('');
  if (filled(end + 1)) suffix.push('');

  const text = [...prefix, ...block, ...suffix].join('\n');
  const firstBlockLine = replaceFrom.line + prefix.length;
  const cursor = {
    line: firstBlockLine + block.length - 1,
    ch: block[block.length - 1].length,
  };
  return { text, from: replaceFrom, to: replaceTo, cursor };
}

/* ---------- Icons and colors ---------- */

function drawIcon(el, icon) {
  const raw = (icon || '').trim();
  const unquoted = raw.replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/\\(["'])/g, '$1');

  if (unquoted.startsWith('<svg')) {
    const svg = new DOMParser().parseFromString(unquoted, 'text/html').body.querySelector('svg');
    if (svg) {
      // Keep the drawing only: remove anything that could run code.
      svg.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
      for (const node of [svg, ...svg.querySelectorAll('*')]) {
        for (const attr of Array.from(node.attributes)) {
          if (/^on/i.test(attr.name) || /href$/i.test(attr.name)) node.removeAttribute(attr.name);
        }
      }
      svg.classList.add('svg-icon');
      el.appendChild(document.importNode(svg, true));
      return;
    }
  }

  if (unquoted) setIcon(el, unquoted);
  if (!el.querySelector('svg')) setIcon(el, 'lucide-pencil');
}

function cssColor(value) {
  const v = (value || '').trim();
  if (!v) return 'var(--text-muted)';
  // Themes usually give "r, g, b"; custom entries may use any CSS color.
  return /^[\d.]+%?(\s*,\s*|\s+)[\d.]+%?(\s*,\s*|\s+)[\d.]+%?$/.test(v) ? `rgb(${v})` : v;
}

/* ---------- Sidebar view ---------- */

class CalloutView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType() { return VIEW_TYPE; }
  getDisplayText() { return 'Callouts'; }
  getIcon() { return 'message-square-quote'; }

  async onOpen() { this.render(); }

  render() {
    const root = this.contentEl;
    root.empty();
    root.addClass('csb-view');
    root.toggleClass('csb-icons-only', !this.plugin.settings.showLabels);

    const callouts = this.plugin.getCallouts().filter((c) => !c.hidden);
    if (!callouts.length) {
      root.createDiv({ cls: 'csb-empty', text: 'No callouts selected. Choose some in the plugin settings.' });
      return;
    }

    for (const c of callouts) {
      const button = root.createEl('button', {
        cls: 'csb-button',
        attr: { 'aria-label': `Add ${c.name} callout`, 'data-tooltip-position': 'left' },
      });
      button.style.setProperty('--csb-color', cssColor(c.color));
      drawIcon(button.createSpan({ cls: 'csb-icon' }), c.icon);
      button.createSpan({ cls: 'csb-label', text: c.name });

      // Keep the editor's selection when the button is pressed.
      button.addEventListener('mousedown', (e) => e.preventDefault());
      button.addEventListener('click', () => this.plugin.insertCallout(c.name));
      button.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const menu = new Menu();
        menu.addItem((i) => i.setTitle('Insert foldable (open)').setIcon('chevron-down')
          .onClick(() => this.plugin.insertCallout(c.name, '+')));
        menu.addItem((i) => i.setTitle('Insert foldable (closed)').setIcon('chevron-right')
          .onClick(() => this.plugin.insertCallout(c.name, '-')));
        menu.addSeparator();
        menu.addItem((i) => i.setTitle('Hide from list').setIcon('eye-off')
          .onClick(() => this.plugin.setHidden(c.name, true)));
        menu.showAtMouseEvent(e);
      });
    }
  }
}

/* ---------- Plugin ---------- */

class CalloutSidebarPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this.detected = [];
    this.lastMarkdownLeaf = null;

    this.registerView(VIEW_TYPE, (leaf) => new CalloutView(leaf, this));
    this.addRibbonIcon('message-square-quote', 'Open callout list', () => this.activateView());
    this.addCommand({ id: 'open', name: 'Open callout list', callback: () => this.activateView() });
    this.addCommand({ id: 'rescan', name: 'Rescan callouts', callback: () => this.refresh() });
    this.addSettingTab(new CalloutSettingTab(this.app, this));

    this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
      if (leaf && leaf.view instanceof MarkdownView) this.lastMarkdownLeaf = leaf;
    }));

    // Fires when the theme or a CSS snippet changes.
    const rescan = debounce(() => this.refresh(), 300, true);
    this.registerEvent(this.app.workspace.on('css-change', rescan));

    this.app.workspace.onLayoutReady(() => {
      this.refresh();
      // Some styles load a little after startup.
      const timer = window.setTimeout(() => this.refresh(), 2000);
      this.register(() => window.clearTimeout(timer));
    });
  }

  detect() {
    const found = new Set(BUILTINS);
    for (const sheet of Array.from(document.styleSheets)) walkSheet(sheet, found);

    const styles = probe(new Set([...found, ...BUILTINS]));
    const sameLook = (a, b) => a && b && a.icon === b.icon && a.color === b.color;
    const extra = [...found]
      .filter((n) => !BUILTINS.includes(n))
      .filter((n) => !(ALIASES[n] && sameLook(styles.get(n), styles.get(ALIASES[n]))))
      .sort();

    this.detected = [...BUILTINS, ...extra].map((name) => ({ name, ...styles.get(name) }));
  }

  /** Detected + manual callouts, in the user's order. */
  getCallouts() {
    const all = new Map(this.detected.map((c) => [c.name, { ...c, manual: false }]));
    const manual = this.settings.custom.filter((c) => !all.has(c.name));
    const styles = manual.length ? probe(manual.map((c) => c.name)) : new Map();

    for (const c of this.settings.custom) {
      const base = all.get(c.name) || styles.get(c.name) || {};
      all.set(c.name, {
        name: c.name,
        icon: c.icon || base.icon,
        color: c.color || base.color,
        manual: true,
      });
    }

    const rank = new Map(this.settings.order.map((n, i) => [n, i]));
    const at = (c) => (rank.has(c.name) ? rank.get(c.name) : Infinity);
    return [...all.values()]
      .sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
      .map((c) => ({ ...c, hidden: this.settings.hidden.includes(c.name) }));
  }

  refresh() {
    this.detect();
    this.renderViews();
  }

  renderViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof CalloutView) leaf.view.render();
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
    this.renderViews();
  }

  async setHidden(name, hidden) {
    const set = new Set(this.settings.hidden);
    if (hidden) set.add(name);
    else set.delete(name);
    this.settings.hidden = [...set];
    await this.saveSettings();
  }

  async activateView() {
    const { workspace } = this.app;
    let leaf = workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = this.settings.side === 'left' ? workspace.getLeftLeaf(false) : workspace.getRightLeaf(false);
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    workspace.revealLeaf(leaf);
  }

  getEditorView() {
    const { workspace } = this.app;
    const open = workspace.getLeavesOfType('markdown');
    let leaf = this.lastMarkdownLeaf;
    if (!leaf || !open.includes(leaf)) leaf = workspace.getMostRecentLeaf(workspace.rootSplit);
    if (!leaf || !(leaf.view instanceof MarkdownView)) leaf = open[0];
    return leaf && leaf.view instanceof MarkdownView ? leaf.view : null;
  }

  insertCallout(type, fold = '') {
    const view = this.getEditorView();
    if (!view) return new Notice('Open a note first.');
    if (view.getMode() === 'preview') return new Notice('Switch the note to editing view first.');

    const editor = view.editor;
    const lines = editor.getValue().split('\n');
    const edit = buildCalloutEdit(lines, editor.getCursor('from'), editor.getCursor('to'), type, fold);
    editor.replaceRange(edit.text, edit.from, edit.to);
    editor.setCursor(edit.cursor);
    editor.focus();
  }
}

/* ---------- Settings ---------- */

class CalloutSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
    this.draft = { name: '', icon: '', color: '' };
  }

  display() {
    const { containerEl, plugin } = this;
    const scroll = containerEl.scrollTop;
    containerEl.empty();
    plugin.detect();
    const redraw = async () => { await plugin.saveSettings(); this.display(); };

    new Setting(containerEl)
      .setName('Sidebar side')
      .addDropdown((d) => d.addOption('right', 'Right').addOption('left', 'Left')
        .setValue(plugin.settings.side)
        .onChange(async (v) => {
          plugin.settings.side = v;
          await plugin.saveSettings();
          plugin.app.workspace.detachLeavesOfType(VIEW_TYPE);
          await plugin.activateView();
        }));

    new Setting(containerEl)
      .setName('Show names next to icons')
      .addToggle((t) => t.setValue(plugin.settings.showLabels)
        .onChange(async (v) => { plugin.settings.showLabels = v; await plugin.saveSettings(); }));

    new Setting(containerEl).setName('Add or override a callout').setHeading();
    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'Only needed if a callout is not detected, or you want a different button icon or color. ' +
        'This changes the button, not how the callout looks in your notes.',
    });
    new Setting(containerEl)
      .setName('New callout')
      .setDesc('Name, Lucide icon (e.g. flame), color (e.g. #e93147 or 233, 49, 71). Icon and color are optional.')
      .addText((t) => t.setPlaceholder('name').setValue(this.draft.name)
        .onChange((v) => { this.draft.name = v; }))
      .addText((t) => t.setPlaceholder('icon').setValue(this.draft.icon)
        .onChange((v) => { this.draft.icon = v; }))
      .addText((t) => t.setPlaceholder('color').setValue(this.draft.color)
        .onChange((v) => { this.draft.color = v; }))
      .addButton((b) => b.setButtonText('Add').setCta().onClick(async () => {
        const name = normalize(this.draft.name);
        if (!name || /[\[\]|\n]/.test(name)) return new Notice('Enter a valid callout name.');
        const entry = { name, icon: this.draft.icon.trim(), color: this.draft.color.trim() };
        plugin.settings.custom = [...plugin.settings.custom.filter((c) => c.name !== name), entry];
        plugin.settings.hidden = plugin.settings.hidden.filter((n) => n !== name);
        this.draft = { name: '', icon: '', color: '' };
        await redraw();
      }));

    new Setting(containerEl).setName('Callouts in the list').setHeading();
    const callouts = plugin.getCallouts();
    new Setting(containerEl)
      .setDesc('Toggle which ones appear and use the arrows to reorder them.')
      .addButton((b) => b.setButtonText('Rescan').onClick(() => { plugin.refresh(); this.display(); }))
      .addButton((b) => b.setButtonText('Show all').onClick(async () => {
        plugin.settings.hidden = [];
        await redraw();
      }))
      .addButton((b) => b.setButtonText('Hide all').onClick(async () => {
        plugin.settings.hidden = callouts.map((c) => c.name);
        await redraw();
      }));

    const move = async (i, step) => {
      const names = callouts.map((c) => c.name);
      [names[i], names[i + step]] = [names[i + step], names[i]];
      plugin.settings.order = names;
      await redraw();
    };

    callouts.forEach((c, i) => {
      const row = new Setting(containerEl).setName(c.name);
      const icon = createSpan({ cls: 'csb-icon csb-setting-icon' });
      icon.style.setProperty('--csb-color', cssColor(c.color));
      drawIcon(icon, c.icon);
      row.nameEl.prepend(icon);

      row.addExtraButton((b) => b.setIcon('arrow-up').setTooltip('Move up')
        .setDisabled(i === 0).onClick(() => i > 0 && move(i, -1)));
      row.addExtraButton((b) => b.setIcon('arrow-down').setTooltip('Move down')
        .setDisabled(i === callouts.length - 1).onClick(() => i < callouts.length - 1 && move(i, 1)));
      if (c.manual) {
        row.addExtraButton((b) => b.setIcon('trash').setTooltip('Remove manual entry').onClick(async () => {
          plugin.settings.custom = plugin.settings.custom.filter((x) => x.name !== c.name);
          await redraw();
        }));
      }
      row.addToggle((t) => t.setValue(!c.hidden).onChange((v) => plugin.setHidden(c.name, !v)));
    });

    containerEl.scrollTop = scroll;
  }
}

module.exports = CalloutSidebarPlugin;
module.exports.helpers = { buildCalloutEdit, namesFromSelector, cssColor };
