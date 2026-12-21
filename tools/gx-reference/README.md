# Repeat the Dolphin comparison

This developer harness runs one isolated villager in Dolphin. It uses the SDK's own model parser, pose evaluation, GX draw code and presentation. Service stubs in `reference.c` replace the managed runtime and peripheral services. There is no dependency on Dolphin, Python or a console SDK in the editor.

1. Use a single-LOD villager in its rest pose. Export its `.dndmodel` with a 128 px texture cap, two mip levels and Approximate PBR off. Use the same input GLB in the editor. For a tint comparison, put the test color in approved slot 2 on the exported model. Use a source GLB without separate mesh eyes for measurement. The game draws eyes in a separate pass.
2. Build the [DolphinDotNet](https://github.com/capz/DolphinDotNet/tree/499c298) EXI and VIDEO overlay using its `scripts/build_exi_overlay.sh` in the matching libogc2 toolchain. This assumes a sibling SDK checkout, a populated SDK build directory and an empty reference output directory. From TexelDolphin's root run the following commands with your model path.

```bash
ref=$(mktemp -d)
cp /path/to/Wolf.dndmodel "$ref/model.dndmodel"
cp -r ../DolphinDotNet/build/exi-overlay "$ref/"
docker run --rm --network none --user "$(id -u):$(id -g)" \
  -v "$PWD/../DolphinDotNet:/sdk:ro" -v "$PWD/tools/gx-reference:/ref:ro" \
  -v "$ref:/build" -w /build \
  ghcr.io/extremscorner/libogc2@sha256:13bb658d3f18903816617223f5d7c6f776d3db3ea806aae67f8d35a7a69d4c85 \
  bash /ref/build.sh
python3 ../DolphinDotNet/scripts/dol_sections.py --pad "$ref/reference.dol"
```

3. Open `reference.dol` in Dolphin at 1× native resolution with anti-aliasing off, original texture filtering, no overlays and a 640 × 480 display area. The scene cycles every 120 frames. Capture lossless PNGs when the OSREPORT log shows `TEXEL FRAME <camera> <slot>`. Camera 0 is the fitted 26° close-up and camera 1 is the 53.54° game lens. Slot 0 is Original. Slot 2 runs only if present. For window grabs check that the client origin really is (0, 0) in the capture area.
4. With Chromium, Python Playwright, NumPy, Pillow and SciPy installed, capture the same GLB in the editor. Match the color and strength to slot 2, or omit both tint arguments for an untinted model. The script sizes the viewport and reads its WebGL buffer. It also checks that Studio returns to the original frame.

```bash
npm ci
npm run build
python3 tools/gx-reference/capture.py /path/to/Wolf.glb "$ref" --tint '#A292E6' --strength 35
python3 tools/gx-reference/compare.py /path/to/dolphin-close.png "$ref/Wolf-0-0.png" --studio "$ref/Wolf-studio.png"
python3 tools/gx-reference/compare.py /path/to/dolphin-game-tint.png "$ref/Wolf-1-2.png"
```

To check the [published measurements](../../docs/gx-preview/README.md) directly, run the following from the repository root.

```bash
for frame in docs/gx-preview/*-dolphin.png; do
  python3 tools/gx-reference/compare.py "$frame" "${frame%-dolphin.png}-editor.png"
done
```

The foreground mask assumes the calibration backdrop and no model pixels in the bottom-left 128 × 128 orientation widget. Use a different mask for full game captures or unusually wide models.
