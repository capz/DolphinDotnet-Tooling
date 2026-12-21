# GameCube GX and AnimalTown preview

Use **GameCube GX** to check how a material will look with the SDK's default lighting. Use **AnimalTown** to judge which details will still read at gameplay size. The game camera looks down at a 1.8-unit villager from 5.4 units up and 7.2 back with a 53.54° vertical field of view. The 640 × 480 frame scales to fit the pane without stretching.

![TexelDolphin comparing LOD 0 under GX with LOD 3 at sunset](lod.png)

The **texture limit** caps each axis independently. A smaller source stays small, subject to the SDK's power-of-two rounding. GX defaults to 256 px and models up to two mip levels. AnimalTown uses 128, 64 or 32 px and stops the mip chain at 32 px. The LOD menu still controls geometry.

**Auto** approximates an NPC's distance from the player using the additional camera distance as you zoom out. The 64 px band starts at 5.8 world units and the 32 px band at 11.6. Use a manual cap to inspect one band as you move around. Morning, Noon, Sunset and Night use AnimalTown's outdoor colors at 06:30, 12:00, 18:30 and after 20:00. Mesh eyes receive the environment color and retain their own iris colors under body tints.

## What the comparison measures

A standalone PowerPC program loaded two exported 128 px, two-mip models and drew them through [DolphinDotNet's native GX renderer](https://github.com/capz/DolphinDotNet/blob/499c298/source/model_graphics.c). Dolphin 2503 ran the programs with OpenGL at native resolution. TexelDolphin used the built editor in Chromium with WebGL 2. Both used the same camera, rest pose and neutral backdrop. The game-camera pairs use AnimalTown's noon settings. The wolf's material uses emission, the bunny's uses lit base color. The additional wolf test uses a sample tint of `#A292E6` at 35%. The test palette stays in the test assets.

| Model and lens | Studio error | Preview error | 95th percentile | Silhouette overlap | Frames |
|---|---:|---:|---:|---:|---|
| Wolf, close | 6.319 | 0.347 | 1 | 99.90% | [Editor](wolf-close-editor.png) · [Dolphin](wolf-close-dolphin.png) |
| Wolf with tint, close | — | 0.291 | 1 | 99.90% | [Editor](wolf-close-tint-editor.png) · [Dolphin](wolf-close-tint-dolphin.png) |
| Bunny, close | 30.974 | 0.969 | 2 | 99.89% | [Editor](bunny-close-editor.png) · [Dolphin](bunny-close-dolphin.png) |
| Wolf, game camera | — | 1.255 | 4 | 99.45% | [Editor](wolf-game-editor.png) · [Dolphin](wolf-game-dolphin.png) |
| Wolf with tint, game camera | — | 0.864 | 3 | 99.45% | [Editor](wolf-game-tint-editor.png) · [Dolphin](wolf-game-tint-dolphin.png) |
| Bunny, game camera | — | 2.452 | 7 | 99.32% | [Editor](bunny-game-editor.png) · [Dolphin](bunny-game-dolphin.png) |

Error is mean absolute RGB channel difference on a 0–255 scale. Lower is better. The 95th percentile is in the same units. The test removes the background and orientation widget, fills silhouette holes and erodes the Dolphin mask twice before comparing colors at identical coordinates. Overlap uses intersection over union of the uneroded masks. Frames were captured at 640 × 480 with the window at the display origin. No image alignment, scaling or color fitting was applied. Studio baselines use the two original close-ups.

The bunny has the largest remaining error, particularly at small scale. Individual channel differences reached 139 in the close-up even though the average was under one. Check thin edges and high-contrast UV boundaries in Dolphin before shipping.

## Full game check

| TexelDolphin, Idle clip | AnimalTown test build running in Dolphin |
|---|---|
| ![Editor with the game lens](editor-idle.png) | ![Saved wolf outside the house in AnimalTown](animal-town.png) |

The saved test wolf loaded with the Dusk test tint and turquoise mesh eyes. The wolf is about 89 px tall in the outdoor scene and 96 px tall at the start of the editor’s Idle clip. Pose, animation timing, texture residency and terrain can vary. These two frames are a visual check only. They are excluded from the error table.

[View the Tints tab with mesh eyes](tints.png) · [Wolf Studio baseline](wolf-studio.png) · [Bunny Studio baseline](bunny-studio.png)

## Scope

This is a WebGL approximation validated against an emulator. A physical GameCube has not been measured. The shader uses camera-space vertex lighting, texture and vertex colors, occlusion, emission, alpha tests, the environment multiplier and final body tint. Editor materials and their source pixels are restored after each draw. Hardware rounding, texture filtering, the compiler's image resampling and arbitrary custom TEV programs can differ. The preview does not bake PBR inputs, validate export compatibility or run the complete game's terrain, lamps, shadows or postprocessing.

The numerical comparison isolates the model draw. AnimalTown draws approved mesh eyes separately. Those eyes, animation and the time-of-day presets were checked in the editor separately from the six matched frames.

See [the reference harness](../../tools/gx-reference/README.md) to repeat the measurements.
