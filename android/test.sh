#!/bin/sh
# Prüft die Verbindungslogik (reines Java, ohne Android).  --neu schreibt test/funkformat.txt neu: nur, wenn sich das Funkformat ändern soll
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
javac --release 17 -encoding UTF-8 -Xlint:all -d "$out" java/org/accanto/link/*.java test/org/accanto/link/*.java
java -Dstdout.encoding=UTF-8 -cp "$out" org.accanto.link.LinkTest "$PWD/test/funkformat.txt" "$@"
