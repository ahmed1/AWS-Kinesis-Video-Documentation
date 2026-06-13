/**
 * The eval battery — the iteration engine. Run on every prompt/model/harness
 * change: `bun run eval`
 *
 * 1. Onboards a throwaway tenant against the golden inbox.
 * 2. Checks the finding hunters caught every planted catch.
 * 3. Asks the 10 hard questions through the hot path; scores expected facts
 *    and citation presence.
 *
 * Works without an API key (retrieval mode) — facts must still be found and
 * cited. With a key, the same battery scores full LLM answers.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

process.env.OTTO_DATA_DIR = process.env.OTTO_DATA_DIR ?? "./data-eval";

const { createTenant, listFindings } = await import("../src/core/db.ts");
const { FixtureSource, resolveDateTokens } = await import("../src/ingestion/sources.ts");
const { runOnboarding } = await import("../src/ingestion/pipeline.ts");
const { handleMessage } = await import("../src/agents/hotpath.ts");
const { hasLLM } = await import("../src/core/llm.ts");

const spec = JSON.parse(readFileSync(path.join(import.meta.dir, "questions.json"), "utf8"));

console.log(`\n=== Otto eval battery (${hasLLM() ? "LLM mode" : "retrieval mode — no API key"}) ===\n`);

// 1. Onboard
const tenant = createTenant({ name: "Bob Hartley", phone: "+14155550142", email: "" });
const source = new FixtureSource();
await runOnboarding({ ...tenant, email: source.ownerInfo().email }, source, () => {});
console.log("onboarding: complete");

// 2. Planted findings
const findings = listFindings(tenant.id);
let findingsPass = 0;
for (const planted of spec.plantedFindings) {
  const hit = findings.find((f) => f.kind === planted.kind && (f.title + f.detail).includes(planted.mustMatch));
  console.log(`finding [${planted.kind}] "${planted.mustMatch}": ${hit ? "CAUGHT" : "MISSED"}`);
  if (hit) findingsPass++;
}

// 3. The 10 hard questions
let qPass = 0;
let cited = 0;
for (const item of spec.questions) {
  const answer = await handleMessage(tenant, item.q, "web");
  const expected = item.expected.map((e: string) => resolveDateTokens(e));
  const anyOf = (item.anyOf ?? []).map((e: string) => resolveDateTokens(e));
  const okExpected = expected.every((e: string) => answer.includes(e));
  const okAnyOf = anyOf.length === 0 || anyOf.some((e: string) => answer.includes(e));
  const ok = okExpected && okAnyOf;
  const hasCitation = /sources\/email\/[\w-]+\.md/.test(answer);
  if (ok) qPass++;
  if (hasCitation) cited++;
  console.log(`Q: ${item.q}\n   ${ok ? "PASS" : "FAIL"}${hasCitation ? " (cited)" : " (NO CITATION)"}${ok ? "" : `\n   got: ${answer.slice(0, 200).replace(/\n/g, " | ")}`}`);
}

const total = spec.questions.length;
console.log(`\n=== Results ===`);
console.log(`findings: ${findingsPass}/${spec.plantedFindings.length} planted catches caught`);
console.log(`questions: ${qPass}/${total} correct, ${cited}/${total} cited`);

const pass = findingsPass === spec.plantedFindings.length && qPass >= Math.ceil(total * 0.8);
console.log(pass ? "\nEVAL: PASS\n" : "\nEVAL: FAIL\n");
process.exit(pass ? 0 : 1);
