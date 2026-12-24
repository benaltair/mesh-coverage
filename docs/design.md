# Design notes

[The initial direction](concept.png) explored a valley-scale heatmap. The [current map](coverage.jpg) opens on the wider region. Both views use a full-bleed map, shaded relief, small outlined white repeaters, pale roads and a dark shoreline. Geography and the propagation model determine the shapes on the map. The generated [concept](concept-prompt.txt) is only a design reference.

The title reads **Predicted mesh coverage**. Its info icon opens Map options. Live sits beside it. The right edge holds search, zoom and location controls. The legend shows the two dBm endpoints. Select it to adjust the range. On a phone the Live toggle keeps the timeline in one row. The three dots beside full screen reveal speed and sound. Play expands the controls, and map gestures fold them away. The compact date, track and full screen button stay in place when Live changes. Short portrait screens leave room above the legend for Victoria on first load. Shared links retain the selected view.

Historical arrivals brighten in place. In Live, gold indicates a new transmission and blue a cooling relay. The moving head of a short trace shows direction. No lasting trails or expanding rings obscure the map. During presentation, a tap or mouse movement brings back the controls.

Small screens use a bottom sheet. The height and estimated storeys sit above the slider. The location handle stays visible while you adjust the height. Drag or tap inside the 150 m circle. Directional buttons appear after a move. The map fits the circle on entry and viewport resize. Adjusting the height stays at the same zoom. Preview pins use yellow diamonds so they remain distinct from public repeaters. Changes are private until reviewed and explicitly published.
