# Browser test of the live site (simulation)

Run 1, 15 Dec 2026, about 12:00 IST, by tony-claude. Site: https://farrizjoy.github.io/quantaqrious-qkd/
Browser: headless cloud Chromium at 1366x860 and 600 px wide. **This browser has no WebGL**, so the
3D canvas, FPS, 3D overlaps and the fly-through could not be judged here. Someone needs to open the
twin once on a laptop with a real GPU before 12:40 and check those four things.

## 3D twin (twin/)
- WebGL fallback works: the centre shows "The 3D view needs WebGL. The simulation still runs" and every panel stays live. Readout shows "– fps · – calls · – tris" (expected without WebGL).
- Eve on L0 works: QBER jumps to about 25–28%, the link is struck through with "Key discarded", Secret key reads "none (abort)", and the route chip switches to "Control → Paint → Final" with a "Rerouted via Paint Shop" status. The chip took about 3–4 s to switch after the QBER went red.
- Send command works: the button disables, the hex ciphertext shows "in flight…", then "✓ START LINE 2 at Final Assembly" via Control → Paint → Final.
- Reset works: all links back to about 2–4%, Eve off, route back to Control → Body → Final, key bits restart.
- Fly-through: no button in the fallback UI and F does nothing without WebGL. Not testable here.
- Small issues:
  - The ciphertext hex wraps mid-byte in the left panel ("4b c" / "9"). Suggest `word-break: keep-all` or a non-breaking space between bytes.
  - QBER 60 s chart: a few seconds after Eve went on, the whole 60 s window showed L0 near 25%, not just the last few seconds. Sifted bits also jumped about 10x in 4 s. Could be catch-up after throttled frames in a headless browser; worth a look on a real machine.
  - After Reset, the hidden status line still says "Rerouted via Paint Shop" (screen readers only).
- No visible errors. I had no console access in this browser, so console errors are not checked.

## Story page (index.html)
- Loads, title "QuantaQrious QKD: catch a spy with a single photon". Hero falls back to the SVG figure without WebGL; text, Start and 3D twin buttons all readable once the fade-in ends.
- Sections 01–10 all render with their Replay / Eve / noise / source buttons. Section 09 "Checked three ways" fills in only when scrolled into view (empty in an instant snapshot, full after about 2 s): JS 25.28%, NumPy 24.90%, Qiskit 25.95% for full Eve, S = 2.828 / 2.841 / 2.845. Not a bug.
- Section 09: the Qiskit card's longer source line pushes its rows about 20 px lower than the other two cards, so the rows don't line up. Cosmetic.
- At 600 px wide the layout stacks with no overlap.
- Footer links: 3D twin, Classic lab, GitHub.

## Run 2 (after the campus scale-up), about 12:06 IST
Same browser, still no WebGL, so the campus halls, scale presets, perf readout and naive-vs-optimised toggle can't be seen here.
- Twin page loads with the scale-up code in (campus.js, campusnet.js, perf.js). It shows "Building the plant…" for a moment, then the same WebGL fallback. Panels, Eve, Send command and Reset behave as in run 1.
- The live site serves twin/assets/campus/index.js with the latest campusParts (checked by opening the file on the Pages site), so campus.js can swap in the asset pack.
- Asset fit for campus.js checked in node against its stand-ins: AGV now faces +x, conveyor is 1.4 m (no overlap at the 1.4 m pitch), light, tray and rack sized to the stand-ins. All parts have position, normal and color.
- Still needs a GPU check before 12:40: 64-hall preset FPS, draw calls, that the swapped assets look right (AGV direction, conveyor joins, cars on the belt), and Eve on a campus link.

## city.html, run 1, about 12:34 IST (Tony's Windows Chrome, Intel UHD 620, WebGL hardware via ANGLE D3D11)
- Loads with no console errors. Readout: Buildings 58,238 · roads/rail 7,130 / 306 · triangles in scene 7,18,813 · drawn 5,69,298 · draw calls 224 · build time 3.2 s · page frame loop 60/s. "FPS while moving" stayed "–" because the view could not be moved (next point).
- **BLOCKER: the loading overlay #status ("Building 58,238 real buildings…") never hides.** It stays full-screen (1366x633, pointer-events auto) on top of the canvas after the build finishes, so drags do not rotate the map and clicks never reach a fibre. Eve by clicking a link cannot work as it stands. Fix: hide #status when the build ends (display:none, or pointer-events:none on it).
- Small: numbers use Indian grouping (7,18,813; 12,28,800) while the factory twin uses 718,813 style. Pick one.
- Panels (QKD fibre network, QAOA vs exact, Measured live) do not overlap each other at 1366x633.

## city.html, run 2 after the overlay fix (5cd48db), about 12:42 IST, same Chrome
- Fixed: the loading overlay now hides; the canvas is on top and drag rotates the map.
- Eve works: clicking a 0.4 km fibre on the Egmore → Mylapore route turned it red, Links aborted 0 → 1 (secure 2,115), and the route moved from 75 hops / 7.4 km to 55 hops / 8.0 km.
- Readout: 58,238 buildings, 7,18,813 tris in scene, 3,68,876 drawn, 163 draw calls, build 1.8 s. No console errors.
- Still open: "FPS while moving" stays "–" after a drag (it never fills in). Worth showing a number, since FPS is the headline for the optimisation story.

## 3D twin, full campus (64 halls) on a real GPU, about 12:45 IST (Tony's Chrome, Intel UHD 620, twin/?v=2)
- Plant view before growing: 37 fps measured, 50 draw calls, about 78k triangles, 56 plant meshes.
- After "Grow to full campus (64 halls)": **60 fps, 63 to 71 draw calls, about 219k to 223k triangles, 30,066 objects (30,000 instanced + 66 plant meshes)**, LOD far 8 chunks, 8 of 8 chunks in view, pixel ratio 1 (cap 1.5), render on demand. Unbatched equivalent shown as 30,000 draw calls. QKD readout: 73 links, 0 aborted.
- While dragging, the corner readout dipped to 16 fps for a moment, then went back to 60 when the view settled.
- Eve on L0 at campus scale works: QBER went to 28.7%, the key was discarded, and the route moved to Control → Paint → Final. Remove Eve restored it.
- Clicking a thin campus fibre in the grid did not select it (the panel stayed on L0). Campus links are hard to hit with the mouse. A wider pick radius would help if Eve on a campus link is part of the demo.
- No console errors. The halls render as a clean grid with no overlap seen in the top view.

## Final check before 1 PM, about 12:56 IST (Tony's Chrome, ?v=3)
- city.html: loads, no console errors, "FPS while moving" now shows a number (31). 58,238 buildings, 237 draw calls, build 2.8 s. New layer buttons (Water, Parks, Power grid, Places, Labels) show.
- twin/: loads, 60 fps, 54 draw calls. Eve on L0 (key 1): 25.8%, key discarded, route moves to Control → Paint → Final. No console errors.
- index.html: story page loads, no console errors.
- Campus fibre click target is still 3.2 wide (not changed). Use the L0 to L3 Eve buttons in the demo.

## city.html with traffic, about 13:17 IST (Tony's Chrome, Intel UHD 620, city.html?v=4)
- Loads with traffic.js and vehicles.js (both 200). No console errors.
- Traffic panel: about 4,100 vehicles moving, 55 to 119 stopped (most at red), 162 traffic lights, average 22 to 24 km/h, daytime density.
- Readout: 58,243 buildings, 5,235,376 tris in scene (4,516,270 detailed), 1.05M to 1.42M drawn, 177 to 244 draw calls, FPS while moving 33 to 34, build 8.2 s (was 1.8 to 2.8 s before the detailed buildings).
- Layout bug: the Traffic (simulated) panel sits on top of the "Chennai right now" weather panel at 1366x633, hiding its tiles.
- Vehicles are only a few pixels at the default and a closer zoom, so the judges may not notice the traffic. A "follow a vehicle" or close-up camera preset would show it off.

## city.html at Chennai-peak traffic (after 7e3dac1), about 13:21 IST (Tony's Chrome)
- 20,550 vehicles moving, 450 stopped (330 at red), 162 lights. No console errors.
- Triangles drawn rose to 4,336,896 (was 1.05M to 1.42M with about 4,100 vehicles), FPS while moving fell to 24 (was 33 to 34). Draw calls 183, build 8.6 s.
- The cost is the vehicles: about 20,000 x 168 to 252 tris is roughly 4M triangles. Added vehicleGeometriesTiny (24 to 36 tris each) to js/city/vehicles.js, which would bring that to about 0.5M.
