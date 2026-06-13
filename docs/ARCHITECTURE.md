# Otto — architecture

## The layer map

```
┌──────────────────────────────────────────────────────────────┐
│ SURFACES        web ceremony · web app · SMS (twilio) · [iMessage later]
├──────────────────────────────────────────────────────────────┤
│ GATEWAY         routing phone→tenant · notification gatekeeper
├──────────────────────────────────────────────────────────────┤
│ ACTION SAFETY   approval queue · trust ladder · audit log     ← the defining UX
├──────────────────────────────────────────────────────────────┤
│ BRAIN AGENTS    hot path (context pack) · subagents (fresh
│                 context, same workspace) · daily brief
├──────────────────────────────────────────────────────────────┤
│ MAINTENANCE     compactor (nightly) · scheduler · automations
├──────────────────────────────────────────────────────────────┤
│ PRE-PROCESSING  pass 0 headers → pass 1 deep read + finding
│                 hunters → pass 2 archive (overnight)
├──────────────────────────────────────────────────────────────┤
│ DATA / MEMORY   per-tenant workspace: PROFILE / BUSINESS /
│                 STATE · knowledge/ · records/ · sources/ ·
│                 skills/ · journal/          (filesystem = memory)
└──────────────────────────────────────────────────────────────┘
```

Tools are two tiers: **generic** (search_workspace, read_file, update_memory — the
universal substrate) and **capability** (request_approval, create_automation, and
later: connector tools via MCP/Composio). The agent loop is commodity; the harness
around it — workspace conventions, approval gating, evals, the learning loop — is
the product.

## The workspace (memory)

One folder per customer, conventions in `templates/workspace/AGENTS.md` (seeded
into every workspace). Three context-pack files split by **rate of change**:

- `PROFILE.md` — the person. Changes rarely; agents never edit without consent.
- `BUSINESS.md` — the README of the business. Map, not warehouse: summaries + pointers.
- `STATE.md` — what's true now. The compactor rewrites it aggressively.

Plus: `knowledge/` (synthesized markdown), `records/` (csv/sqlite — money and dates
get exact arithmetic), `sources/` (immutable ground truth; every claim cites into
here), `skills/` (learned procedures), `journal/` (append-only; everything funnels
through it), `outbox/` (deliverables, sent items).

The hot path always loads the three-file context pack (small, cache-friendly) and
escalates to search/subagents only when needed: fast-but-shallow on the surface,
slow-but-deep underneath, one substrate.

## Onboarding (the cold-start pipeline)

Web-led ceremony (OAuth forces a browser anyway) that ends inside the message thread:

1. **Minute 0**: name + phone — the only form in the product.
2. **One connection**: Gmail read-only (demo: golden inbox). Scope explained in one sentence.
3. **Pass 0 (seconds)**: headers only → correspondents, systems, business type,
   addresses. Makes the interview smart before any body is read.
4. **Interview** runs in parallel with Pass 1 — adaptive: only asks what discovery
   couldn't resolve (plus the three undiscoverables: hate-most, worried-about, hard rules).
5. **Pass 1 (minutes)**: full bodies for 90 days → sources/ written, finding hunters
   run, BUSINESS.md/STATE.md synthesized (LLM; deterministic skeleton without a key).
6. **The briefing**: "here's what I understand" (inviting correction) + "three things
   that need your attention" (the catches). Time-to-first-catch is THE onboarding metric.
7. Standing automations created: daily brief, nightly compactor, inbox sweep.

The interview seeds PROFILE.md, discovery seeds BUSINESS.md, findings seed STATE.md —
onboarding is just the cold-start of the same files everything else runs on.

## Finding hunters

Deterministic heuristics (LLM-free, so demo mode is honest) that hunt for the first
catch: quote/invoice amount mismatches on a thread, inbound human mail unanswered
>3 days, deadlines mentioned in mail with no coverage, owner commitments ("I'll…")
that went quiet. Each finding carries a citation.

## Action safety

Every side-effectful tool call becomes an approval row (pending → approved/denied,
double-resolve blocked). The draft is shown verbatim. Every tool call by every agent
is audited. Trust ladder: observe → draft → act-with-approval → act alone, granted
per-workflow, revocable, all visible in the activity log.

## Learning loop (v0 seams in place)

- Journal: every agent writes what it did/learned (`ws.journal`).
- Compactor (nightly): digests journal → STATE.md; the curation muscle.
- `update_memory` tool: facts persist with provenance + date.
- Skills: directory + conventions exist; skill creation/improvement hooks are the
  next build (post-task reflection → draft skill → replay-gate → trusted).
- Metrics to add: zero-edit task share, draft-edit distance, repeat questions.

## Scaling path (deliberate v0 → v1 swaps)

| v0 (this repo) | v1 |
|---|---|
| setInterval scheduler | Temporal durable workflows (the seam is `runAutomation`) |
| hand-rolled agent loop in `llm.ts` | Claude Agent SDK in per-tenant sandboxes (Modal/E2B/Fly) |
| Gmail REST, read-only | Composio/Nango + MCP connector catalog (QuickBooks, Stripe, Plaid…) |
| web chat + Twilio webhook | full gateway (iMessage decision pending) |
| same-process tenants, path-jailed workspaces | container-per-tenant isolation |
| token in memory | encrypted refresh-token store, per-tenant KMS |

## Compliance runway (start before you need it)

Gmail restricted scopes → Google verification + CASA assessment (weeks; up to 100
test users meanwhile). Twilio A2P 10DLC registration for SMS. One-page data policy:
what's stored, where, deletion on request — `data/workspaces/<tenant>` makes
"export everything / delete everything" a real, demonstrable operation.
