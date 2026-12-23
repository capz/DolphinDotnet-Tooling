# Echo editor visual checks

**Result** Passed at both tested window sizes in Chromium. The captures use the running production web assets shipped in the Windows app.

| View | 1560 × 928 | 960 × 660 |
| --- | --- | --- |
| Samples | [Auditioning harbor](docs/samples.png) | [Selected loop](docs/compact-samples.png) |
| Arrangement | [Verse, pass two of three](docs/arrangement.png) | [Fit all](docs/compact-arrangement.png) |

Compared both full-sized views side by side with the approved Samples and Arrangement mockups. Echo uses the requested new name. The waveform shows the actual Island recording. Both tabs keep file and export actions in the top row. The inspector includes explicit connection selectors alongside drag wiring. The compact view allows scrolling the bank strip and inspector.

The first pass exposed crowded time labels, partially clipped graph sockets and a missing countdown on the active loop. The timeline now adapts its divisions to the available width. The sockets extend beyond the node edges. The audio thread reports the correct zero-based loop index. The final screenshots show the mint waveform selection, highlighted route to harbor, two passes left and the current position in the source.

The live playback check followed intro, plaza, harbor, parade and outro. The ADX check [shows the imported chorus](docs/adx.png) at frames 40004–188012. The offline regression in `tests/editor.py` opens a generated ADX, edits its loop, saves and reloads a project, exports and reopens the bank, exits a running infinite loop and wires a second arrangement. It also checks that a failed import leaves the existing project open.
