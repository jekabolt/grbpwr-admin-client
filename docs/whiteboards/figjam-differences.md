# Whiteboard vs FigJam: differences left after parity work

The owner asked (23 Dec 2026) for one list of every place our board still differs from FigJam,
handed back after all stages are done. Each stage adds what it leaves behind; the final pass
sweeps `figjam-parity.md` for rows still `partial` / `missing` and folds them in here.

Reason tags: **owner** — the owner's decision · **later** — a separate task or backend work ·
**edge** — a small FigJam behaviour not copied · **paid** — paid plan or marketplace in FigJam ·
**open** — not done yet, no decision.

## Sections (nesting)

- **edge** — At low zoom FigJam hides a nested section's title tag when it collides with the
  parent's inside tag; ours stays visible.
- **edge** — A new section drawn inside a section adopts only objects with the same parent in
  FigJam; ours adopts by the centre rule regardless of parent.

## Text and colour (stage 2)

- **owner** — No typeface picker ("Aa"): all board text stays in FeatureMono.
- **open** — No opacity slider in the custom colour picker.
- **open** — No "Convert to mind map" button on the text toolbar.
- **edge** — The custom colour picker opens inside the swatch panel, not as a separate floating
  panel beside it.

## Already known from earlier stages

- **later** — Pages (one canvas per board) and Spec blocks: separate tasks.
- **later** — Main menu File (export/import), right-click Copy link / Copy as PNG / Export
  selection: wait for the backend.
- **later** — Video in the image flow waits for the media service; GIFs lose animation
  (re-encoded to WebP).
- **paid** — Advanced shape set and AWS/Azure/GCP/K8s libraries.
- **edge** — Washi tape uses 8 patterns of our own, no custom washi, no linear-burn blend for the
  highlighter.
- **edge** — Stamps: no hold-to-grow, no attaching to an object.
