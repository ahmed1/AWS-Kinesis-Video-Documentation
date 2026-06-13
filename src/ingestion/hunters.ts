import type { Email } from "./types.ts";
import { isAutomated, parseDollars } from "./pass0.ts";

export interface Catch {
  kind: "unanswered" | "deadline" | "anomaly" | "dropped_commitment";
  title: string;
  detail: string;
  sourceEmailId: string;
}

const DAY = 86_400_000;
const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const DATE_RE = new RegExp(`\\b(${MONTHS})\\s+(\\d{1,2}),\\s+(\\d{4})\\b`, "g");
const DEADLINE_CONTEXT = /\b(due|deadline|renews?|renewal|expires?|expiring|scheduled for|hearing|no later than)\b/i;

function groupThreads(emails: Email[]): Map<string, Email[]> {
  const threads = new Map<string, Email[]>();
  for (const e of emails) {
    const t = threads.get(e.threadId) ?? [];
    t.push(e);
    threads.set(e.threadId, t);
  }
  for (const t of threads.values()) t.sort((a, b) => a.date.localeCompare(b.date));
  return threads;
}

/**
 * Finding hunters — deterministic heuristics that hunt for the "first catch":
 * the thing the owner didn't know was slipping. These run during onboarding
 * Pass 1 and again on every new-mail sweep. All findings cite their source email.
 */
export function hunt(emails: Email[], now = new Date()): Catch[] {
  const catches: Catch[] = [];
  const threads = groupThreads(emails);

  for (const [, msgs] of threads) {
    const last = msgs[msgs.length - 1];
    const ageDays = (now.getTime() - new Date(last.date).getTime()) / DAY;

    // 1. Unanswered inbound from a real human, sitting >3 days.
    if (last.direction === "in" && !isAutomated(last) && ageDays > 3 && ageDays < 30) {
      catches.push({
        kind: "unanswered",
        title: `Unanswered for ${Math.floor(ageDays)} days: "${last.subject}"`,
        detail: `${last.fromName} <${last.from}> wrote ${Math.floor(ageDays)} days ago and there's no reply on the thread.`,
        sourceEmailId: last.id,
      });
    }

    // 2. Dropped commitment: owner said "I'll ..." and the thread went quiet >7 days.
    if (last.direction === "out" && ageDays > 7 && /\bI(?:'|’)ll\b|\bI will\b/.test(last.body)) {
      const promise = last.body.match(/\bI(?:'|’)ll\b[^.\n]*|\bI will\b[^.\n]*/)?.[0]?.trim() ?? "";
      catches.push({
        kind: "dropped_commitment",
        title: `Open commitment to ${last.to}: "${promise.slice(0, 80)}"`,
        detail: `You wrote "${promise}" ${Math.floor(ageDays)} days ago on "${last.subject}" and nothing followed on the thread.`,
        sourceEmailId: last.id,
      });
    }

    // 3. Quote/invoice anomaly: amounts on the same thread disagree by >20%.
    const text = msgs.map((m) => m.subject + "\n" + m.body).join("\n");
    if (/\b(invoice|quote|estimate)\b/i.test(text)) {
      const amounts = msgs.flatMap((m) => parseDollars(m.body)).filter((n) => n >= 100);
      const uniq = [...new Set(amounts)];
      if (uniq.length >= 2) {
        const min = Math.min(...uniq);
        const max = Math.max(...uniq);
        if (max > min * 1.2) {
          catches.push({
            kind: "anomaly",
            title: `Amount mismatch on "${msgs[0].subject}": $${min.toLocaleString()} vs $${max.toLocaleString()}`,
            detail: `The thread quotes $${min.toLocaleString()} but a later message bills $${max.toLocaleString()} (${Math.round(((max - min) / min) * 100)}% higher). Worth checking before paying.`,
            sourceEmailId: msgs[msgs.length - 1].id,
          });
        }
      }
    }
  }

  // 4. Upcoming deadlines mentioned in mail (next 90 days).
  for (const e of emails) {
    if (e.direction !== "in") continue;
    const text = e.subject + "\n" + e.body;
    if (!DEADLINE_CONTEXT.test(text)) continue;
    for (const m of text.matchAll(DATE_RE)) {
      const d = new Date(`${m[1]} ${m[2]}, ${m[3]}`);
      const inDays = (d.getTime() - now.getTime()) / DAY;
      if (inDays > 0 && inDays < 90) {
        catches.push({
          kind: "deadline",
          title: `${m[0]} (${Math.round(inDays)} days out): ${e.subject}`,
          detail: `${e.fromName} mentions ${m[0]} — context: "${e.subject}". No automation or reminder covers it yet.`,
          sourceEmailId: e.id,
        });
      }
    }
  }

  // Dedupe by title, most urgent kinds first.
  const order = { anomaly: 0, unanswered: 1, deadline: 2, dropped_commitment: 3 };
  const seen = new Set<string>();
  return catches
    .filter((c) => (seen.has(c.title) ? false : (seen.add(c.title), true)))
    .sort((a, b) => order[a.kind] - order[b.kind]);
}
