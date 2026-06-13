import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { config } from "../core/config.ts";
import { createTenant, getTenant, updateTenant } from "../core/db.ts";
import { getWorkspace } from "../core/workspace.ts";
import { FixtureSource, GmailSource } from "../ingestion/sources.ts";
import { runOnboarding } from "../ingestion/pipeline.ts";
import { writeProfile } from "../ingestion/interview.ts";
import type { TickerEvent } from "../core/types.ts";

/** In-memory ticker streams per tenant: replayable history + live listeners. */
const tickers = new Map<string, { events: TickerEvent[]; done: boolean; listeners: Set<(e: TickerEvent) => void> }>();

function emitterFor(tenantId: string) {
  const t = { events: [] as TickerEvent[], done: false, listeners: new Set<(e: TickerEvent) => void>() };
  tickers.set(tenantId, t);
  return (e: TickerEvent) => {
    t.events.push(e);
    if (e.type === "done" || e.type === "error") t.done = true;
    for (const l of t.listeners) l(e);
  };
}

export const onboarding = new Hono();

/** Step 1: name + phone. The only form in the product. */
onboarding.post("/start", async (c) => {
  const { name, phone } = await c.req.json();
  if (!name || !phone) return c.json({ error: "name and phone required" }, 400);
  const tenant = createTenant({ name, phone, email: "" });
  return c.json({ tenantId: tenant.id, demo: config.demo });
});

/** Step 2 (demo): "connect" the golden inbox and kick off the pipeline. */
onboarding.post("/connect/demo", async (c) => {
  const { tenantId } = await c.req.json();
  const tenant = getTenant(tenantId);
  if (!tenant) return c.json({ error: "unknown tenant" }, 404);
  const source = new FixtureSource();
  const owner = source.ownerInfo();
  updateTenant(tenant.id, { email: owner.email, name: tenant.name || owner.name });
  const emit = emitterFor(tenant.id);
  runOnboarding({ ...tenant, email: owner.email }, source, emit).catch((err) => {
    emit({ type: "error", text: `Ingestion failed: ${err}` });
  });
  return c.json({ ok: true });
});

/** Step 2 (live): Google OAuth — request gmail.readonly, exchange, kick off. */
onboarding.get("/google/url", (c) => {
  const tenantId = c.req.query("tenantId") ?? "";
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", config.google.clientId);
  url.searchParams.set("redirect_uri", config.google.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "https://www.googleapis.com/auth/gmail.readonly email");
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("state", tenantId);
  return c.json({ url: url.toString() });
});

onboarding.get("/google/callback", async (c) => {
  const code = c.req.query("code") ?? "";
  const tenantId = c.req.query("state") ?? "";
  const tenant = getTenant(tenantId);
  if (!tenant) return c.text("unknown tenant", 404);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.google.clientId,
      client_secret: config.google.clientSecret,
      redirect_uri: config.google.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const tokens = (await tokenRes.json()) as { access_token?: string };
  if (!tokens.access_token) return c.text("oauth exchange failed", 502);

  const profile = (await (
    await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    })
  ).json()) as { emailAddress?: string };
  const email = profile.emailAddress ?? "";
  updateTenant(tenant.id, { email });

  const source = new GmailSource(tokens.access_token, email);
  const emit = emitterFor(tenant.id);
  runOnboarding({ ...tenant, email }, source, emit).catch((err) => emit({ type: "error", text: `Ingestion failed: ${err}` }));
  return c.redirect(`/?tenant=${tenant.id}&step=ticker`);
});

/** The live ticker: SSE stream of discovered facts, findings, then the briefing. */
onboarding.get("/ticker/:tenantId", (c) => {
  const t = tickers.get(c.req.param("tenantId"));
  if (!t) return c.json({ error: "no ingestion running" }, 404);
  return streamSSE(c, async (stream) => {
    for (const e of t.events) await stream.writeSSE({ data: JSON.stringify(e) });
    if (t.done) return;
    await new Promise<void>((resolve) => {
      const listener = (e: TickerEvent) => {
        stream.writeSSE({ data: JSON.stringify(e) }).catch(() => {});
        if (e.type === "done" || e.type === "error") { t.listeners.delete(listener); resolve(); }
      };
      t.listeners.add(listener);
      stream.onAbort(() => { t.listeners.delete(listener); resolve(); });
    });
  });
});

/** Step 3: interview answers → PROFILE.md. */
onboarding.post("/interview", async (c) => {
  const { tenantId, answers } = await c.req.json();
  const tenant = getTenant(tenantId);
  if (!tenant) return c.json({ error: "unknown tenant" }, 404);
  writeProfile(getWorkspace(tenant.id), tenant.name, tenant.phone, answers ?? {});
  return c.json({ ok: true });
});
