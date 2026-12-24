# Sound on the map

Sound starts muted. Both Live and history default to Electric. Tap Electric or Music in Map options to switch both. The browser remembers the setting, although it can require a tap before resuming audio. It downloads only the selected recording after sound is enabled. The application plays short, pre-edited samples from the three WAV files in `public/audio`.

## Live and playback

Two original marimba performances were made with OpenAI Sound for this project. The source recordings in `data/recordings` are mono PCM copies.

- **Live Music** uses 63 attacks from `wander.wav` in their original order. The browser triggers a strike at a mapped transmission, with the stereo position following the source. Recent traffic shown on connection is silent.
- **History Music** follows 232 strikes from `meander.wav` in the order they were recorded. The longer performance explores open, suspended harmonies. The design follows [voice leading](https://musictheory.pugetsound.edu/mt21c/VoiceLeading.html) and [stepwise motion](https://openmusictheory.github.io/melodicKeyboardStyle.html) for a sense of movement with fewer sudden jumps. At 1×, two sites that appear together can sound 92 ms apart. Several strikes in quick succession raise the level slightly.

Each performance keeps its pitch, sequence and independent playhead. Events set the spacing. Live has four voices with gain reduction in bursts. History has six to let more tails ring. The browser separates each decoded recording into individually tapered clips, starts them 12 ms ahead on the audio clock, and fades a reused slot to silence over 45 ms before stopping the old source. The [Web Audio parameter guide](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices) covers gain scheduling.

## Electric

A low ballast hum comes from [samwd · 457438](https://freesound.org/people/samwd/sounds/457438/), shared on Freesound under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The source copy is `sam.wav`. Only the part after the switch is used. There is no click layer.

Eight short pulses and four longer ones are cut from that recording. One to four short pulses alternate with one or two longer ones. Each family shuffles independently. Pulses last 80–284 ms before small playback-rate variations. If another repeater appears during a pulse, the current buzz fades out over 9 ms before the next begins. A single voice handles arrivals 32 ms apart or more. Coincident arrivals share one pulse. No audio from the reference video is included.

## Rebuild

With the Python environment in [the build guide](architecture.md) active, run `python scripts/prepare_effects.py` from the project root. It filters and edits the original takes, balances short-window levels, adds a small amount of room sound and writes mono 22.05 kHz sample banks. The boundaries in `src/live/contacts.json` are shared by the editor and player. Use `npm test` to check frame lengths, silent boundaries, level limits, voice allocation and event timing.
