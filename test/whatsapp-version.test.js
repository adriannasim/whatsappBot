import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchWhatsAppVersion } from '../src/whatsapp-version.js';

const response = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const failure = error => {
  assert.equal(error.code, 'WHATSAPP_VERSION_UNAVAILABLE');
  assert.equal(error.message, 'Could not fetch the supported WhatsApp Web version. Check network access and try again.');
  return true;
};

test('fetches the maintained upstream version without credentials and returns a validated tuple', async () => {
  const version = await fetchWhatsAppVersion({ fetchImpl: async (url, options) => {
    assert.equal(url, 'https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json');
    assert.equal(options.method, 'GET');
    assert.deepEqual(options.headers, { Accept: 'application/json' });
    assert.ok(options.signal instanceof AbortSignal);
    return response({ version: [2, 3000, 1057620564] });
  } });
  assert.deepEqual(version, [2, 3000, 1057620564]);
  assert.ok(Object.isFrozen(version));
});

test('rejects invalid versions rather than falling back to the installed version', async () => {
  for (const version of [undefined, null, '2.3000.1057620564', [], [2, 3000], [2, 3000, 1, 4],
    ['2', 3000, 1], [2, -1, 1], [2, 3000, 1.5], [2, 3000, Number.MAX_SAFE_INTEGER + 1], [0, 0, 0]]) {
    await assert.rejects(fetchWhatsAppVersion({ fetchImpl: async () => response({ version }) }), failure);
  }
  for (const body of ['null', '{bad-json', '\ufffd']) {
    await assert.rejects(fetchWhatsAppVersion({ fetchImpl: async () => new Response(body) }), failure);
  }
});

test('HTTP and network failures expose only fixed recovery guidance', async () => {
  for (const status of [403, 404, 429, 503]) {
    await assert.rejects(fetchWhatsAppVersion({ fetchImpl: async () => ({
      ok: false, status,
      get body() { assert.fail('An error body must not be read'); },
    }) }), failure);
  }
  await assert.rejects(fetchWhatsAppVersion({ fetchImpl: async () => { throw new Error('private proxy credentials'); } }), failure);
});

test('bounds body bytes even when content-length is absent or misleading', async () => {
  for (const headers of [{}, { 'content-length': '1' }, { 'content-length': '5000' }]) {
    await assert.rejects(fetchWhatsAppVersion({
      fetchImpl: async () => new Response(' '.repeat(4096) + '{"version":[2,3000,1]}', { headers }),
    }), failure);
  }
});

test('times out a stuck fetch and aborts the transport', async () => {
  let signal;
  await assert.rejects(fetchWhatsAppVersion({ timeoutMs: 15, fetchImpl: async (_url, options) => {
    signal = options.signal;
    return new Promise(() => {});
  } }), failure);
  assert.equal(signal.aborted, true);
});

test('times out a stalled body and cancels its reader', async () => {
  let signal;
  let cancelled = false;
  await assert.rejects(fetchWhatsAppVersion({ timeoutMs: 15, fetchImpl: async (_url, options) => {
    signal = options.signal;
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  } }), failure);
  assert.equal(signal.aborted, true);
  assert.equal(cancelled, true);
});

test('validates configuration before fetching', async () => {
  await assert.rejects(fetchWhatsAppVersion({ fetchImpl: null }), /fetchImpl/);
  await assert.rejects(fetchWhatsAppVersion({ timeoutMs: 0 }), /timeoutMs/);
});
