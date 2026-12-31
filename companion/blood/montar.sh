#!/usr/bin/env bash
# Compiles the brain into `bin/cerebro`, unless it already comes from these sources. Swaps the program only after the new one passes the proof.
# What was there stays beside it, as `bin/cerebro.anterior`. The compiler stays in the user's cache.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
version=0.0.28 sum=657610f36a2c0b04148a651f2f1308f58ef304e11f2991a4b7e0ad2207db1bce
[ "$(uname -s)-$(uname -m)" = Linux-aarch64 ] || { echo "o cérebro só é compilado e roda em Linux arm64" >&2; exit 1; }
mkdir -p bin
exec 9>bin/.vez
flock 9
sources="$(cat ./*.blood package.lock ./*.sh nativo/*.c nativo/pokka/Cargo.* nativo/pokka/src/* | sha256sum | cut -d' ' -f1)"
[ -x bin/cerebro ] && [ "$(cat bin/cerebro.fontes 2>/dev/null)" = "$sources" ] && exit 0
./preparar.sh
toolchain="$HOME/.cache/blood/toolchain-$version"
if [ ! -x "$toolchain/blood" ]; then
  mkdir -p "$HOME/.cache/blood"
  fresh="$(mktemp -d "$HOME/.cache/blood/fresh-XXXXXX")"
  trap 'rm -rf "$fresh"' EXIT
  curl -fsSL --retry 3 "https://github.com/anomalyco/blood/releases/download/v$version/blood-$version-linux-arm64.tar.gz" -o "$fresh/blood.tar.gz"
  echo "$sum  $fresh/blood.tar.gz" | sha256sum -c --quiet
  mkdir "$fresh/toolchain"
  tar xzf "$fresh/blood.tar.gz" -C "$fresh/toolchain"
  mv "$fresh/toolchain" "$toolchain"
fi
compiler="${BLOOD_CC:-}"
for candidate in clang-18 clang clang-17 clang-16; do [ -n "$compiler" ] || compiler="$(command -v "$candidate" || true)"; done
[ -n "$compiler" ] || { echo "falta o clang" >&2; exit 1; }
BLOOD_CC="$compiler" LIBRARY_PATH="${PI_AVATAR_MODELS:-$HOME/.cache/pi-avatar}/nativo/ligar" nice "$toolchain/blood" build cerebro.main -o bin/cerebro.novo
# From the folder and with the PATH of the service: the proof opens `pi` the way she will.
(cd .. && PATH="$HOME/.npm-global/bin:$HOME/.local/bin:$PATH" nice blood/bin/cerebro.novo --prova)
[ ! -x bin/cerebro ] || mv bin/cerebro bin/cerebro.anterior
mv bin/cerebro.novo bin/cerebro
echo "$sources" > bin/cerebro.fontes
