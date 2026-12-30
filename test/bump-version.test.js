/**
 * Tests for versioning and naming conventions. Run with: node --test
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { nextVersion } = require('../scripts/bump-version.js');
const { releasePart, checkPullRequest } = require('../scripts/conventions.js');

const script = path.join(__dirname, '..', 'scripts', 'bump-version.js');

test('raises one part and resets the parts after it', () => {
  assert.strictEqual(nextVersion('1.2.9', 'patch'), '1.2.10');
  assert.strictEqual(nextVersion('1.2.9', 'minor'), '1.3.0');
  assert.strictEqual(nextVersion('1.2.9', 'major'), '2.0.0');
});

test('the highest increment wins', () => {
  assert.strictEqual(releasePart(['fix: a', 'feat(ui): b', 'docs: c']), 'minor');
  assert.strictEqual(releasePart(['perf: a']), 'patch');
  assert.strictEqual(releasePart(['feat: a', 'refactor(api)!: b']), 'major');
  assert.strictEqual(releasePart(['fix: a\n\nBREAKING CHANGE: new format']), 'major');
});

test('other types and old commit messages release nothing', () => {
  assert.strictEqual(releasePart(['ci: a', 'chore: b', 'Merge pull request #3 from x', 'Fix it']), null);
});

test('checks the pull request title and branch name', () => {
  assert.deepStrictEqual(checkPullRequest('fix(popup): save format', 'fix/save-format'), []);
  assert.deepStrictEqual(checkPullRequest('ci: x', 'claude/project-thread-1'), []);
  assert.strictEqual(checkPullRequest('Fix the popup', 'Fix_Popup').length, 2);
});

test('stamps the manifest from the commits since the last tag', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bump-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t',
    '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: dir });
  const bump = () => execFileSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' }).trim();
  const manifest = '{\n  "manifest_version": 3,\n  "version": "0.0.1"\n}\n';
  fs.writeFileSync(path.join(dir, 'manifest.json'), manifest);
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'feat: already released');
  git('tag', 'v1.9.0');
  git('tag', 'v1.10.0');
  git('commit', '-qm', 'docs: nothing to release', '--allow-empty');
  assert.strictEqual(bump(), '');
  git('commit', '-qm', 'fix: a bug', '--allow-empty');
  assert.strictEqual(bump(), '1.10.1');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'),
    manifest.replace('0.0.1', '1.10.1'));
  fs.rmSync(dir, { recursive: true });
});
