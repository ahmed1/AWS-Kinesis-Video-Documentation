import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { config } from "./config.ts";
import type { Approval, AuditEntry, Automation, ChatMessage, Finding, Tenant } from "./types.ts";

mkdirSync(config.dataDir, { recursive: true });
export const db = new Database(path.join(config.dataDir, "otto.db"));
db.exec("PRAGMA journal_mode = WAL;");

db.exec(`
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '', businessType TEXT NOT NULL DEFAULT 'unknown',
  createdAt TEXT NOT NULL, onboardedAt TEXT
);
CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY, tenantId TEXT NOT NULL, kind TEXT NOT NULL, summary TEXT NOT NULL,
  payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  createdAt TEXT NOT NULL, resolvedAt TEXT
);
CREATE TABLE IF NOT EXISTS audit (
  id TEXT PRIMARY KEY, tenantId TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
  detail TEXT NOT NULL, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS automations (
  id TEXT PRIMARY KEY, tenantId TEXT NOT NULL, name TEXT NOT NULL, schedule TEXT NOT NULL,
  task TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, lastRunAt TEXT, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, tenantId TEXT NOT NULL, role TEXT NOT NULL, channel TEXT NOT NULL,
  content TEXT NOT NULL, createdAt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS findings (
  id TEXT PRIMARY KEY, tenantId TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  detail TEXT NOT NULL, sourceRef TEXT NOT NULL, createdAt TEXT NOT NULL
);
`);

export const newId = () => crypto.randomUUID();
export const now = () => new Date().toISOString();

// --- tenants ---
export function createTenant(t: Pick<Tenant, "name" | "phone" | "email">): Tenant {
  const tenant: Tenant = { id: newId(), businessType: "unknown", createdAt: now(), onboardedAt: null, ...t };
  db.query(
    "INSERT INTO tenants (id,name,phone,email,businessType,createdAt,onboardedAt) VALUES (?,?,?,?,?,?,?)"
  ).run(tenant.id, tenant.name, tenant.phone, tenant.email, tenant.businessType, tenant.createdAt, null);
  return tenant;
}
export const getTenant = (id: string) =>
  db.query("SELECT * FROM tenants WHERE id = ?").get(id) as Tenant | null;
export const getTenantByPhone = (phone: string) =>
  db.query("SELECT * FROM tenants WHERE phone = ?").get(phone) as Tenant | null;
export const listTenants = () => db.query("SELECT * FROM tenants").all() as Tenant[];
export function updateTenant(id: string, patch: Partial<Tenant>) {
  const t = getTenant(id);
  if (!t) throw new Error(`no tenant ${id}`);
  const merged = { ...t, ...patch };
  db.query(
    "UPDATE tenants SET name=?, phone=?, email=?, businessType=?, onboardedAt=? WHERE id=?"
  ).run(merged.name, merged.phone, merged.email, merged.businessType, merged.onboardedAt, id);
  return merged;
}

// --- approvals ---
export function createApproval(a: Pick<Approval, "tenantId" | "kind" | "summary" | "payload">): Approval {
  const row: Approval = { id: newId(), status: "pending", createdAt: now(), resolvedAt: null, ...a };
  db.query(
    "INSERT INTO approvals (id,tenantId,kind,summary,payload,status,createdAt,resolvedAt) VALUES (?,?,?,?,?,?,?,?)"
  ).run(row.id, row.tenantId, row.kind, row.summary, JSON.stringify(row.payload), row.status, row.createdAt, null);
  return row;
}
export function getApproval(id: string): Approval | null {
  const r = db.query("SELECT * FROM approvals WHERE id = ?").get(id) as any;
  return r ? { ...r, payload: JSON.parse(r.payload) } : null;
}
export function listApprovals(tenantId: string, status?: string): Approval[] {
  const rows = (status
    ? db.query("SELECT * FROM approvals WHERE tenantId=? AND status=? ORDER BY createdAt DESC").all(tenantId, status)
    : db.query("SELECT * FROM approvals WHERE tenantId=? ORDER BY createdAt DESC").all(tenantId)) as any[];
  return rows.map((r) => ({ ...r, payload: JSON.parse(r.payload) }));
}
export function resolveApproval(id: string, status: "approved" | "denied"): Approval | null {
  db.query("UPDATE approvals SET status=?, resolvedAt=? WHERE id=? AND status='pending'").run(status, now(), id);
  return getApproval(id);
}

// --- audit ---
export function audit(tenantId: string, actor: string, action: string, detail: string): AuditEntry {
  const row: AuditEntry = { id: newId(), tenantId, actor, action, detail, createdAt: now() };
  db.query("INSERT INTO audit (id,tenantId,actor,action,detail,createdAt) VALUES (?,?,?,?,?,?)").run(
    row.id, row.tenantId, row.actor, row.action, row.detail, row.createdAt
  );
  return row;
}
export const listAudit = (tenantId: string, limit = 100) =>
  db.query("SELECT * FROM audit WHERE tenantId=? ORDER BY createdAt DESC LIMIT ?").all(tenantId, limit) as AuditEntry[];

// --- automations ---
export function createAutomation(a: Pick<Automation, "tenantId" | "name" | "schedule" | "task">): Automation {
  const row: Automation = { id: newId(), enabled: 1, lastRunAt: null, createdAt: now(), ...a };
  db.query(
    "INSERT INTO automations (id,tenantId,name,schedule,task,enabled,lastRunAt,createdAt) VALUES (?,?,?,?,?,?,?,?)"
  ).run(row.id, row.tenantId, row.name, row.schedule, row.task, row.enabled, null, row.createdAt);
  return row;
}
export const listAutomations = (tenantId: string) =>
  db.query("SELECT * FROM automations WHERE tenantId=?").all(tenantId) as Automation[];
export const listAllAutomations = () =>
  db.query("SELECT * FROM automations WHERE enabled=1").all() as Automation[];
export const markAutomationRun = (id: string) =>
  db.query("UPDATE automations SET lastRunAt=? WHERE id=?").run(now(), id);
export const setAutomationEnabled = (id: string, enabled: boolean) =>
  db.query("UPDATE automations SET enabled=? WHERE id=?").run(enabled ? 1 : 0, id);

// --- messages ---
export function saveMessage(m: Pick<ChatMessage, "tenantId" | "role" | "channel" | "content">): ChatMessage {
  const row: ChatMessage = { id: newId(), createdAt: now(), ...m };
  db.query("INSERT INTO messages (id,tenantId,role,channel,content,createdAt) VALUES (?,?,?,?,?,?)").run(
    row.id, row.tenantId, row.role, row.channel, row.content, row.createdAt
  );
  return row;
}
export const listMessages = (tenantId: string, limit = 50) =>
  (db.query("SELECT * FROM messages WHERE tenantId=? ORDER BY createdAt DESC LIMIT ?").all(tenantId, limit) as ChatMessage[]).reverse();

// --- findings ---
export function saveFinding(f: Pick<Finding, "tenantId" | "kind" | "title" | "detail" | "sourceRef">): Finding {
  const row: Finding = { id: newId(), createdAt: now(), ...f };
  db.query("INSERT INTO findings (id,tenantId,kind,title,detail,sourceRef,createdAt) VALUES (?,?,?,?,?,?,?)").run(
    row.id, row.tenantId, row.kind, row.title, row.detail, row.sourceRef, row.createdAt
  );
  return row;
}
export const listFindings = (tenantId: string) =>
  db.query("SELECT * FROM findings WHERE tenantId=? ORDER BY createdAt DESC").all(tenantId) as Finding[];
