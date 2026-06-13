export interface Tenant {
  id: string;
  name: string;
  phone: string;
  email: string;
  businessType: string;
  createdAt: string;
  onboardedAt: string | null;
}

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired";

export interface Approval {
  id: string;
  tenantId: string;
  kind: string; // e.g. "send_email"
  summary: string; // one-line shown in the queue
  payload: Record<string, unknown>; // full action, shown verbatim
  status: ApprovalStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface AuditEntry {
  id: string;
  tenantId: string;
  actor: string; // "hotpath" | "compactor" | "ingestion" | "user" | skill name...
  action: string; // tool name or event
  detail: string;
  createdAt: string;
}

export interface Automation {
  id: string;
  tenantId: string;
  name: string;
  schedule: string; // "daily@8" | "weekly@mon8" | "interval:<minutes>"
  task: string; // natural-language task brief given to a subagent
  enabled: number;
  lastRunAt: string | null;
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  tenantId: string;
  role: "user" | "assistant" | "system";
  channel: "web" | "sms" | "brief";
  content: string;
  createdAt: string;
}

export interface Finding {
  id: string;
  tenantId: string;
  kind: string; // "unanswered" | "deadline" | "anomaly" | "dropped_commitment"
  title: string;
  detail: string;
  sourceRef: string; // citation, e.g. "sources/email/<id>.md"
  createdAt: string;
}

export interface TickerEvent {
  type: "status" | "discovery" | "finding" | "interview" | "briefing" | "done" | "error";
  text: string;
  data?: unknown;
}
