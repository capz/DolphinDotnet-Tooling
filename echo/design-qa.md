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

## Adaptive arrangements

The production web build runs in Chromium with the same WebAssembly renderer used by Echo. Run `python3 echo/tests/adaptive_editor.py captures` after building to regenerate the captures from original test tones. The script checks equal column widths at 1560 × 950 and exercises Fit all and variable creation at 960 × 660.

- [Forest at the next bar](docs/adaptive-pending.png) shows Exploration still playing while Battle waits. After the boundary the Intensity radio selects Battle and its saved default remains Calm.
- [Segment cue](docs/adaptive-segments.png) shows Alert selected while Exploration continues to the Phrase cue.
- [Shared input](docs/adaptive-fanout.png) shows one variable dragged onto a blank arrangement and connected to two separate If blocks. Saving and reopening restores both connections.

The same run tests variable creation, rename, delete protection, undo, redo, adding audio, project reload and a standalone bank round trip. The original editor regression covers pause and resume, ordinary ADX audio, loops and failed imports. The Windows release smoke test opens a generated ADX from a path with spaces. Smoke mode skips writing registry keys. These checks do not measure physical device latency or speaker output.

## Scrubbing and jumps

[Sample ruler](docs/seek-sample.png) shows a paused sample after dragging its ruler. The test enters an exact frame, moves the ruler and verifies the selection is unchanged. [Arrangement scrub](docs/seek-arrangement.png) shows the session paused at 2.5 seconds and the live clip moved to 1.0 seconds. The test rewinds across the Set operation, checks the restored selector, scrubs forward during playback and jumps back by typing a time.

The offline suite compares the PCM immediately after seeking with uninterrupted playback through a crossfade. It also checks a one-hour jump in a repeating score, an exit requested at a pass boundary and cue timing after moving the clip cursor.

## Arithmetic

The [fixed value capture](docs/arithmetic-fixed.png) shows a signed operand and the same Multiply selection on the node and in the inspector. During playback the test checks that Score changes from 20 to −60. Stop restores 20. The [wired operand capture](docs/arithmetic-playing.png) shows Score at 25 and Bonus still at 5 while Exploration plays.

`tests/adaptive_editor.py` also chooses Subtract and Divide on the node, verifies 15 and 4 during playback, undoes and redoes the operator change, then reopens both the project and exported bank. Each reload retains both wires and produces 25 on playback.

## End pass breaks

The [countdown](docs/end-pass-condition.png) starts with an ordinary End pass. The Chromium test enables If, wires Passes and connects the Break socket to Outro. It checks Always, Off and two undos. [After the fifth pass](docs/end-pass-break.png), Passes is zero, the mint wire reaches Outro and Exit loop is disabled. The test seeks across the boundary and reopens both the project and exported bank to verify the condition and destination.
