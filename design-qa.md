# TexelDolphin design review

**Final result: passed**

The selected visual reference is [docs/target.png](docs/target.png). The final implementation capture is [docs/compare.png](docs/compare.png). Both use a 1487 × 1058 pixel frame. The implementation uses a 1487 × 1058 CSS viewport at device scale factor 1 in headless Chromium. The common state shows LOD 0 on the left and LOD 2 on the right, linked cameras, wireframe on the right and a 256 px, two-level export. The reference title uses an FBX example. The editor opens its generated GLB sample.

## Application name

The [approved header mockup](docs/name-mockup.png) preserves the lavender cube and places TexelDolphin before the menus. The [minimum window capture](docs/minimum.png) shows the full name and all header controls at 960 × 660. The [help panel](docs/help.png) and the portable preview also use the new name. The original design references and comparison images retain the earlier name.

## Findings and changes

- P2, first pass. Radio coverage was about 78% of each viewport. The reference was closer to 88%. Tightened the fit, increased the yaw, adjusted the studio lights and added a view helper. The [full comparison](docs/comparison.png) shows the revised fit, visible side vents and unobstructed silhouettes. This comparison scales both images uniformly to the same width.
- P2, first pass. The Link cameras button depended on a small icon to indicate state. Added a visible lavender switch at the reference position. The export panel had compressed Target and Format into short rows at full height. The [1× inspector comparison](docs/inspector.png) shows the revised wide fields, separate sections, file names and primary action. Compact windows keep inline fields to preserve the action.
- P2, first UV view. Rounded housing triangles crossed unrelated faces of the demo atlas. Projecting each complete face onto its own rectangle corrected the lines. [UV Editor](docs/uv.png) shows matched selected grille and island. [Texture](docs/texture.png) shows the resized controls and linked-mesh switch.
- P3, retained differences. The original, editable procedural radio has a different aerial and lower triangle counts. The status bar includes a help link. The distance control uses relative units so it remains meaningful on models of different scales.

## Visual and functional checks

Inter Variable with 13–18 px adaptive body text, heavier panel titles, a modest negative letter spacing and ellipsis on filenames preserves the density of the target. White foreground and softer secondary grays contrast with the charcoal workspace. Lavender indicates the selected tab, selected mesh, switches and export action. The side panel occupies 23% on the target display. The [compact check](docs/compact.png) uses 1120 × 720. The inspector scrolls independently on smaller displays. The sample uses generated artwork on real three-dimensional geometry with matching rendered thumbnails. The viewport toolbar adds a dedicated wireframe toggle. All model counts and file names are derived from scene data.

Checked both editing screens, model import, resizing with undo and redo, direct island dragging, scale, GLB saving and the three-level export path. The browser test recorded no console errors. Software WebGL reported pixel readback performance warnings during thumbnails. Windows shell integration requires a separate Windows run.

## Island transform review

The [approved mockup](docs/uv-transform-mockup.png) and [packaged editor](docs/uv.png) use the same 1487 × 1058 frame. In the editor the corner handles follow the actual grille bounds. The inspector aligns the units to the right of each value. The rotation handle moves inside large selections near the viewport boundary. Both fields remain reachable in the [1120 × 720 layout](docs/uv-compact.png).

The [transformed grille](docs/uv-transformed.png) shows 75% scale and 30° clockwise rotation. The automated test dragged the scale handle, checked a changed 3D framebuffer before release and used Shift to snap a 33° gesture to 30°. It compared saved GLB positions and UVs, undid and redid the drag, cancelled a second gesture, restored the original coordinates and transformed two islands together. Tests also covered zero and negative scales, repeated edits, rectangular textures and reversed V coordinates.

The FBX fixture retained three LODs. On LOD 2 the exported grille matched the 75% and 30° transform within 0.000001 normalized UV units. The other meshes retained their UVs. The DolphinDotNet host runtime loaded the three FBX-derived levels, three example GLB levels and two single-level models. These checks ran on Linux with Chromium and the native host runtime. Windows shell behavior and console rendering still require target-system tests.

## Implementation checklist

- [x] Compare complete frames and inspect control spacing at native scale.
- [x] Inspect interactive states, compact size, selected texture and UV correspondence.
- [x] Correct the recorded P2 issues and capture revised views.
- [x] Exercise application screens with real model data.

final result: passed
