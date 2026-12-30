/**
 * Work out the next version from the commits since the last release tag,
 * write it into manifest.json and print it. Prints nothing if there is
 * nothing to release. The tag, not the file in git, holds the released version.
 * Usage: node scripts/bump-version.js
 */
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { releasePart } = require('./conventions.js');

/** "1.0.2" + "patch" -> "1.0.3". */
function nextVersion(version, part) {
  const index = ['major', 'minor', 'patch'].indexOf(part);
  if (index === -1 || !/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Cannot raise "${part}" of version "${version}"`);
  }
  return version.split('.')
    .map(Number)
    .map((number, i) => (i < index ? number : i === index ? number + 1 : 0))
    .join('.');
}

/** Change only the version value, so the rest of the file stays as it is. */
function setVersion(text, version) {
  return text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`);
}

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const [tag] = git('tag', '--list', 'v*', '--sort=-v:refname', '--merged', 'HEAD').split('\n');
  if (!tag) throw new Error('No release tag found');
  const part = releasePart(git('log', '-z', '--format=%B', `${tag}..HEAD`).split('\0'));
  if (!part) return;
  const version = nextVersion(tag.slice(1), part);
  fs.writeFileSync('manifest.json', setVersion(fs.readFileSync('manifest.json', 'utf8'), version));
  console.log(version);
}

if (require.main === module) main();

module.exports = { nextVersion, setVersion };
