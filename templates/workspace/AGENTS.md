# Workspace conventions

This folder is the complete memory of one customer's business. Every agent —
hot path, subagents, compactor, ingestion — reads and writes through these rules.

## Layout

| Path | What it is | Rate of change | Who writes |
|---|---|---|---|
| `PROFILE.md` | The person: preferences, hard rules, autonomy grants | Rarely | Only with the owner's say-so |
| `BUSINESS.md` | The README of the business: structure, money flow, people, systems, rhythms, vocabulary | Monthly | Compactor (structural changes only), ingestion |
| `STATE.md` | What's true right now: open items, deadlines, this month's numbers | Daily | Compactor rewrites aggressively |
| `knowledge/` | Synthesized understanding: `people/`, `workflows/` | As learned | Any agent, with provenance |
| `records/` | Structured data — SQLite/CSV. Money and dates live here; arithmetic must be exact | As ingested | Ingestion, subagents |
| `sources/` | Immutable ground truth (emails, PDFs). Never edited, only added | Append-only | Ingestion only |
| `skills/` | Learned procedures: one folder per skill, `SKILL.md` + optional scripts | As earned | Improver, with git history |
| `journal/` | Append-only daily logs of everything done and learned | Constantly | Every agent, every nontrivial action |
| `outbox/` | Deliverables and sent items | Per task | Subagents, approval executor |

## Rules

1. **Cite or stay silent.** Every factual claim carries a citation like
   `[sources/email/e003.md]`. No source, no claim.
2. **Records vs. prose.** Numbers, money, and dates go in `records/` where
   arithmetic is exact. Narrative understanding goes in markdown.
3. **Provenance on memory.** Learned facts carry the date learned and the source.
   Contradictions trigger a "which is current?" question — never a silent overwrite.
4. **Side effects go through approvals.** No agent sends, pays, or schedules
   with third parties directly. `request_approval`, always, until the owner
   grants autonomy per-workflow.
5. **Write back.** Subagents append findings to `journal/` and deliverables to
   `outbox/` — they do not edit shared knowledge files mid-task. The compactor
   merges.
6. **The context pack stays small.** `PROFILE.md` + `BUSINESS.md` + `STATE.md`
   must stay loadable in a few KB. Summarize and point; don't warehouse.
