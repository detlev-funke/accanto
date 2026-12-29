#!/bin/sh
# Checks the connection logic (pure Swift). Runs on the Mac and on Linux with Swift installed.
set -eu
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
swift test --package-path "$(dirname "$0")/Link" --scratch-path "$out" "$@"
