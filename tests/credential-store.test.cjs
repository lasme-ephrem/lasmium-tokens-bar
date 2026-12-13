const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCredentialStore } = require('../lib/credential-store.cjs');

test('Simultaneous connections and disconnect preserve other providers on disk and in memory', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const writes = [];
  const store = createCredentialStore({ write: async values => { if (!writes.length) await gate; writes.push(structuredClone(values)); } });
  store.load({ deepseek: 'encrypted-old', 'opencode-go': 'encrypted-go' });
  const a = store.set('openrouter', 'encrypted-router');
  const b = store.delete('deepseek');
  const c = store.set('deepseek', 'encrypted-new');
  assert.equal(store.has('openrouter'), false);
  release(); await Promise.all([a, b, c]);
  assert.deepEqual(writes.at(-1), { 'opencode-go': 'encrypted-go', openrouter: 'encrypted-router', deepseek: 'encrypted-new' });
  assert.equal(store.get('deepseek'), 'encrypted-new');
  assert.equal(store.get('opencode-go'), 'encrypted-go');
});

test('A failed replacement or deletion retains the working key and the next write recovers', async () => {
  let fail = true;
  const store = createCredentialStore({ write: async () => { if (fail) throw new Error('disk unavailable'); } });
  store.load({ openrouter: 'encrypted-working' });
  await assert.rejects(store.set('openrouter', 'encrypted-bad'), /disk unavailable/);
  assert.equal(store.get('openrouter'), 'encrypted-working');
  await assert.rejects(store.delete('openrouter'), /disk unavailable/);
  assert.equal(store.has('openrouter'), true);
  fail = false;
  await store.set('deepseek', 'encrypted-new');
  assert.equal(store.get('openrouter'), 'encrypted-working');
  await store.delete('openrouter');
  assert.equal(store.has('openrouter'), false);
  for (const invalid of [null, [], { openrouter: null }, { openrouter: '' }]) assert.throws(() => store.load(invalid), /illisible/);
  assert.equal(store.get('deepseek'), 'encrypted-new');
  assert.equal(store.has('toString'), false);
});

test('Les clés des services retirés sont effacées sans toucher aux autres, et sans écriture inutile', async () => {
  const writes = [];
  let fail = true;
  const store = createCredentialStore({ write: async values => { if (fail) throw new Error('disk unavailable'); writes.push(structuredClone(values)); } });
  store.load({ openrouter: 'encrypted-router', runinfra: 'encrypted-rightnow' });
  await assert.rejects(store.prune(new Set(['runinfra'])), /disk unavailable/);
  assert.equal(store.has('runinfra'), true, 'réessayé au prochain démarrage');
  fail = false;
  assert.deepEqual(await store.prune(new Set(['runinfra', 'ollama'])), ['runinfra']);
  assert.deepEqual(writes, [{ openrouter: 'encrypted-router' }]);
  assert.deepEqual(await store.prune(new Set(['runinfra'])), []);
  assert.equal(writes.length, 1);
  assert.equal(store.get('openrouter'), 'encrypted-router');
});
