import { describe, expect, test } from "bun:test";

process.env.OTTO_DATA_DIR = "./data-test";

const { getWorkspace } = await import("../src/core/workspace.ts");
const { createTenant, createApproval, resolveApproval, listApprovals } = await import("../src/core/db.ts");

describe("workspace", () => {
  const ws = getWorkspace("test-tenant-" + Date.now());

  test("initializes the standard layout", () => {
    expect(ws.exists("PROFILE.md")).toBe(true);
    expect(ws.exists("BUSINESS.md")).toBe(true);
    expect(ws.exists("STATE.md")).toBe(true);
    expect(ws.exists("AGENTS.md")).toBe(true);
  });

  test("blocks path escapes", () => {
    expect(() => ws.read("../../../etc/passwd")).toThrow(/escapes workspace/);
    expect(() => ws.write("../oops.md", "x")).toThrow(/escapes workspace/);
  });

  test("search returns file:line hits", () => {
    ws.write("knowledge/people/test.md", "# Test\nJen Park handles the rent board hearing.\n");
    const hits = ws.search("rent board hearing");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].file).toBe("knowledge/people/test.md");
  });

  test("journal appends timestamped entries", () => {
    ws.journal("test", "did a thing");
    const day = new Date().toISOString().slice(0, 10);
    expect(ws.read(`journal/${day}.md`)).toContain("did a thing");
  });
});

describe("approvals", () => {
  test("full lifecycle: queue → approve, double-resolve blocked", () => {
    const t = createTenant({ name: "T", phone: "+1000000" + Date.now(), email: "t@x.com" });
    const a = createApproval({
      tenantId: t.id,
      kind: "send_email",
      summary: "Reply to Mike about invoice #2241",
      payload: { to: "mike@abcplumbing.com", subject: "Re: Invoice", body: "..." },
    });
    expect(a.status).toBe("pending");
    expect(listApprovals(t.id, "pending").length).toBe(1);

    const resolved = resolveApproval(a.id, "approved");
    expect(resolved!.status).toBe("approved");
    expect(resolved!.resolvedAt).toBeTruthy();

    // resolving again must not flip the status
    const again = resolveApproval(a.id, "denied");
    expect(again!.status).toBe("approved");
  });
});
