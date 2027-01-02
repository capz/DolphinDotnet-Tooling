# Echo

Echo is a Windows x64 sound bank and arrangement editor for DolphinDotNet. Download `Echo-<version>-win-x64.exe` from [Releases](https://github.com/capz/DolphinDotnet-Tooling/releases/latest). The unsigned standalone application includes .NET and uses the Microsoft Edge WebView2 Evergreen Runtime on Windows 10 or 11. All editing, playback and export run locally.

On its first normal launch, Echo registers as an **Open with** handler for `.adx` files for the current Windows user. It supplies a default when the extension has none and preserves existing choices. To change an existing default, right-click an ADX, choose **Open with**, select Echo and choose **Always**. Run Echo again if you move the portable executable.

## Samples

Open audio with **Ctrl+O** or drag files onto Echo. For paired formats, choose the header and its partner together. The Windows file picker also finds matching files in the same folder. Pick a zero-based entry for indexed SDK sources. Supply the original rate and layout for headerless audio.

![Editing the harbor loop in Echo](docs/samples.png)

Drag across the waveform and press **R** for a range or **L** for a loop. Drag a handle or type the endpoints in time or sample frames. Scroll to zoom, Alt-drag to pan and use **Fit all** to reset the view. Start is inclusive and end is exclusive. Frames count per channel. **Audition loop seam** plays the end followed by the beginning. Switch off zero-crossing snap to adjust a handle precisely.

Ranges and loops share the source audio. Name a loop or use its generated label. Range names are required. Names are case sensitive and limited to 63 UTF-16 code units. A range can play once or repeat an inner loop after its lead-in. Renaming a sample keeps its graph links. Update any external C# references when changing public names.

**Ctrl+S** saves a versioned `.echoproj` with source basenames and hashes, samples, graph layout, defaults and export choices. Keep it alongside the original audio and any paired data file. For drag-and-drop, include all three as needed. Echo checks source identity before replacing the current project. **Ctrl+Z** and **Ctrl+Y** undo and redo changes. You can save incomplete wiring and finish it later.

## Scrubbing and jumping

While playing or paused, drag the purple slider in the toolbar. For a precise jump, select the time field, enter `1:02.500`, `62.5` (seconds) or `32000f` (decoded frames) and press **Enter**. **Escape** cancels the edit. A paused preview stays paused.

- **Samples** uses positions in the source, limited to the playing range. Drag the time ruler along the top of the waveform to scrub without changing the selection. The waveform below the ruler still selects ranges.
- **Arrangement** uses elapsed time from the start of the flow. Finite arrangements use the expected duration of the current route. Open-ended arrangements start with a one-minute slider that grows with playback. You can type a later time directly. Drag the mint bar in **Playback** to change the current clip's position while keeping the arrangement clock. This ends the current fade and recalculates any pending cue.
- Seeking reconstructs the session’s live inputs, Set and Arithmetic operations, loop passes, exits and crossfades. A new input or clip scrub after rewinding replaces later gestures. These gestures stay in the current preview session. If a jump goes past End or exceeds the graph decision budget, the previous playback position remains available.

![Seeking within the sample ruler](docs/seek-sample.png)

## Arrangement

![InCombat queues Battle for the next bar while Exploration plays](docs/adaptive-pending.png)

Use **+** beside the arrangement picker on the canvas to add a flow. Click the canvas to edit its name. Drag a sample onto the canvas or use **Add node**. Connect outputs by dragging a socket to a node or selecting the destination in the inspector. Dropping a wire on empty space lets you add its target. **Wrap in Loop** inserts a loop and its return around a selected Play. Set the entry with **Set as start**.

| Block | Behavior when reached |
| --- | --- |
| Play | Play once and follow Next, or sustain a segment or synchronized variant until a decision changes the destination. |
| Variable | Supply the live value to any number of compatible inputs. This block has no control-flow connections. |
| Set variable | Write the selected value and immediately follow Next without consuming a sample frame. |
| Arithmetic | Compute A + Y, A − Y, A × Y or A ÷ Y, store the result in A and immediately follow Next. |
| If | Compare a Boolean, integer or float with a literal or compatible variable. Follow True or False. |
| Switch | Take the matching enum, integer or Boolean case, or Default. Legacy Number inputs keep single precision. |
| Loop | Enter Body unless the count is zero. Choose a fixed number of total passes, an integer or legacy Number variable or Infinite. |
| End pass | Complete the innermost pass. A matching Break leaves the loop through its own output. Otherwise repeat or follow Done. |
| End | Finish this arrangement. |

### Breaking out of a loop

Select **End pass** and choose the loop under **Return to**. The **Break** setting controls what happens when the flow reaches this node.

- **Off** keeps the original behavior. A requested exit, a true loop exit variable or the final pass takes the Loop’s **Done** output. Otherwise the next pass starts.
- **If** compares an input with a fixed value or another variable of the same type. Use the blue sockets or the inspector. A true comparison follows **Break**. A false comparison finishes the pass normally.
- **Always** exits on this path. For example, connect the True side of an existing If to this End pass and its False side to a separate End pass set to Off.

Drag **Break** to a destination outside the current loop, or select the destination in the inspector. It can start an outro, continue into other logic or lead to End. In nested loops it leaves only the innermost loop. A taken Break counts the pass and wins over Done, even on the final pass. If the count is zero the body is skipped entirely.

For a five-play countdown, start an infinite Loop and wire **Body → OPENING → Arithmetic → End pass**. Set Passes to 5, subtract 1, then [break when Passes is at most 0](docs/end-pass-condition.png). Route [Break to Outro](docs/end-pass-break.png) and Done to End. Keep a Play in each repeating path so playback advances.

### Arrangement variables

In the right half of the tray, choose **New variable**. Give it a unique name, a type, a default and optionally a description. Integers and floats accept minimum and maximum values. An enum needs at least one named option. Select a variable to edit its definition or change its **Live preview** value. A rename keeps all connections. Remove dependent bindings, cases and Variable blocks before deleting a referenced definition or changing its type.

Drag a variable onto the canvas. Drag its blue square to an If, Switch, Loop, Set variable or Arithmetic input. Repeat from that same square for each additional input. The inspector can set the same bindings directly. Round sockets carry control flow. Choose **Add node → Set variable**, pick its variable and literal value, then connect **Next**. Every control-flow cycle needs audio progress.

![One Boolean feeds two If blocks](docs/adaptive-fanout.png)

Live edits, Set and Arithmetic writes leave saved defaults unchanged. **Reset live values** restores the saved defaults. **Stop** and changing arrangements clear preview overrides. Use **Apply changes** to save an edited default to the project. Numbers use single precision. Integers range from −16,777,215 to 16,777,215 and loop counts must be nonnegative.

- Toggle a Boolean, type a numeric value or use the slider for a bounded range. An If can compare two inputs of the same type.
- Select an enum option in the inspector or choose a Switch row on the graph. Lavender shows the selection and mint shows the route taken. Wire each case and **Default**. An unlisted value follows Default. Legacy Number and Boolean controls can also choose a reachable Default value.

Changing the loop total preserves completed passes. The countdown includes the current pass. **Exit loop** or a true exit variable takes Done at the end of the pass, so an outro can play. **Stop** ends immediately. **Space** plays or pauses when the canvas has focus. Preview runs the SDK renderer compiled to WebAssembly using decoded PCM. Reopen an exported bank to hear the encoded audio.

### Arithmetic

Choose **Add node → Arithmetic**. Wire a numeric variable to **A** or select **Target variable** in the inspector. Click **+**, **−**, **×** or **÷** on the block or in the inspector. Both controls show the current operator and the formula updates as you edit.

Enter a signed number for **Y** or wire another numeric variable to its blue socket. Choose **Fixed value** under **Operand** to return to a number. Connect **Next** to the next block. For example, [multiplying Score by −3](docs/arithmetic-fixed.png) changes 20 to −60. [Adding Bonus](docs/arithmetic-playing.png) changes 20 to 25 and leaves Bonus at 5.

Echo rejects a fixed zero divisor. If a wired divisor is zero, the result exceeds the allowed range or an integer would receive a fraction, playback reports the skipped write, leaves A unchanged and follows Next. These writes consume no audio frames.

### Adaptive music

Use ranges within one recording, or choose **Add audio** in **Bank samples** to append up to 32 additional ADX or WAV files. Echo converts them to the first recording’s rate and channel layout. The combined decoded audio can occupy up to 256 MiB in the editor. Keep the original sources beside the project with distinct filenames. Echo verifies their hashes on reopen. Bank export combines the streams in a single payload. The original files stay untouched.

1. Drag samples onto the canvas. Select each Play and set **Playback**. Entry is an offset in decoded frames from the start of its range. Loop start, exclusive loop end and cues count from that entry. Match the linked sample loop or choose **Override linked loop**.
2. Connect each repeating Play’s **Next** to a decision path through If, Switch, Set variable or Arithmetic. Return each choice to a Play or End. Returning to the current Play keeps it running. A regular **Once** Play can serve as an intro, bridge or outro.
3. Choose the timing and blend on the outgoing Play. **Immediate** uses the next unrendered audio block. **Next beat** and **Next bar** use the arrangement tempo grid with BPM, beats per bar and a frame origin. **Custom cue** needs a named cue inside the repeating region and wraps to the next pass if needed. ADX loop metadata supplies no tempo or musical cues.
4. Choose **Hard switch** or **Crossfade**. The linear fade uses complementary gains so identical signals stay at unity. Enter a duration in frames that fits both passages. Preview shows the pending destination and remaining time. Latest valid input wins until the boundary is rendered. Set and Arithmetic writes on a pending route commit there. A running fade finishes before another change starts.

**Try the Forest examples** by running `python3 echo/tests/forest.py Forest` and opening the generated `Forest.echoproj` and `Forest.wav` together.

- **Forest** uses two **Synchronized variant** blocks in group Forest with matching loop bounds. The If reads InCombat. Off selects Exploration. On runs Set variable to set Intensity to Battle and enters Battle. With 120 BPM and four beats per bar, the next bar arrives every two seconds. A 1,600-frame fade at 32 kHz takes 50 ms. Switching back retains the shared musical position. Use entry offsets to align sources with different lead-ins.
- **Forest · Segments** uses **Looping segment** blocks. Select Intensity and choose Calm, Alert or Battle. The Switch selects a passage at the Phrase cue, 64,000 frames into each four-second passage. The new segment starts at its entry. Switching across groups also starts at entry.

![The Intensity selector queues Alert at the custom cue](docs/adaptive-segments.png)

Playback follows the SDK’s integer frame clock. A typical 128-frame preview block spans 4 ms at 32 kHz. AESND requests 576 mono or 288 stereo frames per refill. Queued audio and device latency add to these intervals.

## Import and export

| Input | Handling |
| --- | --- |
| PCM8 or PCM16 WAV | Reads mono or stereo WAV, forward `smpl` loops, cue points and named regions. |
| DSP, ADX, AFC, HPS, SSM, AST, WSYS or AAF + AW, RWS, AFS, RE4 RIT/SHD/SBH + SBB, DTK, AWD | Uses the [SDK readers and supported variants](https://github.com/capz/DolphinDotNet/blob/main/docs/gamecube-audio-formats.md). |
| ACB and embedded or external AFS2 AWB | Resolves unencrypted ADX waveform cues, single-member synths and single-track, single-note sequences. Imports named cues as separate arrangements and shares duplicate references. |
| Raw PCM and ADPCM | Mono signed or unsigned PCM8, big-endian mono or stereo PCM16, or interleaved stereo DSP ADPCM using the SDK predictor table. |
| Other | ATM1/ATM2, Echo banks and audio decoded by the installed browser, including MP3 and FLAC where available. Browser decoding uses 48 kHz. |

ADX can carry a native loop. Echo imports an intro when present, an infinite loop and a separate tail sample. Done leads to End unless you connect an outro. The full range remains available as a one-shot. With no loop, the default flow plays once. Select `song.adx.loops.json`, `song.loops.json` or an Audacity label text file with the source to import extra regions. Matching markers supply names. An embedded loop takes priority over a conflicting sidecar default.

![Imported ADX loop with exact sample positions](docs/adx.png)

AFS and standalone AWB directories supply entries, without a playback order. Echo keeps supported entries independent. Unsupported cues, multi-track or randomized behavior, HCA and encrypted streams are skipped with a warning or rejected if nothing is playable. Banks can contain up to 128 arrangements. Different rates and layouts within one archive are converted to a common rate and channel count.

**Ctrl+E** opens export. Choose a target rate and layout before saving.

- **SDK bank** writes a self-contained `.dndsound` with named samples, variables, arrangements and one shared PCM16 or ADX payload. For a single unchanged ADX source, Echo can reuse the original encoded bytes. Legacy DNB1 banks remain readable. Adaptive banks use DNB2 and require a compatible SDK. Reopening reconstructs a graph with automatic positioning. Keep the project for your exact layout.
- **ADX**, **mono DSP** and **PCM8/PCM16 WAV** can carry one selected loop. Use **Save named loop sidecar** for additional ADX markers.
- **ARAM PCM16 BE** and **ARAM stereo DSP** write headerless, 32-byte-padded data. Use **Copy C# playback code** to get the rate, valid frame count excluding padding and loop points for a loaded ARAM buffer. PCM plays directly from ARAM. Stereo DSP ADPCM uses buffered decoding.
- **ATM2** writes AnimalTown's direct PCM or buffered stereo ADPCM track at 16, 24 or 32 kHz. The selected end trims the file. The start becomes its restart position.

## Using a bank in DolphinDotNet

Mount storage first. Keep the bank and players alive through playback. Use the actual public names from your project.

```cs
using Dolphin.Audio;

using var bank = await SoundBank.LoadAsync("sd:/audio/Island.dndsound");
using var music = bank.CreateArrangement("Town theme");
music.SetNumber("passes", 3);
music.SetNumber("zone", 0);
music.Play();

// On later gameplay events
music.SetNumber("zone", 1);
music.SetBool("festival", true);
music.RequestLoopExit("Verse");

using var oneShot = bank.Play("harbor", loop: false);
using var repeating = bank.Play("harbor", loop: true);
```

For typed inputs, expand **Runtime IDs** in the variable inspector. These calls use the generated Forest examples’ IDs. Each player keeps independent values. Invalid IDs, types, ranges and option IDs raise errors. Check `PlaybackError` for invalid routing or decoder failures.

```cs
using var forest = bank.CreateArrangement("Forest");
forest.Play();
forest.SetBoolById("combat", true);
forest.SetIntegerById("passes", 4);
forest.SetFloatById("tension", 0.6f);
forest.ResetVariables();

using var segments = bank.CreateArrangement("Forest · Segments");
segments.SetEnumById("intensity", "alert");
```

Each arrangement uses one native streaming voice and independent variables. The default bank budget is 8 MiB, configurable up to 16 MiB including metadata. ADX checkpoints allow sample-accurate starts within compressed blocks. See the [SDK audio API](https://github.com/capz/DolphinDotNet/blob/main/docs/audio.md#echo-sound-banks) for runtime controls and memory details.

## Development

From this repository’s root, use Node 24, Python 3, Zig 0.13.0 and the sibling DolphinDotNet checkout pinned in [windows.yml](../.github/workflows/windows.yml). Set `ZIG` to an absolute executable path if needed. Set `DND_SDK` for tests when the SDK is elsewhere.

```sh
npm ci
python3 echo/build_codec.py ../DolphinDotNet
npm run test:echo
npm run build:echo
npm run echo
```

Run `python3 echo/tests/editor.py` and `python3 echo/tests/adaptive_editor.py` with Playwright and Chromium for the offline UI regressions. The latter takes an optional output directory for screenshots. To publish both Windows applications locally, install the .NET 8 SDK, run `npm run build` and then `python3 tools/build_release.py ../DolphinDotNet 0.2.0`. The two executables and checksum manifest appear under `release/files/`.

The WebAssembly renderer compiles GPL-2.0-only DolphinDotNet sources. The bundled notices identify the corresponding SDK and editor source revisions and include third-party licenses.
