(() => {
  'use strict';

  /** @typedef {{shortcut: string, name: string, group: string, text: string}} Snippet */
  const key = 'snippetsV1';
  const maxShortcut = 32;
  const maxSnippets = 1000;
  const shortcutFormat = /^\/[a-zA-Z0-9][a-zA-Z0-9_/-]{0,30}$/;
  const boundary = /[\s(\[{:;,="'‘“]/u;

  /** @param {unknown} items @returns {Snippet[]} */
  function validate(items) {
    if (!Array.isArray(items) || items.length > maxSnippets) {
      throw new Error(`Use a list of up to ${maxSnippets} snippets.`);
    }
    const clean = items.map((item, i) => {
      if (!item || typeof item !== 'object' || typeof item.shortcut !== 'string' ||
          typeof item.name !== 'string' || typeof item.text !== 'string' ||
          (item.group !== undefined && typeof item.group !== 'string')) {
        throw new Error(`Snippet ${i + 1} is missing a shortcut, name or text.`);
      }
      const shortcut = item.shortcut.trim();
      const name = item.name.trim();
      const group = (item.group ?? '').trim();
      const text = item.text.replace(/\r\n?/g, '\n');
      if (!shortcutFormat.test(shortcut)) throw new Error(`Invalid shortcut: ${shortcut || '(empty)'}. Start with / and use letters, numbers, _, / or -.`);
      if (!name || name.length > 80 || group.length > 60 || !text.replace('{cursor}', '').trim() || text.length > 20000) {
        throw new Error(`Check the name, group and snippet text for ${shortcut}.`);
      }
      if ((text.match(/\{cursor\}/g) ?? []).length > 1) throw new Error(`Use only one {cursor} in ${shortcut}.`);
      return {shortcut, name, group, text};
    });
    const shortcuts = clean.map(item => item.shortcut).sort();
    for (let i = 1; i < shortcuts.length; i++) {
      if (shortcuts[i].startsWith(shortcuts[i - 1])) {
        throw new Error(`Shortcuts must be unique and cannot start with another shortcut: ${shortcuts[i - 1]}, ${shortcuts[i]}.`);
      }
    }
    return clean;
  }

  /** @param {Snippet[]} items */
  function index(items) {
    return new Map(items.map(item => [item.shortcut, item]));
  }

  /** @param {string} prefix @param {Map<string, Snippet>} snippets */
  function findMatch(prefix, snippets) {
    const from = Math.max(0, prefix.length - maxShortcut);
    for (let i = prefix.lastIndexOf('/'); i >= from; i = i === 0 ? -1 : prefix.lastIndexOf('/', i - 1)) {
      if (i && !boundary.test(prefix[i - 1])) continue;
      const item = snippets.get(prefix.slice(i));
      if (item) return item;
    }
    return null;
  }

  /** @param {string} text @param {Date} [now] */
  function render(text, now = new Date()) {
    const stamp = () => [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
    const [before, after] = text.split('{cursor}');
    const left = before.replaceAll('{date}', stamp);
    return {text: left + (after ?? '').replaceAll('{date}', stamp), caret: after === undefined ? null : left.length};
  }

  globalThis.TextExpander = Object.freeze({key, validate, index, findMatch, render});
})();
