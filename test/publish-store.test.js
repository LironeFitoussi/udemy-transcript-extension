/**
 * Tests for the release scripts. Run with: node --test
 * No request leaves the machine: fetch is faked.
 */
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createJwt, fetchStatus, publish } = require('../scripts/publish-store.js');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const key = { client_email: 'ci@example.iam.gserviceaccount.com', private_key: privateKey };

/** Fake fetch that answers by the last part of the URL and records the calls. */
function fakeStore(answers) {
  const calls = [];
  const fetchFn = async (url) => {
    const name = url.split(/[/:]/).pop();
    calls.push(name);
    const body = name === 'token' ? { access_token: 't' } : answers[name];
    return { ok: !body.error, status: body.error ? 400 : 200, text: async () => JSON.stringify(body) };
  };
  const run = () => publish({ key, publisherId: 'p', extensionId: 'e', zip: 'z', fetchFn, delayMs: 0 });
  return { calls, run };
}

test('the JWT is signed with the service account key', () => {
  const [header, claims, signature] = createJwt(key, 1000).split('.');
  assert.ok(crypto.verify('RSA-SHA256', Buffer.from(`${header}.${claims}`), publicKey,
    Buffer.from(signature, 'base64url')));
  assert.strictEqual(JSON.parse(Buffer.from(claims, 'base64url')).iss, key.client_email);
});

test('waits for a slow upload before submitting', async () => {
  const store = fakeStore({
    upload: { uploadState: 'IN_PROGRESS' },
    fetchStatus: { lastAsyncUploadState: 'SUCCEEDED' },
    publish: { state: 'PENDING_REVIEW' },
  });
  assert.strictEqual((await store.run()).state, 'PENDING_REVIEW');
  assert.deepStrictEqual(store.calls, ['token', 'upload', 'fetchStatus', 'publish']);
});

test('does not submit when the upload fails', async () => {
  const store = fakeStore({ upload: { uploadState: 'FAILED' } });
  await assert.rejects(store.run(), /FAILED/);
  assert.ok(!store.calls.includes('publish'));
});

test('fails on an HTTP error from the store', async () => {
  const store = fakeStore({ upload: { error: 'version not increased' } });
  await assert.rejects(store.run(), /version not increased/);
});

test('the status check only reads, with a read-only token', async () => {
  const requests = [];
  const fetchFn = async (url, options) => {
    requests.push({ url, options });
    const body = url.endsWith('/token') ? { access_token: 't' } : {
      publishedItemRevisionStatus: { state: 'PUBLISHED', distributionChannels: [{ crxVersion: '1.0.1' }] },
    };
    return { ok: true, text: async () => JSON.stringify(body) };
  };
  const line = await fetchStatus({ key, publisherId: 'p', extensionId: 'e', fetchFn });
  assert.strictEqual(line, 'published: PUBLISHED 1.0.1; submitted: none');
  const claims = requests[0].options.body.get('assertion').split('.')[1];
  assert.match(JSON.parse(Buffer.from(claims, 'base64url')).scope, /\.readonly$/);
  assert.strictEqual(requests.length, 2);
  assert.ok(requests[1].url.endsWith('/publishers/p/items/e:fetchStatus'));
  assert.strictEqual(requests[1].options.method, undefined);
});

test('the ZIP holds every file the manifest and popup point to', () => {
  const root = path.join(__dirname, '..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const manifest = JSON.parse(read('manifest.json'));
  const needed = [
    ...manifest.content_scripts.flatMap((entry) => [...entry.js, ...entry.css]),
    ...Object.values(manifest.icons),
    manifest.action.default_popup,
    ...[...read('popup.html').matchAll(/<script src="([^"]+)"/g)].map((match) => match[1]),
  ];
  const zipList = read('scripts/build-zip.sh');
  for (const file of needed) assert.ok(zipList.includes(file), `${file} is not in the ZIP`);
});
