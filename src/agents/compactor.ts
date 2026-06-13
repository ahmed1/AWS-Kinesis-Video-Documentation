import type { Tenant } from "../core/types.ts";
import { getWorkspace } from "../core/workspace.ts";
import { listFindings, audit } from "../core/db.ts";
import { llm, hasLLM } from "../core/llm.ts";

/**
 * The compactor — secretly the most important agent in the system. It's what
 * makes memory curated rather than just accumulated. Rules of engagement:
 * rewrites STATE.md aggressively, touches BUSINESS.md only for structural
 * change (LLM mode proposes; deterministic mode never), never touches PROFILE.md.
 */
export async function runCompactor(tenant: Tenant): Promise<string> {
  const ws = getWorkspace(tenant.id);

  // Gather the last 3 days of journal.
  const days = [0, 1, 2].map((d) => new Date(Date.now() - d * 86_400_000).toISOString().slice(0, 10));
  const journal = days
    .filter((d) => ws.exists(`journal/${d}.md`))
    .map((d) => ws.read(`journal/${d}.md`))
    .join("\n");

  const findings = listFindings(tenant.id).slice(0, 8);
  const openItems = findings.map((f) => `- [${f.kind}] ${f.title} (${f.sourceRef})`).join("\n") || "- none";

  let recentActivity = journal
    .split("\n")
    .filter((l) => l.startsWith("## ") || (l.trim() && !l.startsWith("#")))
    .slice(-25)
    .join("\n");

  if (hasLLM() && journal.trim()) {
    const res = await llm.complete({
      system: "You digest an agent's raw journal into a crisp 'Recent activity' section for STATE.md. Keep facts, figures, and citations exactly. Max 1200 chars. Output the section body only.",
      messages: [{ role: "user", content: journal.slice(0, 8000) }],
      model: "cheap",
      maxTokens: 600,
    });
    if (res.text.trim()) recentActivity = res.text.trim();
  }

  const state = `# STATE.md

_Last refreshed: ${new Date().toISOString()} by compactor._

## Open items
${openItems}

## Recent activity
${recentActivity || "(quiet)"}
`;
  ws.write("STATE.md", state);
  ws.journal("compactor", "STATE.md refreshed from journal + findings.");
  audit(tenant.id, "compactor", "refresh", "STATE.md rewritten");
  return state;
}
