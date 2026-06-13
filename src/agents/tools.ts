import type { ToolDef } from "../core/llm.ts";
import type { Workspace } from "../core/workspace.ts";
import { audit, createApproval, createAutomation, listFindings } from "../core/db.ts";

export const TOOL_DEFS: ToolDef[] = [
  {
    name: "search_workspace",
    description: "Full-text search across the business workspace (knowledge, sources, records, journal). Returns matching lines with file:line refs. Use this first for any factual question.",
    input_schema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "read_file",
    description: "Read a file from the workspace by relative path (e.g. sources/email/e003.md).",
    input_schema: { type: "object", properties: { path: { type: "string" } }, required: ["path"] },
  },
  {
    name: "list_findings",
    description: "List current findings — anomalies, unanswered threads, deadlines, dropped commitments.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "request_approval",
    description: "Queue a side-effectful action (send_email, schedule_event, pay) for the owner's approval. Include the full draft verbatim in payload. Returns pending — the action runs only after the owner taps approve.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", description: "send_email | schedule_event | pay | other" },
        summary: { type: "string", description: "One line for the approval queue" },
        payload: { type: "object", description: "Full action, e.g. {to, subject, body}" },
      },
      required: ["kind", "summary", "payload"],
    },
  },
  {
    name: "create_automation",
    description: "Create a recurring automation. schedule: 'daily@H' | 'weekly@dowH' | 'interval:MINUTES'. task is the natural-language brief executed on each run.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" }, schedule: { type: "string" }, task: { type: "string" } },
      required: ["name", "schedule", "task"],
    },
  },
  {
    name: "update_memory",
    description: "Persist a learned fact or preference. target: 'profile' (the person) | 'state' (current items) | a knowledge/ path. Appends with provenance.",
    input_schema: {
      type: "object",
      properties: { target: { type: "string" }, fact: { type: "string" }, source: { type: "string" } },
      required: ["target", "fact"],
    },
  },
];

/** Execute a tool call against a tenant's workspace. Every call is audited. */
export function executeTool(
  ws: Workspace,
  tenantId: string,
  actor: string,
  name: string,
  input: Record<string, any>
): string {
  audit(tenantId, actor, `tool:${name}`, JSON.stringify(input).slice(0, 500));
  switch (name) {
    case "search_workspace": {
      const hits = ws.search(String(input.query ?? ""));
      if (hits.length === 0) return "No matches in the workspace.";
      return hits.map((h) => `${h.file}:${h.line}: ${h.text}`).join("\n");
    }
    case "read_file": {
      const p = String(input.path ?? "");
      if (!ws.exists(p)) return `File not found: ${p}`;
      return ws.read(p).slice(0, 8000);
    }
    case "list_findings": {
      const fs = listFindings(tenantId);
      if (fs.length === 0) return "No findings on file.";
      return fs.map((f) => `[${f.kind}] ${f.title} — ${f.detail} (${f.sourceRef})`).join("\n");
    }
    case "request_approval": {
      const a = createApproval({
        tenantId,
        kind: String(input.kind ?? "other"),
        summary: String(input.summary ?? ""),
        payload: (input.payload as Record<string, unknown>) ?? {},
      });
      ws.journal(actor, `Requested approval ${a.id}: ${a.summary}`);
      return `Approval ${a.id} queued (pending). Tell the owner it's waiting in their queue; do not treat the action as done.`;
    }
    case "create_automation": {
      const auto = createAutomation({
        tenantId,
        name: String(input.name ?? "automation"),
        schedule: String(input.schedule ?? "daily@8"),
        task: String(input.task ?? ""),
      });
      ws.journal(actor, `Created automation "${auto.name}" (${auto.schedule}): ${auto.task}`);
      return `Automation "${auto.name}" created with schedule ${auto.schedule}.`;
    }
    case "update_memory": {
      const target = String(input.target ?? "state");
      const fact = String(input.fact ?? "").trim();
      const source = String(input.source ?? "conversation");
      if (!fact) return "No fact provided.";
      const line = `\n- ${fact} _(learned ${new Date().toISOString().slice(0, 10)}, source: ${source})_\n`;
      const file = target === "profile" ? "PROFILE.md" : target === "state" ? "STATE.md" : target;
      ws.append(file, line);
      ws.journal(actor, `Learned → ${file}: ${fact}`);
      return `Saved to ${file}.`;
    }
    default:
      return `Unknown tool: ${name}`;
  }
}
