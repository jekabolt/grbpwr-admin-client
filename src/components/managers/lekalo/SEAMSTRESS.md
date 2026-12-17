# Seamstress.Core in the local shirt Workbench

The experiment keeps FashionCraft as the default. The `Engine` control in Fitting runs either local process from the current placement. Both receive the same cut mesh, authored Assembly Order and displayed Lekalo mannequin. The server listens on loopback. A browser directed to the test page with `?solver=seamstress` opens with Seamstress selected.

## Build and run

Install .NET 8 and the project's frontend dependencies. Use this pinned upstream revision for the CPU benchmark. Its `Seamstress.Core` project builds without Qt, OpenGL or external NuGet packages.

```sh
git clone https://github.com/MangoDragonHub/Seamstress.git /tmp/lekalo-seamstress-upstream
git -C /tmp/lekalo-seamstress-upstream checkout --detach b979de4bafba19984a8eee5be15917fa9fd9de99
dotnet publish scripts/cloth/lekalo-shirt/seamstress-native/lekalo-seamstress.csproj \
  -c Release -p:SeamstressRoot=/tmp/lekalo-seamstress-upstream \
  -o /tmp/lekalo-seamstress-build
cargo build --locked --release --manifest-path scripts/cloth/lekalo-shirt/fashioncraft-native/Cargo.toml
LEKALO_SHIRT_PORT=4472 LEKALO_SEAMSTRESS_BIN=/tmp/lekalo-seamstress-build/lekalo-seamstress \
  node scripts/cloth/lekalo-shirt/serve.mjs '/path/to/allsizes-l-m-s-xl-xs.dxf'
```

Open [Seamstress fitting](http://127.0.0.1:4472/scripts/cloth/lekalo-shirt/?solver=seamstress) or [FashionCraft fitting](http://127.0.0.1:4472/scripts/cloth/lekalo-shirt/?solver=fashioncraft). Click **Fitting → Simulate** and wait for the drape to finish. Press on the fabric in 3D, move the pointer and release to observe settling. See [the comparison harness](solver-comparison/README.md) for recording runs with the same camera and pointer path.

The adapter links the upstream MIT core. See [the upstream license](seamstress-native/SEAMSTRESS-LICENSE).

## Shirt M results before the back pleat fix

Each fitting used 9 panels, 20 Assembly Order operations, a 1,581-vertex cut mesh, the same 26,756-triangle mannequin and 267 streamed frames. The native run times below include process startup and use sequential runs on the same local arm64 Mac.

| Measure                                                       | FashionCraft | Seamstress.Core |
| ------------------------------------------------------------- | -----------: | --------------: |
| Native time to create final frame                             |       32.4 s |           8.9 s |
| Seam gap across 421 measured pairs, 95th percentile           |       7.1 mm |        164.1 mm |
| Largest seam gap                                              |      14.6 mm |        290.7 mm |
| Largest gap between the six original button marks             |       2.6 mm |         29.3 mm |
| Proper cloth/mannequin triangle-crossing pairs at final frame |            0 |             659 |

Seamstress left the front of the mannequin uncovered. In the first browser comparison, the same pointer path grabbed the FashionCraft shirt on the chest and missed the garment in Seamstress. A follow-up used the same pointer path on the right sleeve in both fits. Motion reached the browser after 90 ms for FashionCraft and 76 ms for Seamstress. Median move acknowledgements were 74 ms and 95 ms. The two exact attachment points were 81 mm apart on the flat sleeve because the fits had different silhouettes. Increasing the sewing schedule to 618 total frames changed which armhole failed and still left a 275 mm gap. The comparison keeps FashionCraft as the default.

Seamstress uses its stock fabric and constraint settings. The adapter sends the original vertex pairs for all 20 authored operations. For buttons and facing tacks it attaches the nearest rest-triangle vertices and measures gaps at the exact original weighted points. The pinned CPU core collides against a 10 mm distance field sampled from the same closed Lekalo mannequin. Per-attachment stiffness is a fixed engine setting in this Seamstress revision. Use the cotton or denim preset in the experiment. The recorded comparison uses cotton in both engines.
