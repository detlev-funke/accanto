#!/bin/sh
# Checks whether an APK is signed with the published app's key, and prints the text for the release (template: docs/NEUES.md).
set -eu
here=$(cd "$(dirname "$0")" && pwd); apk=$1; exe=$2
cert=c921f73ef097c9572e040b3e73ec0181fa53eea750d44be49c8046957815e0c5 # with a different one the installed app could not be updated
tools=$(ls -d "${ANDROID_HOME:?}/build-tools/35."* | sort -V | tail -1)
found=$("$tools/apksigner" verify --print-certs "$apk" | sed -n 's/.*certificate SHA-256 digest: *\([0-9a-f]\{64\}\).*/\1/p' | sort -u)
[ "$found" = "$cert" ] || { echo "Falscher Signaturschlüssel: ${found:-keiner}" >&2; exit 1; }
sum=$(sha256sum "$apk" | cut -c1-64); exesum=$(sha256sum "$exe" | cut -c1-64)
sed -e "s/{apk}/$(basename "$apk")/g" -e "s/{sha256}/$sum/g" -e "s/{sha256exe}/$exesum/g" -e "s/{zertifikat}/$cert/g" "$here/../docs/NEUES.md"
