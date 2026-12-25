(() => {
  'use strict';

  const core = globalThis.TextExpander;
  let snippets = core.index([]);
  let changed = false;
  let inserting = false;
  const eligibleTypes = new Set(['text', 'search', 'url', 'tel']);
  const sensitive = /password|passcode|one-time-code|(?:^|\s)cc-[\w-]+|\botp\b|\bpin\b|\bcvv\b|\bcvc\b|security[ _-]?code|card[ _-]?number/i;

  /** @param {unknown} raw */
  function load(raw) {
    try { snippets = core.index(core.validate(raw ?? [])); }
    catch { snippets = core.index([]); }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.hasOwn(changes, core.key)) return;
    changed = true;
    load(changes[core.key].newValue);
  });
  chrome.storage.local.get(core.key).then(data => {
    if (!changed) load(data[core.key]);
  }).catch(() => {});

  /** @param {HTMLElement} element */
  function isSensitive(element) {
    return ['autocomplete', 'name', 'id', 'aria-label'].some(key => sensitive.test(element.getAttribute(key) ?? ''));
  }

  /** @param {Document} doc @param {string} text */
  function insert(doc, text) {
    inserting = true;
    try { return doc.execCommand('insertText', false, text); }
    catch { return false; }
    finally { inserting = false; }
  }

  /** @param {HTMLInputElement | HTMLTextAreaElement} field */
  function expandControl(field) {
    if ((field instanceof HTMLInputElement && !eligibleTypes.has(field.type)) ||
      field.readOnly || field.disabled || isSensitive(field)) return;
    const end = field.selectionStart;
    if (end === null || end !== field.selectionEnd) return;
    const value = field.value;
    const hit = core.findMatch(value.slice(Math.max(0, end - 33), end), snippets);
    if (!hit) return;
    const start = end - hit.shortcut.length;
    const replacement = core.render(hit.text);
    if (field instanceof HTMLInputElement && replacement.text.includes('\n')) return;
    const expected = value.slice(0, start) + replacement.text + value.slice(end);
    if (field.maxLength >= 0 && expected.length > field.maxLength) return;
    field.setSelectionRange(start, end);
    if (!insert(field.ownerDocument, replacement.text)) {
      if (field.value === value) field.setSelectionRange(end, end);
    } else if (replacement.caret !== null && field.value === expected) {
      field.setSelectionRange(start + replacement.caret, start + replacement.caret);
    }
  }

  /** @param {HTMLElement} editor */
  function expandEditable(editor) {
    if (!editor.isContentEditable || isSensitive(editor)) return;
    const doc = editor.ownerDocument;
    const root = editor.getRootNode();
    const selection = (root instanceof ShadowRoot ? /** @type {ShadowRoot & { getSelection?: () => Selection }} */ (root).getSelection?.() : null) ?? doc.getSelection();
    if (!selection?.isCollapsed || selection.rangeCount !== 1) return;
    const point = selection.getRangeAt(0);
    const node = point.startContainer;
    if (!(node instanceof Text) || !editor.contains(node) ||
      node.parentElement.closest('[contenteditable="false"]')) return;
    const end = point.startOffset;
    const hit = core.findMatch(node.data.slice(Math.max(0, end - 33), end), snippets);
    if (!hit) return;
    const original = node.data;
    const start = end - hit.shortcut.length;
    const {text, caret} = core.render(hit.text);
    if (caret === null || caret === text.length) {
      selection.setBaseAndExtent(node, start, node, end);
      if (!insert(doc, text) && node.isConnected && node.data === original) selection.collapse(node, end);
      return;
    }
    // Put a live range at the start so we can restore the caret even when Chrome
    // creates new nodes for line breaks. Only move it if insertion succeeded.
    const bookmark = point.cloneRange();
    bookmark.setStart(node, start);
    bookmark.collapse(true);
    selection.setBaseAndExtent(node, start, node, end);
    if (!insert(doc, text)) {
      if (node.isConnected && node.data === original) selection.collapse(node, end);
      return;
    }
    if (caret === 0 && editor.contains(bookmark.startContainer)) {
      selection.collapse(bookmark.startContainer, bookmark.startOffset);
    } else if (editor.contains(selection.anchorNode) && typeof selection.modify === 'function') {
      const tail = text.slice(caret);
      const parts = typeof Intl.Segmenter === 'function'
        ? Array.from(new Intl.Segmenter().segment(tail)).length : Array.from(tail).length;
      // Backward follows logical order, including in right-to-left fields.
      for (let i = 0; i < parts; i++) selection.modify('move', 'backward', 'character');
    }
  }

  document.addEventListener('input', event => {
    if (!(event instanceof InputEvent) || !event.isTrusted || inserting || event.isComposing || event.inputType !== 'insertText' ||
      !event.data || !snippets.size) return;
    const element = event.composedPath()[0];
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) expandControl(element);
    else if (element instanceof HTMLElement) expandEditable(element);
  });
})();
