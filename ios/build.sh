#!/bin/sh
# Builds the app on a Mac with Xcode (26 or later).
#   ios/build.sh             for the simulator, without signature and Apple account
#   ios/build.sh iphone      for a real iPhone; needs ACCANTO_TEAM (ID of the Apple team, 10 characters)
#   ios/build.sh datei       Accanto.ipa for real iPhones, still unsigned; the program that installs it adds the signature
#   ACCANTO_OUT              output folder, otherwise ~/.cache/accanto/ios
#   ACCANTO_BUNDLE           different bundle ID, in case org.accanto.app is already taken
set -eu
here=$(cd "$(dirname "$0")" && pwd); repo=$(dirname "$here")
out=${ACCANTO_OUT:-${XDG_CACHE_HOME:-$HOME/.cache}/accanto/ios}; mkdir -p "$out"
command -v xcodebuild > /dev/null || { echo "Es fehlt Xcode; das gibt es nur für den Mac." >&2; exit 1; }
[ "$(git -C "$repo" rev-parse --is-shallow-repository)" = false ] || echo "Achtung: unvollständiger Git-Verlauf, die Versionsnummer wird zu klein." >&2
code=$(git -C "$repo" rev-list --count HEAD)
base=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$repo/package.json")

ipa=
case ${1:-simulator} in
  simulator) kind=Debug-iphonesimulator; set -- -configuration Debug -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO ;;
  iphone) : "${ACCANTO_TEAM:?Bitte ACCANTO_TEAM auf die Kennung deines Apple-Teams setzen}"
    kind=Release-iphoneos; set -- -configuration Release -destination 'generic/platform=iOS' -allowProvisioningUpdates "DEVELOPMENT_TEAM=$ACCANTO_TEAM" ;;
  datei) ipa=$out/Accanto.ipa; kind=Release-iphoneos; set -- -configuration Release -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO ;;
  *) echo "Unbekannt: $1 (simulator, iphone oder datei)" >&2; exit 1 ;;
esac
[ -z "${ACCANTO_BUNDLE:-}" ] || set -- "$@" "PRODUCT_BUNDLE_IDENTIFIER=$ACCANTO_BUNDLE"
xcodebuild -project "$here/Accanto.xcodeproj" -scheme Accanto -derivedDataPath "$out" "$@" "MARKETING_VERSION=$base" "CURRENT_PROJECT_VERSION=$code" build
app=$out/Build/Products/$kind/Accanto.app
# Whatever a newer iOS brings must be linked weakly, otherwise Accanto does not even start on an older one.
for f in "$app/Accanto" "$app/Accanto.debug.dylib"; do
  [ ! -f "$f" ] || ! otool -L "$f" | grep -E '/(_?Translation[A-Za-z_]*|SwiftUICore)\.framework/|/libswiftSpeech\.dylib' | grep -v 'weak)' || { echo "Nicht schwach eingebunden, auf älteren iPhones startet das nicht." >&2; exit 1; }
  [ ! -f "$f" ] || ! nm -um "$f" | grep -F '_$s6Speech' | grep -v '(undefined) weak' || { echo "Die Erkennung von iOS 26 ist nicht schwach eingebunden, auf älteren iPhones startet das nicht." >&2; exit 1; }
done
if [ -n "${ipa:-}" ]; then
  pack=$(mktemp -d); trap 'rm -rf "$pack"' EXIT
  mkdir "$pack/Payload"; cp -R "$app" "$pack/Payload/"; rm -f "$ipa"; (cd "$pack" && zip -qry "$ipa" Payload); app=$ipa
fi
echo "$app (Version $base.$code)"
