import type { Tenant } from "../core/types.ts";
import { llm, hasLLM, type LLMTurn } from "../core/llm.ts";
import { getWorkspace } from "../core/workspace.ts";
import { listMessages, saveMessage } from "../core/db.ts";
import { PERSONA } from "./persona.ts";
import { TOOL_DEFS, executeTool } from "./tools.ts";

const MAX_TOOL_ROUNDS = 8;

/**
 * The hot-path agent: answers live messages fast off the curated context pack
 * (PROFILE.md + BUSINESS.md + STATE.md), reaching into the workspace via tools
 * when the pack isn't enough.
 */
export async function handleMessage(tenant: Tenant, userText: string, channel: "web" | "sms" = "web"): Promise<string> {
  const ws = getWorkspace(tenant.id);
  saveMessage({ tenantId: tenant.id, role: "user", channel, content: userText });

  const reply = hasLLM() ? await llmReply(tenant, userText) : demoReply(tenant, userText);

  saveMessage({ tenantId: tenant.id, role: "assistant", channel, content: reply });
  ws.journal("hotpath", `Q: ${userText.slice(0, 200)}\nA: ${reply.slice(0, 300)}`);
  return reply;
}

async function llmReply(tenant: Tenant, userText: string): Promise<string> {
  const ws = getWorkspace(tenant.id);
  const system = `${PERSONA}\n\n# Context pack (always current)\n\n${ws.contextPack()}`;

  const history = listMessages(tenant.id, 20)
    .filter((m) => m.role !== "system")
    .map((m): LLMTurn => ({ role: m.role as "user" | "assistant", content: m.content }));
  // listMessages already includes the just-saved user message as the last turn.
  const messages: LLMTurn[] = history.length ? history : [{ role: "user", content: userText }];

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    const res = await llm.complete({ system, messages, tools: TOOL_DEFS, model: "brain", maxTokens: 1500 });
    if (res.toolCalls.length === 0 || !res.raw) return res.text || "(no reply)";

    messages.push({ role: "assistant", content: res.raw.content });
    messages.push({
      role: "user",
      content: res.toolCalls.map((tc) => ({
        type: "tool_result" as const,
        tool_use_id: tc.id,
        content: executeTool(ws, tenant.id, "hotpath", tc.name, tc.input),
      })),
    });
  }
  return "I went deep on that and ran out of room — ask me again and I'll pick it up.";
}

/**
 * Demo mode (no API key): honest retrieval over the workspace with citations.
 * No canned "AI" answers — what you see is exactly what grounding finds.
 */
function demoReply(tenant: Tenant, userText: string): string {
  const ws = getWorkspace(tenant.id);
  const hits = ws.search(userText, { maxResults: 30 });
  if (hits.length === 0) {
    return "I couldn't find anything in the workspace matching that. (Demo mode: I'm retrieval-only without an API key — add ANTHROPIC_API_KEY for full reasoning.)";
  }

  // Rank files by how many of their lines matched; prefer ground truth on ties.
  const fileScore = new Map<string, number>();
  for (const h of hits) fileScore.set(h.file, (fileScore.get(h.file) ?? 0) + 1);
  const rank = (f: string) => (f.startsWith("sources/") ? 2 : f.startsWith("knowledge/") ? 1 : 0);
  const topFile = [...fileScore.entries()].sort((a, b) => b[1] - a[1] || rank(b[0]) - rank(a[0]))[0][0];

  // Quote the best source: for emails, the body after the header divider.
  const raw = ws.read(topFile);
  const body = raw.includes("\n---\n") ? raw.split("\n---\n").slice(1).join("\n---\n") : raw;
  const excerpt = body.trim().slice(0, 700);

  const supporting = hits
    .filter((h) => h.file !== topFile)
    .slice(0, 4)
    .map((h) => `• ${h.text}  [${h.file}:${h.line}]`);

  return [
    `From [${topFile}]:`,
    excerpt,
    supporting.length ? `Related:\n${supporting.join("\n")}` : "",
    `(Demo mode: retrieval-only answers with citations. Add ANTHROPIC_API_KEY for full reasoning.)`,
  ].filter(Boolean).join("\n\n");
}
