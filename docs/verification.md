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
- The [silent audio checks](sound.md#playback-checks) ran on Chromium and macOS WebKit at 44.1 and 48 kHz. In eight seconds, all 250 historical strikes, 171 Live strikes and 250 Electric contacts were admitted in their respective tests. Peaks were below −34 dBFS, adjacent sample differences below 0.0013 and all tails ended in silence. Neither Music burst contained a silent gap. Listening on a physical iPhone is still unverified.
- With the gap layer enabled, the Duncan area at 48.778591, −123.707771 showed 61% of 88 sampled cells below −103 dBm on 25 November and 2% on 26 November after Duncan North appeared. The panel changed its strongest path from Prevost to Duncan North. This historical comparison uses a present-day terrain and population model.
- Live connected on Today, paused while the previous date was displayed, resumed on return, and switched off independently. The compact player kept one row at 320 × 568, 375 × 640 and 393 × 852. At 393 px wide it stayed 67 px tall with Live on. More controls expanded it to 108 px. Zooming returned it to 67 px while playback continued. The extra controls could be opened by touch. Touch, zoom and wheel input folded them away while history continued. A 568 × 320 landscape check found crowded months, then confirmed that the shorter rail used two labels.
- All 337 active entries had complete public Ridgeline node links at the time of the test. The Prevost detail URL loaded a matching repeater page. Local trials omit the link. The Worker saved the active directory and four community reports were present when the daily archive was checked.
- Two presentation exports were checked for frame size, duration, audio and sequence. They are illustrative edits using captured event times. The interactive player has its own volume settings. The live bridge was checked against actual observer traffic.
- All 70 automated tests passed. A 96-poll test checked that a stable day uses at most 26 KV writes including the backup. Expiry tests covered sites going quiet and returning, including a sighting that arrives just before an older one would expire.
- Seven successful refreshes of the built Worker and one intentionally failed poll ran with disposable SQLite, KV and D1 storage. The input included a UTF-8 site name split across two reads, a height correction, a new repeater, a relocation, a vehicle rename and a removal. Reordering the same rows left the capture time unchanged. Simultaneous duplicate triggers caused one fetch. Replaying the same or an older trigger after eviction skipped the fetch. A chunked response exceeding 4 MiB left both archives untouched. The same scheduled time succeeded on retry, then skipped a repeat. A separate comparison against a captured directory matched the earlier output for 50 changes.
- Two production triggers used 0.383 and 0.345 ms of Worker CPU. The directory collector took 9.444 and 14.394 ms of its separate CPU budget. Cloudflare counted 0.275 GB-s of object duration in total, including an hourly save. The public directory and the daily record had the same capture time and identical fields across 337 active sites. These are two observations on one day.
- A clean export built with Node 22.23 and npm 10.9 without private deployment files. The release check verified the public asset list, terrain and path pages, worker configuration and exclusions. Private measurement data was absent from the build. The production Worker and 4,052 site files matched the clean build byte for byte. The release check also ran with numbered terrain copies in the build folder. A later check found 37 missing files in that temporary output. All 37 public copies matched their originals. Building the upload from the original public assets restored the entire tile set in isolation. Cloudflare’s `.assetsignore` excludes these names and the check still requires every original.

These checks cover behaviour and consistency. On-air agreement still needs independent field observations.
