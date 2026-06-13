import { describe, expect, test } from "bun:test";

process.env.OTTO_DATA_DIR = "./data-test";

const { FixtureSource } = await import("../src/ingestion/sources.ts");
const { runPass0 } = await import("../src/ingestion/pass0.ts");
const { hunt } = await import("../src/ingestion/hunters.ts");

const source = new FixtureSource();

describe("pass 0 (headers)", () => {
  test("detects the business type from system senders", async () => {
    const stats = runPass0(await source.headers(), await source.ownerAddress());
    expect(stats.businessType).toBe("property_management");
    expect(stats.systems).toContain("AppFolio");
    expect(stats.systems).toContain("QuickBooks");
  });

  test("surfaces real correspondents, not notification bots", async () => {
    const stats = runPass0(await source.headers(), await source.ownerAddress());
    const emails = stats.topCorrespondents.map((p) => p.email);
    expect(emails).not.toContain("no-reply@appfolio.com");
    expect(emails).toContain("maria.g@books-sf.com");
    expect(emails).toContain("jpark@parklegal.com");
  });

  test("finds street addresses (the property signal)", async () => {
    const stats = runPass0(await source.recent(365), await source.ownerAddress());
    expect(stats.addresses.join(" ")).toContain("1234 Folsom St");
    expect(stats.addresses.length).toBeGreaterThanOrEqual(5);
  });
});

describe("finding hunters", () => {
  test("catch the quote/invoice anomaly", async () => {
    const catches = hunt(await source.recent(90));
    const anomaly = catches.find((c) => c.kind === "anomaly");
    expect(anomaly).toBeDefined();
    expect(anomaly!.title).toContain("840");
    expect(anomaly!.title).toContain("1,240");
  });

  test("catch the unanswered tenant email", async () => {
    const catches = hunt(await source.recent(90));
    const un = catches.find((c) => c.kind === "unanswered" && c.title.includes("Water stain"));
    expect(un).toBeDefined();
  });

  test("catch upcoming deadlines from mail", async () => {
    const catches = hunt(await source.recent(90));
    const deadlines = catches.filter((c) => c.kind === "deadline");
    expect(deadlines.length).toBeGreaterThanOrEqual(2); // property tax + insurance at minimum
  });

  test("catch the dropped COI commitment", async () => {
    const catches = hunt(await source.recent(90));
    const dc = catches.find((c) => c.kind === "dropped_commitment");
    expect(dc).toBeDefined();
    expect(dc!.detail).toContain("certificate of insurance");
  });
});
