import { listAllAutomations, markAutomationRun, getTenant, audit } from "../core/db.ts";
import { composeDailyBrief } from "../agents/dailyBrief.ts";
import { runCompactor } from "../agents/compactor.ts";
import { runTask } from "../agents/subagent.ts";
import type { Automation } from "../core/types.ts";

/**
 * v0 scheduler: a one-minute tick over the automations table. The trigger is
 * separated from the run (runAutomation is callable from the API's "run now"),
 * which is the seam where Temporal slots in later for durable execution.
 */
function isDue(a: Automation, now: Date): boolean {
  const last = a.lastRunAt ? new Date(a.lastRunAt) : null;
  if (a.schedule.startsWith("interval:")) {
    const mins = Number(a.schedule.split(":")[1] || 60);
    return !last || now.getTime() - last.getTime() >= mins * 60_000;
  }
  if (a.schedule.startsWith("daily@")) {
    const hour = Number(a.schedule.split("@")[1] || 8);
    const ranToday = last && last.toISOString().slice(0, 10) === now.toISOString().slice(0, 10);
    return now.getHours() >= hour && !ranToday;
  }
  return false;
}

export async function runAutomation(a: Automation): Promise<string> {
  const tenant = getTenant(a.tenantId);
  if (!tenant) return "tenant gone";
  markAutomationRun(a.id);
  audit(a.tenantId, "scheduler", "automation:run", a.name);
  try {
    if (a.name === "Daily brief") return await composeDailyBrief(tenant);
    if (a.name === "Nightly compactor") return await runCompactor(tenant);
    if (a.name === "Inbox sweep") return "swept (no new mail source connected in this mode)";
    return await runTask(tenant, a.task, `automation:${a.name}`);
  } catch (err) {
    audit(a.tenantId, "scheduler", "automation:error", `${a.name}: ${err}`);
    return `error: ${err}`;
  }
}

export function startScheduler() {
  setInterval(async () => {
    const now = new Date();
    for (const a of listAllAutomations()) {
      if (isDue(a, now)) await runAutomation(a);
    }
  }, 60_000);
  console.log("[scheduler] started (1m tick)");
}
