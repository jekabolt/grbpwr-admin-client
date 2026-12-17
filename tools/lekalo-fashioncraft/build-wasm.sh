#!/bin/sh
set -eu

ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
CRATE="$ROOT/tools/lekalo-fashioncraft"
TARGET="$CRATE/target"
OUT="$ROOT/public/lekalo/fashioncraft/lekalo-fashioncraft.wasm"
CG=${LEKALO_CG:-/Users/jekabolt/go/src/github.com/jekabolt/tmp/cloth-toolchain/cg.sh}

mkdir -p "$(dirname -- "$OUT")"

EXPORTS='-C target-feature=+simd128 -C link-arg=--export=lekalo_alloc -C link-arg=--export=lekalo_dealloc -C link-arg=--export=lekalo_fit -C link-arg=--export=lekalo_commands'
REMAP="--remap-path-prefix=$ROOT=/workspace --remap-path-prefix=/Users/jekabolt/go/src/github.com/jekabolt/tmp/cloth-toolchain=/toolchain"

if [ -x "$CG" ]; then
  TD="$TARGET" RF="$EXPORTS $REMAP" "$CG" build \
    --manifest-path "$CRATE/Cargo.toml" \
    --target wasm32-wasip1 \
    --release \
    --locked
else
  rustc --version | grep -q '^rustc 1\.100\.1 '
  CARGO_TARGET_DIR="$TARGET" RUSTFLAGS="$EXPORTS $REMAP" cargo build \
    --manifest-path "$CRATE/Cargo.toml" \
    --target wasm32-wasip1 \
    --release \
    --locked
fi

cp "$TARGET/wasm32-wasip1/release/lekalo-fashioncraft.wasm" "$OUT"
shasum -a 256 "$OUT"
wc -c "$OUT"
