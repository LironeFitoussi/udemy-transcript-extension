/**
 * Raise the version in manifest.json and print the new one.
 * Usage: node scripts/bump-version.js <patch|minor|major>
 */
const fs = require('node:fs');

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
function bumpManifest(text, part) {
  const version = nextVersion(JSON.parse(text).version, part);
  return { version, text: text.replace(/("version"\s*:\s*")[^"]*(")/, `$1${version}$2`) };
}

if (require.main === module) {
  const { version, text } = bumpManifest(fs.readFileSync('manifest.json', 'utf8'), process.argv[2]);
  fs.writeFileSync('manifest.json', text);
  console.log(version);
}

module.exports = { nextVersion, bumpManifest };
