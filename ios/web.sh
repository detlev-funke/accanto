#!/bin/sh
# Copies exactly the files of the web app (FILES in sw.js) into the given folder. Xcode calls this on every build.
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd); out=$1
rm -rf "$out"; mkdir -p "$out"
sed -n '/^const FILES = \[/,/^\];/p' "$repo/sw.js" | grep -o "'[^']*'" | tr -d "'" | sed 's|^\./$|index.html|' | {
  n=0
  while IFS= read -r f; do mkdir -p "$out/$(dirname "$f")"; cp "$repo/$f" "$out/$f"; n=$((n + 1)); done
  [ "$n" -gt 50 ] || { echo "Die Dateiliste in sw.js ist nicht lesbar." >&2; exit 1; }
}
# Our own licence and the licence texts of the third-party components belong in every copy
cp "$repo/LICENSE" "$out/"
(cd "$repo" && find vendor fonts \( -path '*lizenzen/*' -o -name LICENSE -o -name LIZENZEN.md \) -type f) | while IFS= read -r f; do mkdir -p "$out/$(dirname "$f")"; cp "$repo/$f" "$out/$f"; done
