# GameCube Ninja assets

TexelDolphin reads model, texture and motion data locally. Extract ZIPs and select the related files together with **Ctrl+O**, or drag a folder onto the editor. Start with one BML or a model and its matching texture and motion files. The editor opens the first model in **Assets**. Choose **Add files** or **Folder** to extend the current library. Dragging sources onto this tab also adds them. **Ctrl+O** opens a fresh selection. Use **Texture** or **UV Editor** for the selected mesh and **Animation** for playback, scrubbing and bone adjustments. Use **Ctrl+Shift+S** to save an editable project. Projects preserve the original selected sources, including archive members, in addition to the binding recipe and edits. Treat the project as containing all imported data.

Use **Ctrl+S** for a GLB copy. On Windows, **Ctrl+E** opens the normal DolphinDotNet export path. The bundled compiler receives embedded GLB data and writes a standard `.dndmodel`. No additional GameCube model reader is required. The exported model contains the selected scene, textures and clips, without the source archive. Source mip levels and compression are decoded for inspection. The exporter regenerates texture payloads and mip levels according to the export settings.

## Preview and export

1. Expand an archive or folder and choose a model. Larger libraries have a filename filter. Choose a GVM or GVR to view its images. Each preview shows its pixel dimensions in the upper-left corner. Select an individual image and change **Mip level** to see the dimensions of that level. Preview labels stay out of exported images.
2. In **Bindings**, choose a texture bank and motion set. Select a motion in the tree to bind just that clip. Use **Matched** to restore the motion set, or **Choose clips** to select several. The timeline switches between bound clips without changing which clips export. **FPS** controls playback and export timing. Check **import notes** for unsupported members, approximations and skipped clips.
3. For an assembly, use **+ Part** to add another model. Choose a joint, **Root** or **Shared rig**. Set its texture bank, show or hide it, or remove it. Only visible parts export. For a stage, use **Sections** to isolate one section and **Show hidden objects** to inspect flagged placements.
4. **Open in editor** transfers the preview to the Texture tab. Browsing alone keeps the existing editor document intact. Saving in Assets writes the current preview. Each project stores its active binding and assembly, along with all selected sources. Switching to another editor tab without opening the preview returns to the editor document.
5. For multiple outputs choose **Batch export**. Select the models and use **Complete models** for normal exports. For stages that exceed SDK limits try **Grouped stage sections** with 128 px textures and two mip levels. **Individual sections and parts** separates each section or part. Splitting rebuilds the source selection, so apply any per-output edits after splitting. Each stage group retains world positions. Check runtime memory separately before loading multiple groups together.
6. In batch export, **Textures** reads directly from the selected source bank. Export PNGs or use the Windows editor to compile standalone `.dndtex` files. Mipmap generation requires power-of-two dimensions. For a model containing your edited materials, use the normal model export. The browser build offers GLB and PNG downloads.

## Supported profiles

| Input | Interpretation |
| --- | --- |
| GJCM / GJTL | Big-endian GameCube hierarchy, independent GX indices, float positions and normals, RGBA colors, signed fixed UVs, triangles, strips, fans and solid or alpha groups |
| NJCM / NJTL | GameCube chunk geometry with position, normal, packed normal, diffuse and weighted vertex formats, cached polygon lists and signed strips |
| GVMH / GVRT | Named or indexed texture references, GBIX prefixes and direct I4, I8, IA4, IA8, RGB565, RGB5A3, RGBA8 and CMPR tiles |
| NJM / NMDM | Linear translation, Euler rotations in binary angle units, WXYZ quaternions and scale, with hierarchy traversal excluding NoAnimate nodes |
| PRS / BML | Overlapping copies, big- and little-endian tables, multi-sector directories, compressed and raw members, 32-byte or sector alignment and inline texture archives |
| REL | Bounded relocation fields, multiple model roots, absolute motion libraries with a table preceding the root slot |
| fmt1 / fmt2 / early untagged REL | Big-endian section transforms, static and animated placements, repeated GJ objects and recognized inline motion headers |

The importer keeps embedded textures and matching local variants together. When selecting an external bank, it prefers one that supplies all requested texture names over one that only matches the parent folder. Tied banks stay unbound. If an extracted folder lacks its textures, use **Assets → Add files** to include the GVM from the disc folder. Choose **Bindings → Textures** to override a saved selection.

Object archives can share a bank named after the archive, sometimes without the `bm_` prefix or a length suffix such as `_4m`. For named meshes, loose GVRs can be matched by filename after an optional numeric archive prefix. For numbered player material slots, select only the required GVR files in slot order. Use the batch command for deterministic ordering. The default motion rate is 30 frames per second. The reader infers 8- or 16-byte Euler records from the key data spans. The rate is a playback assumption. Confirm it for the particular source. Node names such as `Node_0` follow source traversal order and do not imply anatomical labels.

Studio and GameCube GX preview additive light layers with the source alpha or full source intensity specified by the model. The project keeps the source materials. GLB and SDK exports use ordinary alpha blending for these layers and may show darker effects.

The importer targets the **GameCube** profiles for Episodes I & II and III. A filename alone cannot establish compatibility. External palettes, PVR textures, RLC player motion data, shape morphs, external pointers, camera tracks and engine scripts are outside the verified profiles. Flagged spline motions use linear interpolation. Materials using secondary textures, special lighting, nonstandard blends and environment mapping can differ from the original. The importer combines distinct joint-local rest positions into one GLB bind point. This can change deformation. GLB copies retain up to eight influences. The preview and GameCube export use the strongest four. A manually shared skeleton requires matching parent order. Attachment transforms come from the supplied model and selected joint.

The stage reader handles visual geometry. It does not reconstruct collision data, game logic or visibility scripts. Objects with flag 0x200 are hidden by default. Stage motion pointers that do not match a supported motion are reported and the affected geometry remains at rest. SDK export bakes static transforms, combines compatible surfaces and reuses identical vertices on an export copy. The editable stage and normal GLB retain their section hierarchy. The SDK limits a package to 16 MiB, 1,024 nodes, 4,096 primitives and 256 clips. Allow extra runtime memory for the decoded model and instances.

## Batch conversion

Install the editor dependencies with `npm ci` on Node 24. Run these commands from the repository root with your own local inputs. The command uses the same scene builder, project writer and GLB exporter as the editor. The optional SDK compiler path must point to a compatible DolphinDotNet.Assets executable.

```sh
node tools/ninja.mjs --list creature.bml
node tools/ninja.mjs --out projects --all creature.bml
node tools/ninja.mjs --out models --format glb --recipe selections.json creature.bml
node tools/ninja.mjs --out models --format dndmodel --compiler ./DolphinDotNet.Assets --limit 128 --split groups area.rel area.gvm
node tools/ninja.mjs --out textures --format dndtex --compiler ./DolphinDotNet.Assets bank.gvm
```

The default output is an editable `.tdproj` for the first model. `--all` includes the other models. To select a subset, copy the desired `config` objects from `--list` into a JSON array, keeping the input paths in the same order when converting. IDs are strings scoped to that selection. The example below assumes model 0, texture bank 1, motion 2 and a rigid attachment from model 3.

```json
[
  {
    "model": "0", "texture": "1", "motions": ["2"], "fps": 30, "euler": 0,
    "parts": [{"model": "3", "texture": "1", "joint": "Node_0", "visible": true}],
    "hidden": false, "skip": []
  }
]
```

- Omitted fields use the listed defaults. Use an empty texture ID to unbind, an empty motion array to keep the bind pose and `euler` of 8 or 16 to force a key width. Set a part's joint to `root`, a node name or `shared`.
- For stages, `hidden` includes flagged objects and `skip` excludes zero-based section indices. `--split groups` bundles consecutive active sections by placement count. `--split sections` produces one output per active section or separates the base and each visible part of an assembly.
- A batch can include up to 128 model outputs. The tool refuses to overwrite an existing output, reports individual failures and exits with an error if any job fails. Check warnings for missing textures or skipped clips. Projects embed all selected source files, even for split exports.
- SDK model defaults are `--limit 256 --mips 2`. Standalone `.dndtex` output uses the original dimensions with a generated mip chain. Use `--mips 1` for only the top level. Exporting a texture-only scene through the editor produces textured planes.

## Verification

A private Episodes I & II Plus sample was used for local compatibility testing. Coverage included creature archives, player parts, items, town NPCs and stage geometry. Some sources lack an unambiguous texture pairing or contain only a hierarchy. Some stages need multiple packages. Episode III coverage is based on format references and synthetic fixtures. Retail Episode III files and console playback remain unverified.

Run `npm test` with Node 24. Tests generate original binary fixtures, including broken offsets, a cyclic hierarchy, weighted strips, motion libraries, a compressed archive and an animated stage. No game files are included.

After `npm run build`, run `python3 tests/ninja.py` with Python Playwright and Chromium. Set `CHROMIUM` to override the browser path. Supply the executable path to a built DolphinDotNet.Assets tool as the first argument to also compile the captured Windows export requests. This exercises the editor through a simulated WebView bridge. It does not establish visual parity with retail assets or console performance.

## Format references

- [DolphinDotNet GJ and motion reader](https://github.com/capz/DolphinDotNet/blob/061f9f33102c7d8d0ca7ed6b3075839136eef2f8/source/model_source.c) and [Episode III profiles](https://github.com/capz/DolphinDotNet/blob/061f9f33102c7d8d0ca7ed6b3075839136eef2f8/source/model_pso_ep3.inc)
- [PSO Ultimate Importer](https://github.com/theanine3D/pso_ultimate_importer/blob/9b5f5eca1a466c2a1be16d61eed9802997e89367/__init__.py) for stage layout and REL pointer conventions
- [SA3D.Modeling](https://github.com/X-Hax/SA3D.Modeling/tree/6e48cd1678ff7ffc0f6752de64f6ccb7bc3ad12c/src/SA3D.Modeling/Mesh/Ginja) for Ginja material parameter bits

