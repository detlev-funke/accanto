#!/bin/sh
# Prüft die Verbindungslogik (reines Swift). Läuft auf dem Mac und unter Linux mit installiertem Swift.
set -eu
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
swift test --package-path "$(dirname "$0")/Link" --scratch-path "$out" "$@"
