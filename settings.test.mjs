import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserSettings, startupTimeout } from './settings.mjs';

test('uses HTTPS proxy credentials and bypass settings without putting credentials in the server URL', () => {
  const { launch, context } = browserSettings({
    https_proxy: 'http://demo:p%40ss@[::1]:3128',
    HTTP_PROXY: 'http://proxy.example:8080',
    NO_PROXY: 'localhost,127.0.0.1',
  });
  assert.deepEqual(launch.proxy, {
    server: 'http://[::1]:3128', username: 'demo', password: 'p@ss', bypass: 'localhost,127.0.0.1',
  });
  assert.equal(context.ignoreHTTPSErrors, false);
});

test('explicitly selects a local relay or a direct connection', () => {
  const env = { HTTPS_PROXY: 'http://proxy.example:8080', GODFIELD_IGNORE_HTTPS_ERRORS: '1' };
  const relay = browserSettings({ ...env, GODFIELD_PROXY: '127.0.0.1:3128' });
  assert.deepEqual(relay.launch.proxy, { server: 'http://127.0.0.1:3128' });
  assert.equal(relay.context.ignoreHTTPSErrors, true);
  const direct = browserSettings({ ...env, GODFIELD_PROXY: 'direct' }).launch;
  assert.equal(direct.proxy, undefined);
  assert.deepEqual(direct.args, ['--no-proxy-server']);
});

test('reports a malformed proxy without including its credentials', () => {
  assert.throws(() => browserSettings({ GODFIELD_PROXY: 'ftp://test:secret@proxy.example:21' }), {
    message: /^Invalid proxy URL\./,
  });
});

test('shares a longer startup budget and accepts millisecond overrides', () => {
  assert.equal(startupTimeout({}), 180_000);
  assert.equal(startupTimeout({ GODFIELD_START_TIMEOUT_MS: '240000' }), 240_000);
  assert.throws(() => startupTimeout({ GODFIELD_START_TIMEOUT_MS: '0' }), /GODFIELD_START_TIMEOUT_MS/);
});
