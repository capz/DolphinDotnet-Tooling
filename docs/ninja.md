# GameCube Ninja assets

TexelDolphin reads model, texture and motion data locally. Open the related files together with **Ctrl+O** or drag a folder onto the editor. Use **Texture** or **UV Editor** for the selected mesh and **Animation** for playback, scrubbing and bone adjustments. Use **Ctrl+Shift+S** to save an editable project. Projects preserve the original selected sources, including archive members, in addition to the binding recipe and edits. Treat the project as containing all imported data.

Use **Ctrl+S** for a GLB copy. On Windows, **Ctrl+E** opens the normal DolphinDotNet export path. The bundled compiler receives embedded GLB data and writes a standard `.dndmodel`. No additional GameCube model reader is required. The exported model contains the selected scene, textures and clips, without the source archive. Source mip levels and compression are decoded for inspection. The exporter regenerates texture payloads and mip levels according to the export settings.

## Supported profiles

| Input | Interpretation |
| --- | --- |
| GJCM / GJTL | Big-endian GameCube hierarchy, independent GX indices, float positions and normals, RGBA colors, signed fixed UVs, triangles, strips, fans and solid or alpha groups |
| NJCM / NJTL | GameCube chunk geometry with position, normal, packed normal, diffuse and weighted vertex formats, cached polygon lists and signed strips |
| GVMH / GVRT | Named or indexed texture references, GBIX prefixes and direct I4, I8, IA4, IA8, RGB565, RGB5A3, RGBA8 and CMPR tiles |
| NJM / NMDM | Linear translation, Euler rotations in binary angle units, WXYZ quaternions and scale, with hierarchy traversal excluding NoAnimate nodes |
| PRS / BML | Overlapping copies, big-endian member table, 0x800 first payload, 32-byte alignment, inline texture archives |
| REL | Bounded relocation fields, multiple model roots, absolute motion libraries with a table preceding the root slot |
| fmt2 | Experimental big-endian section transforms, 16-byte static and 32-byte animated placements, repeated GJ objects and recognized inline motion headers |

Associations favor inline textures, a matching stem or texture name list, then an unambiguous archive. Ambiguous maps are left unresolved. The default motion rate is 30 frames per second with 16-byte Euler keys. The rate is a playback assumption. Confirm it for the particular source. Node names such as `Node_0` follow source traversal order and do not imply anatomical labels.

The importer targets the **GameCube** profiles for Episodes I & II and III. A filename alone cannot establish compatibility. Paletted textures, external pointers, non-skeletal camera tracks, spline interpolation, and arbitrary engine-specific stage scripts are outside the verified profiles. Materials using secondary textures, special lighting, nonstandard blends and environment mapping can differ from the original. A weighted vertex needs a common bind position and at most four contributions. A manually shared skeleton requires matching parent order. Attachment transforms come from the supplied model and selected joint.

The stage reader handles visual geometry. It does not reconstruct collision data, game logic or visibility scripts. Objects with flag 0x200 are hidden by default. Stage motion pointers that do not match a supported motion are reported and the affected geometry remains at rest. The SDK limits a package to 1,024 nodes and 256 animation clips. Limit the selection for large stages.

## Verification

Run `npm test` with Node 24. Tests generate original binary fixtures, including broken offsets, a cyclic hierarchy, weighted strips, motion libraries, a compressed archive and an animated stage. No game files are included.

After `npm run build`, run `python3 tests/ninja.py` with Python Playwright and Chromium. Set `CHROMIUM` to override the browser path. Supply the executable path to a built DolphinDotNet.Assets tool as the first argument to also compile the captured Windows export requests. This exercises the editor through a simulated WebView bridge. It does not establish visual parity with retail assets or console performance.

## Format references

- [DolphinDotNet GJ and motion reader](https://github.com/capz/DolphinDotNet/blob/061f9f33102c7d8d0ca7ed6b3075839136eef2f8/source/model_source.c) and [Episode III profiles](https://github.com/capz/DolphinDotNet/blob/061f9f33102c7d8d0ca7ed6b3075839136eef2f8/source/model_pso_ep3.inc)
- [PSO Ultimate Importer](https://github.com/theanine3D/pso_ultimate_importer/blob/9b5f5eca1a466c2a1be16d61eed9802997e89367/__init__.py) for stage layout and REL pointer conventions
- [SA3D.Modeling](https://github.com/X-Hax/SA3D.Modeling/tree/6e48cd1678ff7ffc0f6752de64f6ccb7bc3ad12c/src/SA3D.Modeling/Mesh/Ginja) for Ginja material parameter bits

