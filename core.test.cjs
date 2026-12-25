const {test} = require('node:test');
const assert = require('node:assert/strict');
require('./core.js');
const {validate, index, findMatch, render} = globalThis.TextExpander;
const row = (shortcut = '/sig', text = 'Thanks!') => ({shortcut, name: 'Sign-off', group: 'Email', text});

test('validates and normalises snippet data', () => {
  assert.deepEqual(validate([{...row('  /sig  ', 'Hi!\r\nThanks.'), name: ' Sign-off ', group: ' Email '}]), [row('/sig', 'Hi!\nThanks.')]);
});

test('rejects invalid, duplicate and shadowed shortcuts', () => {
  for (const set of [[row('sig')], [row('/sig space')], [row(), row()], [row('/s'), row('/sig')]]) {
    assert.throws(() => validate(set));
  }
  assert.doesNotThrow(() => validate([row('/sig'), row('/SIG')]));
});

test('rejects bad shapes, blank text and duplicate cursor markers', () => {
  for (const set of [{}, [null], [row('/sig', '   ')], [row('/sig', '{cursor}')], [row('/sig', '{cursor}{cursor}x')]]) {
    assert.throws(() => validate(set));
  }
});

test('matches exact case-sensitive shortcuts only at the caret with a boundary', () => {
  const snippets = index([row(), row('/other/path')]);
  for (const prefix of ['/sig', 'Hello: /sig', 'hello\n/sig', '(/sig']) assert.deepEqual(findMatch(prefix, snippets), row());
  for (const prefix of ['https://example.com/sig', 'test/sig', '/SIG', '/sigx', '/sig ', 'sig', '']) assert.equal(findMatch(prefix, snippets), null);
  assert.deepEqual(findMatch('Here /other/path', snippets), row('/other/path'));
});

test('handles maximum shortcut length and checks the preceding character', () => {
  const shortcut = '/' + 'x'.repeat(31);
  const snippets = index(validate([row(shortcut)]));
  assert.equal(findMatch('Prefix ' + shortcut, snippets).shortcut, shortcut);
  assert.equal(findMatch('Prefix' + shortcut, snippets), null);
});

test('renders local dates and calculates the caret after substitution', () => {
  const now = new Date(2026, 11, 25, 7);
  assert.deepEqual(render('Date: {date}\n{cursor}\n{date}', now), {text: 'Date: 2026-12-25\n\n2026-12-25', caret: 17});
  assert.deepEqual(render('🎄 {cursor}end', now), {text: '🎄 end', caret: 3});
  assert.deepEqual(render('<strong>plain text</strong>', now), {text: '<strong>plain text</strong>', caret: null});
});
