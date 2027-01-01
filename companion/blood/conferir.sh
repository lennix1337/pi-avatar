#!/usr/bin/env bash
# Static checks for the Blood brain and standalone native FFI layers (no Pi hardware or models needed).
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

cache_dir="${BLOOD_CACHE:-$HOME/.cache/blood}"
toolchain="$cache_dir/toolchain-$version-$arch"
if [ ! -x "$toolchain/blood" ]; then
  mkdir -p "$cache_dir"
  fresh="$(mktemp -d "$cache_dir/fresh-XXXXXX")"
  trap 'rm -rf "$fresh"' EXIT
  curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-$arch.tar.gz" -o "$fresh/blood.tar.gz"
  echo "$sum  $fresh/blood.tar.gz" | sha256sum -c --quiet
  mkdir "$fresh/toolchain"
  tar xzf "$fresh/blood.tar.gz" -C "$fresh/toolchain"
  rm -rf "$toolchain"
  mv "$fresh/toolchain" "$toolchain"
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
"$compiler" -O2 -Wall -fsyntax-only nativo/mp3.c nativo/pokka.c nativo/tarefa.c
