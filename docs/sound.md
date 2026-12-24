# Sound on the map

Sound starts muted. Both Live and history default to Electric. Tap Electric or Music in Map options to switch both. The browser remembers the setting, although it can require a tap before resuming audio. It downloads only the selected recording after sound is enabled. The application plays short, pre-edited samples from the three WAV files in `public/audio`.

## Live and playback

Two original marimba performances were made with OpenAI Sound for this project. The source recordings in `data/recordings` are mono PCM copies.

- **Live Music** uses 63 attacks from `wander.wav` in their original order. The browser triggers a strike at a mapped transmission, with the stereo position following the source. Recent traffic shown on connection is silent.
- **History Music** follows 232 strikes from `meander.wav` in the order they were recorded. The longer performance explores open, suspended harmonies. The design follows [voice leading](https://musictheory.pugetsound.edu/mt21c/VoiceLeading.html) and [stepwise motion](https://openmusictheory.github.io/melodicKeyboardStyle.html) for a sense of movement with fewer sudden jumps. At 1×, two sites that appear together can sound 92 ms apart. Several strikes in quick succession raise the level slightly.

Each performance keeps its pitch, sequence and independent playhead. Events set the spacing. The browser decodes at the output rate, then shapes a 7 ms attack and a 96 ms release into each 448 ms clip. Dense arrivals reduce the gain of new strikes. Music can finish naturally at the fastest accepted rate of one strike per 32 ms in history or 47 ms in Live.

One [AudioContext](https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/AudioContext) requests balanced latency. Each [one-shot source](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode) starts 40 ms ahead on its clock. At most 16 gain and pan connections are reused, with a silent gap before changing parameters. Pausing and muting fade active voices for 45 ms. The map does no audio cleanup on individual note endings.

## Electric

A low ballast hum comes from [samwd · 457438](https://freesound.org/people/samwd/sounds/457438/), shared on Freesound under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The source copy is `sam.wav`. Only the part after the switch is used. There is no click layer.

Eight short pulses and four longer ones are cut from that recording. One to four short pulses alternate with one or two longer ones. Each family shuffles independently. Pulses last 80–284 ms before small playback-rate variations. If another repeater appears during a pulse, the current buzz fades out over 9 ms before the next begins. A single voice handles arrivals 32 ms apart or more. Coincident arrivals share one pulse. No audio from the reference video is included.

## Playback checks

With the dev server running, open `/coverage/checks/audio.html` locally. It renders the actual recordings through the application player in silence at 44.1 and 48 kHz. The tests measure digital peaks, the largest difference between adjacent samples, gaps inside a Music burst and the final return to silence. The test page stays out of the production build.

At both rates, 250 history strikes in eight seconds peaked near −34.3 dBFS and 171 Live strikes peaked near −36.5 dBFS. Neither had a gap of silence during the burst. Electric peaked near −36.0 dBFS with deliberate short gaps. Offline rendering checks the mix. It cannot detect missed real-time audio deadlines or a physical speaker problem.

An EBU R128 comparison used the same event times for each sound. Levels are approximate integrated LUFS before the device volume control.

| Event trace | Electric | Music |
| --- | ---: | ---: |
| History 0.5× | −49.8 | −50.0 |
| History 1× | −48.9 | −48.8 |
| History 2× | −48.3 | −47.4 |
| Live | −50.3 | −50.1 |

## Rebuild

With the Python environment in [the build guide](architecture.md) active, run `python scripts/prepare_effects.py` from the project root. It filters and edits the original takes, balances short-window levels, adds a small amount of room sound and writes mono 22.05 kHz sample banks. The boundaries in `src/live/contacts.json` are shared by the editor and player. Use `npm test` to check frame lengths, silent boundaries, level limits, voice allocation and event timing.
