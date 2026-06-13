import type { Email, Pass0Stats } from "./types.ts";

const SYSTEM_DOMAINS: Record<string, string> = {
  "appfolio.com": "AppFolio",
  "buildium.com": "Buildium",
  "quickbooks.intuit.com": "QuickBooks",
  "intuit.com": "QuickBooks",
  "docusign.net": "DocuSign",
  "chase.com": "Chase",
  "shopify.com": "Shopify",
  "stripe.com": "Stripe",
  "squareup.com": "Square",
  "github.com": "GitHub",
  "aws.amazon.com": "AWS",
  "gusto.com": "Gusto",
  "adp.com": "ADP",
  "toasttab.com": "Toast",
};

const TYPE_SIGNALS: Record<string, string[]> = {
  property_management: ["AppFolio", "Buildium"],
  ecommerce: ["Shopify", "Square", "Toast"],
  software: ["GitHub", "AWS"],
};

const TYPE_KEYWORDS: Record<string, RegExp> = {
  property_management: /\b(rent|lease|tenant|unit \d|property tax|landlord)\b/i,
  ecommerce: /\b(order #|sku|shipment|fulfillment|inventory)\b/i,
  services: /\b(proposal|engagement|retainer|statement of work)\b/i,
};

const NOREPLY = /^(no-?\.?reply|notices|notifications?|alerts?|do-?not-?reply|renewals|estimates|billing|dse)[@.]/i;

export const isAutomated = (e: Email) => NOREPLY.test(e.from) || NOREPLY.test(e.from.split("@")[0] + "@");

const STREET = /\b\d{1,5} [A-Z][a-zA-Z]+ (?:St|Ave|Blvd|Way|Rd|Dr|Ln|Ct)\b/g;
const DOLLARS = /\$\s?([\d,]+(?:\.\d{2})?)/g;

export function parseDollars(text: string): number[] {
  return [...text.matchAll(DOLLARS)].map((m) => Number(m[1].replace(/,/g, ""))).filter((n) => !Number.isNaN(n));
}

/** Pass 0 — headers only, deterministic, runs in seconds. Makes the interview smart. */
export function runPass0(emails: Email[], ownerAddress: string): Pass0Stats {
  const inbound = emails.filter((e) => e.direction === "in");
  const byAddr = new Map<string, { name: string; count: number; lastSeen: string }>();
  for (const e of inbound) {
    if (isAutomated(e)) continue;
    const cur = byAddr.get(e.from) ?? { name: e.fromName, count: 0, lastSeen: e.date };
    cur.count++;
    if (e.date > cur.lastSeen) cur.lastSeen = e.date;
    if (e.fromName) cur.name = e.fromName;
    byAddr.set(e.from, cur);
  }
  const topCorrespondents = [...byAddr.entries()]
    .map(([email, v]) => ({ email, ...v }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);

  const systems = new Set<string>();
  for (const e of inbound) {
    const domain = e.from.split("@")[1] ?? "";
    for (const [d, name] of Object.entries(SYSTEM_DOMAINS)) {
      if (domain.endsWith(d)) systems.add(name);
    }
  }

  // Business type: system signals first, then subject-line keywords.
  let businessType = "unknown";
  for (const [type, sigs] of Object.entries(TYPE_SIGNALS)) {
    if (sigs.some((s) => systems.has(s))) { businessType = type; break; }
  }
  if (businessType === "unknown") {
    const allSubjects = emails.map((e) => e.subject).join("\n");
    let best = 0;
    for (const [type, re] of Object.entries(TYPE_KEYWORDS)) {
      const hits = allSubjects.match(new RegExp(re.source, "gi"))?.length ?? 0;
      if (hits > best) { best = hits; businessType = type; }
    }
    if (best < 3) businessType = "unknown";
  }

  const addresses = new Set<string>();
  let dollarVolume = 0;
  for (const e of emails) {
    for (const a of (e.subject + "\n" + e.body).match(STREET) ?? []) addresses.add(a);
    dollarVolume += parseDollars(e.subject).reduce((s, n) => s + n, 0);
  }

  const dates = emails.map((e) => new Date(e.date).getTime());
  const spanDays = dates.length ? Math.round((Math.max(...dates) - Math.min(...dates)) / 86_400_000) : 0;

  return {
    total: emails.length,
    spanDays,
    ownerAddress,
    topCorrespondents,
    systems: [...systems].sort(),
    businessType,
    addresses: [...addresses].sort(),
    dollarVolume: Math.round(dollarVolume),
  };
}
