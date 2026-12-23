# Echo

Echo is a Windows x64 sound bank and arrangement editor for DolphinDotNet. Download `Echo-<version>-win-x64.exe` from [Releases](https://github.com/capz/TexelDolphin/releases/latest). The unsigned standalone application includes .NET and uses the Microsoft Edge WebView2 Evergreen Runtime on Windows 10 or 11. All editing, playback and export run locally.

## Samples

Open audio with **Ctrl+O** or drag files onto Echo. For paired formats, choose the header and its partner together. The Windows file picker also finds matching files in the same folder. Pick a zero-based entry for indexed SDK sources. Supply the original rate and layout for headerless audio.

![Editing the harbor loop in Echo](docs/samples.png)

Drag across the waveform and press **R** for a range or **L** for a loop. Drag a handle or type the endpoints in time or sample frames. Scroll to zoom, Alt-drag to pan and use **Fit all** to reset the view. Start is inclusive and end is exclusive. Frames count per channel. **Audition loop seam** plays the end followed by the beginning. Switch off zero-crossing snap to adjust a handle precisely.

Ranges and loops share the source audio. Name a loop or use its generated label. Range names are required. Names are case sensitive and limited to 63 UTF-16 code units. A range can play once or repeat an inner loop after its lead-in. Renaming a sample keeps its graph links. Update any external C# references when changing public names.

**Ctrl+S** saves a versioned `.echoproj` with source basenames and hashes, samples, graph layout, defaults and export choices. Keep it alongside the original audio and any paired data file. For drag-and-drop, include all three as needed. Echo checks source identity before replacing the current project. **Ctrl+Z** and **Ctrl+Y** undo and redo changes. You can save incomplete wiring and finish it later.

## Arrangement

![Zone 1 selects harbor on the second pass](docs/arrangement.png)

Use **+** beside the arrangement picker to add a flow. Click the canvas to edit its name. Drag a sample onto the canvas or use **Add node**. Connect outputs by dragging a socket to a node or selecting the destination in the inspector. Dropping a wire on empty space lets you add its target. **Wrap in Loop** inserts a loop and its return around a selected Play. Set the entry with **Set as start**.

| Block | Behavior when reached |
| --- | --- |
| Play | Play one range or loop marker once, then follow Next. |
| If | Compare a Boolean or Number with a literal or compatible variable. Follow True or False. |
| Switch | Choose the first matching case or Default. Numbers use single precision. |
| Loop | Enter Body unless the count is zero. Choose a fixed number of total passes, a Number variable or Infinite. |
| End pass | Complete the innermost loop’s pass. Repeat or take Done after a requested exit, a true exit variable or the final pass. |
| End | Finish this arrangement. |

Add variables and edit their saved names and starting values under **Variable defaults**. Link them to blocks in the inspector. Use the controls on the blocks to try different paths before or during playback. Live changes stay out of the saved project and exported bank. **Reset live values** restores the saved defaults across the arrangement.

- Use **On** and **Off** to change a Boolean. For numbers, type a value, press the arrow keys or hold **−** or **+**. Each valid edit updates all blocks sharing the variable immediately. A loop count must be a whole number from 0 to 16,777,215.
- Select a **Switch** row to set its input. Lavender shows the selection. Mint shows the route already taken by the playing sample. The next time playback reaches the block it checks the input again.
- **Default** picks the first unused whole number starting at zero, or the remaining Boolean value. It is unavailable when both Boolean values have cases. You can also type any unmatched number. A case that would set an invalid loop count is disabled.

Changing the loop total preserves completed passes. The countdown includes the current pass. **Exit loop** or a true exit variable takes Done at the end of the pass, so an outro can play. **Stop** ends immediately. **Space** plays or pauses when the canvas has focus. Preview runs the SDK renderer compiled to WebAssembly using decoded PCM. Reopen an exported bank to hear the encoded audio.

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

- **SDK bank** writes a self-contained `.dndsound` with named samples, variables, arrangements and one shared PCM16 or ADX payload. Original ADX bytes are reused when rate and layout are unchanged. Reopening reconstructs a graph with automatic positioning. Keep the project for your exact layout.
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

Run `python3 echo/tests/editor.py` with Playwright and Chromium for the offline UI regression. To publish both Windows applications locally, install the .NET 8 SDK, run `npm run build` and then `python3 tools/build_release.py ../DolphinDotNet 0.2.0`. The two executables and checksum manifest appear under `release/files/`.

The WebAssembly renderer compiles GPL-2.0-only DolphinDotNet sources. The bundled notices identify the corresponding SDK and editor source revisions and include third-party licenses.
