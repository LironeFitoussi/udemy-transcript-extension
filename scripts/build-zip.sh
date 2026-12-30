#!/usr/bin/env bash
# Build the Chrome Web Store ZIP. Run from the repo root: bash scripts/build-zip.sh out.zip
set -euo pipefail

out="${1:?usage: build-zip.sh <output.zip>}"
rm -f "$out"
zip -q "$out" manifest.json content.js styles.css popup.html popup.js \
  icons/icon-16.png icons/icon-48.png icons/icon-128.png
