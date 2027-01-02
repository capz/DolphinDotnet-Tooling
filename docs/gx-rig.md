# Author a rigid villager for Hypercube

Start with a skinned character. For FBX, import it into TexelDolphin and
save a GLB first. Use **Animation** to check the pivot positions, clip
names, scale and motion. Save a project to retain corrections, atlas edits,
eye settings and approved tints. Use a fresh output folder for each run.

## Export and inspect

In the TexelDolphin checkout, install Node 24 and run

```sh
npm ci
node tools/gx-rig.mjs Fox.glb --out first --colors --project
```

Open `first/Fox_GX10.glb` in TexelDolphin. Scrub several clips, then open
`Fox_GX10_owners.glb` and check the same poses. Each joint has its own
vertex color. The adjacent JSON lists the slot names, colors and the slot
index of every vertex by mesh. Only the inspection copy drops textures,
eye metadata and tints. Keep it out of the game build.

| File suffix | Joint order | Maximum actors per compatible opaque draw |
| --- | --- | ---: |
| `_GX10` | Torso, Head, LeftArm, LeftForeArm, RightArm, RightForeArm, LeftUpLeg, LeftLeg, RightUpLeg, RightLeg | 1 |
| `_GX5` | Torso, LeftArm, RightArm, LeftUpLeg, RightUpLeg | 2 |
| `_GX1` | Torso | 10 |

The five-joint model loses independent head, elbow and knee movement. The
one-joint model follows the torso as a single piece. All three keep the
source geometry by default for a single-level input. Author a smaller
distant mesh to cut triangle count. For a character with geometry LODs,
`sources` in `mapping.json` picks the zero-based source level for each of
the three output skeletons, in order. The default uses the first three
levels and repeats the last available level as necessary.

Read `rig-report.json` for counts, clip names, empty slots, split seams and
triangles crossing joint boundaries. Check movement at elbows, hips and
knees. Triangles joining different joints can stretch. Duplicate vertices
along a UV seam should follow the same joint to avoid cracks. Check the
left and right limbs of numbered T-pose rigs, since these are inferred.

## Adjust the conversion

Run with `--inspect` to write the initial mapping without baking clips or
requiring complete drivers. This is useful for unfamiliar joint names.
Make corrections in a copy of `mapping.json`. Each key such as `0/10`
identifies the source geometry level and output bone count.

- **drivers** selects the source pivot and motion for each target joint.
  Use a different existing bone name for each driver. Fill in blank entries.
- **mapping** assigns each source bone's weights to a target. Combine the
  fingers and hand with the forearm, for example. The tool sums every
  supplied weight set by target before selecting the highest total.
- **fps** sets the resampling rate for each clip from 1 to 120 Hz, default
  30. Omitted parents contribute to the sampled world transforms. Bake
  animated scale, shear and reflections before conversion.
- **vertices** holds explicit ownership overrides by mesh and vertex index.
  Use the brush file below to edit by face. The tool records the matching
  triangle corners to retain those assignments across later UV splits.

Smaller levels inherit the nearest more detailed edit for their source.
Override a specific level by creating a separate edit with its exact
drivers, mapped targets and count. Removing that edit restores inheritance.
A brush stroke creates the override for you. The following file paints
two faces on the first mesh and then removes the override at one face.

```json
[
  {"level":10,"mesh":0,"faces":[12,13],"slot":"LeftForeArm"},
  {"level":10,"mesh":0,"faces":[13],"slot":null}
]
```

Faces and meshes start at zero within the selected source level. Painting
sets all three vertices, including vertices shared with neighboring faces.
Erasing restores the automatic choice for the affected vertices. Apply
changes to the original input or the saved project.

```sh
node tools/gx-rig.mjs first/Fox.tdproj --recipe edited.json --paint strokes.json \
  --level 10 --out revised --project --colors
```

The version 6 project retains the source and mapping. Reopen it to keep
making regular animation, atlas or tint edits. Run the tool again with
that project to bake those changes into the reduced GLBs. Omit `--level`
to export all three levels. Avoid using the reduced copy as the source if
you need the original weights or motion.

## Compile native models

Use .NET 8 and the DolphinDotNet checkout pinned in the Windows workflow.
Build the same compiler bridge used by the desktop export tests. Keep the
two programs in a common directory.

```sh
dotnet build tests/bridge/check.csproj -c Release -o release/gx
dotnet publish ../DolphinDotNet/tools/DolphinDotNet.Assets/DolphinDotNet.Assets.csproj \
  -c Release -o release/gx
node tools/gx-rig.mjs revised/Fox.tdproj --out game --bridge release/gx/check.dll \
  --limit 128 --mips 2 --cmpr
```

The numbered export directory contains DNDM v3 packages and `Export.txt`.
The bridge checks the compiled joints, indices, normals, vertex colors
and weights, and estimates GX display-list bytes before runtime overhead.
The default texture limit is 128 pixels with two mip levels. Zero requests
a full mip chain. CMPR is optional. Add `--approximate` only if diffuse
shading is acceptable for unsupported materials. Some tiled UVs force an
80-byte vertex layout. Uniform vertex color is required in that layout.
Packed 32-byte vertices can vary in color with a white material color.

Load each model once, prepare it before creating any instances, and share
it across actors. The [Hypercube sample](https://github.com/capz/hypercube-engine/pull/31)
demonstrates independent phase, speed and orientation. Budget grouped
commands only for repeated models. Ten-copy lists require at most 2,184
triangles per mesh. Alpha-blended draws and incomplete groups run singly.
