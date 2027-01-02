#!/bin/sh
# Builds the trial app, without Gradle and always with a debug signature. It has nothing to do with Accanto's own build and release.
#   ANDROID_HOME   SDK with build-tools 35 and platforms/android-35 (required)
#   ANDROID_NDK_HOME   NDK 27 or later (required)
#   PROBE_OUT      output file, otherwise sprachprobe.apk in the cache;  PROBE_WHISPER   existing copy of whisper.cpp at the commit below
set -eu
WHISPER=96ec4d9823e9d0211944172da35f9f29134af990 # v1.9.6
here=$(cd "$(dirname "$0")" && pwd); repo=$(dirname "$here")
cache=${XDG_CACHE_HOME:-$HOME/.cache}/sprachprobe; mkdir -p "$cache"
out=${PROBE_OUT:-$cache/sprachprobe.apk}
: "${ANDROID_HOME:?Bitte ANDROID_HOME auf das Android-SDK setzen}" "${ANDROID_NDK_HOME:?Bitte ANDROID_NDK_HOME auf das NDK setzen}"
tools=$(ls -d "$ANDROID_HOME"/build-tools/35.* | sort -V | tail -1); platform=$ANDROID_HOME/platforms/android-35/android.jar
strip=$(ls "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin/llvm-strip)
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
mkdir -p "$work/gen" "$work/classes" "$work/dex" "$work/app/lib/arm64-v8a" "$work/assets"

# Not copied into the repository. Git checks the content against the commit, and the commit is fixed.
whisper=${PROBE_WHISPER:-$cache/whisper.cpp}
if [ ! -d "$whisper" ]; then git init -q "$whisper"; git -C "$whisper" fetch -q --depth 1 https://github.com/ggml-org/whisper.cpp "$WHISPER"; git -C "$whisper" checkout -q FETCH_HEAD; fi
[ "$(git -C "$whisper" rev-parse HEAD)" = "$WHISPER" ] && [ -z "$(git -C "$whisper" status --porcelain)" ] || { echo "whisper.cpp ist nicht der erwartete Stand." >&2; exit 1; }
cp "$whisper/LICENSE" "$work/assets/whisper.cpp-LICENSE"; cp "$here/LIZENZEN.md" "$work/assets/"

# One library per generation of processors, see core/Native.java
for v in ":armv8-a" "_dot:armv8.2-a+dotprod+fp16" "_i8mm:armv8.2-a+dotprod+fp16+i8mm"; do
  name=${v%%:*}
  cmake -S "$here/native" -B "$work/n$name" -G Ninja -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake" -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-29 -DANDROID_STL=c++_static \
    -DCMAKE_BUILD_TYPE=Release -DWHISPER="$whisper" -DVARIANT="$name" -DGGML_CPU_ARM_ARCH="${v#*:}" > "$work/log" 2>&1 && ninja -C "$work/n$name" probe >> "$work/log" 2>&1 || { tail -40 "$work/log" >&2; exit 1; }
  "$strip" -s "$work/n$name/libprobe$name.so" -o "$work/app/lib/arm64-v8a/libprobe$name.so"
done

code=$(git -C "$repo" rev-list --count HEAD)
"$tools/aapt2" compile --dir "$here/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$here/AndroidManifest.xml" --java "$work/gen" -A "$work/assets" --min-sdk-version 29 --target-sdk-version 35 --version-code "$code" --version-name "1.$code" --debug-mode -o "$work/app.apk" "$work/res.zip"
javac --release 17 -encoding UTF-8 -Xlint:all,-options,-serial,-this-escape -cp "$platform" -d "$work/classes" $(find "$here/java" "$work/gen" -name '*.java') "$repo/android/java/org/accanto/link/Heard.java"
"$tools/d8" --release --min-api 29 --lib "$platform" --output "$work/dex" $(find "$work/classes" -name '*.class')
cp "$work/dex/classes.dex" "$work/app/"; (cd "$work/app" && "$tools/aapt" add "$work/app.apk" classes.dex lib/arm64-v8a/*.so > /dev/null)
"$tools/zipalign" -f 4 "$work/app.apk" "$work/aligned.apk"
key=$cache/debug.keystore
[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass android -alias debug -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Sprachprobe Debug" 2>/dev/null
mkdir -p "$(dirname "$out")"
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --v4-signing-enabled false --out "$out" "$work/aligned.apk"
echo "$out (Fassung 1.$code, $(($(wc -c < "$out") / 1024)) KB)"
