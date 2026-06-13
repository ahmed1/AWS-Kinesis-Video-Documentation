import type { Email, Pass0Stats } from "./types.ts";
import type { Workspace } from "../core/workspace.ts";
import { llm, hasLLM } from "../core/llm.ts";
import { isAutomated, parseDollars } from "./pass0.ts";

const TYPE_LABEL: Record<string, string> = {
  property_management: "Property management / rentals",
  ecommerce: "E-commerce / retail",
  software: "Software / startup",
  services: "Professional services",
  unknown: "Not yet classified",
};

/** Write each email into sources/ as the immutable citation target. */
export function writeSources(ws: Workspace, emails: Email[]) {
  for (const e of emails) {
    ws.write(
      `sources/email/${e.id}.md`,
      `# ${e.subject}\n\n- id: ${e.id}\n- thread: ${e.threadId}\n- date: ${e.date}\n- from: ${e.fromName} <${e.from}>\n- to: ${e.to}\n- direction: ${e.direction}\n\n---\n\n${e.body}\n`
    );
  }
  const rows = ["id,date,direction,from,subject"];
  for (const e of emails) {
    rows.push(`${e.id},${e.date},${e.direction},${e.from},"${e.subject.replace(/"/g, "'")}"`);
  }
  ws.write("records/email_index.csv", rows.join("\n") + "\n");
}

/** Deterministic synthesis used in demo mode (and as the skeleton the LLM refines). */
function synthesizeDeterministic(stats: Pass0Stats, emails: Email[], ownerName: string): { business: string; state: string } {
  const people = stats.topCorrespondents.slice(0, 6)
    .map((p) => `- ${p.name} <${p.email}> — ${p.count} emails, last ${p.lastSeen.slice(0, 10)} (see knowledge/people/)`)
    .join("\n");
  const recentMoney = emails
    .filter((e) => isAutomated(e) && /payment received/i.test(e.subject))
    .slice(-5)
    .map((e) => `- ${e.date.slice(0, 10)}: ${e.subject} [sources/email/${e.id}.md]`)
    .join("\n");

  const business = `# BUSINESS.md

## What this business is
${TYPE_LABEL[stats.businessType]}. Owner: ${ownerName} <${stats.ownerAddress}>.
Derived from ${stats.total} emails spanning ${stats.spanDays} days.

## Locations / assets referenced in mail
${stats.addresses.length ? stats.addresses.map((a) => `- ${a}`).join("\n") : "- none detected yet"}

## Systems in use
${stats.systems.length ? stats.systems.map((s) => `- ${s}`).join("\n") : "- none detected yet"}

## Key people
${people || "- none detected yet"}

## Money signals
Recent payment notifications:
${recentMoney || "- none detected yet"}

## Notes
This file is the README of the business. Every section is a summary plus a pointer.
Confidence: medium — built by deterministic ingestion; refine via conversation and corrections.
`;

  const state = `# STATE.md

_Last refreshed: ${new Date().toISOString()} by ingestion._

## Open items
(see findings — populated during onboarding)

## Recent activity
${emails.slice(-8).map((e) => `- ${e.date.slice(0, 10)} ${e.direction === "in" ? "←" : "→"} ${e.fromName}: ${e.subject} [sources/email/${e.id}.md]`).join("\n")}
`;
  return { business, state };
}

/** Per-person knowledge files for the top correspondents. */
function writePeople(ws: Workspace, stats: Pass0Stats, emails: Email[]) {
  for (const p of stats.topCorrespondents.slice(0, 8)) {
    const theirs = emails.filter((e) => e.from === p.email || e.to.includes(p.email));
    const slug = p.email.replace(/[^a-z0-9]+/gi, "-");
    const lines = theirs.slice(-10).map(
      (e) => `- ${e.date.slice(0, 10)} ${e.direction === "in" ? "←" : "→"} ${e.subject} [sources/email/${e.id}.md]`
    );
    ws.write(
      `knowledge/people/${slug}.md`,
      `# ${p.name}\n\n- email: ${p.email}\n- emails on file: ${p.count}\n- last contact: ${p.lastSeen.slice(0, 10)}\n\n## Recent threads\n${lines.join("\n")}\n`
    );
  }
}

const SYNTH_SYSTEM = `You are the ingestion synthesizer for Otto, an AI chief of staff.
Given a business owner's recent emails, write two markdown files.

Rules:
- BUSINESS.md is the README of the business: what it is, how money moves, key people, systems, rhythms, vocabulary. Summaries plus pointers, under 2500 chars.
- STATE.md is what's true right now: open items, active matters, upcoming deadlines.
- Every factual claim MUST carry a citation like [sources/email/<id>.md].
- Mark uncertainty explicitly ("I think X — confirm").
- Never invent facts not present in the emails.

Output exactly:
<business>...</business>
<state>...</state>`;

export async function runPass1(
  ws: Workspace,
  stats: Pass0Stats,
  emails: Email[],
  ownerName: string
): Promise<{ business: string; state: string }> {
  writeSources(ws, emails);
  writePeople(ws, stats, emails);

  let result = synthesizeDeterministic(stats, emails, ownerName);

  if (hasLLM()) {
    const corpus = emails
      .slice(-60)
      .map((e) => `[id=${e.id}] ${e.date.slice(0, 10)} ${e.direction} from=${e.fromName}<${e.from}> subj=${e.subject}\n${e.body.slice(0, 1200)}`)
      .join("\n---\n");
    const res = await llm.complete({
      system: SYNTH_SYSTEM,
      messages: [{ role: "user", content: `Owner: ${ownerName} <${stats.ownerAddress}>\nDetected type: ${stats.businessType}\n\nEmails:\n${corpus}` }],
      model: "brain",
      maxTokens: 3000,
    });
    const business = res.text.match(/<business>([\s\S]*?)<\/business>/)?.[1]?.trim();
    const state = res.text.match(/<state>([\s\S]*?)<\/state>/)?.[1]?.trim();
    if (business && state) result = { business, state };
  }

  ws.write("BUSINESS.md", result.business);
  ws.write("STATE.md", result.state);
  ws.journal("ingestion", `Pass 1 complete: ${emails.length} recent emails read, BUSINESS.md and STATE.md written.`);
  return result;
}

/** Rough money summary for the briefing, from payment notifications. */
export function moneySummary(emails: Email[]): string | null {
  const payments = emails.filter((e) => /payment received/i.test(e.subject)).flatMap((e) => parseDollars(e.subject + " " + e.body));
  if (payments.length === 0) return null;
  const total = payments.reduce((s, n) => s + n, 0);
  return `$${total.toLocaleString()} across ${payments.length} payment notifications in the window`;
}
