# Whiteboards — the guide for every PR in this stack

An internal FigJam-like board inside the admin: an infinite canvas with stickies, shapes, text,
connectors, sections and a marker, edited by several people at once, with **live cards** of the
admin's own domains (task, order, product, tech card) placed on it. Those live cards are the reason
to build it here instead of buying FigJam.

Read this file before touching anything under `managers/whiteboards/`, the `whiteboard` proto or the
sync service. When a decision here changes, change this file in the same PR.

## Name: `whiteboard`, never `board`

"Board" is taken twice already: task boards (`TaskBoard`, `ListTaskBoards`, `managers/tasks`) and
the `Board` primitive in `ui`. Everything in this feature is `whiteboard`:

- route `/whiteboards` and `/whiteboards/:id`;
- folder `src/components/managers/whiteboards/`;
- proto `Whiteboard*` messages and RPCs;
- section and feature key `whiteboards`;
- branches `whiteboard/NN-<slug>`.

## Decisions (owner, 25 Nov 2026) — do not reopen without the owner

| Question      | Decision                                                                                                                             | Why                                                                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine        | Own SVG engine, no tldraw or Excalidraw                                                                                              | tldraw needs a paid production key; Excalidraw's hand-drawn look breaks DESIGN.md. Internal scale (≤ ~3k objects per board) is fine for SVG. |
| Sync          | Yjs documents + a separate Hocuspocus (Node) service                                                                                 | No mature Yjs for Go. CRDT merges concurrent edits and gives presence (cursors) for free.                                                    |
| Backend split | Go stores the Yjs state as an **opaque blob** and never parses it. Metadata, comments, rights and card data live in ordinary tables. | Same split as Figma (multiplayer server vs. LiveGraph).                                                                                      |
| Live cards    | The Yjs doc holds only a ref `{type, uuid}`; data comes from `ResolveWhiteboardCards`                                                | A copy would go stale the moment someone changes the task elsewhere.                                                                         |
| Base branch   | `beta`                                                                                                                               | PR 00 targets beta (moved from master on 23 Dec 2026). Later steps target their predecessor in the stack.                                    |

## Scope

**MVP (PRs 01–04)**

- Canvas: pan (Space or H plus drag, wheel), zoom under the cursor (⌘ plus wheel, Shift+1 fit, Shift+2 selection).
- Editing: box select, move, resize, ⌘Z, ⌘D, Alt-drag duplicate, z-order (`]`, `[`, ⌘] and ⌘[), align, lock.
- Sticky: 240×240, height grows with the text, fixed palette, author line, `S`, ⌘Enter for the next one.
- Shape with text: the 14 basic shapes.
- Text.
- Connector: elbow, straight or curved; 5 end caps; a label; bound to object sides.
- Section.
- Marker and highlighter.

**Later (PRs 05+)**

- Multiplayer cursors, avatars, follow.
- Comments pinned to a point or an object.
- Stamps and voting, timer, cursor chat, spotlight.
- Table, code block, mind map, images from media.
- Templates (a section saved as a template), export to PNG and PDF (`jspdf` is already a dependency).
- Live domain cards.
- AI sort and summary of stickies through `ai-providers`.

**Shortcut scope (owner, 1 Dec 2026).** Cover the FigJam commands including collaboration and widgets. Track work that depends on shared services below. Anonymous sessions, mobile, offline sync and third-party board import remain outside the scope of this keyboard work.

The FigJam behaviour reference is the Figma help centre (`help.figma.com/hc/en-us/articles/`):

- sticky `1500004414322`, shapes `1500004414382`, connectors `1500004414542`;
- sections `4939765379351`, tables `12583849250199`;
- voting `9359912208663`, comments `1500004290941`.

For exact object properties, use the FigJam node types in developers.figma.com/docs/plugins/working-in-figjam.
Copy behaviour and FigJam's colours (owner, 21 Dec 2026: canvas object palettes and chrome colours match FigJam). Fonts and icons stay ours; never Figma's logo, icon set or other assets.

## Architecture

```
managers/whiteboards/
  page.tsx                 list of whiteboards (tiles with thumbnails)
  whiteboard/page.tsx      one whiteboard: editor shell
  api/whiteboardService.ts the ONLY swap point to the backend (adapter, see below)
  model/                   pure TS, no React: doc schema, camera, geometry, hit-test, z-order
  editor/                  React: canvas, tools, selection, toolbar, keyboard
  objects/                 one file per object kind: render + handles + defaults
  sync/                    Yjs provider, awareness (cursors), undo manager
```

**Coordinates.**

- World units are CSS px at zoom 1.
- Coordinate conversion, anchored zoom, fit and marquee selection use the existing assembly and vector editor module `tech-card/components/canvas-view.ts`. Board-specific gestures and zoom limits stay in the whiteboard editor.
- The camera is `{x, y, zoom}`, and screen↔world conversion lives in `model/camera.ts` only.
- Objects store world coordinates as numbers.
- Do not reuse the annotation surface's frame fractions: an infinite canvas has no frame.

**Document (Yjs).**

- `objects: Y.Map<id, Y.Map>`; each object has `kind`, `x`, `y`, `w`, `h`, `rotation`, `z`, `locked`, `author`, plus kind props.
- Connectors bind as `{objectId, side | 'auto'}` per end, or as a free point.
- `z` is a fractional-index string, which sorts without renumbering and merges without conflicts.
- Live cards are `kind: 'card'` with `ref: {type, uuid}` and nothing else from the domain.

**Undo.**

- Single-user PRs use a snapshot history in the spirit of `tech-card/annotation/history.ts`: record before the gesture, not after.
- From the multiplayer PR on, use `Y.UndoManager` scoped to the local origin, so ⌘Z never reverts a colleague's edit.

**Reuse before writing.**

- `tech-card/annotation/geometry.ts`: ink paths, `simplifyPath`, `constrainTo45`, arrows.
- `kinds.ts` and `shapes.tsx`: arrow heads and callouts.
- Import them as `tasks/api/tasksService.ts` already does. If two domains end up needing a piece, propose moving it to `lib/` in its own PR; do not fork a copy.

**Adapter.**

- Follow `docs/kanban-tasks-plan.md` §0: `api/whiteboardService.ts` mirrors the future `adminService` RPCs one to one.
- It is backed by `localStorage` until the backend ships, then flipped to the generated client.
- Hooks and components never import `adminService` directly.

## Backend (outside this repo)

Contract: `grbpwr-proto`, mirrored into `proto/` by its owner. Backend: Go service `grbpwr-manager`.
The owner writes the Go and proto part, from this spec. Agents here keep the spec exact and
build the frontend against the adapter; they do not guess the backend's internals.

- **Tables**
  - `whiteboards`: uuid, workspace, title, created_by, timestamps, archived_at, thumbnail_media_id.
  - `whiteboard_documents`: whiteboard_id, state blob, size_bytes, version, updated_at.
  - `whiteboard_document_versions`: periodic snapshots, the last N kept.
  - `whiteboard_refs`: whiteboard_id, ref_type, ref_uuid. Gives the reverse link ("on whiteboards X, Y") and lets deletes be detected.
  - `whiteboard_comments`: uuid, whiteboard_id, parent_uuid, anchor JSON, author, body, resolved_at.
- **RPCs**: `post /api/admin/whiteboard/...`, shaped like the Task RPCs.
  - `ListWhiteboards`, `GetWhiteboard`, `AddWhiteboard`, `UpdateWhiteboard`, `ArchiveWhiteboard`, `DeleteWhiteboard`, `DuplicateWhiteboard` (also used for templates).
  - `GetWhiteboardDocument` and `SaveWhiteboardDocument` (blob plus `expected_version`: optimistic lock, 409 on mismatch).
  - `ResolveWhiteboardCards(refs[])`: one batch, filtered by the viewer's rights. A card the viewer cannot read comes back as "no access", not as data.
  - `Add`, `List`, `Resolve` and `DeleteWhiteboardComment`.
- **Rights**
  - Section `whiteboards` (READ/WRITE) in `AdminPermission` and in `SECTION` in `constants/routes.ts`.
  - Team feature `whiteboards` in `lib/workspace/features.ts`.
  - Every row is scoped to the workspace.
- **Sync service (Hocuspocus)**
  - `onAuthenticate`: the same JWT as the admin; asks Go for the whiteboard right. READ opens the connection read-only, and the server rejects writes.
  - Load and store go through internal Go endpoints. Store is debounced: about 2 s after the last edit, and at least every 10 s.
  - Limits: document size around 10 MB, connections per whiteboard, keepalive.
  - Deployed next to the Go backend, behind an ingress with WebSocket upgrade and an origin allow-list.
  - The admin reads its URL from `VITE_WHITEBOARD_SYNC_URL`. Set it on every contour, like `VITE_SERVER_URL`, and document it in `.env.example`.

### FigJam shortcuts and outstanding dependencies

Option-drag on Mac and Alt-drag on Windows duplicate the objects in the selection. A copied section has its own children. Links between copied objects keep pointing into the copy. The Shortcuts panel lists selection, grouping, stacking, locking, quick create, drawing and tool-specific keyboard commands.

Step 02 now includes the local keyboard workflows originally sequenced under 03, 06 and 08. The later steps still own shared storage, multiplayer behavior and workspace resources. The current board stores objects on this browser and reuses the assembly canvas geometry and annotation path simplifier.

Use the official product guides as acceptance references on both desktop platforms.

- [Selection and stacking](https://help.figma.com/hc/en-us/articles/1500004292221), [groups and duplication](https://help.figma.com/hc/en-us/articles/1500004414962), [section creation and deletion](https://help.figma.com/hc/en-us/articles/4939765379351), [locking](https://help.figma.com/hc/en-us/articles/1500004291361).
- [Drawing and erasing](https://help.figma.com/hc/en-us/articles/1500004414442), [text formatting and links](https://help.figma.com/hc/en-us/articles/1500004291281), [quick create](https://help.figma.com/hc/en-us/articles/1500004291601), [mind maps](https://help.figma.com/hc/en-us/articles/18917944627095), [find and replace](https://help.figma.com/hc/en-us/articles/9141430250391).
- [Screen-reader navigation and keyboard-only creation](https://help.figma.com/hc/en-us/articles/14477051168791), [image placement](https://help.figma.com/hc/en-us/articles/14942424871575), [keyboard navigation, connectors, stamps and tables](https://help.figma.com/hc/en-us/articles/35063862380311#figjam), [keyboard layouts](https://help.figma.com/hc/en-us/articles/5665442977431), [libraries](https://help.figma.com/hc/en-us/articles/1500004290841), [widgets](https://help.figma.com/hc/en-us/articles/4410047809431).

- **Shared documents and presence**. Go/proto owner supplies authenticated document load/save and board read/write grants. Deploy Hocuspocus and configure the WebSocket origin. Test with two signed-in users on different devices. Slash on an empty selection opens cursor chat. Send transient messages, emotes (Shift-click stamp), high fives (hold H) and cursor positions via awareness. Option+Command+backslash / Ctrl+Alt+backslash toggles remote cursors locally. Check follow and spotlight across reconnects. [Cursor chat](https://help.figma.com/hc/en-us/articles/1500004414842) · [Emotes and high fives](https://help.figma.com/hc/en-us/articles/1500004290981)
- **Comments and mentions**. C currently creates an editable local pin. Add comment-specific permissions, author IDs, threads, replies, resolve/delete, anchor IDs, notifications and workspace member lookup for @mentions. Test posting and updating a thread across accounts, including a viewer with comment permission.
- **Meetings and widgets**. Publish the team timer's authoritative start/pause/end time and voting sessions. Validate conflicts and permissions. Local timers support arrow adjustments and Enter. Shared voting, audio and music need session membership, media permissions and a signaling/media service. [Timer](https://help.figma.com/hc/en-us/articles/4402269549591)
- **Resource library**. Option/Alt+2 opens the built-in sticker collection. Integrate workspace assets, published sticker sets and templates. Third-party widgets need a catalog, install authorization, a versioned state contract and an isolated runtime. Reuse this entry point for authorized resources. Test a revoked install and two editors updating one widget.
- **Image assets**. Paste and Place image currently embed a compressed static preview in local board storage. Connect original image uploads, animated files and large boards to the media service when the board document contract can reference asset IDs. Exercise offline reload, permission changes and storage limits.
- **Keyboard layout and accessibility QA**. Compare the in-product shortcut panel with the official help under each supported keyboard layout. Cover VoiceOver on macOS and NVDA on Windows, focus cycling, regional punctuation and operating-system shortcut conflicts.

## FigJam feature inventory and delivery plan

Baseline: [PR 476 at f45a267f8](https://github.com/jekabolt/grbpwr-admin-client/tree/f45a267f8/src/components/managers/whiteboards), audited on 4 December 2026 against the [FigJam documentation index](https://help.figma.com/hc/en-us/categories/360002051633). “Available” refers to the local editor in that revision. The comparison uses code inspection and the interaction checks listed in the PR. Screen-reader and iPad coverage still need device testing.

### Canvas and editing

| FigJam workflow                                                                                                                                      | Available in PR 476                                                                                                        | Remaining work                                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [Navigate and select](https://help.figma.com/hc/en-us/articles/1500004292221)                                                                        | Pan, cursor-anchored zoom, fit board or selection, marquee and multiple selection, move, resize, cut/copy/paste, undo/redo | Retain these workflows as regression cases across later steps.                                                            |
| [Groups and duplication](https://help.figma.com/hc/en-us/articles/1500004414962) · [locking](https://help.figma.com/hc/en-us/articles/1500004291361) | Group/ungroup, lock/unlock, keyboard duplicate and Option/Alt-drag. Section copies remap children and internal connectors. | Exercise these operations on newly added object types.                                                                    |
| [Stacking, alignment and spacing](https://help.figma.com/hc/en-us/articles/1500004292221)                                                            | Four stacking shortcuts, left align, Tidy up and reorder in a grid. Sections render behind ordinary objects.               | **03** Add stacking to the context menu, remaining alignment directions and adjustable row/column spacing.                |
| [Sections](https://help.figma.com/hc/en-us/articles/4939765379351)                                                                                   | Draw, name, contain, move and duplicate a section.                                                                         | **03** Background color. **08+** Hide/reveal and section templates. Add shareable section links once shared boards exist. |
| [Object transforms](https://help.figma.com/hc/en-us/articles/1500006206242)                                                                          | Resize individual objects and selections.                                                                                  | Rotate and flip supported objects. Test hit areas, resize handles and connector endpoints after transforming.             |
| [Pages](https://help.figma.com/hc/en-us/articles/24005082123159)                                                                                     | One canvas per board.                                                                                                      | Add, rename, switch and reorder pages in one file. Existing boards should open on their original canvas.                  |

### Objects and appearance

| FigJam workflow                                                                                                                                                                                                | Available in PR 476                                                                                | Remaining work                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Stickies](https://help.figma.com/hc/en-us/articles/1500004414322) · [quick create](https://help.figma.com/hc/en-us/articles/1500004291601)                                                                    | Text, author, growing height, four colors and keyboard quick create.                               | Complete the ten-color palette and reuse the last selected color for the next sticky.                                                                        |
| [Shapes](https://help.figma.com/hc/en-us/articles/1500004414382) · [colors](https://help.figma.com/hc/en-us/articles/1500004291341)                                                                            | Fourteen shapes, editable text and quick create with a connector.                                  | **03** Fill, opacity, border color/style and multi-selection styling. Add custom HEX and eyedropper.                                                         |
| [Connectors](https://help.figma.com/hc/en-us/articles/1500004414542)                                                                                                                                           | Straight and elbow lines, endpoint binding, labels and endpoint updates after moving a shape.      | Reattach existing endpoints by dragging. Add line styling, end caps and the curved connector in our MVP scope.                                               |
| [Drawing tools](https://help.figma.com/hc/en-us/articles/1500004414442)                                                                                                                                        | Marker, highlighter, tape, straight strokes and eraser.                                            | Color and width controls before and after drawing, and tape patterns.                                                                                        |
| [Text and links](https://help.figma.com/hc/en-us/articles/1500004291281) · [link previews](https://help.figma.com/hc/en-us/articles/4414079911575)                                                             | Bold, strike, links, lists, indents and alignment.                                                 | Standalone text color and richer formatting. Add link-preview cards as a separate task.                                                                      |
| [Images, video and GIFs](https://help.figma.com/hc/en-us/articles/1500004290881)                                                                                                                               | File picker and paste create a compressed static image stored in the browser.                      | **04** Persist images by media ID so another device can load them. Preserve originals and add animated GIF and video playback.                               |
| [Tables](https://help.figma.com/hc/en-us/articles/12583849250199)                                                                                                                                              | Edit cells, select ranges, insert, resize and reorder rows/columns.                                | Merge cells, cell fills and CSV import/export.                                                                                                               |
| [Mind maps](https://help.figma.com/hc/en-us/articles/18917944627095) · [code blocks](https://help.figma.com/hc/en-us/articles/4410965151127)                                                                   | Create child/sibling nodes with links; code blocks display monospaced text.                        | Branch styling and layout controls; language selection and syntax highlighting.                                                                              |
| [Find and replace](https://help.figma.com/hc/en-us/articles/9141430250391)                                                                                                                                     | Search object text, navigate to matches and replace. Quick actions can create objects by keyboard. | Include table cell text in search and replacement.                                                                                                           |
| [Libraries](https://help.figma.com/hc/en-us/articles/1500004290841) · [templates](https://help.figma.com/hc/en-us/articles/13590681087127) · [widgets](https://help.figma.com/hc/en-us/articles/4410047809431) | Built-in sticker picker.                                                                           | Team asset libraries, template catalog, reusable custom templates, third-party widgets and plugins. See resource permissions and runtime dependencies above. |

### Collaboration and meetings

| FigJam workflow                                                                                                                                      | Available in PR 476                                      | Remaining work                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| [Shared file and edit/view roles](https://help.figma.com/hc/en-us/articles/1500006775761)                                                            | Board URL, local persistence and frontend access checks. | **04** Workspace-scoped boards, authenticated reads/writes, server documents and shared media.                                   |
| [Concurrent editing and participant cursors](https://help.figma.com/hc/en-us/articles/1500006775761)                                                 | Local document and undo history.                         | **05** Yjs updates via Hocuspocus, reconnect, per-user undo, participant names, cursor positions and departure.                  |
| [Follow and Spotlight](https://help.figma.com/hc/en-us/articles/5025214483351)                                                                       | No remote viewport.                                      | **05** Follow a participant, leave follow mode, invite others to follow the presenter.                                           |
| [Comments and mentions](https://help.figma.com/hc/en-us/articles/8538436879767)                                                                      | Local editable pin.                                      | **06** Shared anchored threads, replies, resolve/reopen, mentions, notifications and comment rights.                             |
| [Stamps and emotes](https://help.figma.com/hc/en-us/articles/1500004290981) · [cursor chat](https://help.figma.com/hc/en-us/articles/1500004414842)  | Persistent local stamp and transient local reaction.     | **06** Broadcast reactions, cursor messages and high-fives to other participants.                                                |
| [Timer and meeting tools](https://help.figma.com/hc/en-us/articles/8538436879767) · [voting](https://help.figma.com/hc/en-us/articles/9359912208663) | Local adjustable timer with start/pause/reset.           | **06** Shared timer, music, private choices during a voting session and published totals.                                        |
| [Open sessions](https://help.figma.com/hc/en-us/articles/4410786053911) · [meeting tools](https://help.figma.com/hc/en-us/categories/360002051633)   | Guest sessions, live audio and captions are absent.      | Later candidates after authenticated multiplayer. Specify guest expiry, media permissions and caption support before scheduling. |

### Exchange, accessibility and product-specific work

| Area                                                                                                                                                   | Available in PR 476                                                                 | Remaining work                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| [Export](https://help.figma.com/hc/en-us/articles/4407699832855)                                                                                       | No board export.                                                                    | PNG/JPG/PDF of a board or selection, CSV of tables and stickies.                                                                  |
| [Import and migration](https://help.figma.com/hc/en-us/articles/1500007927941)                                                                         | Plain text, static images and our own clipboard objects.                            | CSV to table. Track Miro, Mural, Lucid and Jamboard migration as later candidates outside the keyboard scope.                     |
| [AI boards and diagrams](https://help.figma.com/hc/en-us/articles/18706554628119)                                                                      | No whiteboard AI actions.                                                           | Board/diagram generation, mind maps, sorting and summarizing stickies. Review integration with our AI provider before scheduling. |
| [Keyboard and screen reader](https://help.figma.com/hc/en-us/articles/14477051168791) · [iPad](https://help.figma.com/hc/en-us/articles/4502073572247) | Platform-specific shortcuts, keyboard creation, board navigation and table editing. | Run end-to-end VoiceOver and NVDA checks. Assess touch and Pencil separately before committing to iPad support.                   |
| [Integrations in FigJam](https://help.figma.com/hc/en-us/articles/1500004362321)                                                                       | No live GRBPWR cards.                                                               | **07** Add task, order, product and tech-card references with permission-filtered data and links to the source records.           |

### Frontend queue for the local editor

Start with appearance and layers on `whiteboard/03-appearance` from 02. Each row below can be accepted in a single browser using the existing board adapter. Use the linked FigJam workflows in the inventory above for behavior. For changes to stored objects, check an existing board, undo/redo and reload; for new editor commands, also check read-only mode.

| Order | Deliverable                                                                                                   | Acceptance on a local board                                                                                                                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Section background; shape fill, opacity and border; standalone text color; sticky palette and last-used color | Style a section containing a shape, text and stickies. Changing the sticky tool default affects the next sticky. Apply one color to a multi-selection; verify undo. Add HEX entry and board color sampling after the basic picker. |
| 2     | Object order in the context menu, alignment and spacing                                                       | Overlay an image and a label. All four menu commands match the existing stacking shortcuts. Align three objects and distribute their spacing.                                                                                      |
| 3     | Hide and reveal sections                                                                                      | Hide a populated section, keep its header available, then reveal all children in their original positions. Hidden children cannot intercept clicks.                                                                                |
| 4     | Rotate and flip supported objects                                                                             | Rotate a shape with an attached connector and flip an image. Selection, hit testing and connector anchoring follow the transformed geometry.                                                                                       |
| 5     | Connector and drawing controls                                                                                | Drag an existing endpoint onto a new shape; move the shape and verify the link follows. Style straight, elbow and curved connectors, set end caps, adjust pen color/width and choose a tape pattern.                               |
| 6     | Table editing and cell search                                                                                 | Merge cells, apply cell fills, find cell text, navigate to the result and replace it. Verify regular object-text search still works.                                                                                               |
| 7     | Local CSV import/export                                                                                       | Import quoted fields, embedded commas, newlines and empty cells into a table. Export the table and compare its values. Export selected stickies to CSV.                                                                            |
| 8     | Board and selection export                                                                                    | Download PNG, JPG and PDF in the browser. Check bounds, stacking, text and embedded images; selection export excludes surrounding objects. Reuse the existing PDF dependency.                                                      |
| 9     | Mind-map layout and code highlighting                                                                         | Restyle and lay out branches while preserving their relationships. Change the language of a code block and copy back the exact original text.                                                                                      |
| 10    | Keyboard and accessibility checks                                                                             | Create, select, style and reorder an object without a mouse. Verify focus restoration and announcements in VoiceOver and NVDA. Record iPad touch/Pencil findings separately.                                                       |

Pages require agreement on document structure in step 04. Shared templates, remote assets, permissions and collaboration keep their existing milestones. The local queue can continue while those contracts are being developed.

### Delivery order and acceptance

1. **03 — appearance and layers.** Branch from 02. Color a section, style a shape, place an image above it and raise a label using the mouse. Undo each operation and verify the restored result after reload.
2. **04 — storage and access.** The Go/proto owner can start the contract in parallel with 03. Connect the existing adapter after the RPCs land. Two accounts on separate devices open the same board and image; the server enforces read/write rights. A stale save preserves the user's edits and reports a conflict.
3. **05 — multiplayer.** Requires 04 and a deployed sync service. Two editors concurrently move a sticky and add a shape, then edit the same text. Reconnect and reload both clients; both retain the merged work. Undo on one client preserves the other's changes. Test cursor departure and exiting Follow.
4. **06 — workshop tools.** Build shared comments, chat/reactions, timer and voting on 04–05. A colleague replies to a thread, joins an already running timer and sees the same final vote total. Other participants cannot see individual choices while voting is open.
5. **07 — domain cards.** A user with source access sees current data and opens the record. Test denied access and a deleted record with a second account.
6. **08+ — independent increments.** Start export, CSV, advanced object tools and keyboard QA against local boards. Pages affect the document schema; coordinate them with 04. Templates use duplication and shared resources. Track AI, widget runtime, guest sessions, audio, external imports and iPad separately until their dependencies and scope are agreed. Give each increment its own check, such as exporting only the selected objects or importing a CSV while preserving empty cells.

## The stack

One PR per step, stacked with `gh stack` on `beta`. Each PR ends in **something visible in the admin**
(or is explicitly `[no-ui]`). If a step shows nothing and decides nothing, drop it.

| #   | Branch                      | What becomes visible                                                                | Backend needed                              |
| --- | --------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------- |
| 00  | `whiteboard/00-claude-md`   | this guide                                                                          | —                                           |
| 01  | `whiteboard/01-shell`       | nav item, list page, an empty canvas that pans and zooms; adapter on `localStorage` | —                                           |
| 02  | `whiteboard/02-objects`     | sticky, shape, text: place, select, move, resize, undo, z-order                     | —                                           |
| 03  | `whiteboard/03-appearance`  | section and shape styling, stacking menu and alignment                              | —                                           |
| 04  | `whiteboard/04-contract`    | proto + flip the adapter to the backend; whiteboards persist on the server          | tables, CRUD, document RPCs, rights         |
| 05  | `whiteboard/05-multiplayer` | two tabs edit one whiteboard live; cursors, avatars, follow                         | Hocuspocus service + deploy                 |
| 06  | `whiteboard/06-comments`    | comments, stamps and voting, timer                                                  | comments RPCs                               |
| 07  | `whiteboard/07-cards`       | live task, order, product and tech-card cards                                       | `whiteboard_refs`, `ResolveWhiteboardCards` |
| 08+ | …                           | advanced tables, code and mind maps, pages, templates, export, AI                   | `DuplicateWhiteboard`, thumbnails           |

PRs 01–03 do not wait for the backend; the backend builds 04 in parallel. 05 is the schedule risk:
it cannot be verified until the sync service runs somewhere.

**Working the stack**

- Start a step: `gh stack add whiteboard/NN-slug`.
- Push and open or update the PRs: `gh stack submit`.
- After a lower PR changes: `gh stack rebase`.
- After merges upstream: `gh stack sync`.

Work in the worktree `~/Desktop/grbpwr-admin-client-wt-board`, never in the main checkout: another
session replays pattern-import on the main checkout's code.

## Rules that bind every PR

- **UI**: `DESIGN.md`, the "Visual design" section of `AGENTS.md`, and `.claude/rules/ui.md`.
  - A new screen starts as a mockup that the owner approves before any code. The commit carries `[mockup-ok <artifact link>]`.
  - A commit with no visible change carries `[no-ui]`.
  - Visible text is English and labels are 1–3 words.
  - Board objects are feature components under `objects/`, **not** `src/ui` primitives. The primitive list is closed.
  - Toolbars, menus and panels around the canvas use `ui` primitives (`import { … } from 'ui'`).
- **New dependencies need the owner's OK, one by one**, named in the PR description with licence and size:
  - expected: `yjs`, `@hocuspocus/provider`, `fractional-indexing` (CC0), `rbush` (MIT, only when hit-testing needs it);
  - `perfect-freehand` only if the annotation ink paths fall short.
- **Pure logic is tested by probes**: `model/` has no React, so camera maths, hit-testing, z-order and connector routing get a `scripts/whiteboard-*-probe.mjs` listed in `scripts/probes.assert.txt`. Interaction feel is verified by hand in `yarn dev`.
- **Before every PR**: `yarn build:check`, `yarn lint:design`, `yarn test`, `yarn fix`.
- **Performance budget**: 2,000 objects pan and zoom at 60 fps on a mid-range laptop. Render only what intersects the viewport, and never re-render all objects on a camera move.

## Open questions (owner) — decided at PR 04

- Where does the Hocuspocus service run? Next to the Go backend, or on its own host?
- Anything else in the backend spec the owner changes while writing the Go part. This file is
  updated in the PR 04 branch to match what was actually built.
