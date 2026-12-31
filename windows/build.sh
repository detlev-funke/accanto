#!/bin/sh
# Builds Accanto.exe, also on Linux and macOS (.NET SDK 8 or later). Usage: windows/build.sh FOLDER
set -eu
here="$(cd "$(dirname "$0")" && pwd)"; out="${1:?folder missing}"
version="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$here/../package.json").$(git -C "$here" rev-list --count HEAD)"
dotnet build "$here/Accanto.csproj" -c Release --nologo -v quiet -p:Version="$version" -p:RestoreLockedMode=true -o "$out"
echo "$out/Accanto.exe $version"
