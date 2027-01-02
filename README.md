# Texel GX

[Echo](echo/README.md) is the companion Windows editor for DolphinDotNet sound banks and interactive arrangements. [Download either editor](https://github.com/capz/DolphinDotnet-Tooling/releases/latest).

Texel GX is a Windows x64 editor for UV maps and embedded textures, with native model export for the DolphinDotNet GameCube SDK. The Windows build includes the DolphinDotNet asset compiler.
It supports adaptive texture resolution using the Texture optimizer, blends otherwise visible seams of down-rezzed model material, manual UV adjustment and LoD output comparison while editing. This facilitates making the output of model generation AI into a resource constrained platform like the Nintendo Gamecube and getting the most quality out of it (something that current tooling and agents are not able to do).

[GameCube Ninja import](docs/ninja.md) covers supported Phantasy Star Online Episodes I & II and III model, texture, animation, archive and stage profiles. Use **Assets** to browse archives, bind textures and motion clips, assemble models, preview stages and batch export GLB, PNG, `.dndmodel` or `.dndtex` files. The guide also includes batch commands and compatibility limits.

## Start

Texel GX was previously called TexelDolphin. Existing `.tdproj` files open directly, with no conversion required.

1. Download the `TexelGX-<version>-win-x64.exe` asset from [GitHub Releases](https://github.com/capz/DolphinDotnet-Tooling/releases/latest) and run it on Windows 10 or 11 x64. The unsigned executable extracts its bundled files on first launch. If using the development ZIP instead, extract the whole folder and launch `TexelGX.exe` inside it.
2. The package includes .NET 8. It needs a working WebGL 2 driver and the [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), normally present on current Windows. Use a display of at least 960 × 660 logical pixels.
3. Try the radio, then press Ctrl+O or drop your own GLB, FBX or GameCube assets. Include referenced PNG or JPEG files in the same selection for an FBX with external textures. Use unique filenames.
4. Press **Ctrl+Shift+S** to save an editable project, **Ctrl+S** to save a GLB copy or **Ctrl+E** to export one file per level. Keep your original model for authoring features that GLB may omit.

## Save and resume a project

[![Save project in the File menu while painting the radio](docs/project-menu.png)](docs/project-menu.png)

1. Click **Save project** in the toolbar or choose **File → Save project…**. You can save while assigning priorities, before applying a preview, or after **Apply optimization**. Choose a filename ending in `.tdproj`.
2. Choose **File → Open project…**, press **Ctrl+O** or drop the `.tdproj` file into Texel GX by itself. A draft opens in **Optimize** with the saved level, priority overlay, tool, brush size, preview mode, linked or independent marks and atlas settings. **Cancel** returns to the model as it was before that draft.
3. If you saved after applying, the project reopens with the baked textures and UVs. Select **Optimize** to adjust your priorities on the original high-resolution source. If you edit UVs or textures after applying, the next optimization starts from that edited result and keeps the marks for the corresponding faces.

[Reopened radio with two painted priorities](docs/project-resume.png) · [Restored polygon override on LOD 2](docs/project-draft.png) · [Compact window](docs/project-compact.png)

Each project includes the imported GLB or FBX, any referenced external texture files, UV and image edits, and separate priority marks for each LOD. Projects can be large and contain the original asset, so share them with the same care as the source model. The built-in radio uses the sample bundled with the editor. Texel GX checks file integrity and mesh and triangle counts before replacing the current document.

Undo history starts fresh when you reopen. Apply or cancel any pending Feather brush blend before saving. GLB and DolphinDotNet exports contain the finished model only. Keep the project to edit the priorities again.

## Preview a villager in game lighting

Use the menu beside **LOD** in any 3D viewport. **Studio** keeps the original editor lighting. **GameCube GX** previews DolphinDotNet's texture and lighting stages. **AnimalTown** adds time of day, automatic or manual texture limits, and a **Game camera** button that renders at 640 × 480. Click **Frame model** to return to the selected lens's starting view.

In **LOD Compare**, pick a different mode on each side and keep **Link cameras** on to compare the same angle. The preview controls leave your model, optimizer settings and export options unchanged. See [the six-frame comparison with Dolphin](docs/gx-preview/README.md) for measurements, screenshots and limits.

## Tools

- **LOD Compare** shows a reference on the left and the editable level on the right. Pick the right viewport's LOD using the filmstrip. Toggle camera linking, wireframe or drag mode independently. Left drag orbits, right drag pans and the wheel zooms. The bottom slider scales the preview distance relative to the starting view. It does not configure game switching distances.
- **Texture** lets you select a mesh by clicking the model or choosing a name. Choose a material and map. Set dimensions, check aspect lock, choose Smooth or Nearest and click Apply resize. Linked edits affect all meshes that reference that texture in the same map slot. Disable the switch to edit just this mesh. Save PNG extracts the selected image. Replace image accepts PNG, JPEG or WebP.
- **UV Editor** works on an existing UV set. Select a vertex, edge, polygon or island and drag. Shift-click to add to the selection. Right-drag pans the atlas. Scroll zooms. Select all enables whole-map transforms. Use the U and V controls to nudge by pixels. Positive V follows the source UV convention.
- **Optimize** assigns more of a 256, 128, 64 or 32 px atlas to the parts of a model you want to keep sharp. Paint priorities on the source, preview every level and apply all UV and image changes together.
- **Animation** plays imported clips, shows the skeleton and lets you adjust bones. You can also edit joints in the rest pose on a rig without clips.
- **Printing Tools** creates a separate static print draft of the selected LOD, checks mesh topology, previews conservative repairs, and exports STL or 3MF at a physical scale.
- **Eyes** previews AnimalTown’s 22 animated eye meshes on a rigged villager. You can place each eye, choose allowed presets and set the in-game default.
- **Drag texture in 3D** is available in **UV Editor** in Polygon and Island modes. Turn it on and left-drag a detail directly on the model. The texture follows the pointer while the UV outline moves the opposite way on the atlas. Shift-click to add polygons or islands on the same mesh and drag any one of them to move the group. Enable **Snap to pixels** for whole-pixel steps.
- **Polygon and island transforms** use the center of the initial selection bounds. Drag any corner to scale both axes uniformly. Drag the circular handle to rotate clockwise or counterclockwise. Hold Shift while rotating for 15° increments. Selected faces or islands move, scale and rotate together. The 3D view updates while you drag. Escape cancels a drag.
- **Exact values** are available under Transform in Island mode. Type a positive percentage in Uniform scale or degrees in Rotation and press Enter. Positive angles turn clockwise in the atlas. The values refer to the current selection. Enter 100% and 0° to restore the starting size and orientation while keeping any translation. Selecting a different set establishes a new starting point. Use Ctrl+Z and Ctrl+Y to undo or redo edits. Each drag counts as one of up to 25 commands per open document.
- **Stitch edge** aligns the endpoints of a split edge with its matching edge. Choose Edge and click the split you want to move. Inspect the result, especially on mirrored or overlapping charts.
- **Smart seam correction** is on by default for **Base color → Smooth**. Click **Apply resize** to blend matching UV borders and see the corrected edge count. The algorithm runs locally without AI. It leaves UVs fixed. Turn it off to preserve subtle painted borders. Nearest and other map types bypass correction.
- **Seam padding** copies edge colors into unused pixels before smooth downsizing and after resizing. For tightly packed atlases, inspect the result at multiple distances. For transformed or repeating UVs outside the atlas disable padding. The tool preserves normalized UVs when resizing. It does not repaint textures to follow moved islands or reconnect broken normals. Changing coordinates can introduce new seams. Save a full-size copy before reducing images and resize from that master each time.
- **DolphinDotNet** creates a new folder for the successful `.dndmodel` files and `Export.txt`. Choose 256 px and two mip levels as a starting point for props. Check the report for the package and texture memory estimate. If the material uses unsupported PBR effects, inspect the effect of diffuse approximation in game before accepting it. It may discard normal and metallic shading.
- **glTF 2.0** writes embedded GLB. The export panel creates one GLB per LOD, zipped together for multiple levels. If preparation fails for a level, the ZIP contains the successful levels and the dialog lists the errors. File → Save GLB copy keeps all variants in a single document at their edited sizes. Some viewers show these groups simultaneously. The editor does not write FBX.

### Prepare a model for 3D printing

1. Open a model and select **Printing Tools**. Choose a source LOD, target height in millimeters, nozzle diameter and print volume. A static draft is made from the chosen level and its mesh transforms; the source model, UVs and textures remain unchanged.
2. Select **Issues** or click a diagnostic row to highlight detected defects. The report checks geometric edges, winding, closed-shell volume, duplicate and degenerate faces, and connected shells. The thin-component check uses the smallest shell envelope dimension compared with the nozzle diameter; it does not measure local wall thickness.
3. Choose repair options and click **Preview repairs**. Review the result before clicking **Apply repairs** or **Discard preview**. Vertex welding and face cleanup operate within each original mesh part; optional hole caps are limited to small convex planar boundaries up to 10 mm. Use Undo and Redo for applied repairs or material changes.
4. Choose solid colors for the imported materials. Reuse colors for multi-material printing. This does not turn painted texture details into separate printable volumes.
5. Export **3MF** with millimeter coordinates and base-material colors, or binary **STL** for geometry only. Output is aligned to Z-up with the lowest point on the bed; blocking topology defects, pending repair previews and oversized models prevent export.

Print drafts and settings are kept in memory per source and LOD while editing. Source changes invalidate the drafts. They are not included in .tdproj files, so export before closing or modifying the source. These tools do not perform boolean solid unions, self-intersection detection, local wall-thickness analysis, support generation or slicing; inspect every mesh and material assignment in your slicer before printing. 3MF colors use the standard base-material representation, not a particular printer's filament/profile metadata.


### Fit AnimalTown villager eyes

1. Open a rigged villager and select **Eyes**. Check **Face fit** first. This identifies the villager in AnimalTown, selects its stock attachment and resets placement and approvals when changed. Choose it manually for a renamed file.
2. Click a preset to preview it. Use **+** to add it to **Approved presets**. Drag rows to reorder, or click a row’s grip to move it to the top. The grip also accepts the up and down arrow keys. The first entry is the default when no approved choice is known. A preview alone never changes that list.
3. Drag inside an eye ring to position it. In **Front**, dragging changes spacing and height. In **Side**, it changes depth and height. Drag a white handle to resize. Turn off **Mirror eyes** to edit each side separately. Dimensions use thousandths of the model height. **Reset placement** keeps the approved list.
4. Choose a clip and press **Play** to check motion. Use **Blink**, **Gaze** and **Show original** to inspect the fit. Some villagers have no clips. In **Surface & fur cover**, adjust the optional second joint, its weight and the colored patch covering the original painted eyes. Check the profile from several angles for clipping.
5. Save a **.tdproj** for later editing. After an edit, the profile also travels with GLB copies and each Windows **DolphinDotNet** export. The game draws the eyes separately. A standard GLB viewer will only show the original model.

**Animation** shows the first approved preset at its saved placement. The eyes follow the rig during playback, timeline scrubbing and bone edits, even with **Show bones** off. Use **Eyes** to change the default, try a different gaze or preview a blink. [See the Walking clip with assigned eyes](docs/animation-eyes.png).

**LOD Compare** and **Optimize** show the first approved preset at its saved placement in both 3D views, the **All LODs** grid and the thumbnail strips. Move a different preset to the top in **Eyes** to compare it across levels. The eye mesh stays sharp as the body texture shrinks. You can paint priority on the face through the eyes. The atlas and exported mesh geometry are unchanged. Models without an assigned profile keep their original appearance.

To apply a profile, run this from an [AnimalTown checkout](https://github.com/capz/AnimalTown/pull/267) with eye support, substituting your exported path.

```sh
dotnet run --project tools/AnimalTown.Tools -c Release -- model-eyes . "/path/to/Wolf_edited.dndmodel"
```

For Wolf, this writes `assets/models/villagers/eyes/wolf.eyes`. Include that file in the next game build. The cooker rebinds the joints by name and embeds the profile in the game’s normalized models, preserving its animation, winding, LODs and texture streaming. Remove the override and rebuild to restore the stock fit. There is no live connection to a running game.

The preset IDs, face patches, joint fits, polygon shapes and colors come from [AnimalTown’s eye study](https://github.com/capz/AnimalTown/commit/a8662d031e8f2c55a336e808c07c7756c125ed68). Regenerate the tables with `python3 tools/eye_catalog.py ../AnimalTown` from Texel GX. The project stores the editable profile. GLB stores the 96-byte ATEY v1 record in `asset.extras.animalTownEyes` as base64. The packaged compiler places it after the aligned model sections. Models without eye edits keep their existing format.

### Prepare rigid villagers for GX

The [GX rig guide](docs/gx-rig.md) covers the conversion tool, editing the
bone mapping, correcting individual faces and inspecting color-coded GLBs
on the Animation timeline. Export 10, 5 and 1 joint models for Hypercube
with one full-weight influence per vertex. A version 6 project retains
the original skin and editable conversion settings. Ordinary GLB saves
and LOD exports keep their existing skinning workflow.

### Preview animations and adjust bones

1. Open a rigged GLB or FBX and select **Animation**. Pick a level in the viewport and a clip below it. Press **Play**, drag the timeline, or step by 1/30 second with the arrow buttons. Use **Loop** and the speed menu to inspect a problem in slow motion. Choose **Rest pose** to stop sampling the clip.
2. Enable **Show bones**. Click a joint in the viewport or a name in **Skeleton** to pause and select it. Orbit with Alt + left drag, pan with right drag and zoom with the wheel.
3. Use **Pose offset** to correct a position or rotation throughout **Current clip** or across **All clips**. An all-clips offset also changes the default pose. Drag a colored arrow to move, drag a ring to rotate, or type exact values and press Enter. Positions use the parent’s local units. Rotations use degrees about the bone’s local axes. Both offsets can apply to the same bone.
4. Choose **Joint pivot** to move a bend point. This switches to the rest pose and adjusts the skin binding and child origins so the resting mesh stays in place. Play the clip again to check the bend. These controls preserve skin weights. Use a rigging tool for weight painting or constraints.
5. Press Escape during a drag to cancel it. Ctrl+Z and Ctrl+Y undo and redo changes. **Reset bone** clears that joint’s pivot and offsets across all clips. A shared skeleton affects every level that uses it.

**Ctrl+Shift+S** keeps the adjustments editable. Saving from **Animation** also remembers the current clip, paused position, selected bone and controls. Projects with rig edits or the Animation workspace use project format 2 and work with Texel GX and TexelDolphin 0.10.0 or later. Existing format 1 projects still open.

**Ctrl+S** writes a GLB with the corrected transforms, animation keys and skin binding. Use **LOD Compare** to export individual GLBs or compile DolphinDotNet models. Scrubbing only previews a pose and never replaces an animation with a still frame. FBX is an import format.

### GLB models with extra bone weights

Open the original GLB or its project and export as usual. If a mesh includes `JOINTS_1` and `WEIGHTS_1` or further sets, Texel GX combines repeated influences of the same bone, keeps the four strongest per vertex and normalizes their weights for preview and DolphinDotNet export. This works with either setting of **Approximate PBR**. The skeleton and animation clips stay intact.

The original weight sets stay available in GLB copies and projects. For each converted LOD, `Export.txt` reports the highest percentage of weight discarded on any one vertex. The percentage measures weight loss. Actual movement depends on the pose. Check bends in **Animation** if the value is high.

### Choose which LODs to export

In **LOD Compare → LODs to export**, check the filenames you want. **All** selects every level, **None** clears the list and **Current** selects only the level in the right viewport. Changing the preview or switching between DolphinDotNet and glTF keeps your choices. Opening a model or applying a new optimization selects all levels again.

Leave **Approximate PBR** off to use native GX materials. The packaged compiler writes DNDM v3 for both simple diffuse materials and compatible Emission and Occlusion maps. Use a v3-capable DolphinDotNet runtime. Maps on one material must use matching UVs and transforms. If a level requires normal mapping or metallic/roughness effects, bake those effects or retry that level with **Approximate PBR** on to accept diffuse shading.

### Find your exported models

After **Apply optimization**, go to **LOD Compare**, choose **DolphinDotNet** and click **Export**. Choose a parent directory. Texel GX creates a timestamped subfolder inside it. The results stay on screen until you close them. Click **Open output folder** to go straight to the files.

[![Two levels saved and a third rejected by the compiler](docs/export-partial.png)](docs/export-partial.png)

Each selected LOD is attempted independently. If LOD 1 fails, LODs 0, 2 and 3 can still save under their original numbers. The dialog and `Export.txt` list the failed file and its error. If every level fails, the dialog lists the errors and no new folder is created. To retry one level, select it in the right viewport, click **Current** and export again. Earlier export folders remain unchanged.

A warning about how much Critical detail fits at 32 px describes texture quality. You can apply the preview and export that level. If **Apply optimization** is disabled because regions cannot fit, increase the texture size, reduce **Critical minimum** or protect fewer regions.

[Failed middle LOD with a successful 32 px level](docs/export-middle.png) · [All selected levels failed](docs/export-failed.png) · [Compact window](docs/export-compact.png)

### Optimize textures for small LODs

[![Radio with the tuning dial marked Critical and a side panel marked Low](docs/optimizer-radio.png)](docs/optimizer-radio.png)

[Repacked atlas](docs/optimizer-atlas.png) · [Four texture LODs](docs/optimizer-four.png) · [32 px override](docs/optimizer-small.png) · [Compact window](docs/optimizer-compact.png)

1. Open a GLB or FBX with textures and select **Optimize**. Authored levels keep their mesh detail. A single-level input gets four texture variants with the same geometry. The first four sizes default to 256, 128, 64 and 32 px. Additional levels start at 32 px. Change any size below its thumbnail.
2. Choose **Island**, **Polygon** or **Brush**. Choose **Critical** for a face, logo or dial. Click on the left model, or drag with Brush to mark connected triangles. Assign **High** to secondary details, **Low** or **Minimal** to less visible surfaces and **Normal** to clear a mark. Alt + left drag orbits, right drag pans and the wheel zooms.
3. Keep **Link priorities** on to transfer new strokes between levels. For different geometry the editor uses nearby surfaces facing the same way. Check each result, especially around thin parts or details that disappear at a distance. Turn linking off to override only the selected level.
4. Compare the **Model** with the source, use **Atlas** to inspect the actual pixels and priority outlines, or choose **All LODs** to see all outputs together. The texture budget sums RGBA8 image sizes before mipmaps. The bar shows the selected level's packed area, excluding padding. For one image per level the four default sizes total 340 KiB. Multiple maps and separate materials can require more.
5. **Critical minimum** reserves the long side of each protected region in pixels. The packer first tries to keep source resolution. If a region must shrink, check the lowest retained linear resolution reported and confirm before applying. If the minimum cannot fit, increase the size, lower the minimum or protect fewer areas. **Fix seams** blends small opaque color differences on Base color and Emission. Padding stays active independently.
6. During preview, Ctrl+Z and Ctrl+Y step through strokes and settings. **Cancel** discards the preview. **Apply optimization** updates all levels as one undoable edit and opens LOD Compare. Ctrl+S embeds all levels in a GLB. Use **LODs to export** for separate files. Leave the DolphinDotNet limit at 256 px and check the mip count so compilation preserves the intended sizes.

Each level uses its own original images. [Save a project](#save-and-resume-a-project) to keep the master and priorities available across sessions.

The optimizer requires untransformed texture coordinates inside 0–1. It packs connected triangles of equal priority into pixel-aligned rectangles. It can combine compatible charts and identical solid samples, and groups lower-priority patches when space is tight. Solid samples need only one texel. Rectangles keep their orientation for normal maps. Maps on the same UV set move together, with separate layouts for independent UV channels or texture sets. Padding is two pixels at 128 and 256 px and one at 32 and 64 px. Check fine details and contrast at game distance. The optimizer does not simplify geometry. Splitting shared vertices can increase vertex count, including beyond DolphinDotNet's 65,535 vertex limit per primitive.

### Auto-fix seams in the UV Editor

[Vertex](docs/uv-emission-vertex.png) · [Edge](docs/uv-emission-edge.png) · [Polygon](docs/uv-emission-polygon.png) · [Island](docs/uv-emission-island.png) · [Corrected seam](docs/uv-corrected.png)

1. Select the mesh and material. Choose **Base color** or **Emission** under **Map** and leave **UV set** on **From map**.
2. Select **Vertex**, **Edge**, **Polygon** or **Island**. Turn on **Auto-fix seams**. It starts off for each file.
3. Drag the selection or use **Transform**. The 3D view previews the UV edit live. When you release the pointer or commit a value, Texel GX blends small color differences along affected split edges and reports how many pairs it corrected. **Ctrl+Z** reverses both changes together.

**Only seeing Emission?** This means the editor loaded no Base color image for that material. The material may use a solid base color. If the FBX references external images, include them when opening the model. You can edit Emission directly. To supply a separate image, choose [**Texture → Map → Base color (empty) → Add image**](docs/uv-add-base.png) and select a PNG, JPEG or WebP. This keeps the existing Emission image.

The UV edit affects all maps that use those coordinates. Auto-fix changes pixels only in the selected color map and makes a local copy for the edited mesh, leaving linked meshes and LODs alone. The Feather brush and Smart seam correction during resize still use Base color.

The editor pairs edges by their 3D endpoints on the same material. For vertices, edges and islands it checks split edges with at least one moved UV endpoint. For polygons it checks the boundary between selected and unselected faces. It blends in linear light and tapers the correction over 1/32 of the shorter texture dimension, with a radius of 4 to 24 pixels per side. It can extend the new edge colors up to two pixels into empty opaque gutters. Further adjustments of the same selection start from the original texture to avoid leaving color trails.

Use one untransformed atlas up to 16 megapixels and UVs inside 0–1. Overlaps, transparent pixels, large color jumps and ambiguous edges are skipped. A count of zero means no eligible pairs needed correction. Auto-fix cannot realign misplaced artwork, repair shading normals or reconnect the UVs. To join UV edges use **Stitch edge**.

### Editing individual polygons

[One face selected](docs/polygon-selected.png) · [Two faces with Auto-fix enabled](docs/polygon-group.png) · [Compact window](docs/polygon-compact.png)

Choose **UV Editor → Polygon** and click a face on the model or the UV map. The lavender highlight follows the same face in both views. GLB and FBX imports expose triangles. Shift-click adjacent triangles to work on a larger region. Click empty space on the atlas to clear the selection.

Drag the selection, use the transform handles or enter exact values. Selection alone leaves the file unchanged. When an edit needs independent UVs, the editor duplicates just the corners shared with unselected faces. The mesh shape and neighboring UVs stay fixed. This can increase vertex count and introduce a UV split.

| Same UV move with Auto-fix off | With Auto-fix on |
| --- | --- |
| [![Panel before border correction](docs/polygon-before.png)](docs/polygon-before.png) | [![Panel after border correction](docs/polygon-after.png)](docs/polygon-after.png) |

On this 512 × 512 test panel, moving the right two triangles 16 pixels exposes a color step. Auto-fix reduces the largest RGB channel difference at the center from 24 to 0 out of 255. The deliberate stripe stays intact.

### Feathering a color transition in 3D

[Edge blend](docs/feather-edge.png) · [After applying](docs/feather-edge-applied.png) · [Pick two regions](docs/feather-pick.png) · [Shared FBX texture](docs/feather-linked.png)

Use **Texture → Feather brush** when the artwork lines up but a color change still reveals the join. Select **Emission** or **Base color** on the mesh. An Emission-only model needs no additional image. The brush edits just the chosen texture at its current resolution and leaves the UVs in place. All processing happens locally without AI.

1. Choose a mode.
   - **Edge** opens by default. Hover over the join in 3D until the edge lights up in lavender. Click once to sample both sides along the entire edge and preview the blend. The texture preview shows where each side lands. Clicking another edge replaces the preview. Apply first to keep the current blend.
   - **Two regions** uses a patch on each side of the join in 3D. Pick away from outlines, highlights and decals. Click a swatch to sample that side again before painting. **Both sides** meets in the middle. **Match A to B** keeps B as the reference. **Match B to A** keeps A as the reference.
   - **[Pick color](docs/feather-picked-color.png)** lets you click one opaque pixel in **Texture preview**. The crosshair marks the pixel and the swatch shows its exact hex color. **Sample texture** picks again and recolors all preview strokes. Apply the first color before painting with another.
2. In **Two regions** or **Pick color**, left-drag along the join. Within a single UV island, follow the color transition. Between two islands, the brush follows their shared model edge. The two half circles in the texture preview show where the stroke lands. Alt + left drag orbits, right drag pans and the wheel zooms.
3. Set **Radius** in texture pixels (2–128, default 24) and **Strength** (1–100%, default 100% for Edge and 80% for manual painting). Use **Show original** to compare in both views.
4. By default, only the selected mesh gets a new texture. If other meshes or LODs share it, enable **All linked meshes** to update those too. **Apply blend** commits the preview in one undoable edit. **Cancel** discards it.

Esc cancels an active stroke. Ctrl+Z and Ctrl+Y step through the most recent 25 edge selections or preview strokes. Older manual strokes keep their painted footprint. After applying, Ctrl+Z restores the original texture and mesh links. Apply or cancel before changing tools, switching LODs or saving.

Use one mesh and one untransformed atlas with UVs in 0–1 and at most 16 megapixels. **Edge** needs exactly two adjacent faces using the selected texture. It works across split or continuous UVs. Turn on wireframe or zoom in to locate a small edge.

All modes skip overlapping and partially or fully transparent texels. **Edge** and **Two regions** protect strongly contrasting markings. **Pick color** can paint over them, so use a smaller radius around fine detail. The brush cannot fix lighting or normal discontinuities. See the [brush design and verification notes](docs/feather-brush.md) for how it handles split UVs and texture detail.

### Checking a resized seam

[Texture inspector](docs/texture.png) · [Padding alone](docs/seam-before.png) · [Padding and smart correction](docs/seam-after.png)

The test panel shrinks from 512 × 512 to 64 × 64. Look at the vertical line through the teal surface and the two-tone stripe near the bottom. The largest RGB channel difference at the center drops from 51 to 0 out of 255. The painted stripe keeps its 224-point contrast.

The editor pairs edges within each mesh when two triangles share 3D endpoints in opposite order, use the same material and split in UV space. It samples just inside each face. Both pixels must be opaque. A channel difference above 32 in the source or 64 after resizing protects the pair from blending. The editor averages compatible colors in linear light across linked meshes, then applies the optional padding. Ctrl+Z reverses the whole resize.

Correction needs an untransformed atlas with UVs inside 0–1 and a source up to 16 megapixels. Check overlapping charts, tiny triangles and shading discontinuities manually. For DolphinDotNet, apply the resize at the intended output size before exporting. A smaller export limit or later mip generation can introduce new seams.

### Editing a UV island

[Selected island](docs/uv.png) · [75% scale and 30° rotation](docs/uv-transformed.png) · [Compact window](docs/uv-compact.png)

[Before dragging the grille in 3D](docs/drag-3d-before.png) · [After dragging up and left](docs/drag-3d-after.png)

The 3D tool starts off so you can orbit normally. With it on, use Alt + left drag to orbit, right drag to pan and the wheel to zoom. Clicking the Pan or Orbit toolbar button switches back to camera control. Press Esc during a drag to cancel or Ctrl+Z after releasing to undo.

The pointer follows the triangles of the grabbed island. Outside that island, the drag continues along the last triangle’s plane. Only the selected UVs change. The geometry and image stay fixed. Moving an island across another part of the atlas can expose unrelated artwork or create a seam. Check the live preview before saving.

## Scope of this build

The reference radio is an original generated sample with three different meshes. It is assembled on open and can be saved as GLB. The included FBX sample was prepared with Blender from that geometry. Real assets use the same editors. The LOD detector understands FBX LodGroup child order and node names such as Body_LOD0. Unnumbered meshes outside such groups are shared. Numbered groups with the same ordinal are combined. Check nested and partially named hierarchies. FBX import uses Three.js, which has limited handling of constraints, layered materials, nonstandard axes and animation. Verify scale, poses and UV orientation. FBX embedded PNG and JPEG are the tested workflow. No Draco or KTX2 decoders are bundled.

GLB export is a scene conversion. Unrecognized glTF extensions, exact interpolation, tangents after UV transforms, multi-material UV transforms and original image encoding may differ. The canvas displays raw UVs. Texture transforms can change the sampled region. A material that packs several channels into one texture may require updating several slots. Only **Animation** previews corrected bones and motion. The other tabs display the imported pose. Validate the exported clips and shading in the target application, especially when using GX.

## Future development

The [villager looks proposal](docs/villager-looks.md) describes how Texel GX could pair alternative textures with independent UV layouts and let AnimalTown switch looks during play.

## Automatic Windows releases

Every pull request merged into `main` gets one GitHub Release built from the merge commit. Closing an unmerged PR or pushing a commit directly does not publish a release. The Windows build also runs on proposed PRs without publishing. The Windows check launches each editor from its own directory, verifies Echo’s audio renderer and file bridge, and compiles a texture with Texel GX’s bundled DolphinDotNet compiler.

Release tags, executable names and Windows file versions follow `0.update.bugfix`. The development baseline is `0.1.1`. No version edit is needed in a PR.

- New capabilities and breaking changes increment the middle number and reset the last number. For example, `0.2.3` becomes `0.3.0`.
- Fixes, tests, documentation and maintenance increment only the last number. For example, `0.2.3` becomes `0.2.4`.
- The workflow recognizes titles starting with `feat`, `feature`, `add`, `adds`, `implement`, `introduce`, `enable`, `support`, `new`, `enhance` or `redesign`, and breaking Conventional Commits such as `refactor!:`. Other titles default to a fix. Optional labels `feature`, `enhancement`, `breaking change` or `release:update` select an update. Labels `bug`, `bugfix` or `release:bugfix` select a fix. Update labels take precedence.

The workflow reserves the version tag before building. It publishes only after the Windows check passes and all assets are uploaded. Each release includes standalone Texel GX and Echo executables with one SHA-256 manifest. The release notes and bundled notices link to the exact DolphinDotNet compiler revision. GitHub automatically displays ZIP and tar.gz links for the tagged repository. Rerun a failed workflow or use **Actions → Release Texel GX → Run workflow** on `main` with the merged PR number. A retry reuses its reserved version. For a published release, manual recovery checks the SHA-256 manifest against GitHub’s digest and repairs it if needed, leaving published executables untouched.

## Build and verification

Use Node 22.12+ or 24, npm, .NET SDK 8 and Python 3.11+. For a Git checkout, place [DolphinDotNet](https://github.com/capz/DolphinDotNet) alongside this checkout at `../DolphinDotNet`. The Windows workflow pins the compiler to [DolphinDotNet revision b4fc187](https://github.com/capz/DolphinDotNet/tree/b4fc187b431cbe56cfc662d2fe9c93e6ab59fb27), licensed GPL-2.0-only. The editor invokes the converter in a separate process.

```sh
# Run from the repository root.
npm ci
npm test
npm run dev -- --host 127.0.0.1 --port 4173 --strictPort
# From a second terminal at the repository root, run in Bash with dotnet on PATH.
bash tools/publish.sh ../DolphinDotNet
```

The packaged application starts from `release/TexelGX/TexelGX.exe`. The portable preview is `release/TexelGX-Preview.html`. To build both single-file executables, follow the [Echo build instructions](echo/README.md#development). Outputs are under `release/files/`. The React application runs offline from a WebView2 virtual host. The Vite preview has no desktop export bridge. Development only needs a loopback connection.

For the scripted checks, install Python Playwright, Pillow and Chromium. After publishing, run `python3 tests/seams.py` for the controlled resize comparison and `python3 tests/feather.py` for 3D painting, undo/redo, linked LODs, 2K textures and embedded GLB checks. Both scripts accept an optional screenshot directory as the first argument and an optional packaged web directory as the second. The [brush verification notes](docs/feather-brush.md) describe the optional FBX pass.

Run `python3 tests/animation.py "$out/animation" /path/to/fox.glb /path/to/fox.fbx` to check playback, handle drags, per-clip and all-clip offsets, pivots, project reload, optimization and export. Supply a skinned, textured GLB with Walking and Running clips and a LeftForeArm bone. The final animated FBX argument is optional. The script captures screenshots and writes `animation-export.json` for the compiler bridge. The rig unit tests use a generated skeleton and need no external assets.

After `npm run build`, run `python3 tests/eyes.py "$out/eyes" ../AnimalTown/assets/models/villagers/villager_wolf.glb ../AnimalTown/assets/models/villagers/villager_cockerspaniel.glb` to check dragging, scaling, independent placement, motion, approved order, project and GLB reload, LOD previews, priority painting and compiler handoff. The spaniel is optional. The unit tests cover every face and preset pairing without external models.

Run `python3 tests/polygons.py` for face selection, boundary isolation, automatic blending, repeat edits and combined undo/redo. It accepts a screenshot directory, the packaged web directory and optionally the three-LOD Field_Radio.fbx fixture. The FBX pass writes `polygon-export.json` in the screenshot directory for the compiler bridge.

Run `python3 tests/uvmaps.py` to check exported UVs, colors and undo in all four selection modes on both color maps. Run `python3 tests/optimize.py` to verify priority painting, atlas sizes, texture sampling, linked levels, independent overrides, overflow, undo and multi-map GLB export. Run `python3 tests/projects.py` to check draft and applied projects, per-LOD overrides, edited UVs, external textures, repeated optimization, damaged files and exported pixel equality. To include a three-LOD FBX and capture the compiler jobs, run the following in Bash with Blender available.

```sh
out=$(mktemp -d)
PYTHONPATH=tests python3 -c 'from panel import seam_panel; import sys; sys.stdout.buffer.write(seam_panel(levels=3))' > "$out/Emission_LODs.glb"
blender -b --factory-startup --python tests/fixture.py -- "$out/Emission_LODs.glb" "$out/Emission_LODs.fbx"
python3 tests/uvmaps.py "$out" release/TexelGX/web "$out/Emission_LODs.fbx"
python3 tests/optimize.py "$out/optimize" release/TexelGX/web "$out/Emission_LODs.fbx"
python3 tests/projects.py "$out/projects" release/TexelGX/web "$out/Emission_LODs.fbx"
```

To check partial exports with the real compiler on Linux, build the compiler and test bridge into the same folder and run the packaged editor checks. The script simulates the Windows picker and Explorer request, then checks the selected GLB and DolphinDotNet outputs, GX material records, approximation, report and persistent dialog.

```bash
dotnet build ../DolphinDotNet/tools/DolphinDotNet.Assets/DolphinDotNet.Assets.csproj -c Release -o "$out/compiler"
dotnet build tests/bridge/check.csproj -c Release -o "$out/compiler"
python3 tests/exports.py "$out/exports" "$out/compiler/check.dll"
```

tests/capture.py reads the loopback preview. Run `python3 tests/islands.py` to exercise the packaged controls and compare saved GLB positions and UVs. Supply a screenshot directory as the first argument to capture the editor at two window sizes. tests/flows.py takes a scratch directory followed by optional model paths and runs against the packaged web files, intercepting export messages. tests/fixture.py uses Blender in background mode to convert the resulting radio.glb to an embedded FBX. Build tests/bridge/check.csproj to the same output directory as a Linux build of DolphinDotNet.Assets to process the captured JSON jobs with the real compiler. tests/host.sh takes a full DolphinDotNet checkout and an absolute output executable path. Run that executable with a storage root containing an sd directory and one or more sd:/file.dndmodel arguments.

The host tests validate package parsing, construction of an instance and vertex access. For animated assets they advance the first clip. They do not measure graphics performance, test Windows dialogs, boot Dolphin or exercise a console. See the accompanying design and verification report.

### Villager tints

Open **Tints**, choose **Add tint**, give it a printable ASCII name up to
12 characters, pick an RGB color and strength, then click **Apply tint**.
The locked Original plus up to seven approvals belong to that model.
No colors ship pre-approved. Select a row to preview it in Tints, Animation
and LOD Compare. **Show original** temporarily hides the preview. Separate
mesh eyes retain their colors. Eyes baked into an image follow the texture.

Save a project to keep the palette and preview selection. GLB and every
.dndmodel LOD carry the approved palette, never a recolored texture. The
SDK uses slot 0 for Original. Deleting a slot leaves other numbers intact.
Reusing a deleted number changes what a player with that saved number sees.

In AnimalTown, run `dotnet run --project tools/AnimalTown.Tools -c Release -- model-tints . wolf path/to/Wolf_edited.dndmodel`
from its repository, substituting the intended model key. Rebuild the game
with the resulting small .tints file. Removing the file restores Original.
