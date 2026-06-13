import { Hono } from "hono";
import {
  getTenant, getTenantByPhone, listApprovals, getApproval, resolveApproval, listAudit,
  listAutomations, setAutomationEnabled, listFindings, listMessages, audit, db,
} from "../core/db.ts";
import { getWorkspace } from "../core/workspace.ts";
import { handleMessage } from "../agents/hotpath.ts";
import { composeDailyBrief } from "../agents/dailyBrief.ts";
import { runCompactor } from "../agents/compactor.ts";
import { runAutomation } from "./scheduler.ts";
import type { Automation } from "../core/types.ts";

export const api = new Hono();

// --- chat ---
api.post("/chat", async (c) => {
  const { tenantId, text } = await c.req.json();
  const tenant = getTenant(tenantId);
  if (!tenant) return c.json({ error: "unknown tenant" }, 404);
  const reply = await handleMessage(tenant, String(text ?? ""), "web");
  return c.json({ reply });
});

api.get("/messages/:tenantId", (c) => c.json(listMessages(c.req.param("tenantId"), 100)));

// --- approvals: the trust surface ---
api.get("/approvals/:tenantId", (c) => c.json(listApprovals(c.req.param("tenantId"))));

api.post("/approvals/:id/resolve", async (c) => {
  const { decision } = await c.req.json(); // "approved" | "denied"
  const before = getApproval(c.req.param("id"));
  if (!before || before.status !== "pending") return c.json({ error: "not pending" }, 409);
  const a = resolveApproval(before.id, decision === "approved" ? "approved" : "denied");
  if (!a) return c.json({ error: "not found" }, 404);

  const ws = getWorkspace(a.tenantId);
  if (a.status === "approved") {
    // Execute the action. v0 executor: email sends land in outbox/sent/ (live
    // Gmail send wires in here once write scopes are granted).
    if (a.kind === "send_email") {
      const p = a.payload as { to?: string; subject?: string; body?: string };
      ws.write(
        `outbox/sent/${a.id}.md`,
        `# Sent: ${p.subject ?? "(no subject)"}\n\n- to: ${p.to}\n- approved: ${a.resolvedAt}\n\n---\n\n${p.body ?? ""}\n`
      );
    }
    ws.journal("approvals", `Owner APPROVED ${a.kind}: ${a.summary}`);
    audit(a.tenantId, "user", "approval:approved", a.summary);
  } else {
    ws.journal("approvals", `Owner DENIED ${a.kind}: ${a.summary}`);
    audit(a.tenantId, "user", "approval:denied", a.summary);
  }
  return c.json(a);
});

// --- findings / activity / automations ---
api.get("/findings/:tenantId", (c) => c.json(listFindings(c.req.param("tenantId"))));
api.get("/audit/:tenantId", (c) => c.json(listAudit(c.req.param("tenantId"), 200)));
api.get("/automations/:tenantId", (c) => c.json(listAutomations(c.req.param("tenantId"))));

api.post("/automations/:id/toggle", async (c) => {
  const { enabled } = await c.req.json();
  setAutomationEnabled(c.req.param("id"), Boolean(enabled));
  return c.json({ ok: true });
});

api.post("/automations/:id/run", async (c) => {
  const a = db.query("SELECT * FROM automations WHERE id=?").get(c.req.param("id")) as Automation | null;
  if (!a) return c.json({ error: "not found" }, 404);
  const result = await runAutomation(a);
  return c.json({ result });
});

// --- on-demand agent runs ---
api.post("/brief/:tenantId", async (c) => {
  const tenant = getTenant(c.req.param("tenantId"));
  if (!tenant) return c.json({ error: "unknown tenant" }, 404);
  return c.json({ brief: await composeDailyBrief(tenant) });
});

api.post("/compact/:tenantId", async (c) => {
  const tenant = getTenant(c.req.param("tenantId"));
  if (!tenant) return c.json({ error: "unknown tenant" }, 404);
  return c.json({ state: await runCompactor(tenant) });
});

// --- workspace browser (the "your business brain is readable files" pitch) ---
api.get("/workspace/:tenantId/files", (c) => c.json(getWorkspace(c.req.param("tenantId")).list()));
api.get("/workspace/:tenantId/file", (c) => {
  const ws = getWorkspace(c.req.param("tenantId"));
  const p = c.req.query("path") ?? "";
  if (!ws.exists(p)) return c.json({ error: "not found" }, 404);
  return c.json({ path: p, content: ws.read(p) });
});

api.get("/tenant/:tenantId", (c) => {
  const t = getTenant(c.req.param("tenantId"));
  return t ? c.json(t) : c.json({ error: "not found" }, 404);
});

// --- SMS gateway (Twilio webhook). Same brain, different channel. ---
export const webhooks = new Hono();
webhooks.post("/twilio", async (c) => {
  const form = await c.req.parseBody();
  const from = String(form["From"] ?? "");
  const body = String(form["Body"] ?? "");
  const tenant = getTenantByPhone(from);
  const reply = tenant
    ? await handleMessage(tenant, body, "sms")
    : "I don't recognize this number yet — finish onboarding on the web first.";
  const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${reply
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</Message></Response>`;
  return c.text(twiml, 200, { "Content-Type": "text/xml" });
});
