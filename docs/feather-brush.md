# Feather brush design and verification

Use this tool for a color step where painted details already line up. Click one shared edge to blend it automatically, or paint a stroke with **Two regions** or **Pick color**. The brush leaves the UVs, mesh and image dimensions intact.

## Blending one edge

| Selected edge and paired UVs | Applied result |
| --- | --- |
| [![One shared edge selected on an Emission-only panel](feather-edge.png)](feather-edge.png) | [![Teal transition and retained stripe after applying](feather-edge-applied.png)](feather-edge-applied.png) |

1. **Find the edge.** Project the three edges of the frontmost triangle into screen space. The closest edge within 12 pixels is eligible if exactly two consistently wound faces share it on the active texture. Compare positions in 3D so a UV split can use separate vertex indices.
2. **Sample the join.** Match the endpoints in model space. Step along the longer UV edge at half-pixel intervals and sample at the same fractional position on both sides, 0.75 pixels inside each face. This handles different lengths, mirroring, FBX image orientation and continuous diagonals through pixel centers.
3. **Preserve detail.** Skip matching colors, ambiguous coverage, nonopaque samples and pairs that differ by more than 80 in any RGB channel. At full strength the two sides meet at their local midpoint in linear light. Fade each side’s offset inward with smooth cubic falloff. Stop at the face boundary, a blocked pixel or a color change of more than 32 levels from the edge sample.
4. **Review one edge at a time.** Each click replaces the current preview. Undo and redo revisit up to 25 selections. Slider changes recalculate from the original texture. **Apply blend** records one undoable edit.

On the 512 × 512 test panel, one click with the default 24 px radius and 100% strength brings the center colors from RGB (72, 153, 155) and (30, 123, 147) to (56, 139, 151) on both sides. The orange and navy stripe retains its 226-level contrast.

## Painting a sampled color

[Pick color on an Emission-only model](feather-picked-color.png) reads one opaque pixel from the active image. The picker accounts for pan and zoom and ignores grid lines, UVs and lighting. The image is already in display order, so only the 3D hit needs the texture's vertical orientation.

The brush finds the nearest split edge of the hit triangle within the radius. When both sides use the chosen texture, it places paired footprints at matching points along the two UV edges. Elsewhere it paints under the pointer on the current island. The brush interpolates from each original pixel toward the sampled RGB in linear light using strength and smooth radial falloff. This can cover contrasting details. Sampling again recolors the current preview from the original pixels.

| Two patches selected | After one stroke |
| --- | --- |
| [![Separate teal regions on a painted panel and the corresponding UV edges](feather-brush.png)](feather-brush.png) | [![Continuous teal transition and intact stripe in the live preview](feather-review.png)](feather-review.png) |

See the [controls](../README.md#feathering-a-color-transition-in-3d), [first pick](feather-pick.png), [shared FBX texture](feather-linked.png) and [compact window](feather-compact.png).

## Picking two regions

1. **Find the source texel.** The viewport raycaster finds the frontmost hit. The brush checks the selected mesh and map, then interpolates the triangle's UVs using barycentric weights. It applies the texture's vertical orientation. Sampling the image directly keeps scene lighting out of the color calculation.
2. **Check ownership.** Rasterize the selected mesh's UV triangles at texel centers. Half-open scanlines assign shared edges once. Leave ambiguous texels and faces using a different texture unavailable. UVs must lie inside one untransformed atlas with at most 16,777,216 texels.
3. **Choose A and B.** Take the per-channel median in a 5 × 5 patch of opaque texels on the picked island. Keep the earlier pick if a new one fails. Reject identical samples and pairs with a difference over 80 in any 8-bit RGB channel.
4. **Place the brush.** Within a continuous island, follow the cursor. Across a UV split, find the nearest matching edge within the radius. Match the endpoints in model space and use the same fractional distance along each UV edge. This supports mirrored islands, different edge lengths and a chart wrapped around a model. Separate islands need a common 3D edge. The two atlas footprints can be far apart.
5. **Cover the path.** For each side, measure the distance to the stroke segment in texture pixels. Break the path on a miss, an unrelated surface, a change in footprint count, or a jump longer than the larger of 48 pixels and two radii. This limits streaks across the atlas. Use the maximum coverage at each texel, so repeated passes in the same preview do not compound.

### Color and texture detail in Two regions

The brush retains the original pixels throughout the preview. It adjusts RGB in linear light and preserves alpha. Let A and B be the sampled colors. On separate islands the source side S is A or B. Within one island, project the original pixel onto the color axis from A to B in 8-bit RGB, then use a smooth transition between 20% and 80% along that axis to interpolate S in linear light.

The target T is the midpoint for **Both sides** or the chosen reference for a one-sided match. For each eligible source pixel P, the brush writes `clamp(P + w × (T − S))`. The weight combines strength, radial falloff and color similarity. Cubic falloff gives full weight on the path, half weight at half radius and zero at the outer edge. Fine local variations survive because each pixel receives an offset from its own source value.

Pixels must be fully opaque. The correction fades as the largest channel difference from the relevant sample grows from 24 to 48, then stops. At changed borders the nearest two unoccupied opaque texels along each axis can receive the edge color to reduce filtering artifacts. Check thin decals and packed atlases with **Show original**. Similar-colored artwork inside the stroke can still change. Downsampling, mipmaps, lighting and split normals can also make a join visible.

## Preview, cancellation and export

The working canvas is bound to cloned materials in the preview. The model and atlas refresh together on animation frames. Esc, pointer cancellation, lost capture or window focus loss discard an unfinished stroke. Undo and redo replay the most recent 25 strokes. Earlier footprints are folded into one coverage mask. Changing radius adjusts recent footprints. Strength and blend direction apply to the entire draft.

**Apply blend** records a single texture replacement command. Local edits detach only the selected mesh. Linking reuses that texture on other meshes that reference the same image in the selected Base color or Emission slot. Check each LOD since another mesh may use those texels differently. Undo restores the previous material bindings. **Cancel** drops the draft. Save PNG, embedded GLB and DolphinDotNet export use the committed result.

## Repeatable checks

The controlled panel has two adjacent quads on different parts of a 512 × 512 texture. At radius 48 and 100% strength, the largest channel difference across the center drops from 42 to 0 out of 255. The deliberate stripe keeps its 226-point contrast. These figures describe this fixture. Actual assets depend on the samples, brush settings and texture.

Run `npm test` for the geometry, color, falloff, stroke replay and history tests. After a [local publish](../README.md#build-and-verification), run `python3 tests/feather.py` with Playwright, Pillow and Chromium. It checks comparison, cancellation, stroke and document history, saved PNG and GLB pixels, position and UV buffers, shared LODs, a 2048 × 2048 atlas and the 960 × 660 window.

For the optional FBX pass, build the same three-LOD fixture with Blender and pass it as the third argument. Run from the repository root in Bash.

```sh
out="$(mktemp -d)"
PYTHONPATH=tests python3 -c 'from panel import painted_panel; import sys; sys.stdout.buffer.write(painted_panel(3)[0])' > "$out/Brush_LODs.glb"
blender -b --factory-startup --python tests/fixture.py -- "$out/Brush_LODs.glb" "$out/Brush_LODs.fbx"
python3 tests/feather.py "$out" release/TexelDolphin/web "$out/Brush_LODs.fbx"
```

The output directory contains the captures and `feather-export.json`. The [compiler bridge and native host](../README.md#build-and-verification) can use this job to verify that DolphinDotNet loads each exported LOD.
