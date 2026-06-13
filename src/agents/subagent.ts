import type { Tenant } from "../core/types.ts";
import { getWorkspace } from "../core/workspace.ts";
import { llm, hasLLM, type LLMTurn } from "../core/llm.ts";
import { PERSONA } from "./persona.ts";
import { TOOL_DEFS, executeTool } from "./tools.ts";
import { audit } from "../core/db.ts";

const MAX_ROUNDS = 12;

/**
 * Subagent runner: fresh context window, same workspace. Gets a task brief plus
 * pointers, pulls whatever else it needs via tools, writes results to outbox/
 * and the journal. Fresh eyes, full library card. Automations execute through this.
 */
export async function runTask(tenant: Tenant, taskBrief: string, actor = "subagent"): Promise<string> {
  const ws = getWorkspace(tenant.id);
  audit(tenant.id, actor, "task:start", taskBrief.slice(0, 300));

  if (!hasLLM()) {
    const note = `Demo mode: task recorded but not executed (needs ANTHROPIC_API_KEY for open-ended work): ${taskBrief}`;
    ws.journal(actor, note);
    return note;
  }

  const system = `${PERSONA}

# Task mode
You are running a background task, not a live conversation. Work the task to completion using tools.
Start from STATE.md and BUSINESS.md (already below). Search and read before concluding.
When done: write any deliverable to outbox/ via update_memory with a path target if textual, and ALWAYS finish with a plain-text completion report. Side effects still go through request_approval.

# Context pack
${ws.contextPack()}`;

  const messages: LLMTurn[] = [{ role: "user", content: `Task brief: ${taskBrief}` }];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await llm.complete({ system, messages, tools: TOOL_DEFS, model: "brain", maxTokens: 2000 });
    if (res.toolCalls.length === 0 || !res.raw) {
      const report = res.text || "(task ended without a report)";
      ws.journal(actor, `Task complete: ${taskBrief.slice(0, 120)}\nReport: ${report.slice(0, 500)}`);
      audit(tenant.id, actor, "task:done", report.slice(0, 300));
      return report;
    }
    messages.push({ role: "assistant", content: res.raw.content });
    messages.push({
      role: "user",
      content: res.toolCalls.map((tc) => ({
        type: "tool_result" as const,
        tool_use_id: tc.id,
        content: executeTool(ws, tenant.id, actor, tc.name, tc.input),
      })),
    });
  }
  const timeout = "Task hit the round limit; partial progress is in the journal.";
  ws.journal(actor, `${timeout} Brief: ${taskBrief.slice(0, 120)}`);
  return timeout;
}
