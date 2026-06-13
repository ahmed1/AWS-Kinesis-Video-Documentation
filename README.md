# otto.

**The AI chief of staff for business owners.** Connect your business — email, books, calendar — and text it like an employee. Otto reads everything, learns how your business runs, catches what's slipping, and takes work off your plate with your approval.

You're not buying software. You're hiring an employee.

## Quickstart (demo mode, zero keys)

```bash
bun install
bun run demo          # → http://localhost:3000
```

Walk through onboarding with the built-in golden inbox (Bob Hartley, SF landlord, 14 months of mail). You'll watch Otto read the business live, answer an adaptive interview, and get a first briefing that surfaces real catches: a vendor invoice 48% over its quote, a tenant email sitting unanswered for 4 days, a property-tax deadline nothing covers.

Then open the app: chat with citations, an approval queue, findings, automations, the audit log, and the readable workspace (your business brain is files you can export anytime).

### Live mode

```bash
cp .env.example .env
# ANTHROPIC_API_KEY=...        full agent reasoning (without it: honest retrieval-only answers)
# GOOGLE_CLIENT_ID/SECRET=...  real Gmail onboarding (read-only scope)
# TWILIO_*=...                 SMS gateway (webhook: POST /webhooks/twilio)
bun run dev
```

## Verify it works

```bash
bun test        # 12 unit tests: ingestion, hunters, workspace, approvals
bun run eval    # the eval battery: onboards the golden inbox, checks all 4
                # planted catches are caught and answers 10 hard questions
                # about the business — scored on facts AND citations
```

The eval battery is the iteration engine: run it on every prompt/model/harness change.

## How it's shaped

```
src/
  core/        config, sqlite, the tenant WORKSPACE (filesystem = memory), llm client
  ingestion/   tiered pipeline: pass 0 (headers, seconds) → pass 1 (deep read,
               finding hunters, BUSINESS.md/STATE.md synthesis) → briefing
  agents/      persona, hot-path agent, subagent runner, daily brief,
               notification gatekeeper, compactor
  server/      hono: onboarding (SSE ticker), chat gateway + twilio webhook,
               approvals, automations, scheduler
  web/         onboarding ceremony + the control app (no build step)
evals/         golden inbox + the 10-hard-questions battery
templates/     workspace conventions (AGENTS.md) seeded into every tenant
```

Each customer gets an isolated workspace — `PROFILE.md` (the person), `BUSINESS.md` (the business README), `STATE.md` (now), `knowledge/`, `records/`, `sources/` (immutable ground truth), `skills/`, `journal/` — and every factual claim cites its source. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design and the build roadmap.

## Principles

1. **The conversation is the product; the app is for trust.** Four surfaces: connections, approvals, activity, automations.
2. **Discover, confirm, then ask.** Onboarding never asks what the inbox already answers.
3. **Cite or stay silent.** No source, no claim — non-negotiable when the domain is money and lawsuits.
4. **Autonomy is earned per-workflow.** Observe → draft → act-with-approval → act alone. Every side effect goes through the approval queue until then.
5. **Prepare, don't file.** Taxes and legal: Otto assembles, the human signs.
6. **The bar for interrupting is high.** A wrong interruption costs more than a missed one.
