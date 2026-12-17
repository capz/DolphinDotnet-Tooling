#!/usr/bin/env bash
# Run after npm ci with .NET 8 on PATH. Pass the DolphinDotNet checkout as argument one.
set -eu
cd "$(dirname "$0")/.."
sdk="$(realpath "${1:-../DolphinDotNet}")"
out="$PWD/release/TexelDolphin"
npm run build
dotnet publish "$sdk/tools/DolphinDotNet.Assets/DolphinDotNet.Assets.csproj" -m:1 -c Release -r win-x64 --self-contained true --artifacts-path "$PWD/release/dnd" -o "$out" -p:NuGetAudit=false -p:UseSharedCompilation=false
dotnet publish windows/TexelDolphin.csproj -m:1 -c Release -r win-x64 --self-contained true -o "$out" -p:NuGetAudit=false -p:UseSharedCompilation=false
cp "$sdk/LICENSE" "$out/DolphinDotNet-LICENSE.txt"
python3 tools/notices.py
python3 tools/portable.py
