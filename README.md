# Stem Tracker

A FastTracker-style multichannel music tracker that can record any audio playing on your computer, split it into stems and let you sample from them.
It's a toy project. The UI is in **English and Finnish**: it follows the browser language, and *More… → Suomeksi / In English* switches it. Contributions are welcome.

![Pattern editor](docs/pattern.png)

![Studio with separated stems](docs/studio.png)

## Features

- Pattern editor with FT2 semantics: speed/ticks, XM effects, linear/Amiga pitch, envelopes. Imports MOD and XM
- Recording of system audio, a microphone or an audio file, with stem separation by [Demucs](https://github.com/facebookresearch/demucs) (4 or 6 stems)
- Sample editor: trim silence, level, crossfade loops, 8-bit and more
- Shared sample library available in every song
- **Tracker copy**: turns a recording into a pattern-based tracker song that sums back to the original sample-for-sample, ready for remixing
- **Compact** and **Chop**: merge similar bars into a compact remix version, or chop bars into per-row slices
- Optional AI features (see below)
- Key maps for **Stem Tracker**, **FastTracker II** and **Impulse Tracker / Scream Tracker 3**, plus your own bindings

## Requirements

- macOS (tested; Linux should work) with [uv](https://docs.astral.sh/uv/). On first start, uv installs Demucs and PyTorch, about 2 GB
- **Google Chrome**, or another Chromium-based browser
- Optional: the [Claude Code](https://claude.com/claude-code) `claude` command, needed for the AI features: AI-sample, AI edit, AI review and AI remake

## Running

    ./server.py              # opens http://localhost:8303

No build step: edit a file and reload the page.

## Keys

*More… → Keys…* picks a key map and lets you rebind any action: click a key to remove it, + to add one. Your changes are saved in the browser.

- **Stem Tracker** (default): Enter plays and stops, Space toggles edit mode, F5–F8 play/stop, Cmd/Ctrl+C X V Z.
- **FastTracker II**: Right Ctrl (or Right Cmd on a Mac) plays the song, Right Alt/Option plays the pattern, Right Shift records, Space stops or enters edit mode,
  F1–F7 select the octave, F9–F12 jump within the pattern, Alt+Q…K jump to channels 1–16, Shift/Ctrl/Alt+F1–F5 do track/pattern/block transpose, cut, copy and paste,
  Caps Lock or `<` is note off, ` changes the edit step, and Delete/Insert/Backspace work as in FT2.
- **Impulse Tracker / Scream Tracker 3**: F5–F8 play/stop, F2/F3 switch views, Alt+B/E/L/U mark blocks, Alt+C/Z/P copy, cut and paste, Alt+Q/A transpose,
  1 or ` is note off, `.` clears a field, Delete/Insert remove and add rows.

On a Mac the F keys may need Fn, and the browser keeps a few shortcuts for itself (such as Cmd+W and Cmd+Q).

## Browsers

| | Chrome | Safari | Firefox |
|---|---|---|---|
| Tracker, samples, saving | ✓ | ✓ | ✓ |
| Recording and sampling system audio | ✓ | ✗ | ✗ |
| Microphone and file import | ✓ | ✓ | ✓ |

Capturing system audio (`getDisplayMedia` with audio) only works in Chrome. In Safari and Firefox you can import an audio file or use a microphone.

Only record and sample material you have the rights to. Many streaming services' terms forbid recording.

## Why the AI goes through the Claude Code CLI

The AI features call the local `claude -p` command instead of the Anthropic API directly. You don't need an API key, and the calls run on your own Claude subscription.
It also saves tokens: no audio is ever sent to Claude. Only patterns as text, note lists and measured numbers go over, and all heavy audio processing runs locally.
The call is sandboxed: no tools, no MCP and no session history (`--tools "" --strict-mcp-config --no-session-persistence`).
The model is set by `STEM_AI_MODEL` and defaults to `sonnet`. If the command doesn't respond, the features fall back to local analysis alone where possible.

## Languages

The source texts are Finnish and wrapped in `fi('…')` or ``fi`…` ``. `web/i18n.js` looks them up in `web/en.js` when the UI is in English.
The AI features answer in the same language: the browser sends a `lang` cookie, and the server tells Claude which language to use.

## Layout

- `web/engine.js`: the tracker engine, run in an AudioWorklet. Playback and WAV export use the same code
- `web/pattern.js`, `sample.js`, `studio.js`: the three views
- `web/formats.js`: .stk (own format), .mod and .xm (read only), WAV
- `server.py`: static files, the disk library, Demucs separation (MPS/CUDA/CPU) and the AI endpoints
- `songs/` and `library/`: your own songs and recordings, kept out of git

## AI-sample

`notes.py` transcribes the notes of a stem and builds a sample. `ai.py` asks the local `claude` command to make the decisions.

There are three modes:

- `phrases.py` cuts repeating phrases into loops that keep the original sound, one phrase per white key (`inst.slices`)
- `notes.py` turns a single note into a playable instrument
- `hits.py` handles drums and other unpitched sounds. The attack stays original, and only what doesn't repeat across the same drum's other hits is attenuated

## Sample library

`samples/` is shared by all songs. You can also drop ordinary audio files into it: wav, aiff, mp3, flac, m4a or ogg.

## AI edit

Describe in your own words what to do with a selection. `assist.py` asks Claude for pattern cells and an effect chain, and `web/fx.js` renders the effects in the browser.
Claude doesn't run code. It only chooses from a fixed set of effects.

## Tracker copy

`web/copy.js` cuts the separated stems and the separation residual bar by bar into patterns (`inst.keys = "all"`, one key per slice). The sum matches the original sample-for-sample.

## File size

`pack.py` compresses a saved song's samples losslessly to FLAC and verifies the result byte for byte before saving. The browser always receives a plain `STK1` file.

`web/compact.js` makes a compact remix version of a copy. Similar bars are merged, and seams are crossfaded (`inst.soft`).

"Save small version" uses Ogg Vorbis for long samples. MP3 shifts the audio by 676 samples, which breaks loops.

`web/chop.js` chops bars into rows with the Zxx effect, which starts at position xx/256 of the slice. No new audio is created.

## Screenshots

| | |
|---|---|
| ![AI-sample](docs/ai-sample.png) AI-sample turns phrases into loops | ![Sample editor](docs/sample.png) Sample editor |
| ![AI edit](docs/ai-muokkaus.png) AI edit in your own words | ![AI review](docs/ai-arvio.png) AI review with suggestions |
| ![AI remake](docs/ai-versio.png) AI remake of a whole song | ![Tracker copy](docs/tracker-kopio.png) Tracker copy made from a recording |

## Contributing

Contributions are welcome: issues, pull requests and ideas. Especially wanted:

- more UI languages: copy `web/en.js` and translate the values
- Linux and Windows support
- workarounds for Safari's lack of system audio capture

The project has no build step and no automated tests: edit, reload and try it out.

## License

MIT. Stem separation uses [Demucs](https://github.com/facebookresearch/demucs) (MIT).
