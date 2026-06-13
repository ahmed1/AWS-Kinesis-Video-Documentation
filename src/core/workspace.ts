import { mkdirSync, readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { config } from "./config.ts";

/**
 * The tenant workspace: a per-customer filesystem that IS the agent's memory.
 *
 *   PROFILE.md     who the customer is, preferences, hard rules        (changes rarely)
 *   BUSINESS.md    durable structure of the business — the README      (changes monthly)
 *   STATE.md       what is true right now                              (changes daily)
 *   knowledge/     synthesized understanding (people/, workflows/, ...)
 *   records/       structured data (sqlite, csv) the agent creates
 *   sources/       immutable ground truth (emails, PDFs) — citations point here
 *   skills/        learned procedures (SKILL.md folders)
 *   journal/       append-only daily logs; the compactor digests these
 *   outbox/        deliverables and sent items
 */
export class Workspace {
  readonly root: string;

  constructor(readonly tenantId: string) {
    this.root = path.join(config.dataDir, "workspaces", tenantId);
  }

  init() {
    for (const dir of ["knowledge/people", "knowledge/workflows", "records", "sources/email", "skills", "journal", "outbox"]) {
      mkdirSync(path.join(this.root, dir), { recursive: true });
    }
    const conventions = path.join(import.meta.dir, "../../templates/workspace/AGENTS.md");
    if (existsSync(conventions) && !this.exists("AGENTS.md")) {
      this.write("AGENTS.md", readFileSync(conventions, "utf8"));
    }
    for (const f of ["PROFILE.md", "BUSINESS.md", "STATE.md"]) {
      if (!this.exists(f)) this.write(f, `# ${f.replace(".md", "")}\n\n(not yet learned)\n`);
    }
    return this;
  }

  private resolve(rel: string): string {
    const abs = path.resolve(this.root, rel);
    if (!abs.startsWith(this.root + path.sep) && abs !== this.root) {
      throw new Error(`path escapes workspace: ${rel}`);
    }
    return abs;
  }

  exists(rel: string) {
    return existsSync(this.resolve(rel));
  }

  read(rel: string): string {
    return readFileSync(this.resolve(rel), "utf8");
  }

  write(rel: string, content: string) {
    const abs = this.resolve(rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }

  append(rel: string, content: string) {
    const abs = this.resolve(rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    appendFileSync(abs, content);
  }

  /** Append a timestamped entry to today's journal. Every agent action of note lands here. */
  journal(actor: string, entry: string) {
    const day = new Date().toISOString().slice(0, 10);
    this.append(`journal/${day}.md`, `\n## ${new Date().toISOString()} [${actor}]\n${entry}\n`);
  }

  /** List files under a relative dir (recursive), as workspace-relative paths. */
  list(rel = "."): string[] {
    const out: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const abs = path.join(dir, name);
        if (statSync(abs).isDirectory()) walk(abs);
        else out.push(path.relative(this.root, abs));
      }
    };
    const start = this.resolve(rel);
    if (existsSync(start)) walk(start);
    return out.sort();
  }

  /**
   * Plain-text search across the workspace. Returns matching lines with file refs —
   * the demo-mode retrieval backbone and the agent's grep tool. Structured records
   * (csv/sqlite) are excluded: those are for exact queries, not grep.
   */
  search(query: string, opts: { dir?: string; maxResults?: number } = {}): { file: string; line: number; text: string }[] {
    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9$.,]+/)
      .filter((t) => t.length > 2 && !STOPWORDS.has(t));
    if (terms.length === 0) return [];
    const results: { file: string; line: number; text: string; score: number }[] = [];
    for (const file of this.list(opts.dir ?? ".")) {
      if (!/\.(md|txt)$/.test(file)) continue;
      const lines = this.read(file).split("\n");
      lines.forEach((text, i) => {
        const lower = text.toLowerCase();
        const score = terms.filter((t) => lower.includes(t)).length;
        if (score > 0) results.push({ file, line: i + 1, text: text.trim(), score });
      });
    }
    results.sort((a, b) => b.score - a.score);
    return results.slice(0, opts.maxResults ?? 20).map(({ file, line, text }) => ({ file, line, text }));
  }

  /** The hot-path context pack: small, curated, always loaded. */
  contextPack(): string {
    const parts: string[] = [];
    for (const f of ["PROFILE.md", "BUSINESS.md", "STATE.md"]) {
      if (this.exists(f)) parts.push(`<file path="${f}">\n${this.read(f)}\n</file>`);
    }
    return parts.join("\n\n");
  }
}

const STOPWORDS = new Set([
  "the", "and", "for", "are", "was", "were", "did", "does", "will", "can", "you", "your",
  "with", "that", "this", "much", "many", "how", "what", "when", "who", "which", "where",
  "why", "have", "has", "had", "our", "out", "not", "all", "any", "get", "his", "her",
  "its", "than", "then", "them", "they", "from", "into", "over", "under", "just", "about",
  "would", "could", "should", "been", "being", "there", "here", "tell", "show", "give",
]);

export const getWorkspace = (tenantId: string) => new Workspace(tenantId).init();
