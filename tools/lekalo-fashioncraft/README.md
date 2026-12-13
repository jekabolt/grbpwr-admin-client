# FashionCraft native solver for Lekalo

The CLI accepts one prepared fitting scene on stdin and streams NDJSON frames on stdout. Build it with stable Rust. Rust 1.100.1 was used for the initial build.

```sh
cargo build --manifest-path tools/lekalo-fashioncraft/Cargo.toml --release --locked
```

The default binary path is `tools/lekalo-fashioncraft/target/release/lekalo-fashioncraft`.
The first build fetches the pinned Rust dependencies. The binary communicates through stdin,
stdout and stderr. It uses no network clients or files at runtime.

The committed browser build is rebuilt from the repository root with:

```sh
tools/lekalo-fashioncraft/build-wasm.sh
```

It uses the pinned Rust 1.100.1 toolchain at `tmp/cloth-toolchain`, keeps `target/` inside this
worktree, and writes `public/lekalo/fashioncraft/lekalo-fashioncraft.wasm`. The browser-only ABI
in `src/browser.rs` keeps the fitted solver alive between worker messages; the native CLI and its
request/record protocol are unchanged.

## Input v1

- `vertices` associates each `flat: [x,y]` rest position with a `world: [x,y,z]` initial position. Coordinates are metres and the world is Y-up.
- `triangles` holds triples of global vertex indices. The non-overlapping `panels` ranges `{id, vertexStart, vertexCount}` partition the vertices. A panel's optional `material` label is metadata. Version 1 uses the default FashionCraft material.
- `seams` holds `{id, operation, pairs: [[a,b],…]}`. Pairs are ordered by arclength and reference global vertices. Operations are applied in ascending order with gravity disabled during sewing.
- Optional `zipperRails` registers the ordered stitch pairs on each physical zipper path as `{group, id, operation, pairs}`. The actual sewn ranges stay in `seams`. The `start` record reports the accepted number of paths in `zipperRails`. A runner advertising `zipperContact` also supports updating seams that keep contact between sewn layers.
- Optional `closures` holds `{id, a: {vertices, weights}, b: {vertices, weights}}` point fastenings. Each endpoint identifies a cloth triangle and its three barycentric weights. The solver activates these tacks and runs ten gravity-free `fastening` frames. `options.closureTiming` selects `beforeAssembly` or the default `afterAssembly`. `options.closureAfterOperation` overrides that choice with a sewing operation number, or zero to fasten before any operation. The reported `maxClosureGapM` tracks these points separately from `maxSeamGapM`.
- `body` holds the collision mannequin's `{vertices: [[x,y,z],…], triangles: [[i,j,k],…]}`.
- Optional `facingTacks` uses the same weighted triangle endpoints as `closures`, with up to 64 stations from `CLR_3` to `CLR_4`. The solver applies them to the accepted drape and takes 12 settling steps with the active buttons, seams and contact constraints. The seam and button gap metrics track their original respective constraints.
- `layerTacks` joins weighted surface points between any two panels. An optional `afterOperation` activates a stitch just after the specified existing operation. Otherwise it activates during finishing. Staged panels rejoin contact when the first active seam or layer stitch uses them. The stream reports `layerTacks`, `stagedLayerTacks`, and `maxLayerGapM` separately from perimeter and fastener gaps.
- `options` accepts `sewingFramesPerOperation`, `drapeFrames`, and `frameEvery`. Defaults are 12, 60 and 4 respectively at 60 simulation steps per second. The optional `sewingFramesByOperation` map overrides the frame count for existing operation numbers. `iterations` selects 2–32 solver iterations per fitting step and defaults to 16. `maxSubsteps` selects 1–16 adaptive substeps and defaults to 16. `holdPanelsUntilFirstSeam` lists panels to hold in their original arrangement until each panel's first sewing operation. Any remaining holds release when drape starts.
- `options.closureFinishingStiffnessNPerM` maps closure IDs to positive spring coefficients in N/m. After draping, the solver applies these coefficients to the selected tacks and advances eight additional gravity-active `drape` frames.
- `options.drapeFabric` selects an upstream FashionCraft preset such as `cotton`, `linen`, or `denim` after assembly. The preset updates material stiffness and vertex mass for draping and interactive fitting.
- `options.stagePanelsUntilFirstSeam` holds the named panels at their original positions and excludes them from cloth and body contact until their first sewing operation. The solver restores their collisions and checks for overlap before sewing. Panels without seams rejoin the simulation before draping.

The stream starts with `start`, emits `frame` records in source vertex order, and ends with `done`. The final record uses the last frame's step. During sewing, `maxSeamGapM` covers the active operations. A failed parse, invalid mesh or rejected solve exits nonzero and writes a reason to stderr.

## Interactive fitting

Start the binary with `--interactive` and send the same scene as the first NDJSON line. Keep stdin open. After the fit's `done` record, send commands to the existing solver. Coordinates still use metres and Y-up.

```jsonl
{"type":"begin","requestId":1,"vertices":[8,15,16],"weights":[0.2,0.5,0.3],"target":[0.1,1.3,0.2]}
{"type":"move","requestId":2,"target":[0.15,1.3,0.2]}
{"type":"end","requestId":3}
{"type":"settle","requestId":4}
```

`begin` attaches a native FashionCraft surface grab and acknowledges the current frame. The vertices are one actual cloth triangle in source index order. `move` advances the existing VBD/OGC solver by one step with the target applied. `end` releases the grab and advances one settling step. Subsequent `settle` commands each advance another step with gravity and contact. `dragFrame` reports `requestId`, `step`, `positions`, `maxSeamGapM`, and `active`. An invalid command responds with `dragError` and keeps the session open. Closing stdin ends the process.

A `zip` command sends all physical paths in one group. Each `runs` array lists sorted half-open station ranges and can be empty for an open path. For a chain with separate arclengths on each side, send the sliced `chainMetrics` along with the range.

```jsonl
{"type":"zip","requestId":5,"group":"side-zip","rails":[{"id":"side-seam","runs":[{"from":6,"to":20}]}]}
```

The solver installs the new stitch constraints together and acknowledges the same frame and grab state. It retains contact exclusions at newly opened stations to let the accepted cloth separate from its sewn pose. Subsequent movement or settling advances the same fitting. A rejected zipper command leaves the previous constraints active.

## Upstream source

The crate uses the CPU VBD/OGC solver from [FashionCraft 0.2.6 at c887aff0a2c466b3915298526c13c6a0b0a9ab26](https://github.com/opopina/fashioncraft/tree/c887aff0a2c466b3915298526c13c6a0b0a9ab26) with desktop features disabled. The hinge assembly in `src/input.rs` adapts [its polygon compiler](https://github.com/opopina/fashioncraft/blob/c887aff0a2c466b3915298526c13c6a0b0a9ab26/src/garment/polygon.rs#L276-L310) to Lekalo's existing triangles. The [FashionCraft MIT license](LICENSE-FashionCraft.txt) retains the original ClothCraft notice. [Upstream third-party notices](https://github.com/opopina/fashioncraft/blob/c887aff0a2c466b3915298526c13c6a0b0a9ab26/THIRD_PARTY_NOTICES.md) document the dependency and asset lineage. Lekalo supplies all cloth and mannequin geometry.
