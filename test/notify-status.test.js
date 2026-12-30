/**
 * Tests for the review status notification. Run with: node --test
 */
const test = require('node:test');
const assert = require('node:assert');
const { report } = require('../scripts/notify-status.js');

/** Fake GitHub with at most one issue. Records every write. */
function fakeGitHub(issue) {
  const writes = [];
  const fetchFn = async (url, { method, body }) => {
    if (method !== 'GET') writes.push([method, url.split('/repos/o/r/')[1], JSON.parse(body).body]);
    return { ok: true, json: async () => (method === 'GET' ? (issue ? [issue] : []) : {}) };
  };
  const run = (status) => report({ status, repo: 'o/r', owner: 'me', token: 't', fetchFn });
  return { writes, run };
}

test('the first run opens the status issue', async () => {
  const github = fakeGitHub();
  assert.strictEqual(await github.run('submitted: PENDING_REVIEW 1.0.2'), 'created');
  assert.deepStrictEqual(github.writes, [['POST', 'issues', '@me submitted: PENDING_REVIEW 1.0.2']]);
});

test('stays quiet while the status is the same', async () => {
  const github = fakeGitHub({ number: 3, body: '@me same' });
  assert.strictEqual(await github.run('same'), 'unchanged');
  assert.deepStrictEqual(github.writes, []);
});

test('comments once when the status changes', async () => {
  const github = fakeGitHub({ number: 3, body: '@me old' });
  assert.strictEqual(await github.run('new'), 'commented');
  assert.deepStrictEqual(github.writes, [
    ['POST', 'issues/3/comments', '@me new'],
    ['PATCH', 'issues/3', '@me new'],
  ]);
});
