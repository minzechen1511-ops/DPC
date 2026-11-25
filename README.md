# Digital Product Studio

Digital Product Studio is a manual-gate-controlled commercial workspace for researching, structuring, drafting, auditing, and packaging educational digital products into verifiable buyer bundles.

For the current AI provider behavior and the real AI Studio delivery target, see [AI provider repair](docs/AI-PROVIDER-REPAIR.md) and [delivery instructions](AGENTS.md). GitHub pushes must be pulled into the connected AI Studio project and its hosted preview verified; they do not by themselves prove a preview update.

## Environment & Prerequisites

- **Runtime Verified Locally**: Node.js `v22.23.2` and Bun `1.4.4` (also tested against Node 24+ environments; use Bun with `--frozen-lockfile` to install exact locked dependencies without modifying `bun.lock`).
- **Port & Network Binding**: The Express + Vite server listens on `0.0.0.0` and binds to `process.env.PORT` (defaults to `3000`).
- **Preview URLs (AI Studio Cloud Run)**:
  - Dev Preview: `https://ais-dev-vdpfbf4ldv2d5ilgmzmbvc-758989687130.asia-east1.run.app`
  - Shared Preview: `https://ais-pre-vdpfbf4ldv2d5ilgmzmbvc-758989687130.asia-east1.run.app`

## Installation & Startup

```bash
bun install --frozen-lockfile
npm run dev
```

Available scripts:

- `npm run dev` — Starts Express API + Vite dev middleware on `0.0.0.0:3000` (`tsx server.ts`).
- `npm run lint` — Runs strict TypeScript typechecking (`tsc --noEmit`).
- `npm test` — Executes Node test suite across utilities, server collectors, security rules, and Gate A evidence workflows.
- `npm run build` — Compiles production client bundle via Vite (`vite build`).
- `npm start` — Runs production Express server (`tsx server.ts`).

## Environment Variables (Server-Side Only)

Copy `.env.example` and keep secrets strictly in server-side environment variables — never commit keys or expose secrets in client bundles:

- `NODE_ENV` — `"development"` or `"production"`
- `PORT` — HTTP listen port (default `3000`, bound on `0.0.0.0`)
- `DPC_DATA_DIR` — Optional override directory for server workflow storage (`store.json`, `vault.key`). Keep this strictly outside version control (defaults to gitignored `.local-data/`) and never commit `store.json` or `vault.key`.
- `GEMINI_API_KEY` — Server-side Google Gemini API key injected into AI Studio / Cloud Run secrets
- `HTTPS_PROXY` / `HTTP_PROXY` — Inherited automatically by `undici.EnvHttpProxyAgent` for outbound research requests

All research fetches (`/api/market/research`, `/api/market/resources/check`, `/api/market/evidence/inspect-url`, `/api/references/*`) run server-side with private-network SSRF checks, TLS verification, 15s timeouts, 3 MB response limits, and explicit redirect restrictions.

### Codex / External Sandbox Environment Settings (Owner Action Required Outside App Code)

Editing application files does **not** alter external Codex container networking or setup scripts. Apply these settings directly in your Codex environment configuration:

- **Install script**: `bun install --frozen-lockfile`
- **Start command**: `npm run dev` (development) or `npm run build && npm start` (production), bound to `0.0.0.0:${PORT:-3000}`
- **Node & Package Manager**: Node 22/24 LTS + Bun 1.4.4 (`node_modules` installed from existing `bun.lock`)
- **TLS & Proxy**: Preserve inherited `HTTPS_PROXY`/`HTTP_PROXY` env vars and CA verification
- **Gate A Research Host Allowlist** (preserve package-manager preset + add only implemented hosts; omit `api.keepa.com` since no Keepa API key integration is implemented):
  - `rss.applemarketingtools.com` and `rss.marketingtools.apple.com` (canonical Apple RSS/JSON chart redirect target)
  - `books.apple.com`
  - `www.amazon.com`
  - `www.nytimes.com`
  - `keepa.com`
  - `trends.google.com`
  - `www.etsy.com`
  - `gumroad.com`
  - `payhip.com`
- **Gate B Academic Reference Host Allowlist (Preserve Existing)**:
  - `api.crossref.org`, `www.ebi.ac.uk`, `europepmc.org`, `www.who.int`, `www.oecd.org`, `openstax.org`, `www.worldbank.org`, `www.imf.org`, `www.fao.org` (and permitted `.gov` / `.edu` / `.ac.uk` public research sources)

## Market-First Autopilot & Four-Stage Experience

The primary workflow supports three experience modes toggled directly in the sidebar (`Autopilot | Guided | Expert`), backed by a shared persisted project schema:

- **Start / Dashboard** — Choose **Find Market Opportunities**, **Build from My Idea**, or **Resume a Project**; legacy 14-stage KPI telemetry remains available under a collapsible *Advanced Insights* panel.
- **Stage 1 — Discover** (`discover`) — One-click market scan generating 5–8 deduplicated opportunity cards separating **Demand Evidence Strength** from **Product Opportunity Fit**, with explicit `Verified | Partial | Hypothesis` reliability badges and transparent Research Draft fallback when live collectors return limited data.
- **Stage 2 — Plan** (`plan`) — Auto-synthesized single-page Product Blueprint (13-field Brief preserving blank creator fields with provenance, 3 UVZ options, Before/Bridge/After Transformation Map + 3 titles, Product Charter, 5–10 chapter Outline, and Pricing Hypothesis).
- **Stage 3 — Build** (`build`) — Real durable server job orchestrator (`/api/jobs`) executing the 7-step generation pipeline (`research_sources` → `draft_plan` → `generate_chapters` → `generate_resources` → `design_brand` → `pricing_sales` → `audit_quality`) with per-chapter checkpoints, Pause / Resume / Retry / Cancel, Free-Only & budget enforcement, 429 retry backoff, and chapter lock protection. Locally runs via `LocalBackgroundWorkerAdapter` (`LOCAL_DEV_WORKER`); distributed dispatch via `CloudTasksWorkerAdapter` reports `BLOCKED_DEPLOYMENT_CONFIG` until `CLOUD_TASKS_*` environment variables are configured. See [Autopilot Architecture](docs/AUTOPILOT-ARCHITECTURE.md).
- **Stage 4 — Review & Export** (`review_export`) — Split Reader Preview (`chapter` & `Styled E-Book` view) alongside a prioritized `BLOCKER / MAJOR / MINOR` Review Inbox, non-fabricating safe auto-fixes, explicit Gate C sign-off, and strict separation between **Author Review Draft (.ZIP)** and **Commercial Buyer Bundle (.ZIP)**.

The following 14 **internal stage IDs** remain accessible in **Expert** mode for full granular editing and compatibility:

1. `market_research` — Resource Directory (9 seed sources), live chart collectors, & Manual Evidence Review
2. `topic_selection` — Niche candidates with separated **Evidence Strength** vs. **Product Suitability** & **Gate A** approval
3. `project_brief` — Recommended Project Brief (13-field model retained behind optional detailed editing)
4. `uvz` — Unique Value Zone positioning
5. `transformation_map` — Before → Bridge → After roadmap & title selection
6. `reference_library` — Retrieved primary source excerpts & chapter relevance mapping
7. `product_charter` — 17-point charter & **Gate B** approval
8. `outline_builder` — Chapter objectives, deliverables, & reference mappings
9. `content_studio` — Chapter drafting & passage-level citation support audit
10. `workbook_studio` — Companion worksheets & practical templates
11. `quality_assurance` — Full citation/disclaimer audit & **Gate C** approval
12. `brand_design` — Imprint visual palette & typography
13. `pricing_launch` — Channel margin modeling & honest launch copy
14. `export_center` — Commercial Buyer Learning Bundle `.zip` & author backups

Changes to upstream market evidence or strategy automatically revoke downstream gate approvals.
# Linked stage navigation

See [the linked stage journey](docs/LINKED-STAGE-JOURNEY.md) for automatic save-before-continue behavior, approval boundaries, and validation.
