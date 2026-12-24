# Release checks · 24 December 2026

## Design comparison

The [original concept](concept.png) and the [public map](coverage.jpg) were inspected together at 1536 × 1024.

| Area | Observed result |
| --- | --- |
| Map | The map fills the frame. The regional default includes Vancouver Island, the Strait and the Lower Mainland. |
| Relief | Shaded land and dark coastlines remain visible above water and in areas without a signal. Roads are pale. |
| Signal | The blue-to-amber field follows real terrain shadows. The two numeric dBm endpoints replace the original weak and strong labels. |
| Markers | Small white fixed-site dots stay legible on light and dark cells. Yellow diamonds distinguish private placements. |
| Header | A single regional title, an info icon and Live replace the original local title, second line and chevron. |
| Transport | The history rail remains centred at the bottom. Playback speed, mute and full-screen controls sit alongside the date. The return-to-today arrow points forward. |
| Mobile | Location refinement hides the timeline and leaves space to touch the marker. The height readout sits above the control. |

## Interaction and service checks

- The public desktop page loaded with the map ready, grid data visible and no failed resource requests in the recorded check. The root Cowichan Mesh site retained its original content. Both forms of the coverage URL worked.
- A touch-enabled browser at 375 × 640 and 720 × 360 exercised the editor. Drag, tap, 2 m nudge, cancel and review were checked. In portrait, 54 m showed about 18 storeys, 100 m showed about 33, and 101 m blocked review. The slider reaches 100 m. One-metre buttons measured 44 px. Dragging stopped at 150 m, and Accept preserved the preview height.
- Public checks at 375 × 640 found Duncan North strongest and two other handheld paths at downtown Duncan. Prevost had 16 potential neighbors at −113 dBm. Each list opened a terrain profile with the correct endpoint heights. A local-only pin at Duncan had seven predicted fixed links and was removed after the check.
- A local Turnstile test published 54 m and 100 m, displayed Community reported, and restored the original height. The thank-you message fit in the header at 320 px. Production testing stopped at the review screen. Requests with a bad origin, missing or invalid proof, and a height above 100 m were rejected.
- Tests covered time boundaries, feed outages, shared positions, publication races, undo, quotas, radio loss, coverage tiles, terrain profiles, preference recovery, map framing, live branch timing and audio levels.
- Presentation controls faded and returned. The background browser exercised the presentation fallback. Native fullscreen on physical iOS hardware was not verified.
- At 375 × 640, twelve consecutive height changes kept the same URL centre and zoom, viewport scale 1 and 188 px circle diameter. A drag then exposed the directional buttons and the public-location permission check. Browser emulation cannot rule out device-specific Safari gestures.
- Playback sound switched between Electric and Marimba and persisted on reload. An offline browser render fired 250 history strikes in eight seconds at both 44.1 and 48 kHz. The peak was −17.58 dBFS or lower and both tails ended in silence. This checks the mix, without simulating hardware buffer underruns.
- Two presentation exports were checked for frame size, duration, audio and sequence. The sound check used the same event scheduling and gain policy as the app. The live bridge was checked against actual observer traffic.
- A clean export built with Node 22.23 and npm 10.9 without private deployment files. The release check verified the public asset list, terrain and path pages, worker configuration and exclusions. Private measurement data was absent from the build.

These checks cover behaviour and consistency. On-air agreement still needs independent field observations.
