#!/bin/sh
# Checks everything that runs without Android.   test.sh <library> <model> <pcm> lets the recogniser itself run on this computer
set -eu
cd "$(dirname "$0")"
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
javac --release 17 -encoding UTF-8 -Xlint:all --add-modules jdk.httpserver -d "$out" java/org/accanto/sprachprobe/core/*.java test/org/accanto/sprachprobe/core/*.java
java -Dstdout.encoding=UTF-8 --add-modules jdk.httpserver -cp "$out" org.accanto.sprachprobe.core.CoreTest "$@"
