#!/usr/bin/env bash
# The brain's two native libraries, in the project's cache: the official ONNX Runtime, with its checksum verified, and the natural voice, compiled from here.
set -euo pipefail
cd "$(dirname "$0")"
cache="${PI_AVATAR_MODELS:-$HOME/.cache/pi-avatar}/nativo"
mkdir -p "$cache"
ort=1.32.0 sum=81a46251dd90da4122f4b9ceb4433f836fbc79ee1eddffca7c09033af81a1939
if [ ! -s "$cache/onnxruntime-$ort/lib/libonnxruntime.so" ]; then
  fresh="$(mktemp -d "$cache/baixa-XXXXXX")"
  trap 'rm -rf "$fresh"' EXIT
  curl -fsSL --retry 3 -o "$fresh/ort.tgz" "https://github.com/microsoft/onnxruntime/releases/download/v$ort/onnxruntime-linux-aarch64-$ort.tgz"
  echo "$sum  $fresh/ort.tgz" | sha256sum -c --quiet
  tar xzf "$fresh/ort.tgz" -C "$fresh"
  mv "$fresh/onnxruntime-linux-aarch64-$ort" "$cache/onnxruntime-$ort"
fi
# Cargo's work stays in the cache, outside the package.
rust="${RIKA_RUST:-1.101.0}"
nice "$HOME/.cargo/bin/cargo" "+$rust" build -q --release --locked -j 2 --manifest-path nativo/pokka/Cargo.toml --target-dir "$cache/cargo"
install -m 755 "$cache/cargo/release/librika_pokka.so" "$cache/librika_pokka.so.novo"
mv "$cache/librika_pokka.so.novo" "$cache/librika_pokka.so"
rm -rf nativo/include && mkdir nativo/include && cp "$cache/onnxruntime-$ort/include/"onnxruntime_{c_api,ep_c_api,error_code}.h nativo/include/
# The linker looks for OpenSSL by the name without a version, which only the development package installs.
mkdir -p "$cache/ligar"
for library in ssl crypto; do
  found="$(ldconfig -p | awk -v name="lib$library.so.3" '$1 == name && !seen++ { print $NF }')"
  [ -n "$found" ] || { echo "falta a biblioteca lib$library.so.3 do sistema" >&2; exit 1; }
  ln -sfn "$found" "$cache/ligar/lib$library.so"
done
