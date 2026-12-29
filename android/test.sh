#!/bin/sh
# Checks the connection logic (pure Java, without Android).  --neu rewrites test/funkformat.txt: only if the radio format is meant to change
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
javac --release 17 -encoding UTF-8 -Xlint:all -d "$out" java/org/accanto/link/*.java test/org/accanto/link/*.java
java -Dstdout.encoding=UTF-8 -cp "$out" org.accanto.link.LinkTest "$PWD/test/funkformat.txt" "$@"
