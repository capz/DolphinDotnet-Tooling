#!/bin/bash
set -eu
test_source="$(realpath "$(dirname "$0")/native.c")"
output="$(realpath "$2")"
cd "$1"
cc -pthread -O1 -std=c11 -Iinclude "$test_source" source/{managed_runtime,async_runtime,storage,contiguous_write,file_optimize,verified_copy,aram,timing,graphics_device,draw_resources,graphics_gx,performance}.c source/model*.c -lm -o "$output"
