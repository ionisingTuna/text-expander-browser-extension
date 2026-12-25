(() => {
  'use strict';

  const core = globalThis.TextExpander;
  /** @typedef {ReturnType<typeof core.validate>[number]} Snippet */
  /** @typedef {{next: Snippet[], selection?: string, message: string}} Change */
  /** @param {string} id */
  const $ = id => document.getElementById(id);
  /** @param {string} id */
  function field(id) {
    const input = $(id);
    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) return input;
    throw new Error(`Missing form control: ${id}`);
  }
  /** @type {Snippet[]} */
  let items = [];
  /** @type {string | null} */
  let current = null;
  let editing = false;
  let loaded = false;
  const buttons = [...document.querySelectorAll('button')];
  const order = new Intl.Collator('en-GB', {sensitivity: 'base'});
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;

  /** @param {string} message */
  function status(message, error = false) {
    $('status').textContent = message;
    $('status').dataset.error = String(error);
  }

  function draw() {
    const query = field('filter').value.trim().toLowerCase();
    const groups = new Map();
    const choices = new Set();
    let count = 0;
    for (const item of items) {
      if (item.group) choices.add(item.group);
      if (query && ![item.shortcut, item.name, item.group].some(text => text.toLowerCase().includes(query))) continue;
      if (!groups.has(item.group)) groups.set(item.group, []);
      groups.get(item.group).push(item);
      count++;
    }
    $('count').textContent = query ? `${count} of ${items.length} snippets` : `${count} ${count === 1 ? 'snippet' : 'snippets'}`;
    $('library').replaceChildren();
    $('group-list').replaceChildren(...[...choices].sort(order.compare).map(group => {
      const option = document.createElement('option');
      option.value = group;
      return option;
    }));
    if (!count) {
      const label = document.createElement('p');
      label.className = 'meta';
      label.textContent = query ? 'No snippets match your search.' : 'Save a snippet to get started.';
      $('library').append(label);
      return;
    }
    for (const group of [...groups.keys()].sort(order.compare)) {
      const title = document.createElement('h3');
      title.textContent = group || 'Ungrouped';
      const list = document.createElement('ul');
      list.className = 'snippets';
      for (const item of groups.get(group).sort((a, b) => order.compare(a.name, b.name))) {
        const li = document.createElement('li');
        const button = document.createElement('button');
        const name = document.createElement('span');
        const shortcut = document.createElement('code');
        button.type = 'button';
        button.setAttribute('aria-pressed', String(item.shortcut === current));
        name.textContent = item.name;
        shortcut.textContent = item.shortcut;
        button.append(name, shortcut);
        button.addEventListener('click', () => {
          if (editing || (isDirty() && !confirm('Discard unsaved changes?'))) return;
          open(item);
          $('editor-title').focus();
        });
        li.append(button);
        list.append(li);
      }
      $('library').append(title, list);
    }
  }

  function isDirty() {
    const selected = items.find(item => item.shortcut === current);
    return ['name', 'shortcut', 'group', 'text'].some(key => field(key === 'text' ? 'snippet' : key).value !== (selected?.[key] ?? ''));
  }

  /** @param {Snippet} [item] */
  function open(item) {
    current = item?.shortcut ?? null;
    $('editor-title').textContent = item ? 'Edit snippet' : 'New snippet';
    field('name').value = item?.name ?? '';
    field('shortcut').value = item?.shortcut ?? '';
    field('group').value = item?.group ?? '';
    field('snippet').value = item?.text ?? '';
    $('new-snippet').hidden = !item;
    $('delete').hidden = !item;
    draw();
  }

  // Serialize writes from multiple options tabs and base each write on the
  // current store. Detect a competing edit instead of clobbering it.
  /** @param {(stored: Snippet[]) => Change} operation */
  async function edit(operation) {
    if (!loaded || editing) return;
    editing = true;
    buttons.forEach(button => { button.disabled = true; });
    try {
      await navigator.locks.request('text-expander-write', async () => {
        const previous = await chrome.storage.local.get(core.key);
        const stored = core.validate(previous[core.key] ?? []);
        const {next, selection, message} = operation(stored);
        const checked = core.validate(next);
        await chrome.storage.local.set({[core.key]: checked});
        items = checked;
        open(items.find(item => item.shortcut === selection));
        status(message);
      });
    } catch (error) {
      status(error.message, true);
    } finally {
      editing = false;
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  /** @param {Snippet[]} stored */
  function checkCurrent(stored) {
    const initial = items.find(item => item.shortcut === current);
    const live = stored.find(item => item.shortcut === current);
    if (current && JSON.stringify(initial) !== JSON.stringify(live)) {
      throw new Error('This snippet changed in another tab. Reload to see the latest version.');
    }
  }

  $('filter').addEventListener('input', draw);
  $('new-snippet').addEventListener('click', () => {
    if (isDirty() && !confirm('Discard unsaved changes?')) return;
    open();
    $('name').focus();
  });
  $('editor').addEventListener('submit', event => {
    event.preventDefault();
    const item = {name: field('name').value, shortcut: field('shortcut').value.trim(), group: field('group').value, text: field('snippet').value};
    edit(stored => {
      checkCurrent(stored);
      return {next: [...stored.filter(row => row.shortcut !== current), item], selection: item.shortcut, message: `Saved ${item.shortcut}.`};
    });
  });
  $('delete').addEventListener('click', () => {
    if (!current || !confirm(`Delete ${current}?`)) return;
    const deleted = current;
    edit(stored => {
      checkCurrent(stored);
      return {next: stored.filter(row => row.shortcut !== deleted), message: `Deleted ${deleted}.`};
    });
  });
  $('export').addEventListener('click', async () => {
    try {
      const raw = await chrome.storage.local.get(core.key);
      const url = URL.createObjectURL(new Blob([JSON.stringify({version: 1, snippets: core.validate(raw[core.key] ?? [])}, null, 2) + '\n'], {type: 'application/json'}));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'text-expander-snippets.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status('Exported snippets. The file contains your snippet text.');
    } catch (error) { status(error.message, true); }
  });
  $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async event => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    input.value = '';
    if (!file || (isDirty() && !confirm('Discard unsaved changes and import snippets?'))) return;
    try {
      if (file.size > 12 * 1024 * 1024) throw new Error('Choose a JSON file smaller than 12 MB.');
      const parsed = JSON.parse(await file.text());
      if (parsed?.version !== 1) throw new Error('Choose a Text Expander version 1 export.');
      const incoming = core.validate(parsed.snippets);
      await edit(stored => {
        const existing = new Set(stored.map(item => item.shortcut));
        const additions = incoming.filter(item => !existing.has(item.shortcut));
        return {next: [...stored, ...additions], message: `Imported ${additions.length}; skipped ${incoming.length - additions.length} existing shortcuts.`};
      });
    } catch (error) { status(error.message, true); }
  });

  buttons.forEach(button => { button.disabled = true; });
  chrome.storage.local.get(core.key).then(data => {
    items = core.validate(data[core.key] ?? []);
    open();
    loaded = true;
    buttons.forEach(button => { button.disabled = false; });
  }).catch(error => status(`Couldn't load snippets: ${error.message}`, true));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (!loaded || area !== 'local' || !Object.hasOwn(changes, core.key) || editing) return;
    if (JSON.stringify(changes[core.key].newValue ?? []) === JSON.stringify(items)) return;
    if (isDirty()) {
      status('Snippets changed in another tab. Reload for the latest version or finish your edit here.');
      return;
    }
    try {
      items = core.validate(changes[core.key].newValue ?? []);
      open(items.find(item => item.shortcut === current));
    } catch (error) { status(error.message, true); }
  });
})();
