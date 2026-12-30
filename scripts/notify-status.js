/**
 * Read the Chrome Web Store review status and report it on a GitHub issue,
 * only when it changed since the last run. Read-only towards the store.
 * Env: CWS_* (see publish-store.js), GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER
 */
const { fetchStatus } = require('./publish-store.js');

const LABEL = 'store-status';
const TITLE = 'Chrome Web Store status';

/** Create the status issue, or comment on it if the status is new. */
async function report({ status, repo, owner, token, fetchFn = fetch }) {
  const call = async (method, path, body) => {
    const response = await fetchFn(`https://api.github.com/repos/${repo}/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`GitHub HTTP ${response.status} on ${method} ${path}`);
    return response.json();
  };
  // The issue body holds the last reported status. Only the bot's own issue counts.
  const body = `@${owner} ${status}`;
  const [issue] = await call('GET', `issues?labels=${LABEL}&state=all&creator=github-actions%5Bbot%5D`);
  if (!issue) {
    await call('POST', 'issues', { title: TITLE, body, labels: [LABEL], assignees: [owner] });
    return 'created';
  }
  if (issue.body === body) return 'unchanged';
  // Comment first: if the update fails, the next run repeats instead of missing it.
  await call('POST', `issues/${issue.number}/comments`, { body });
  await call('PATCH', `issues/${issue.number}`, { body });
  return 'commented';
}

async function main() {
  const { env } = process;
  const status = await fetchStatus({
    key: JSON.parse(env.CWS_SERVICE_ACCOUNT_KEY),
    publisherId: env.CWS_PUBLISHER_ID,
    extensionId: env.CWS_EXTENSION_ID,
  });
  const result = await report({
    status, repo: env.GITHUB_REPOSITORY, owner: env.GITHUB_REPOSITORY_OWNER, token: env.GITHUB_TOKEN,
  });
  console.log(`::notice::[UTC] ${status} (${result})`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(`::error::[UTC] ${error.message.replace(/\s+/g, ' ')}`);
    process.exit(1);
  });
}

module.exports = { report };
