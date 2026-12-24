#!/bin/sh
# Holt die Kryptografie neu nach vendor/noble (nur bei Aktualisierungen nötig). Aufruf: sh dev/vendor.sh
set -eu
CURVES=2.5.2 HASHES=2.5.1 CIPHERS=2.5.0
out="$(cd "$(dirname "$0")/.." && pwd)/vendor/noble"; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fetch() { mkdir "$tmp/$1"; (cd "$tmp" && tar xzf "$(npm pack --silent "@noble/$1@$2")" -C "$1"); }
fetch curves $CURVES; fetch hashes $HASHES; fetch ciphers $CIPHERS
mkdir -p "$out/curves/abstract" "$out/hashes" "$out/ciphers"
(cd "$tmp/curves/package" && cp LICENSE secp256k1.js utils.js "$out/curves/" && cd abstract && cp curve.js der.js fft.js frost.js hash-to-curve.js modular.js weierstrass.js "$out/curves/abstract/")
(cd "$tmp/hashes/package" && cp LICENSE _md.js _u64.js hkdf.js hmac.js sha2.js utils.js "$out/hashes/")
(cd "$tmp/ciphers/package" && cp LICENSE _arx.js _poly1305.js chacha.js utils.js "$out/ciphers/")
find "$out" -name '*.js' | while read -r f; do
  case "$f" in */abstract/*) up=../.. ;; *) up=.. ;; esac
  sed -e '/^\/\/# sourceMappingURL/d' -e "/^import/s#from '@noble/hashes/#from '$up/hashes/#" "$f" > "$f.neu" && mv "$f.neu" "$f"
done
