const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const {mkdtemp, mkdir, readFile, rm, writeFile} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {setTimeout: sleep} = require('node:timers/promises');

const fixture = `<!doctype html><meta charset="utf-8"><title>Text Expander test</title>
  <input id="plain"><textarea id="area"></textarea><div id="rich" contenteditable="true"></div>
  <input id="password" type="password"><input id="secret" autocomplete="one-time-code">
  <input id="short" maxlength="5"><input id="synth"><iframe src="/frame"></iframe>`;

async function main() {
  const profile = await mkdtemp(join(tmpdir(), 'text-expander-'));
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(req.url === '/frame' ? '<textarea id="frame-area"></textarea>' : fixture);
  }).listen(0, '127.0.0.1');
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage',
    '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`,
    ...(process.env.CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
    'about:blank'
  ], {stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
  let stderr = '';
  chrome.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  const pending = new Map();
  let id = 0;
  let buffer = '';
  chrome.stdio[4].setEncoding('utf8');
  chrome.stdio[4].on('data', chunk => {
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\0')) >= 0) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      pending.get(msg.id)?.(msg);
    }
  });
  chrome.stdio[3].on('error', () => {});
  chrome.on('error', error => { stderr = String(error); });
  function send(method, params = {}, sessionId) {
    const callId = ++id;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(callId);
        reject(new Error(`${method} timed out. ${stderr}`));
      }, 8000);
      pending.set(callId, msg => {
        pending.delete(callId);
        clearTimeout(timer);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      });
      chrome.stdio[3].write(JSON.stringify({id: callId, method, params, sessionId}) + '\0');
    });
  }
  async function tab(url) {
    const {targetId} = await send('Target.createTarget', {url});
    const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
    const request = (method, params) => send(method, params, sessionId);
    async function evalJS(expression) {
      const result = await request('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    }
    async function until(expression) {
      for (let attempt = 0; attempt < 40; attempt++) {
        if (await evalJS(expression)) return;
        await sleep(75);
      }
      throw new Error(`Condition not reached: ${expression}`);
    }
    async function type(text) {
      for (const char of text) await request('Input.insertText', {text: char});
    }
    return {evalJS, until, type, request};
  }
  try {
    if (!server.listening) await once(server, 'listening');
    const {id: extensionId} = await send('Extensions.loadUnpacked', {path: __dirname});
    const manager = await tab(`chrome-extension://${extensionId}/options.html`);
    await manager.until(`document.querySelector('#count')?.textContent === '0 snippets'`);
    const page = await tab(`http://127.0.0.1:${server.address().port}`);
    await page.until(`document.querySelector('iframe')?.contentDocument?.querySelector('#frame-area')`);
    const add = async (name, shortcut, text) => {
      await manager.evalJS(`(() => {
        document.querySelector('#new-snippet:not([hidden])')?.click();
        document.querySelector('#name').value = ${JSON.stringify(name)};
        document.querySelector('#shortcut').value = ${JSON.stringify(shortcut)};
        document.querySelector('#group').value = 'Email';
        document.querySelector('#snippet').value = ${JSON.stringify(text)};
        document.querySelector('.primary').click();
      })()`);
      await manager.until(`document.querySelector('#status').textContent === ${JSON.stringify(`Saved ${shortcut}.`)}`);
    };
    await add('Sign-off', '/sig', 'Thanks, {cursor}Taylor');
    await add('Follow-up', '/follow', 'Hi!\nChecking in on {date}.');
    await add('Plain text', '/markup', '<strong>Hi</strong>');
    await manager.evalJS(`document.querySelector('#filter').value = '/sig'; document.querySelector('#filter').dispatchEvent(new Event('input'))`);
    assert.equal(await manager.evalJS(`document.querySelector('#count').textContent`), '1 of 3 snippets');
    await manager.evalJS(`document.querySelector('#filter').value = ''; document.querySelector('#filter').dispatchEvent(new Event('input'))`);
    await manager.evalJS(`[...document.querySelectorAll('#library button')].find(button => button.textContent.includes('/sig')).click()`);
    await manager.request('Page.bringToFront');
    await manager.request('Emulation.setDeviceMetricsOverride', {width: 1050, height: 835, deviceScaleFactor: 1, mobile: false});
    if (process.env.SMOKE_SCREENSHOT) {
      const {data} = await manager.request('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      await writeFile(process.env.SMOKE_SCREENSHOT, Buffer.from(data, 'base64'));
      await manager.request('Emulation.setDeviceMetricsOverride', {width: 375, height: 1160, deviceScaleFactor: 1, mobile: false});
      const mobile = await manager.request('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      await writeFile(process.env.SMOKE_SCREENSHOT.replace(/\.png$/, '-mobile.png'), Buffer.from(mobile.data, 'base64'));
    }
    await page.request('Page.bringToFront');
    await page.evalJS(`document.querySelector('#plain').focus()`);
    await page.type('Hello /sig');
    assert.deepEqual(await page.evalJS(`(() => {const el = document.querySelector('#plain');return [el.value,el.selectionStart]})()`), ['Hello Thanks, Taylor', 14]);
    await page.evalJS(`document.querySelector('#area').focus()`);
    await page.type('/follow');
    assert.match(await page.evalJS(`document.querySelector('#area').value`), /^Hi!\nChecking in on \d{4}-\d\d-\d\d\.$/);
    if (process.env.SMOKE_SCREENSHOT) {
      await page.request('Emulation.setDeviceMetricsOverride', {width: 900, height: 400, deviceScaleFactor: 1, mobile: false});
      await page.evalJS(`(() => {
        const style = document.createElement('style');
        style.textContent = 'body{background:#f3f5ed;color:#183229;padding:36px 48px;font:18px/1.5 system-ui} header{margin-bottom:22px} h1{font-size:42px;letter-spacing:-.04em;margin:0} textarea{font:20px/1.5 system-ui;width:100%;height:100px;color:#183229;background:white;border:1px solid #a5b8aa;border-radius:12px;padding:15px;box-sizing:border-box} input,iframe,#rich,#synth{display:none}';
        document.head.append(style);
        const h = document.createElement('header');
        const title = document.createElement('h1'); title.textContent = 'Write a follow-up';
        const label = document.createElement('p'); label.textContent = 'The shortcut /follow just expanded to two lines.';
        h.append(title,label); document.body.prepend(h);
      })()`);
      const {data} = await page.request('Page.captureScreenshot', {format: 'png', captureBeyondViewport: false});
      await writeFile(process.env.SMOKE_SCREENSHOT.replace(/\.png$/, '-expansion.png'), Buffer.from(data, 'base64'));
      await page.evalJS(`document.querySelector('header').remove(); document.querySelector('style').remove();`);
    }
    await page.evalJS(`document.querySelector('#rich').focus()`);
    await page.type('/sig');
    await page.type('M. ');
    assert.equal(await page.evalJS(`document.querySelector('#rich').innerText`), 'Thanks, M. Taylor');
    await page.type(' /markup');
    assert.equal(await page.evalJS(`document.querySelector('#rich').querySelector('strong') === null`), true);
    assert.match(await page.evalJS(`document.querySelector('#rich').textContent`), /<strong>Hi<\/strong>/);
    for (const selector of ['#password', '#secret', '#short']) {
      await page.evalJS(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      await page.type('/sig');
      assert.equal(await page.evalJS(`document.querySelector(${JSON.stringify(selector)}).value`), '/sig');
    }
    await page.evalJS(`(() => {const el = document.querySelector('#synth'); el.focus();el.value='/sig';el.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:'g'}));})()`);
    assert.equal(await page.evalJS(`document.querySelector('#synth').value`), '/sig');
    await page.evalJS(`document.querySelector('iframe').contentDocument.querySelector('#frame-area').focus()`);
    await page.type('/sig');
    assert.equal(await page.evalJS(`document.querySelector('iframe').contentDocument.querySelector('#frame-area').value`), 'Thanks, Taylor');
    await manager.request('Page.reload');
    await manager.until(`document.querySelector('#count')?.textContent === '3 snippets'`);
    await manager.evalJS(`[...document.querySelectorAll('#library button')].find(button => button.textContent.includes('/sig')).click();
      document.querySelector('#name').value = 'Edited sign-off';document.querySelector('.primary').click()`);
    await manager.until(`document.querySelector('#status').textContent === 'Saved /sig.'`);
    assert.equal(await manager.evalJS(`document.querySelector('#name').value`), 'Edited sign-off');
    const downloads = join(profile, 'test-downloads');
    await mkdir(downloads);
    await send('Browser.setDownloadBehavior', {behavior: 'allow', downloadPath: downloads});
    await manager.evalJS(`document.querySelector('#export').click()`);
    await manager.until(`document.querySelector('#status').textContent.startsWith('Exported snippets')`);
    const exportedPath = join(downloads, 'text-expander-snippets.json');
    let exported;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { exported = JSON.parse(await readFile(exportedPath, 'utf8')); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; await sleep(75); }
    }
    assert.equal(exported.version, 1);
    assert.equal(exported.snippets.length, 3);
    const importPath = join(downloads, 'test-import.json');
    await writeFile(importPath, JSON.stringify({version: 1, snippets: [
      {name: 'Imported snippet', shortcut: '/test', text: 'Imported!'},
      {name: 'Do not overwrite', shortcut: '/sig', text: 'Ignored'}
    ]}));
    const {root} = await manager.request('DOM.getDocument');
    const {nodeId} = await manager.request('DOM.querySelector', {nodeId: root.nodeId, selector: '#file'});
    await manager.request('DOM.setFileInputFiles', {nodeId, files: [importPath]});
    await manager.until(`document.querySelector('#status').textContent === 'Imported 1; skipped 1 existing shortcuts.'`);
    assert.equal(await manager.evalJS(`document.querySelector('#count').textContent`), '4 snippets');
    await manager.evalJS(`[...document.querySelectorAll('#library button')].find(button => button.textContent.includes('/test')).click();
      window.confirm = () => true;document.querySelector('#delete').click()`);
    await manager.until(`document.querySelector('#status').textContent === 'Deleted /test.'`);
    assert.equal(await manager.evalJS(`document.querySelector('#count').textContent`), '3 snippets');
    console.log('Chrome smoke test passed: manager CRUD, search, JSON import/export, persistence, live storage, text fields, textarea, contenteditable, caret, date, plain-text-only insertion, iframe and sensitive field exclusions.');
  } finally {
    if (chrome.exitCode === null && chrome.pid) {
      chrome.kill();
      await once(chrome, 'exit');
    }
    server.close();
    await rm(profile, {recursive: true, force: true});
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
