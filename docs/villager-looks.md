# Villager looks with independent UV layouts

**Design proposal for future development.** This plan builds on TexelDolphin 0.11.1 and [AnimalTown's villager eye integration](https://github.com/capz/AnimalTown/commit/34d73a23a015b75fc8baa6f5ad67bc9f803d7d73). The `.looks` format and live switching are proposed features.

Two wolves should be able to share a model and wear different looks at the same time. A look pairs artwork with the UV coordinates that place it on the mesh. Changing looks should preserve the actor's identity, pose, animation time, gaze and position.

## Why each look needs its own UVs

At 128 × 128 px, a grey wolf might spend most of its texels on muzzle markings. An arctic wolf with plain fur can spend more on a patterned jacket. Both images contain 16,384 texels. Moving or enlarging an island gives one region more detail at the expense of another. Swapping just the image would put the jacket pattern on the wrong body parts.

**Publish the texture and its matching UVs together.** Treat these choices independently.

| Choice | What changes | Example |
|---|---|---|
| Look | Artwork and allocation of atlas space | Grey, Arctic, Timber or Winter |
| Geometry LOD | Triangles available to draw | Full mesh or simplified mesh |
| Texture LOD | Atlas resolution and optionally island layout | 256, 128, 64 or 32 px |

Within one look, levels with the same normalized UVs can share a conventional mip chain. If the optimizer moves islands between levels, give each layout its own texture and UV data. Generate any filtering mips from that layout alone. Combining independently packed levels in one mip chain would blend unrelated regions as the camera moves.

## What exists today

| Component | Starting point | Change needed |
|---|---|---|
| TexelDolphin | [The atlas baker](../src/atlasBaker.js) repacks each level and can duplicate vertices at new seams. [Projects](../src/projectFormat.js) store a manifest and binary blocks. | Keep an editable source and bake results for each look. Preserve the correspondence between source and exported triangle corners. |
| DolphinDotNet | The [indexed GX path](https://github.com/capz/DolphinDotNet/blob/9dcc4b6d111b109860be294820d0b14b21b8eced/include/dnd_indexed_model.inc) reuses the position index for UVs. The [direct path](https://github.com/capz/DolphinDotNet/blob/9dcc4b6d111b109860be294820d0b14b21b8eced/source/model_graphics.c) reads UVs from each model vertex. | Allow a model instance to supply alternate UVs and a texture in both paths. Preserve the existing draw path when no override is bound. |
| AnimalTown | The [villager texture cooker](https://github.com/capz/AnimalTown/blob/34d73a23a015b75fc8baa6f5ad67bc9f803d7d73/tools/AnimalTown.Tools/ModelTextureMips.cs) embeds a 32 px base and streams 64 and 128 px pages. [Texture residency](https://github.com/capz/AnimalTown/blob/34d73a23a015b75fc8baa6f5ad67bc9f803d7d73/game/AnimalTown.GameCube/ModelTextureResidency.cs) manages detail for shared models. | Select looks per actor, share compatible resources and budget UV data alongside texture data. Start with the game's existing sizes. Evaluate 256 px separately. |

## Authoring in TexelDolphin

1. Import a character once. Treat its original appearance as the default look. Allow authors to duplicate, rename, reorder and remove alternatives while keeping a valid default.
2. Import an alternate image against its source UVs or copy a compatible layout from another look. Keep source images available for rebaking. A differently unwrapped image needs the UVs it was painted against.
3. Link priority marks across looks by source face, with independent overrides per look and level. Repack and rebake each atlas from the source. Apply padding and seam correction separately to each result.
4. Preview each look in the model view, LOD Compare, the All LODs grid and thumbnails. Inherit eye placement and approved presets from the model. Allow a look to narrow the approved list and adjust the fur color covering painted eyes. Use the first allowed preset if the requested eyes are unavailable.
5. Save the active look, stable IDs, source images, UVs, priorities, overrides and applied or pending optimization in a versioned `.tdproj`. Open legacy projects as a single default look. Renaming or reordering a look must preserve its ID.

## Proposed asset contract

Keep `Wolf.dndmodel` usable on its own with the default artwork and UVs, geometry, skin weights, skeleton, clips and eye profile. Export optional alternatives in `Wolf.looks`. A companion file lets existing readers keep loading the default model. A change to the silhouette, skeleton or skinning requires a separate model.

| Record | Proposed fields |
|---|---|
| Library | Format version, model ID, default look ID, look directory and checksums |
| Look | Stable ID scoped to the model, display name, optional eye and fur overrides, available levels |
| Level | Geometry LOD, cooked mesh fingerprint, texture size, material slot, texture block ID and UV block ID |
| Texture block | GX format, dimensions, compatible mip count, byte offset, length and checksum |
| UV block | Mesh and corner counts, coordinate encoding, UV values and optional independent indices in draw order |

For example, the Arctic look on the full Wolf mesh at 64 px resolves to one texture block and one UV block. At 32 px it may reuse that UV block or select a new one. Identical blocks can be shared across looks. Keep the directory small enough to read without loading all the images.

### Preserve seams through cooking

A vertex on a seam may need two UV pairs, one for each adjacent triangle. Keep a UV reference for each triangle corner. GX can index texture coordinates independently of positions and normals. The direct renderer can read the corresponding pair for each corner. Both paths can reuse the same skinned positions.

Build the mapping against the **final triangle order** for every geometry LOD. Carry source corner IDs through vertex splits, winding changes and reordering. AnimalTown's [geometry cooker](https://github.com/capz/AnimalTown/blob/34d73a23a015b75fc8baa6f5ad67bc9f803d7d73/tools/AnimalTown.Tools/ModelLodCooker.cs) currently evaluates UV continuity on the source mesh. Protect seams from all supported looks when simplifying, or rebake onto the final coarse mesh and validate it. A vertex count alone cannot detect reordered triangles.

Fingerprint the cooked mesh identity, ordered indices, vertex data and material assignments. Reject mismatched fingerprints, invalid block ranges, bad checksums and out-of-range indices before binding. Report the affected look and level at export. Keep the default model usable if a companion file is missing or incompatible.

## Switching looks in AnimalTown

AnimalTown's [native texture lookup](https://github.com/capz/AnimalTown/blob/34d73a23a015b75fc8baa6f5ad67bc9f803d7d73/tools/native-model-textures.inc) already receives a model instance but reads detail from the shared model. Let the instance reference an immutable set of look resources. Keep the requested ID on the actor so replacing the instance during an LOD change cannot erase the selection.

1. Resolve the requested ID against the current model and geometry LOD. Include the model fingerprint, look ID, geometry LOD and texture level in the cache key.
2. Reuse an existing compatible pair or reserve memory and load it asynchronously. Keep drawing the current pair while loading. Discard stale requests if the actor changes looks again, changes model or leaves the scene.
3. Validate both resources and bind them to the instance between frames. Include the texture and UV binding in batch reuse checks. Apply any eye or fur overrides in the same frame.
4. Release the previous resources after the last user and GPU draw have finished. When a geometry LOD replaces an instance, resolve the look against the replacement before drawing it.
5. Under memory pressure, prefer a smaller complete pair for the same look. If a switch fails, retain the current compatible pair. On first load or an incompatible mesh, fall back to the model's embedded default.

Persist and synchronize the model and stable look IDs. Clients resolve the assets locally and choose detail according to distance and memory. Older saves and unknown IDs select the default. Keep outfit items separate from look identity. Decide how to handle the game's existing shirt overlay when a look already includes clothing.

## Memory estimate for Wolf

For 912 triangles, two 16-bit components per corner cost `912 × 3 × 4 = 10,944` bytes. Each RGBA8 texel costs four bytes. These estimates cover one square image and one uncompressed corner array.

| Edge | RGBA8 image | UVs | Total |
|---|---:|---:|---:|
| 256 px | 256 KiB | 10.7 KiB | 266.7 KiB |
| 128 px | 64 KiB | 10.7 KiB | 74.7 KiB |
| 64 px | 16 KiB | 10.7 KiB | 26.7 KiB |
| 32 px | 4 KiB | 10.7 KiB | 14.7 KiB |

At 32 px, UVs cost more than the image. Compare the raw array with deduplicated UVs plus index storage. Measure quantization error at seams. Budget separately for filtering mips, alignment, staging and the overlap between old and new resources during a swap.

## First playable test

Use one Wolf model with Grey, Arctic and Timber looks. Start with the full mesh and two distinctly packed 128 px looks. Then add the third look, 64 and 32 px layouts and a coarse geometry test fixture.

- Draw two wolves side by side. Switch one mid-walk and confirm the other keeps its appearance. Check clip time, gaze, blink, fur cover and seam alignment.
- Cross texture and geometry LOD boundaries repeatedly. Check both direct and batched rendering for wrong artwork, even for one frame.
- Save and reopen a project, reorder looks and reload a saved game. Verify IDs and per-level priorities survive.
- Test rapid changes, missing blocks, a reordered mesh, an unknown multiplayer ID and low memory. Confirm fallback and check for resources left allocated after eviction.
- Record peak memory, frame time and switch latency on target hardware before choosing the UV encoding or raising the texture ceiling.
