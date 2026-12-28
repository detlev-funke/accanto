#!/bin/sh
# Baut die App: Web-Dateien aus dem Repo + dünne Java-Hülle, ohne Gradle.
#   ANDROID_HOME            SDK mit build-tools und platforms (Pflicht)
#   ACCANTO_OUT             Ausgabedatei, sonst ~/.cache/accanto/accanto.apk
#   ACCANTO_KEYSTORE, ACCANTO_KEYSTORE_PASS   Signaturschlüssel; ohne sie entsteht eine Debug-Fassung mit eigenem Schlüssel
set -eu
here=$(cd "$(dirname "$0")" && pwd); repo=$(dirname "$here")
cache=${XDG_CACHE_HOME:-$HOME/.cache}/accanto; mkdir -p "$cache"
out=${ACCANTO_OUT:-$cache/accanto.apk}
: "${ANDROID_HOME:?Bitte ANDROID_HOME auf das Android-SDK setzen}"
newest() { ls -d "$1"* 2>/dev/null | sort -V | tail -1; }
tools=$(newest "$ANDROID_HOME/build-tools/35."); platform=$ANDROID_HOME/platforms/android-35/android.jar
[ -x "$tools/aapt2" ] && [ -f "$platform" ] || { echo "Im SDK fehlen build-tools 35 oder platforms/android-35." >&2; exit 1; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/assets/web" "$work/gen" "$work/classes" "$work/dex"

# Genau die Dateien, die auch der Service Worker vorhält
sed -n '/^const FILES = \[/,/^\];/p' "$repo/sw.js" | grep -o "'[^']*'" | tr -d "'" | sed 's|^\./$|index.html|' > "$work/files"
[ "$(wc -l < "$work/files")" -gt 50 ] || { echo "Die Dateiliste in sw.js ist nicht lesbar." >&2; exit 1; }
(cd "$repo" && xargs -d '\n' cp --parents -t "$work/assets/web" < "$work/files")

# Die eigene Lizenz und die Lizenztexte der fremden Bestandteile gehören in jede Kopie
cp "$repo/LICENSE" "$work/assets/"
(cd "$repo" && find vendor fonts -path '*lizenzen/*' -type f -o -name LICENSE -o -name 'LIZENZEN.md' | xargs -d '\n' cp --parents -t "$work/assets")

if [ -n "${ACCANTO_KEYSTORE:-}" ]; then
  : "${ACCANTO_KEYSTORE_PASS:?Zum Schlüssel fehlt ACCANTO_KEYSTORE_PASS}"; key=$ACCANTO_KEYSTORE; debug=
else
  key=$cache/debug.keystore; ACCANTO_KEYSTORE_PASS=accanto-debug; debug=--debug-mode
  [ -f "$key" ] || keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass "$ACCANTO_KEYSTORE_PASS" -alias debug -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Accanto Debug" 2>/dev/null
fi
export ACCANTO_KEYSTORE_PASS

[ "$(git -C "$repo" rev-parse --is-shallow-repository)" = false ] || echo "Achtung: unvollständiger Git-Verlauf, die Versionsnummer wird zu klein." >&2
code=$(git -C "$repo" rev-list --count HEAD)
base=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$repo/package.json")

"$tools/aapt2" compile --dir "$here/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$here/AndroidManifest.xml" --java "$work/gen" -A "$work/assets" -0 woff2 -0 png \
  --min-sdk-version 29 --target-sdk-version 35 --version-code "$code" --version-name "$base.$code" $debug -o "$work/app.apk" "$work/res.zip"
find "$here/java" "$work/gen" -name '*.java' > "$work/sources"
javac --release 17 -encoding UTF-8 -Xlint:all,-options,-serial,-this-escape -cp "$platform" -d "$work/classes" "@$work/sources"
find "$work/classes" -name '*.class' > "$work/compiled"
"$tools/d8" --release --min-api 29 --lib "$platform" --output "$work/dex" "@$work/compiled"
(cd "$work/dex" && "$tools/aapt" add "$work/app.apk" classes.dex > /dev/null)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
mkdir -p "$(dirname "$out")"
"$tools/apksigner" sign --ks "$key" --ks-pass env:ACCANTO_KEYSTORE_PASS --v4-signing-enabled false --out "$out" "$work/aligned.apk"
echo "$out (Version $base.$code${debug:+, Debug})"
