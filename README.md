# Mesh coverage

[Explore the map](https://mesh.cowichan.org/coverage) · [Watch live relays](https://mesh.cowichan.org/coverage?live=1) · [Landscape demo](docs/mesh-activity.mp4) · [Portrait demo](docs/mesh-activity-portrait.mp4)

Where could a handheld radio reach the MeshCore network? How much does the ridge above town matter? This map estimates reception across coastal British Columbia, from Vancouver Island to the Lower Mainland. It also shows how packets spread through repeaters that regional observers can identify.

[![Predicted MeshCore coverage over Vancouver Island, the Salish Sea and the Lower Mainland](docs/coverage.jpg)](https://mesh.cowichan.org/coverage)

## Explore a path

1. Tap a point on land or water for estimated signal strength and the **Strongest link**. **Potentially in range** lists all predicted handheld links at or above the selected lower threshold, strongest first. Open **Terrain profile** to see the ground, trees and rooftops along the path.
2. Tap a white dot and expand **Potential neighbors** for estimated antenna-to-antenna links. Tap a row to inspect that path. **Open on Ridgeline** takes you to the full node page in a new tab. Choose **Show only this repeater**, then select a destination to examine a specific path.
3. Tap the legend to change the signal range. Blue starts near −113 dBm and amber reaches −72 dBm by default. Moving the endpoints recolours the existing estimate.
4. Drag the date slider or press **History** to see the network grow. The same button lets you pause and resume. Copy the address to share your centre, zoom and Live view. Private placements and local measurements stay on your device.
5. Switch on **Live** to see recent transmissions at your chosen heatmap opacity. Live waits while you explore history. Select **Today** to return to current activity. The browser remembers the switch setting. Mute and full screen stay beside the date. On narrow screens, tap the info icon and choose **Playback speed** in Map options.

## Look for gaps

Turn on **Coverage gaps** in Map options. Tap a hollow circle to see what share of the populated samples within 400 m fall below a planning margin of 10 dB above the lower endpoint. The map highlights areas where that share exceeds half. Scrub back a few months to compare, or choose **Preview a repeater here** to test a placement on today’s network.

The circle represents a neighbourhood. It cannot tell you who has reception or where you have permission to install equipment. Try a location you can actually use, check **Potential neighbors**, then do a radio test from the street and from the intended mounting height.

## Try a repeater

**Map options → Preview repeater placement** adds a yellow pin on today’s map. Drag it, adjust the height, or hide it to compare the prediction. You can keep multiple previews in this browser. They never publish.

An existing repeater starts at an assumed 4 m above ground unless someone has reported a height. **Refine height & location** opens the preview. Set a height from 1 to 100 m with the slider, number field or one-metre buttons. A storey is roughly 3 m. Drag the pin or tap in the 150 m circle. Arrows appear for 2 m adjustments once the pin moves.

Select **Preview changes** to review before publishing. A shared location requires permission to disclose it. Community reports are public and unverified. Turnstile protects publication. The latest publisher can reopen the editor on the same device to undo a report for one hour. Five publications per connection per hour and a regional ceiling of 32 per Pacific day protect the service. Local experimentation does not count.

## Present the map

Press **K** to play or pause history, **M** for sound and **F** for full screen. Choose 0.5×, 1× or 2×. Presentation controls fade while idle and return on movement or a tap. History loops in presentation mode. In iPhone Safari, use Share → Add to Home Screen → Open as Web App, then launch the icon to remove the browser toolbar.

Sound starts muted. In Map options, choose **Electric** (the default) or **Music** under Sound effects. The same choice applies to history and Live. Music uses separate recorded marimba performances for the two kinds of activity. The browser remembers the selection, speed and mute setting. See [audio sources and editing](docs/sound.md).

The two 25-second demos use three excerpts of observer traffic on 24 December 2026. Playback represents hop order. Timing is illustrative.

## What the map can tell you

- **Predictions** model the strongest 909 MHz path to an outdoor handheld 1.5 m above ground. The model assumes 22 dBm EIRP and 10 dB of additional loss. It traces up to 120 km. It cannot guarantee reception indoors or a return path.
- **Fixed repeaters** exclude vehicle emoji and names containing TruckPeater, TruckPeter, CarPeater or CarPeter in any capitalization. Other names containing “mobile” stay eligible.
- **History** begins with Ridgeline’s first and last observations. A scheduled refresh checks the directory every 15 minutes. A site drops out after seven days without a sighting or when it disappears from the directory. Positions before collection began are estimates. Moves of at least 50 m create new daily intervals. Current community corrections apply to that location throughout its interval. Temporary outages may be missing.
- **Live** uses observed flood paths. Only consecutive, unambiguous relay identifiers get a line. A missing line can mean an observer missed the path or several repeaters share a short identifier. Direct and trace packets do not create inferred links.
- **Measurements** are optional. Import a MeshMapper Coverage JSON or All Pings CSV in Map options. On today’s combined view, nearby observations influence colour within 450 m. The dBm value stays a prediction. The file remains in the current tab. An approved regional [MeshMapper key](https://wiki.meshmapper.net/coverage-api/) is required for an automatic feed.

## Development

The repository includes the compiled radio model and map tiles. A normal checkout can run without downloading the elevation sources or signing into a Cloudflare account. Use Node 22.23 or a compatible newer version and npm.

```sh
npm ci
npm run build
npm test
npm run test:worker
npm run dev
```

Open the printed local URL with `/coverage/` appended. Development uses local KV and D1 state and Cloudflare’s test widget on localhost. An internet connection supplies Ridgeline and basemap data. `npm run build` generates the Worker types, checks both TypeScript projects and builds the Worker and static assets. Use `npm run check` for subsequent type checks. `npm run test:worker` runs the built Worker and its directory collector with temporary storage and a synthetic directory. It verifies duplicate delivery, recovery after an oversized response and seven successful refreshes. It never calls Ridgeline or publishes an edit.

`npm run check:release` verifies a staged copy when private deployment settings are available. `npm run deploy` repeats that check on the exact copy it uploads.

Community reports have a private revision history and tiered recovery copies. See [reviewing edits and rolling back abuse](docs/recovery.md) for the operator commands.

See the [implementation and deployment guide](docs/architecture.md), [design notes](docs/design.md), and [verification notes](docs/verification.md).

## Data and acknowledgements

- [Ridgeline](https://ridgeline.meshbc.ca/nodes) supplies the public repeater directory and observer stream. [Cowichan Mesh](https://mesh.cowichan.org/) has the local radio settings and field guide.
- [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).
- [Natural Resources Canada MRDEM](https://open.canada.ca/data/en/dataset/18752265-bda3-498c-a4ba-9dfe68cb98da). Contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).
- BC Gazetteer place names contain information licensed under the [Open Government Licence – British Columbia](https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc).
- Population estimates from Bondarenko et al. (2025), University of Southampton, [WorldPop Canada 2024, R2025A v1, constrained 100 m grid](https://hub.worldpop.org/geodata/summary?id=72814), [DOI 10.5258/SOTON/WP00839](https://doi.org/10.5258/SOTON/WP00839), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The map uses selected sample positions near developed areas, aggregated by neighbourhood.
- © [ESA WorldCover project 2021](https://esa-worldcover.org/en/data-access). Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium. Land cover was aggregated and combined with elevation data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Produced in part using Copernicus WorldDEM-30 and WorldDEM-90 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.
