import { Hono } from "hono";
import path from "node:path";
import { config, PRODUCT_NAME, hasLLM } from "../core/config.ts";
import { onboarding } from "./onboarding.ts";
import { api, webhooks } from "./api.ts";
import { startScheduler } from "./scheduler.ts";

const app = new Hono();

app.route("/api/onboarding", onboarding);
app.route("/api", api);
app.route("/webhooks", webhooks);

// Static web app (no build step — plain HTML/CSS/JS).
const webDir = path.join(import.meta.dir, "../web");
const serveFile = (rel: string, type: string) => async () => {
  const f = Bun.file(path.join(webDir, rel));
  return new Response(await f.text(), { headers: { "Content-Type": type } });
};
app.get("/", serveFile("index.html", "text/html; charset=utf-8"));
app.get("/app", serveFile("app.html", "text/html; charset=utf-8"));
app.get("/style.css", serveFile("style.css", "text/css"));
app.get("/onboarding.js", serveFile("onboarding.js", "text/javascript"));
app.get("/app.js", serveFile("app.js", "text/javascript"));

startScheduler();

console.log(`\n${PRODUCT_NAME} is up → http://localhost:${config.port}`);
console.log(`  mode: ${config.demo ? "DEMO (golden inbox, web chat)" : "LIVE (Gmail OAuth)"}`);
console.log(`  llm:  ${hasLLM() ? "Claude (" + config.modelBrain + ")" : "none — deterministic demo fallbacks"}\n`);

export default { port: config.port, fetch: app.fetch, idleTimeout: 120 };
