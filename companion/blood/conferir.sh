#!/usr/bin/env bash
# Static checks and unit tests for the Blood brain and standalone native FFI layers (no Pi hardware or models needed).
set -euo pipefail
cd "$(dirname "$0")"

version=0.0.30
case "$(uname -s)-$(uname -m)" in
  Linux-x86_64)
    arch=linux-x86_64
    sum=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
    ;;
  Linux-aarch64)
    arch=linux-arm64
    sum=db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387
    ;;
  *)
    echo "conferir.sh só roda em Linux x86_64 ou arm64" >&2
    exit 1
    ;;
esac

cleanup_dirs=()
trap 'if [ "${#cleanup_dirs[@]}" -gt 0 ]; then rm -rf "${cleanup_dirs[@]}"; fi' EXIT

cache_dir="${BLOOD_CACHE:-$HOME/.cache/blood}"
toolchain="$cache_dir/toolchain-$version-$arch"
if [ ! -x "$toolchain/blood" ]; then
  mkdir -p "$cache_dir"
  fresh="$(mktemp -d "$cache_dir/fresh-XXXXXX")"
  cleanup_dirs+=("$fresh")
  curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-$arch.tar.gz" -o "$fresh/blood.tar.gz"
  echo "$sum  $fresh/blood.tar.gz" | sha256sum -c --quiet
  mkdir "$fresh/toolchain"
  tar xzf "$fresh/blood.tar.gz" -C "$fresh/toolchain"
  rm -rf "$toolchain"
  mv "$fresh/toolchain" "$toolchain"
  rm -rf "$fresh"
fi

ort_version=1.32.0
ort_sum=81a46251dd90da4122f4b9ceb4433f836fbc79ee1eddffca7c09033af81a1939
ort_headers="$cache_dir/ort-headers-$ort_version"
ort_header_files=(onnxruntime_c_api.h onnxruntime_ep_c_api.h onnxruntime_error_code.h)

missing_cached_header=0
for header in "${ort_header_files[@]}"; do
  if [ ! -s "$ort_headers/$header" ]; then
    missing_cached_header=1
    break
  fi
done

if [ "$missing_cached_header" -eq 1 ]; then
  mkdir -p "$cache_dir"
  fresh="$(mktemp -d "$cache_dir/ort-XXXXXX")"
  cleanup_dirs+=("$fresh")
  curl -fsSL --retry 3 "https://github.com/microsoft/onnxruntime/releases/download/v$ort_version/onnxruntime-linux-aarch64-$ort_version.tgz" -o "$fresh/ort.tgz"
  echo "$ort_sum  $fresh/ort.tgz" | sha256sum -c --quiet
  mkdir "$fresh/headers"
  tar xzf "$fresh/ort.tgz" -C "$fresh/headers" --strip-components=2 \
    "onnxruntime-linux-aarch64-$ort_version/include/onnxruntime_c_api.h" \
    "onnxruntime-linux-aarch64-$ort_version/include/onnxruntime_ep_c_api.h" \
    "onnxruntime-linux-aarch64-$ort_version/include/onnxruntime_error_code.h"
  rm -rf "$ort_headers"
  mv "$fresh/headers" "$ort_headers"
  rm -rf "$fresh"
fi

missing_local_header=0
for header in "${ort_header_files[@]}"; do
  if [ ! -s "nativo/include/$header" ]; then
    missing_local_header=1
    break
  fi
done

if [ "$missing_local_header" -eq 1 ]; then
  mkdir -p nativo/include
  for header in "${ort_header_files[@]}"; do
    cp "$ort_headers/$header" "nativo/include/$header"
  done
fi

"$toolchain/blood" check

cargo_bin="$(command -v cargo || true)"
if [ -z "$cargo_bin" ] && [ -x "$HOME/.cargo/bin/cargo" ]; then
  cargo_bin="$HOME/.cargo/bin/cargo"
fi
[ -n "$cargo_bin" ] || { echo "falta o cargo" >&2; exit 1; }
"$cargo_bin" check --locked --manifest-path nativo/pokka/Cargo.toml --target-dir "${CARGO_TARGET_DIR:-$HOME/.cache/pi-avatar/cargo-check}"

compiler="${BLOOD_CC:-}"
for candidate in clang-18 clang clang-17 clang-16; do
  [ -n "$compiler" ] || compiler="$(command -v "$candidate" || true)"
done
[ -n "$compiler" ] || { echo "falta o clang" >&2; exit 1; }
"$compiler" -O2 -Wall -fsyntax-only -Inativo/include nativo/mp3.c nativo/ort.c nativo/pokka.c nativo/tarefa.c

BLOOD_CC="$compiler" "$toolchain/blood" test --engine native --release
