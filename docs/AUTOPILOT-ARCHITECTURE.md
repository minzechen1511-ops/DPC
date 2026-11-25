# Market-First Autopilot Architecture

## 1. User-Facing Modes & Internal State Preservation
Digital Product Studio renders a streamlined **Start → Discover → Plan → Build → Review & Export** workflow (`SimpleStageId`) while preserving all **14 internal `StageId` states** and Gate A / B / C policies underneath:

- **Autopilot** (default): Simplified 4-stage navigation (`discover`, `plan`, `build`, `review_export`), zero upfront form fields, automatic draft blueprint synthesis, and continuous server-side generation with optional Gate B checkpoint.
- **Guided**: Same 4-stage shell with Gate B review pause before generation.
- **Expert**: Exposes all 14 internal stages directly in the sidebar for manual per-stage editing and evidence inspection.

## 2. Opportunity Reliability & Research Draft Honesty
- Opportunity scoring (`src/utils/opportunityScoring.ts`) separates **Demand Evidence Strength** (0–100, derived strictly from non-sample, Gate-A-qualified observations deduplicated by `evidenceChainId`) from **Product Opportunity Fit** (45–95).
- Reliability badges follow strict non-fabrication criteria:
  - `Verified`: ≥ 2 distinct verified evidence chains
  - `Partial`: 1 verified chain
  - `Hypothesis`: 0 verified chains (or user custom idea), tagged `isResearchDraftOnly: true`
- Unverified topics or ideas trigger `workflow.researchDraftMode = true`. Author Review Draft exports remain available for internal review; **Commercial Buyer Bundle** exports remain strictly blocked (`422`) until Gate A, Gate B, Gate C, verified references, and passage-level citation audits pass.

## 3. Durable Server Job Orchestrator (`/api/jobs`)
The backend orchestrator (`server/jobs/jobExecutor.ts`) runs 7 persisted steps via `LocalStore`:
1. `research_sources` (`researching`)
2. `draft_plan` (`drafting_plan`)
3. `generate_chapters` (`generating_chapters`) — checkpoints after every finished chapter and skips `isLocked: true` or completed drafts unless targeted for regeneration
4. `generate_resources` (`generating_resources`)
5. `design_brand` (`designing`)
6. `pricing_sales` (`generating_sales_assets`)
7. `audit_quality` (`auditing`) → stops cleanly at **`waiting_gate_c`** (never auto-approves Gate C).

### AI Guardrails (`server/ai/serverAiExecutor.ts`)
- Enforces `freeOnly` and `allowPaidFallback` before dispatching upstream requests; paid models are never silently substituted into Free-Only selections.
- Enforces `maxSpendPerRequest`, `dailyBudget`, and `projectBudget` before upstream calls.
- Retries transient `429` / `502` / `503` responses with exponential backoff + jitter and honors short `Retry-After` hints.
- Supports Pause, Resume, Retry, and Cancel via `/api/jobs/:id/{pause,resume,retry,cancel}` and recovers interrupted leases via `recoverInterruptedJobs()` on server restart.

### Worker Deployment Modes (`server/jobs/workerAdapter.ts`)
- **`LOCAL_DEV_WORKER`** (`LocalBackgroundWorkerAdapter`): Active out of the box in single-process Node / local / AI Studio preview containers.
- **`CLOUD_TASKS_READY` / `BLOCKED_DEPLOYMENT_CONFIG`** (`CloudTasksWorkerAdapter`): Selected when `DPC_WORKER_ADAPTER=cloud_tasks`. Reports `BLOCKED_DEPLOYMENT_CONFIG` until all required variables are provided:
  - `CLOUD_TASKS_LOCATION`
  - `CLOUD_TASKS_QUEUE`
  - `CLOUD_TASKS_SERVICE_URL`
