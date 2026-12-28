# grbpwr-admin-client

Admin panel for the GRBPWR e-commerce platform. A single-page React application that lets staff manage the full storefront: products, media, orders, hero/promo content, archive timeline, shipping, customer support, membership tiers, and an analytics dashboard.

It talks to the GRBPWR backend over an HTTP/gRPC gateway using TypeScript clients generated from the [`grbpwr-proto`](https://github.com/jekabolt/grbpwr-proto) contracts.

## Tech stack

| Area | Choice |
|------|--------|
| Framework | React 19 + TypeScript 5 |
| Build tool | Vite 6 (dev server on port `4040`) |
| Package manager | Yarn |
| Routing | React Router DOM 7 (`BrowserRouter`) |
| Server state | TanStack React Query 5 |
| Global UI state | Zustand 5 |
| Styling | Tailwind CSS 4 (PostCSS) + SCSS |
| UI primitives | Radix UI + a local component library in `src/ui` |
| Forms / validation | React Hook Form + Yup / Zod (Formik in some legacy screens) |
| Charts / maps | Recharts, react-simple-maps |
| Image cropping | react-advanced-cropper, react-easy-crop, react-image-crop |
| API codegen | `buf` + `protoc-gen-typescript-http` |
| Hosting | Vercel |

## Prerequisites

- **Node.js** — the version pinned in `.nvmrc` (`lts/*`). Run `nvm use` if you use nvm.
- **Yarn**
- **buf** — `brew install bufbuild/buf/buf`
- **protoc-gen-typescript-http** — must be installed and on your `$PATH` (used by `buf generate`).

The last two are only needed to **regenerate** the API clients. Generated code is checked in, so a plain install/run does not require them.

## Getting started

```bash
# 1. Clone with submodules (the proto contract is a git submodule)
git clone --recurse-submodules https://github.com/jekabolt/grbpwr-admin-client.git
cd grbpwr-admin-client

# 2. Install dependencies
make install            # or: yarn install

# 3. Generate the API clients from proto (init submodules + buf generate)
make init

# 4. Configure environment
cp .env.example .env    # then edit the values (see below)

# 5. Start the dev server
make dev                # or: yarn dev

# 6. Open the app
open http://localhost:4040
```

### Environment variables

Create a `.env` in the repo root. The app reads Vite-prefixed variables:

| Variable | Used by | Description |
|----------|---------|-------------|
| `VITE_SERVER_URL` | `src/api/api.ts` | Base URL of the backend HTTP/gRPC gateway. Required on deployed builds. Leave empty locally to use the Vite proxy. |
| `VITE_MEDIA_PROXY_URL` | `src/lib/features/getCropped.ts` | Optional. Override for the media proxy used when cropping remote images. |
| `VITE_API_BASE_URL` | `vite.config.ts` | Optional. Target for the dev-server `/api` proxy. Defaults to `http://localhost:3999`. |
| `VITE_PATTERN_VIEWER_ORIGIN` | `src/utils/viewer-origin.ts` | Origin baked into the QR codes on printed paper for BOTH public viewers (`/p/{token}` pattern viewer, `/r/{token}` run pack). **Set it on every deployed contour** (Vercel Production *and* Preview/beta) to that contour's stable admin host, e.g. `https://lekalo.studio` / `https://beta.lekalo.studio`. Unset, it falls back to `window.location.origin` — printing from a Vercel preview then bakes an ephemeral SSO-protected alias into the paper, and the QR dies silently later, in a workshop. |

For local development with real beta data, route browser requests through Vite to avoid cross-origin requests. Set these values in `.env.local` and restart Vite.

```dotenv
VITE_SERVER_URL=""
VITE_API_BASE_URL="https://api.beta.lekalo.studio"
VITE_DEV_HOST="beta.lekalo.studio"
VITE_DEFAULT_TEAM="grbpwr"
```

Use your own team slug in place of `grbpwr`. Open `http://localhost:4040/grbpwr/tasks` in dev mode. The workspace lives in the path. For a local production preview, add `VITE_BASE_DOMAIN=localhost` to the build command only, keep the same proxy settings for `vite preview` and open `http://localhost:4173/grbpwr/tasks`. Use the same hostname as the build so the client can identify the workspace from the path. The proxy uses the beta root origin only for same-origin requests from this computer with the matching workspace header. Network devices keep their original origin.

Vite refuses to start the dev server when either
`VITE_SERVER_URL` or `VITE_API_BASE_URL` targets `api.lekalo.studio` or the legacy `backend.grbpwr.com`. Only with explicit owner approval,
start it with `ALLOW_PROD_BACKEND=1`. Production builds are not subject to this local-development
guard.

## Scripts

| Command | What it does |
|---------|--------------|
| `make dev` / `yarn dev` | Start the Vite dev server on `:4040`. |
| `make build-dist` / `yarn build` | Production build to `dist/`. |
| `yarn build:check` | Type-check (`tsc`) then build. |
| `yarn preview` | Serve the production build locally. |
| `yarn lint` | Check ESLint and Prettier without writing files. |
| `yarn format` | Prettier write over `src/`. |
| `yarn fix` | Run lint with autofix, then format. |
| `make init` | Init submodules + regenerate proto clients (`buf generate`). |
| `make proto` | Regenerate proto clients only. |
| `make clean` | Remove `dist/` and generated `src/api/proto-http/*`. |

## Project layout

```
src/
  api/
    api.ts                 # Fetch wrapper + service clients (admin / auth / frontend)
    proto-http/            # Generated clients: admin, auth, frontend, common
  components/
    login/                 # Auth screen + ProtectedRoute
    managers/              # Feature areas (one folder per domain)
      page/                #   Analytics dashboard (route /main)
      media/  product/  products-catalog/
      order/  orders-catalog/  custom-orders/
      hero/  promo/  archive/  archives/
      settings/  shipping/  customer-support/
      membership/          #   members, tier-config, hacker, audit
  ui/                      # Design system: layout, components, form fields, icons
  lib/
    providers/             # DictionaryProvider (global reference data)
    stores/                # Zustand stores (e.g. snackbar)
    features/              # Pure helpers (cropping, dates, categories, sku, ...)
  constants/               # routes.ts, filters, product + garment constants
  context/                 # Minimal React context scaffold
  hooks/                   # Shared hooks (e.g. useBlockNavigation)
  index.tsx                # App entry: providers, router, lazy routes
api/media-proxy.js         # Vercel serverless image proxy (production)
docs/                      # Architecture notes (e.g. analytics-dashboard.md)
proto/                     # grbpwr-proto git submodule (API contract source)
```

## How it works

- **Auth** — Login (`authService.Login`) returns a JWT stored in `localStorage` under `authToken`. `ProtectedRoute` decodes the token's `exp` client-side and redirects to the login screen when it is missing or expired. The token is sent on every request as the `Grpc-Metadata-Authorization: Bearer <token>` header.
- **API** — `src/api/api.ts` exports `adminService`, `authService`, and `frontendService`, built from the generated proto clients with a shared `fetch`-based `requestHandler`.
- **Routing** — All routes are defined as the `ROUTES` enum in `src/constants/routes.ts` and wired in `src/index.tsx`. Authenticated pages render under a shared `ProtectedLayout` (`ProtectedRoute` + `Layout`) and are lazy-loaded for code splitting. The default authenticated landing page is the analytics dashboard at `/main`.
- **Reference data** — `DictionaryProvider` fetches `adminService.GetDictionary()` once at startup and exposes shared lookup data (categories, sizes, measurements, etc.) to the app.

## Deployment

Hosted on Vercel (`vercel.json`). It builds with `vite build`, rewrites all routes to `index.html` (SPA), and exposes `/media-proxy` via the `api/media-proxy.js` serverless function. Set the `VITE_*` variables in the Vercel project settings.

## Regenerating the API

The `proto/` directory is a git submodule pointing at `grbpwr-proto`. To regenerate from the pinned contract in a clean checkout:

```bash
git submodule update --init --recursive proto
make proto          # runs `buf generate` -> src/api/proto-http/*
```
