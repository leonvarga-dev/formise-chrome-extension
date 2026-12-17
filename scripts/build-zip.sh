#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
EXT_DIR="$ROOT_DIR/extension"
DIST_DIR="$ROOT_DIR/dist"
VERSION="$(node -e "const m = require('$EXT_DIR/manifest.json'); console.log(m.version);")"
OUT_ZIP="$DIST_DIR/formise-chrome-extension-v${VERSION}.zip"

mkdir -p "$DIST_DIR"
rm -f "$OUT_ZIP"

(
  cd "$EXT_DIR"
  zip -r -X -9 "$OUT_ZIP" . -x "*.DS_Store" -x "__MACOSX/*"
)

echo "Built: $OUT_ZIP"
unzip -l "$OUT_ZIP"
