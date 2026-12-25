# Text Expander

A free, local-first Chrome extension for turning shortcuts such as `/sig` into reusable plain text. No account, network requests, dependencies or build step. An independent implementation inspired by Text Blaze.

## Preview

<img src="screenshot-manager.png" alt="Snippet manager showing a named, grouped sign-off with a cursor marker" width="700">

<img src="screenshot-expansion.png" alt="Chrome test page with a multiline follow-up expanded from /follow" width="700">

[Watch the short promo video](promo.mp4).

## Install

1. Clone or download this repository as a ZIP, then unzip it.
2. Open `chrome://extensions` in Chrome and enable **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`.
4. Refresh already-open web pages. Open **Text Expander** from Chrome's Extensions menu (pin it if you like).

## Use

- Create a named snippet with a shortcut such as `/sig`. Add an optional group such as `Email`; search by group, name or shortcut.
- Type the shortcut at the start of a field or after a word boundary. It expands as soon as you finish typing. Shortcuts are case-sensitive, begin with `/` and cannot share a prefix that would cause an earlier expansion.
- Use `{date}` for today's local date (`YYYY-MM-DD`) or one `{cursor}` to place the caret inside the inserted text. Multiline snippets work in text areas and compatible editable regions, not single-line inputs.
- Export the library as JSON to back it up or move it to another browser. Import adds new shortcuts without overwriting saved ones. Exported files contain the full snippet text, so keep them private.

## Scope and privacy

Expansion runs inside ordinary HTTP and HTTPS sites and frames, in standard text, search, URL and telephone fields, text areas and compatible `contenteditable` editors. Chrome's internal pages, the Chrome Web Store, file URLs and incompatible web app editors are out of scope. Passwords and identified payment or verification fields are skipped. Chrome may show a broad site-access warning because the extension needs to recognise shortcuts on ordinary sites; restrict which sites can run it via the Extensions menu if you prefer. It does not log or send what you type. Snippets live in `chrome.storage.local`, do not sync, and are removed when the extension is uninstalled. Avoid saving passwords, payment details or other secrets as snippets.

Plain text only in v0.1.0. No team sharing, cloud sync, forms or advanced Text Blaze commands, and no Chrome Web Store release.

## Development and checks

The extension runs directly as annotated JavaScript; the development-only TypeScript checker validates every runtime script. No npm packages ship in the extension.

```sh
npm ci --ignore-scripts
npm run check
node smoke.cjs
```

The last command uses a recent Chrome (`CHROME_BIN` can override its path) and an empty, disposable profile. It checks the manager, expansion and sensitive-field exclusions on a local test page. GitHub Actions runs the type, syntax and unit checks in one job and skips site-only and README-only changes.
