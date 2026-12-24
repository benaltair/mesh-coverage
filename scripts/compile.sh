#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export ZIG_GLOBAL_CACHE_DIR="$PWD/.work/zig"
export ZIG_LOCAL_CACHE_DIR="$PWD/.work/zig-local"
.venv/bin/python -m ziglang cc -target wasm32-freestanding -O3 -fno-sanitize=all -Wl,--strip-all -fno-math-errno -nostdlib \
  -Wl,--no-entry -Wl,--export=__heap_base -Wl,--export=scan -Wl,--export=merge -Wl,--export=knife \
  -Wl,--export=loss -Wl,--export=terminal -Wl,--export=foliage -Wl,--export=shrink -Wl,--export=combine -Wl,--export=unpack -Wl,--export-memory \
  -o src/model/radio.wasm src/model/radio.c
