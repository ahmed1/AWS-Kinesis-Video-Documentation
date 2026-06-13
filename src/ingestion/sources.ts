import { readFileSync } from "node:fs";
import path from "node:path";
import type { Email, EmailSource } from "./types.ts";

/** Resolve {{DATE+N}} tokens to a human date N days from now, so fixtures stay evergreen. */
export function resolveDateTokens(text: string, base = new Date()): string {
  return text.replace(/\{\{DATE([+-]\d+)\}\}/g, (_, offset) => {
    const d = new Date(base.getTime() + Number(offset) * 86_400_000);
    return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
  });
}

export class FixtureSource implements EmailSource {
  private emails: Email[];
  private owner: { name: string; email: string; phone: string };

  constructor(fixturePath?: string) {
    const file = fixturePath ?? path.join(import.meta.dir, "../../evals/golden/bob-inbox.json");
    const raw = JSON.parse(readFileSync(file, "utf8"));
    this.owner = raw.owner;
    const now = Date.now();
    this.emails = (raw.emails as any[]).map((e) => ({
      id: e.id,
      threadId: e.threadId,
      date: new Date(now - e.daysAgo * 86_400_000).toISOString(),
      from: e.from,
      fromName: e.fromName,
      to: e.to,
      subject: resolveDateTokens(e.subject),
      body: resolveDateTokens(e.body),
      direction: e.direction,
    }));
    this.emails.sort((a, b) => a.date.localeCompare(b.date));
  }

  ownerInfo() {
    return this.owner;
  }

  async ownerAddress() {
    return this.owner.email;
  }

  async headers(): Promise<Email[]> {
    return this.emails.map((e) => ({ ...e, body: "" }));
  }

  async recent(days: number): Promise<Email[]> {
    const cutoff = Date.now() - days * 86_400_000;
    return this.emails.filter((e) => new Date(e.date).getTime() >= cutoff);
  }
}

/**
 * Gmail over REST (no googleapis dependency). Expects an OAuth2 access token with
 * gmail.readonly scope. Live mode only — onboarding exchanges the auth code upstream.
 */
export class GmailSource implements EmailSource {
  constructor(private accessToken: string, private owner: string) {}

  async ownerAddress() {
    return this.owner;
  }

  private async api(pathname: string, params: Record<string, string> = {}) {
    const url = new URL(`https://gmail.googleapis.com/gmail/v1/users/me/${pathname}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: { Authorization: `Bearer ${this.accessToken}` } });
    if (!res.ok) throw new Error(`gmail api ${pathname}: ${res.status} ${await res.text()}`);
    return res.json();
  }

  private parseMessage(m: any, full: boolean): Email {
    const headers: Record<string, string> = {};
    for (const h of m.payload?.headers ?? []) headers[h.name.toLowerCase()] = h.value;
    const fromRaw = headers["from"] ?? "";
    const match = fromRaw.match(/^(.*?)\s*<(.+)>$/);
    const fromName = match ? match[1].replace(/"/g, "").trim() : fromRaw;
    const from = (match ? match[2] : fromRaw).toLowerCase();
    let body = "";
    if (full) {
      const findText = (part: any): string => {
        if (part?.mimeType === "text/plain" && part.body?.data) {
          return Buffer.from(part.body.data, "base64url").toString("utf8");
        }
        for (const p of part?.parts ?? []) {
          const t = findText(p);
          if (t) return t;
        }
        return "";
      };
      body = findText(m.payload).slice(0, 20_000);
    }
    const isOut = from === this.owner.toLowerCase();
    return {
      id: m.id,
      threadId: m.threadId,
      date: new Date(Number(m.internalDate)).toISOString(),
      from,
      fromName,
      to: (headers["to"] ?? "").toLowerCase(),
      subject: headers["subject"] ?? "(no subject)",
      body,
      direction: isOut ? "out" : "in",
    };
  }

  private async fetchAll(query: string, format: "metadata" | "full", cap: number): Promise<Email[]> {
    const out: Email[] = [];
    let pageToken: string | undefined;
    while (out.length < cap) {
      const list = await this.api("messages", {
        q: query,
        maxResults: "100",
        ...(pageToken ? { pageToken } : {}),
      });
      const ids: { id: string }[] = list.messages ?? [];
      if (ids.length === 0) break;
      const batch = await Promise.all(
        ids.map((m) =>
          this.api(`messages/${m.id}`, {
            format,
            ...(format === "metadata" ? { metadataHeaders: "From" } : {}),
          })
        )
      );
      out.push(...batch.map((m) => this.parseMessage(m, format === "full")));
      pageToken = list.nextPageToken;
      if (!pageToken) break;
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }

  /** Pass 0: 12 months of headers, skipping promotions/social. */
  async headers(): Promise<Email[]> {
    return this.fetchAll("newer_than:365d -category:promotions -category:social", "metadata", 5000);
  }

  /** Pass 1: full bodies, recent window. */
  async recent(days: number): Promise<Email[]> {
    return this.fetchAll(`newer_than:${days}d -category:promotions -category:social`, "full", 1000);
  }
}
