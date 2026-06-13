import type { Email } from "../ingestion/types.ts";
import { isAutomated } from "../ingestion/pass0.ts";
import { llm, hasLLM } from "../core/llm.ts";

export interface GateDecision {
  interrupt: boolean;
  justification: string;
  summary: string; // 30–160 chars, one key fact, amounts/codes/links preserved verbatim
}

const URGENT = /\b(urgent|asap|immediately|today|overdue|past due|final notice|lawsuit|hearing|deadline|leak|flood|no heat|emergency)\b/i;
const MONEY = /\$\s?[\d,]{3,}/;

/**
 * The notification gatekeeper. The bar is HIGH on purpose: a wrong interruption
 * costs more than a missed one. Default is silence.
 */
export async function gate(email: Email, businessContext: string): Promise<GateDecision> {
  // Hard drops first — automated noise never interrupts.
  if (isAutomated(email) && !URGENT.test(email.subject + email.body)) {
    return { interrupt: false, justification: "automated notification, no urgency signal", summary: "" };
  }

  if (hasLLM()) {
    const res = await llm.complete({
      system: `You are the notification gatekeeper for an AI chief of staff. One decision: interrupt the owner or stay silent. The bar is high — a wrong interruption costs more than a missed one. Genuine urgency, real money at risk, legal matters, or a person waiting on the owner clear the bar; newsletters, receipts, FYIs do not. Preserve any codes, amounts, and links character-for-character. Reply with JSON only: {"interrupt": bool, "justification": "...", "summary": "30-160 chars"}`,
      messages: [{
        role: "user",
        content: `Business context:\n${businessContext.slice(0, 1500)}\n\nEmail:\nFrom: ${email.fromName} <${email.from}>\nSubject: ${email.subject}\n\n${email.body.slice(0, 3000)}`,
      }],
      model: "cheap",
      maxTokens: 300,
    });
    try {
      const parsed = JSON.parse(res.text.match(/\{[\s\S]*\}/)?.[0] ?? "{}");
      if (typeof parsed.interrupt === "boolean") return parsed;
    } catch { /* fall through to heuristic */ }
  }

  // Heuristic fallback: urgency keywords or large amounts from humans.
  const text = email.subject + "\n" + email.body;
  const interrupt = URGENT.test(text) || (MONEY.test(text) && !isAutomated(email));
  return {
    interrupt,
    justification: interrupt ? "urgency keyword or significant amount from a human sender" : "below the interruption bar",
    summary: interrupt ? `${email.fromName}: ${email.subject}`.slice(0, 160) : "",
  };
}
