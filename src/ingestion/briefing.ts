import type { Pass0Stats } from "./types.ts";
import type { Catch } from "./hunters.ts";
import { PRODUCT_NAME } from "../core/config.ts";

const TYPE_PHRASE: Record<string, string> = {
  property_management: "a rental property operation",
  ecommerce: "an e-commerce operation",
  software: "a software business",
  services: "a services business",
  unknown: "a business I haven't fully classified yet",
};

/**
 * The first briefing — the magic moment. Two parts:
 * 1) "here's what I understand about your business" (inviting correction)
 * 2) "three things that need your attention right now" (the catches)
 */
export function buildBriefing(ownerFirstName: string, stats: Pass0Stats, catches: Catch[]): string {
  const parts: string[] = [];

  const assets = stats.addresses.length ? `I count ${stats.addresses.length} addresses in the mail: ${stats.addresses.slice(0, 6).join("; ")}. ` : "";
  const systems = stats.systems.length ? `You run on ${stats.systems.join(", ")}. ` : "";
  const people = stats.topCorrespondents.slice(0, 3).map((p) => p.name).join(", ");

  parts.push(
    `${ownerFirstName}, I've read ${stats.total.toLocaleString()} emails covering about ${Math.round(stats.spanDays / 30)} months. Here's my picture so far — correct anything I got wrong, that's how I learn.`
  );
  parts.push(
    `You're running ${TYPE_PHRASE[stats.businessType]}. ${assets}${systems}The people who matter most in your inbox: ${people || "still working that out"}.`
  );

  if (catches.length > 0) {
    const top = catches.slice(0, 3).map((c, i) => `${i + 1}. ${c.title}\n   ${c.detail}`);
    parts.push(`Three things that need your attention right now:\n\n${top.join("\n\n")}`);
  } else {
    parts.push(`Nothing looks like it's on fire — I'll keep watching and flag anything that slips.`);
  }

  parts.push(
    `I'll keep reading the deeper archive tonight; tomorrow's brief will have the fuller picture. From here, just text me like you'd text a chief of staff — ask me anything about the business, or forward me something to deal with. I'm ${PRODUCT_NAME}.`
  );

  return parts.join("\n\n");
}
