/**
 * Upload a ZIP to the Chrome Web Store and submit it for review (API v2).
 * Usage: node scripts/publish-store.js <file.zip>
 *        node scripts/publish-store.js --status   (read-only, changes nothing)
 * Env: CWS_SERVICE_ACCOUNT_KEY (JSON key), CWS_PUBLISHER_ID, CWS_EXTENSION_ID
 */
const crypto = require('node:crypto');
const fs = require('node:fs');

const API = 'https://chromewebstore.googleapis.com';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
const POLL_ATTEMPTS = 30;
const POLL_DELAY_MS = 10000;

const base64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** Signed JWT that Google exchanges for an access token. */
function createJwt(key, now = Math.floor(Date.now() / 1000), scope = SCOPE) {
  const header = base64url({ alg: 'RS256', typ: 'JWT' });
  const claims = base64url({
    iss: key.client_email, scope, aud: TOKEN_URL, iat: now, exp: now + 600,
  });
  const signature = crypto.sign('RSA-SHA256', Buffer.from(`${header}.${claims}`), key.private_key);
  return `${header}.${claims}.${signature.toString('base64url')}`;
}

/** fetch() that throws on an HTTP error and returns the JSON body. */
async function request(fetchFn, url, options) {
  const response = await fetchFn(url, options);
  const body = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}: ${body}`);
  return JSON.parse(body);
}

/** Exchange the service account key for an access token. */
async function getToken(fetchFn, key, scope) {
  const { access_token: token } = await request(fetchFn, TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: createJwt(key, undefined, scope),
    }),
  });
  return token;
}

/** Published and submitted versions of the item. Uses a read-only token. */
async function fetchStatus({ key, publisherId, extensionId, fetchFn = fetch }) {
  const token = await getToken(fetchFn, key, `${SCOPE}.readonly`);
  const status = await request(fetchFn, `${API}/v2/publishers/${publisherId}/items/${extensionId}:fetchStatus`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const describe = (revision) => (revision
    ? `${revision.state} ${(revision.distributionChannels || []).map((c) => c.crxVersion).join(', ')}`
    : 'none');
  return `published: ${describe(status.publishedItemRevisionStatus)}; `
    + `submitted: ${describe(status.submittedItemRevisionStatus)}`;
}

/** Upload the ZIP, wait until the store has processed it, then submit it. */
async function publish({ key, publisherId, extensionId, zip, fetchFn = fetch, delayMs = POLL_DELAY_MS }) {
  const token = await getToken(fetchFn, key, SCOPE);
  const headers = { Authorization: `Bearer ${token}` };
  const item = `publishers/${publisherId}/items/${extensionId}`;

  const upload = await request(fetchFn, `${API}/upload/v2/${item}:upload`, {
    method: 'POST', headers, body: zip,
  });
  let state = upload.uploadState;
  for (let i = 0; state === 'IN_PROGRESS' && i < POLL_ATTEMPTS; i++) {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    const status = await request(fetchFn, `${API}/v2/${item}:fetchStatus`, { headers });
    state = status.lastAsyncUploadState;
  }
  if (state !== 'SUCCEEDED') throw new Error(`Upload did not succeed, state: ${state}`);

  const result = await request(fetchFn, `${API}/v2/${item}:publish`, { method: 'POST', headers });
  if (result.state === 'REJECTED' || result.state === 'CANCELLED') {
    throw new Error(`Submission failed, state: ${result.state}`);
  }
  return result;
}

async function main() {
  const { CWS_SERVICE_ACCOUNT_KEY, CWS_PUBLISHER_ID, CWS_EXTENSION_ID } = process.env;
  const arg = process.argv[2];
  if (!CWS_SERVICE_ACCOUNT_KEY || !CWS_PUBLISHER_ID || !CWS_EXTENSION_ID || !arg) {
    throw new Error('Missing ZIP path (or --status) or one of the CWS_* variables');
  }
  const item = {
    key: JSON.parse(CWS_SERVICE_ACCOUNT_KEY),
    publisherId: CWS_PUBLISHER_ID,
    extensionId: CWS_EXTENSION_ID,
  };
  if (arg === '--status') {
    // ::notice:: shows the line on the workflow run page.
    console.log(`::notice::[UTC] ${await fetchStatus(item)}`);
    return;
  }
  const result = await publish({ ...item, zip: fs.readFileSync(arg) });
  console.log(`[UTC] Submitted to the Chrome Web Store, state: ${result.state}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`::error::[UTC] ${error.message.replace(/\s+/g, ' ')}`);
    process.exit(1);
  });
}

module.exports = { createJwt, fetchStatus, publish };
