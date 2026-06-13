import type { EmailSource } from "./types.ts";
import type { Tenant, TickerEvent } from "../core/types.ts";
import { runPass0 } from "./pass0.ts";
import { runPass1 } from "./pass1.ts";
import { hunt } from "./hunters.ts";
import { buildInterview } from "./interview.ts";
import { buildBriefing } from "./briefing.ts";
import { getWorkspace } from "../core/workspace.ts";
import { audit, createAutomation, listAutomations, saveFinding, saveMessage, updateTenant } from "../core/db.ts";

export type Emit = (e: TickerEvent) => void;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The onboarding ingestion pipeline. Emits TickerEvents the web ceremony streams
 * live — discovered facts, not percentages. Optimized for time-to-first-catch.
 */
export async function runOnboarding(tenant: Tenant, source: EmailSource, emit: Emit) {
  const ws = getWorkspace(tenant.id);
  const firstName = tenant.name.split(" ")[0] || "there";

  emit({ type: "status", text: "Connecting to your inbox…" });
  const headers = await source.headers();
  emit({ type: "status", text: `Reading ${headers.length.toLocaleString()} emails (headers first — fast pass)…` });
  await sleep(400);

  // --- Pass 0: headers ---
  const stats = runPass0(headers, await source.ownerAddress());
  emit({ type: "discovery", text: `${stats.total.toLocaleString()} emails spanning ~${Math.round(stats.spanDays / 30)} months` });
  if (stats.systems.length) emit({ type: "discovery", text: `Systems detected: ${stats.systems.join(", ")}` });
  if (stats.businessType !== "unknown") emit({ type: "discovery", text: `This looks like: ${stats.businessType.replace("_", " ")}` });
  if (stats.addresses.length) emit({ type: "discovery", text: `${stats.addresses.length} street addresses referenced — ${stats.addresses.slice(0, 3).join("; ")}…` });
  for (const p of stats.topCorrespondents.slice(0, 3)) {
    emit({ type: "discovery", text: `Frequent correspondent: ${p.name} (${p.count} emails)` });
    await sleep(250);
  }
  updateTenant(tenant.id, { businessType: stats.businessType });
  audit(tenant.id, "ingestion", "pass0", `headers=${stats.total} type=${stats.businessType}`);

  // --- Interview (runs in parallel with pass 1 on the client) ---
  emit({ type: "interview", text: "A few questions while I keep reading", data: buildInterview(stats) });

  // --- Pass 1: recent depth ---
  emit({ type: "status", text: "Going deep on the last 90 days…" });
  const recent = await source.recent(90);
  emit({ type: "status", text: `Reading ${recent.length} recent emails in full…` });

  const catches = hunt(recent);
  for (const [i, c] of catches.entries()) {
    saveFinding({ tenantId: tenant.id, kind: c.kind, title: c.title, detail: c.detail, sourceRef: `sources/email/${c.sourceEmailId}.md` });
    if (i < 5) {
      emit({ type: "finding", text: c.title });
      await sleep(350);
    }
  }
  audit(tenant.id, "ingestion", "hunters", `${catches.length} findings`);

  await runPass1(ws, stats, recent, tenant.name);
  emit({ type: "status", text: "Wrote BUSINESS.md and STATE.md to your workspace" });

  // --- Briefing: the magic moment ---
  const briefing = buildBriefing(firstName, stats, catches);
  ws.write("outbox/first-briefing.md", briefing);
  ws.journal("onboarding", `First briefing delivered. ${catches.length} findings surfaced.`);
  saveMessage({ tenantId: tenant.id, role: "assistant", channel: "web", content: briefing });
  emit({ type: "briefing", text: briefing, data: { findings: catches.length } });

  // --- Standing automations: the heartbeat ---
  if (listAutomations(tenant.id).length === 0) {
    createAutomation({ tenantId: tenant.id, name: "Daily brief", schedule: "daily@8", task: "Compose and send the morning brief: what happened, what I did, what I need from you, what's coming." });
    createAutomation({ tenantId: tenant.id, name: "Nightly compactor", schedule: "daily@2", task: "Digest the journal into STATE.md; promote durable facts to BUSINESS.md/knowledge." });
    createAutomation({ tenantId: tenant.id, name: "Inbox sweep", schedule: "interval:30", task: "Run the notification gatekeeper over new mail; only interrupt when it clears the bar." });
  }

  updateTenant(tenant.id, { onboardedAt: new Date().toISOString() });
  audit(tenant.id, "ingestion", "onboarded", "onboarding pipeline complete");
  emit({ type: "done", text: "Onboarding complete — check your messages." });
}
