# Echo editor visual checks

**Result** Passed at both tested window sizes in Chromium. The captures use the running production web assets shipped in the Windows app.

| View | Full size | 960 × 660 |
| --- | --- | --- |
| Samples | [Auditioning harbor, 1560 × 928](docs/samples.png) | [Selected loop](docs/compact-samples.png) |
| Arrangement | [Verse, pass two of three, 1660 × 1000](docs/arrangement.png) | [Fit all](docs/compact-arrangement.png) |

Compared both full-sized views side by side with the approved Samples and Arrangement mockups. Echo uses the requested new name. The waveform shows the actual Island recording. Both tabs keep file and export actions in the top row. The inspector includes explicit connection selectors alongside drag wiring. The compact view allows scrolling the bank strip and inspector.

The first pass exposed crowded time labels, partially clipped graph sockets and a missing countdown on the active loop. The timeline now adapts its divisions to the available width. The sockets extend beyond the node edges. The audio thread reports the correct zero-based loop index. The final screenshots show the mint waveform selection, highlighted route to harbor, two passes left and the current position in the source.

## Live input checks

Before the change, typing 6 into passes left playback at “Pass 1 of 3” until focus moved. In the new build the trace reported “Pass 1 of 6” while the field still had focus. The short value field keeps its width so the label remains visible.

The Island playback check followed intro, plaza, harbor, meadow, parade and outro. In the [branch selection capture](docs/next-branch.png), lavender shows the next selection and mint still leads to harbor. Choosing Default set zone to 2. Meadow started on pass three. Turning festival on routed pass four to parade. Setting leaving then sent playback to the outro without starting pass five.

The offline regression in `tests/editor.py` verifies shared inputs, invalid counts, both If operands, numeric and Boolean Switch rows, keyboard toggling, reset and saved project contents. The ADX check [shows the imported chorus](docs/adx.png) at frames 40004–188012. The test also edits and reopens a loop, checks bank export and import, exits an infinite loop, wires a second arrangement and verifies that a failed import leaves the project open.
