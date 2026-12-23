"""Compile the pinned DolphinDotNet readers for Echo's sandboxed WebView."""
from pathlib import Path
import os
import subprocess
import sys

here = Path(__file__).resolve().parent
sdk = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else here.parents[1] / 'DolphinDotNet'
subprocess.run([
    os.environ.get('ZIG', 'zig'), 'cc', '-target', 'wasm32-wasi', '-mexec-model=reactor',
    '-Oz', '-std=c11', '-I', sdk / 'include', '-I', sdk / 'source',
    here / 'codec.c', '-o', here / 'codec.wasm',
], check=True)
