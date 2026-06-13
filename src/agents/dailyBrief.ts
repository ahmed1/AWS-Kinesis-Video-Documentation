import type { Tenant } from "../core/types.ts";
import { getWorkspace } from "../core/workspace.ts";
import { listApprovals, listFindings, listAutomations, saveMessage, audit } from "../core/db.ts";
import { llm, hasLLM } from "../core/llm.ts";
import { PERSONA } from "./persona.ts";

/**
 * The heartbeat: one message every morning. What happened, what I did,
 * what I need from you, what's coming.
 */
export async function composeDailyBrief(tenant: Tenant): Promise<string> {
  const ws = getWorkspace(tenant.id);
  const firstName = tenant.name.split(" ")[0] || "there";

  const pending = listApprovals(tenant.id, "pending");
  const findings = listFindings(tenant.id).slice(0, 5);
  const automations = listAutomations(tenant.id).filter((a) => a.enabled);
  const today = new Date().toISOString().slice(0, 10);
  const journalToday = ws.exists(`journal/${today}.md`) ? ws.read(`journal/${today}.md`) : "";

  const skeleton = [
    `Morning, ${firstName}.`,
    findings.length
      ? `Watching ${findings.length} open item${findings.length > 1 ? "s" : ""}:\n${findings.map((f) => `• ${f.title}`).join("\n")}`
      : `Nothing new is slipping.`,
    pending.length
      ? `Waiting on you: ${pending.length} approval${pending.length > 1 ? "s" : ""}:\n${pending.map((a) => `• ${a.summary}`).join("\n")}`
      : ``,
    automations.length ? `Running for you: ${automations.map((a) => a.name).join(", ")}.` : ``,
  ].filter(Boolean);

  let brief = skeleton.join("\n\n");

  if (hasLLM()) {
    const res = await llm.complete({
      system: PERSONA,
      messages: [{
        role: "user",
        content: `Rewrite this raw daily brief in your voice — tight, plain text, keep every fact and figure exactly, max 600 chars. Today's journal for color (do not invent beyond it):\n\n${brief}\n\nJournal:\n${journalToday.slice(0, 2000)}`,
      }],
      model: "cheap",
      maxTokens: 400,
    });
    if (res.text.trim()) brief = res.text.trim();
  }

  saveMessage({ tenantId: tenant.id, role: "assistant", channel: "brief", content: brief });
  ws.journal("daily-brief", "Morning brief sent.");
  audit(tenant.id, "daily-brief", "send", brief.slice(0, 200));
  return brief;
}
