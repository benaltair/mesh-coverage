# Sound on the map

Sound starts muted. The browser remembers the setting, although it can require a tap before resuming audio. It downloads only the selected recording after sound is enabled. The application plays short, pre-edited samples from the three WAV files in `public/audio`.

## Live and playback

Two original marimba performances were made with OpenAI Sound for this project. The source recordings in `data/recordings` are mono PCM copies.

- **Live** uses 63 attacks from `wander.wav` in their original order. The browser triggers a strike at a mapped transmission, with the stereo position following the source. Recent traffic shown on connection is silent.
- **Playback** uses 25 attacks from `retrospect.wav`. Its lower register and longer release give playback a more restrained character. At 1×, two sites that appear together can sound 92 ms apart. Several strikes in quick succession raise the level slightly.

Neither mode composes notes in the browser. Each recording has its own playhead. Only the spacing changes with events. Four voice slots, a short fade on reuse, a small level reduction during bursts and filtered room reflections keep the sound soft.

## Electric

A low ballast hum comes from [samwd · 457438](https://freesound.org/people/samwd/sounds/457438/), shared on Freesound under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The source copy is `sam.wav`. Only the part after the switch is used. There is no click layer.

Eight short pulses and four longer ones are cut from that recording. One to four short pulses alternate with one or two longer ones. Each family shuffles independently. Pulses last 80–284 ms before small playback-rate variations. A 25 ms gap follows the end of each pulse. Dense arrivals skip sounds instead of queuing them. No audio from the reference video is included.

## Rebuild

With the Python environment in [the build guide](architecture.md) active, run `python scripts/prepare_effects.py` from the project root. It filters and edits the original takes, balances short-window levels, adds a small amount of room sound and writes mono 22.05 kHz sample banks. The boundaries in `src/live/contacts.json` are shared by the editor and player. Use `npm test` to check frame lengths, silent boundaries, level limits, voice allocation and event timing.
