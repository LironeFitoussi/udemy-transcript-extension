/**
 * Tests for the version bump. Run with: node --test
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { nextVersion, bumpManifest } = require('../scripts/bump-version.js');

test('raises one part and resets the parts after it', () => {
  assert.strictEqual(nextVersion('1.2.9', 'patch'), '1.2.10');
  assert.strictEqual(nextVersion('1.2.9', 'minor'), '1.3.0');
  assert.strictEqual(nextVersion('1.2.9', 'major'), '2.0.0');
});

test('rejects an unknown part or version', () => {
  assert.throws(() => nextVersion('1.2.9', 'none'));
  assert.throws(() => nextVersion('1.2', 'patch'));
});

test('changes only the version line of the real manifest', () => {
  const before = fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8');
  const { version, text } = bumpManifest(before, 'patch');
  assert.strictEqual(JSON.parse(text).version, version);
  const changed = text.split('\n').filter((line, i) => line !== before.split('\n')[i]);
  assert.strictEqual(changed.length, 1);
  assert.match(changed[0], /"version"/);
});
