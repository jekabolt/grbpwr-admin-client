# Shirt Workbench with FashionCraft

The local Workbench fits the original graded shirt DXF, size M, against the displayed Lekalo mannequin. The DXF fixture and Assembly Order provide the panels, seam directions and operations. The native FashionCraft VBD/OGC solver streams positions to the existing 3D view.

## Run locally

Install the project's frontend dependencies, then build the native runner from the repository root.

```sh
yarn install --frozen-lockfile
cargo build --locked --release --manifest-path scripts/cloth/lekalo-shirt/fashioncraft-native/Cargo.toml
node scripts/cloth/lekalo-shirt/serve.mjs "/path/to/allsizes-l-m-s-xl-xs.dxf"
```

Open [Shirt Workbench](http://127.0.0.1:4470/scripts/cloth/lekalo-shirt/). To run a parallel checkout, set `LEKALO_SHIRT_PORT`; set `LEKALO_FASHIONCRAFT_BIN` to use an existing local build. The optional `?compare=1` adds the solver switch for comparison stands.

## Workspace

- **Form:** select a piece and choose **Edit contour** to edit its points on the 2D canvas. The selected piece's name and dimensions are editable in Piece Summary. Drawing adds internal lines, rectangles and ellipses or drafts a separate rectangle or ellipse pattern piece. Scissors splits a piece whose contour and features can be partitioned. The selected-piece toolbar duplicates, mirrors or deletes eligible pieces. Mirror creates an independent piece.
- **Library:** choose fabric or color and apply a PNG or text artwork. The graphic inspector changes position, size, rotation, ratio, flips and repeat. The colorway menu stores named variations with individual piece colors.
- **Techpack → Measurements / Callouts:** draw point, line and edge measurements, or place a numbered construction note. Select a row to see its location. Click a canvas mark, then click its new position. Use Add measurement → Across pattern pieces to add one section per panel for a torso measurement. On fitted cloth, Measure in 3D can record a straight distance, a line along the fabric, or a closed torso section at the height you click. View options includes separate switches for each type of mark in 2D and 3D. Turn on the 3D marks you want to see. In 3D-only view, the switches are under Stage.
- **2D / Both / 3D / Techpack:** switch views from the bottom center. In 3D, drag the background to orbit, right-drag to pan and scroll to zoom. Alt-drag orbits over a piece. The bottom-right Quality, Stage and Body menus control renderer resolution, scene appearance and the mannequin.
- Before simulation, choose **Select**, **Move**, or **Rotate** in 3D. Shift-click in Select toggles a piece; Shift-drag in Move changes depth. In Rotate, choose X, Y, or Z; Shift-drag uses Z for roll. A single selection enables precise world position in mm and Euler orientation in degrees. Enter or blur commits one change, Escape cancels it. **File → Save placement** (`Ctrl/Cmd+S`) saves the layout in this browser. Undo/redo remains available after saving; `Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` step through changes, and Windows/Linux also accepts `Ctrl+Y`.
- **Assembly Order** opens in the right rail. The original size M opens with its 20 operations. Segment Sewing and Free Sewing add operations to that same ordered graph. Choose an operation to highlight its spans in 2D and 3D. Undo and Redo step through geometry, marks, sewing and colorway edits. During Arrange, placement history takes priority.
- **Play** starts or resumes the fitting. **Pause** freezes available playback. **Initial layout** returns to the arranged pieces. Once the interactive fit is ready, drag and release the fabric to let it settle. The browser restores the last completed fit when the pattern, placement, mannequin and fitting settings still match.
- **File → Import DXF** accepts files with recognized closed DXF pattern blocks. The exact shirt sample loads its authored operations and placements. Other files open their detected sample size and start with an empty Assembly Order. The active DXF and edits are retained in the browser. **Export** offers the original and edited DXF, pattern PNG/JPG, single-view PNG/JPG or a four-view ZIP, Tech Pack PDF, applied artwork, project ZIP and fitted GLB.

## Edit contour

Select a piece in 2D and choose **Edit contour** or press **Z**. The piece stays in place until you leave the tool. A permanent movement lock stays in effect after you leave.

| Task | Mouse and keyboard | Touch or Pencil |
| --- | --- | --- |
| Move a point or edge | Drag and release | Drag, lift, then tap **Apply** |
| Enter coordinates | Click a point and click its X/Y readout | Tap a point and tap its X/Y readout |
| Set a displacement | Enter ΔX and ΔY, or type a distance during a drag | Enter ΔX and ΔY, or drag and choose **Distance** |
| Move along the normal | Alt-drag | Enable **Normal** before dragging |
| Select several points | Shift-click or drag a box from inside the piece | Enable **Multi** and tap points, or drag a box from inside |
| Insert a point | Double-click the line | Double-tap the line |
| Smooth, split, add a notch or set length | Right-click the contour | Hold the contour or tap **Actions** |
| Cancel a gesture | Esc | Tap **Cancel** or begin a two-finger pinch |

**Range** sets the limits of the deformation along the outline. Drag A and B or use the sliders. **Point only** keeps every other station fixed. Select two points and choose **Chain** to include the path between them. **Reverse** selects the other path. Use **All points** for dense imports and **Pick** to resolve overlapping targets.

For a fitted curve, **Smooth** links adjacent handles at the selected join. **Corner** allows independent adjustment. **Lock tangent** holds the handle direction. On a straight-sided corner, **Smooth** rounds the corner in one undoable step.

The dashed line shows the previous outline. The seam preview lists changes in millimetres and highlights other pieces affected by existing links. Planned ease and sections between notches appear when available. Cut length and stitch length are separate measurements.

Run `node scripts/lekalo-contour-smoke.mjs` from the repository root with Playwright Chromium installed to exercise both input modes on the bundled sample.

## Workspace UI rule

Every element and every word must have a concrete task. Keep only necessary labels, running states, and actionable errors. Do not show Model status, limited measurements, body-shape/proxy/measurement-coverage or unmodeled-body notices, duplicate headings or actions, decorative badges, repeated hints, or separate View / Front / Back / Side buttons. Keep free mouse camera controls and place editing actions next to the canvas or object they affect. Assembly Order stays the seam and order authority; don't add a second seam editor or list to Design Summary.

**Library → Material** selects the FashionCraft fabric used during drape and dragging. The default light woven cotton uses FashionCraft's sample-based density and thickness and its estimated stretch and bending values. The native solver applies the selected fabric after the Assembly Order operations.

In the original size M placement with the buttons closed, the local fit holds the collar facing until the outer collar seam. After draping, it joins the two leaves just inside the neckline edge and along their matching DXF guides. These fitting constraints leave the recorded Assembly Order intact.

At the back yoke join, the two outer BP_1 notches share a stitch station on the yoke. The fabric between those notches forms the pleat. The 2D Workbench shows the original cut and sewing contours and the two open guides for the pleat.

The runner works offline once built. For its protocol, pinned source and license, see [FashionCraft native solver](fashioncraft-native/README.md).

See [Seamstress.Core in the local shirt Workbench](SEAMSTRESS.md) for the alternative runner and the fit comparison.

## Browser acceptance

With the local runner started, use the built-in browser probe (Chrome via Playwright). `LEKALO_ART` is an optional screenshot directory; `LEKALO_DXF` enables the exact-source reimport check. Omit `LEKALO_SKIP_FIT` to exercise FashionCraft, cloth grab, and GLB.

```sh
LEKALO_URL=http://127.0.0.1:4474/scripts/cloth/lekalo-shirt/ \
  LEKALO_DXF="/path/to/allsizes-l-m-s-xl-xs.dxf" \
  node scripts/cloth/lekalo-shirt/browser-smoke.mjs
```
