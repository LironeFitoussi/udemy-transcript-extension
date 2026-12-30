/**
 * Upload a ZIP to the Chrome Web Store and submit it for review (API v2).
 * Usage: node scripts/publish-store.js <file.zip>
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
function createJwt(key, now = Math.floor(Date.now() / 1000)) {
  const header = base64url({ alg: 'RS256', typ: 'JWT' });
  const claims = base64url({
    iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 600,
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

/** Upload the ZIP, wait until the store has processed it, then submit it. */
async function publish({ key, publisherId, extensionId, zip, fetchFn = fetch, delayMs = POLL_DELAY_MS }) {
  const { access_token: token } = await request(fetchFn, TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: createJwt(key),
    }),
  });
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
  const zipPath = process.argv[2];
  if (!CWS_SERVICE_ACCOUNT_KEY || !CWS_PUBLISHER_ID || !CWS_EXTENSION_ID || !zipPath) {
    throw new Error('Missing ZIP path or one of the CWS_* variables');
  }
  const result = await publish({
    key: JSON.parse(CWS_SERVICE_ACCOUNT_KEY),
    publisherId: CWS_PUBLISHER_ID,
    extensionId: CWS_EXTENSION_ID,
    zip: fs.readFileSync(zipPath),
  });
  console.log(`[UTC] Submitted to the Chrome Web Store, state: ${result.state}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`[UTC] ${error.message}`);
    process.exit(1);
  });
}

module.exports = { createJwt, publish };
