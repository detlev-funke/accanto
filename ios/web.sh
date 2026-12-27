#!/bin/sh
# Kopiert genau die Dateien der Web-App (FILES in sw.js) in den angegebenen Ordner. Xcode ruft das bei jedem Bau auf.
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd); out=$1
rm -rf "$out"; mkdir -p "$out"
sed -n '/^const FILES = \[/,/^\];/p' "$repo/sw.js" | grep -o "'[^']*'" | tr -d "'" | sed 's|^\./$|index.html|' | {
  n=0
  while IFS= read -r f; do mkdir -p "$out/$(dirname "$f")"; cp "$repo/$f" "$out/$f"; n=$((n + 1)); done
  [ "$n" -gt 50 ] || { echo "Die Dateiliste in sw.js ist nicht lesbar." >&2; exit 1; }
}
# Die eigene Lizenz und die Lizenztexte der fremden Bestandteile gehören in jede Kopie
cp "$repo/LICENSE" "$out/"
(cd "$repo" && find vendor fonts \( -path '*lizenzen/*' -o -name LICENSE -o -name LIZENZEN.md \) -type f) | while IFS= read -r f; do mkdir -p "$out/$(dirname "$f")"; cp "$repo/$f" "$out/$f"; done
