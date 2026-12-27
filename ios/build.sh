#!/bin/sh
# Baut die App auf einem Mac mit Xcode (ab 16).
#   ios/build.sh             für den Simulator, ohne Signatur und Apple-Konto
#   ios/build.sh iphone      für ein echtes iPhone; braucht ACCANTO_TEAM (Kennung des Apple-Teams, 10 Zeichen)
#   ios/build.sh datei       Accanto.ipa für echte iPhones, noch ohne Signatur; die setzt erst das Programm, das sie aufspielt
#   ACCANTO_OUT              Ausgabeordner, sonst ~/.cache/accanto/ios
#   ACCANTO_BUNDLE           andere Bundle-Kennung, falls org.accanto.app schon vergeben ist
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
if [ -n "${ipa:-}" ]; then
  pack=$(mktemp -d); trap 'rm -rf "$pack"' EXIT
  mkdir "$pack/Payload"; cp -R "$app" "$pack/Payload/"; rm -f "$ipa"; (cd "$pack" && zip -qry "$ipa" Payload); app=$ipa
fi
echo "$app (Version $base.$code)"
