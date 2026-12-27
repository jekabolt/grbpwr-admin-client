# AGENTS.md

Guidance for coding agents (Codex and Claude Code) working in this repository. `CLAUDE.md` imports this file — edit only this one.

## What this is

`grbpwr-admin-client` — the React 19 + TypeScript SPA for lekalo and the GRBPWR admin. It is a pure frontend: all data comes from a backend HTTP/gRPC gateway via TypeScript clients generated from the `grbpwr-proto` contract. There is no local backend in this repo.

## Workspace workflow

In the shared grbpwr workspace, read the workspace `AGENTS.md` before starting work.
It governs approvals, Git, checks, worker use and releases. In a standalone checkout,
confirm the deployment target and authorization with a maintainer before any release.

## Commands

```bash
yarn dev            # Vite dev server on :4040
yarn build          # production build -> dist/
yarn build:check    # tsc type-check + build  (use this to verify types)
yarn lint           # ESLint and Prettier checks without autofix
yarn format         # prettier --write over src/
yarn fix            # lint with autofix + format

make init           # init submodules + buf generate (regenerate proto clients)
make proto          # buf generate only
make clean          # remove dist/ and generated src/api/proto-http/*
```

Run `yarn build:check`, `yarn lint` and `yarn lint:design`. Exercise UI changes in the browser.

- `yarn test` runs the probe suite. Keep `scripts/probes.known-red.txt` shrink-only.
  On PRs the `full-ci` label enables probes, while `mannequin` selects a separate browser gate.
  See [the workflow](.github/workflows/check.yml) and [check script](scripts/ci-check.sh).
- Run relevant unit tests explicitly, e.g. `npx vitest run src/lib/pattern-import`.
- `scripts/pattern-import/junk-check.ts` is a `node:test` file:
  `node --experimental-strip-types --test scripts/pattern-import/junk-check.ts`.

## Environment

- Follow [the README](README.md) for the Vite proxy, beta team origin and media settings.
  Confirm the effective API target before writing data.
- Optional but **set it on every deployed environment**: `VITE_PATTERN_VIEWER_ORIGIN` — the origin
  baked into the tech pack's pattern QR codes (`{origin}/p/{token}`). It defaults to
  `window.location.origin`, i.e. the address of the tab that pressed "save as pdf" — so printing
  from a Vercel _preview_ alias produces paper that points at an ephemeral, SSO-protected host and
  dies when the branch is renamed. Set it to the stable admin host of that environment. Nothing fails visibly when it is
  wrong; the QR just stops working later, in a workshop.
- Optional, almost never needed: `VITE_FILE_SHARE_ORIGIN` — the origin of the public file-share
  landing page (`{origin}/f/{token}`) that the access block and the shared-files screen copy to
  the clipboard. It falls back to `VITE_PATTERN_VIEWER_ORIGIN` and then to the tab's own origin,
  so setting the pattern-viewer variable already covers it — all public pages are the same SPA on
  the same host. Set this one only if `/f/` ever moves to a domain of its own. The failure it
  guards against is the same silent one: a link copied from a Vercel preview is handed to a
  contractor and dies with the alias — which is why the tab fallback is refused when the tab
  itself is provably ephemeral (`localhost`, a bare IP, `*.vercel.app`). On such a host the
  address and its copy button are not rendered at all; on a stable host the tab origin _is_ the
  product origin and the button keeps working. See `src/components/file-share-viewer/link.ts`.
  `.env.example` documents both variables.

## Architecture

- **Entry**: `src/index.tsx` sets up the provider stack (top → bottom): `ErrorBoundary` → `DictionaryProvider` → `ContextProvider` → `QueryClientProvider` → `BrowserRouter` → routes. Routes are lazy-loaded for code splitting.
- **Routing**: route paths live in the `ROUTES` enum in `src/constants/routes.ts`. Authenticated pages render under `ProtectedLayout` (`ProtectedRoute` + `Layout`). The login screen is at `/`; the default authed landing is `/main` (analytics).
- **Auth** — check `src/components/login/protectedRoute.tsx` for session expiry and
  `src/api/api.ts` for bearer headers, refresh and team selection. Use the existing
  session helpers when making authenticated requests.
- **API layer**: `src/api/api.ts` exports `adminService`, `authService`, `frontendService` (built from generated clients in `src/api/proto-http/{admin,auth,frontend,common}`). All calls go through one `fetch`-based `requestHandler`.
- **Reference data**: `DictionaryProvider` (`src/lib/providers/dictionary-provider.tsx`) loads `adminService.GetDictionary()` once at startup. Read shared lookups (categories, sizes, measurements) from this context — don't refetch the dictionary.

## State management — pick the right tool

- **Server data** → TanStack React Query. Global defaults are set in `src/index.tsx` (`staleTime` 5 min, `retry` 1, no refetch on window focus).
- **Global reference data** → `DictionaryProvider` context.
- **Global UI state** (e.g. snackbar/toasts) → Zustand stores in `src/lib/stores`. Use `useSnackBarStore().showMessage(msg, 'success' | 'error')` for user feedback.
- **Forms** → React Hook Form + Yup/Zod is the current standard. Some older screens still use Formik; match whatever the file you're editing already uses rather than mixing both.

## Feature areas

Each domain is a folder under `src/components/managers/`: `page` (analytics), `media`, `product` / `products-catalog`, `order` / `orders-catalog` / `custom-orders`, `hero`, `promo`, `archive` / `archives` (timeline), `settings`, `shipping`, `customer-support`, and `membership` (members, member-details, tier-config, hacker, audit). When adding a screen, follow the existing folder's structure (`page.tsx` + `components/` + local hooks/utils).

## Conventions

- **Path aliases** (defined in both `vite.config.ts` and `tsconfig.json`, `baseUrl: src`): `@`, `api`, `components`, `constants`, `context`, `hooks`, `lib`, `types`, `ui`, `utils`, `styles`. Import with these, e.g. `import { adminService } from 'api/api'` — not relative `../../..` paths.
- **UI components**: import existing primitives only from `ui`, for example
  `import { Button, Input } from 'ui'`. Never import implementation paths such as
  `ui/components/...` or `ui/form/...`.
- **Styling**: Tailwind CSS 4 utility classes are the default; SCSS exists for some components. Match the surrounding file.
- **Formatting**: Prettier (single quotes, JSX single quotes, semicolons, width 100, trailing commas). Run `yarn fix` before finishing. Keep ESLint clean.
- **TypeScript**: `strict` is on. Avoid `any`; prefer the generated proto types from `api/proto-http/*` for backend shapes.

## Visual design

Render button and menu commands in UPPERCASE or lowercase only across the app
and public site. Never use sentence case or title case for an action. Use one
case per group. Preserve user content, identifiers, units and document titles.

Read [DESIGN.md](DESIGN.md) before changing UI. Use `/ui-kit` to inspect existing primitives
and `yarn lint:design` to check the result. Follow the design guide's owner approval and
commit marker requirements before adding anything under `src/ui`.

## Generated code — do not hand-edit

`src/api/proto-http/*` is generated by `buf generate` from the `proto/` git submodule (`grbpwr-proto`). To change API shapes, update the proto submodule and run `make proto`; never edit the generated files directly.

## Gotchas

- `src/api/api.ts` logs raw backend responses via `console.log('[BE] ...')`. That's intentional debug noise, not a bug to "fix" unless asked.
- `src/context/index.tsx` is an empty reducer scaffold (no real actions yet). Don't assume it holds app state.
- Cropping remote images can hit CORS; dev uses the `media-proxy` Vite middleware (`vite.config.ts`) and production uses `api/media-proxy.js` (Vercel function). Keep both in sync if you touch proxy behavior.
- Checkouts of this repo sit on different branches (primary clone, `-beta-deploy`, `-wt-*` worktrees). Confirm the branch before committing.

## Docs

Deeper architecture notes live in `docs/` (e.g. `docs/analytics-dashboard.md` covers the analytics dashboard's data flow, period/compare semantics, and metric sources).

Pattern upload stops — a dropped pattern is refused, the wizard halts, or cut lines do not meet after the read: `src/lib/pattern-import/CLAUDE.md`.

Whiteboards (the FigJam-like canvas, its sync service and the backend spec): `src/components/managers/whiteboards/CLAUDE.md`.
