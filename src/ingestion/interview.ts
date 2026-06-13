import type { Pass0Stats } from "./types.ts";
import type { Workspace } from "../core/workspace.ts";

export interface InterviewQuestion {
  id: string;
  text: string;
  chips: string[]; // quick-reply suggestions; free text always allowed
}

/**
 * The adaptive interview: only ask what discovery couldn't resolve, and make
 * every question visibly informed by what Pass 0 already found.
 */
export function buildInterview(stats: Pass0Stats): InterviewQuestion[] {
  const qs: InterviewQuestion[] = [];

  if (stats.businessType === "unknown") {
    qs.push({
      id: "business_type",
      text: "I couldn't confidently tell what kind of business this is from your mail alone — what do you do?",
      chips: ["Real estate / rentals", "E-commerce", "Agency / services", "Software"],
    });
  } else {
    const label: Record<string, string> = {
      property_management: `Looks like you run rental property${stats.addresses.length ? ` — I'm seeing ${stats.addresses.length} addresses including ${stats.addresses[0]}` : ""}. Did I get that right?`,
      ecommerce: "Looks like you run an e-commerce operation. Did I get that right?",
      software: "Looks like you run a software business. Did I get that right?",
      services: "Looks like you run a services business. Did I get that right?",
    };
    qs.push({ id: "confirm_type", text: label[stats.businessType], chips: ["Exactly right", "Close, let me explain", "No"] });
  }

  if (stats.topCorrespondents.length > 0) {
    const top = stats.topCorrespondents[0];
    qs.push({
      id: "key_person",
      text: `${top.name} shows up more than anyone else in your inbox — who are they to the business?`,
      chips: ["Bookkeeper/accountant", "Attorney", "Key vendor", "Business partner"],
    });
  }

  qs.push({
    id: "hate_most",
    text: "What's the one piece of this business you hate doing most? That's the first thing I'll aim to take off your plate.",
    chips: ["Chasing payments", "Bookkeeping/paperwork", "Scheduling & coordination", "Email triage"],
  });
  qs.push({
    id: "worried",
    text: "What are you most worried about right now?",
    chips: ["Cash flow", "A legal matter", "A deadline I might miss", "Nothing specific"],
  });
  qs.push({
    id: "hard_rules",
    text: "Any hard rules I should never break? (e.g. \"never contact tenants directly without asking me\")",
    chips: ["Always ask before sending anything", "Never touch money without approval", "No hard rules yet"],
  });

  return qs;
}

/** Persist interview answers into PROFILE.md — the seed of person-memory. */
export function writeProfile(ws: Workspace, ownerName: string, phone: string, answers: Record<string, string>) {
  const lines = [
    `# PROFILE.md`,
    ``,
    `## Who`,
    `${ownerName} — reachable at ${phone}. Prefers text. Time is the scarce resource.`,
    ``,
    `## From the hiring interview`,
  ];
  const labels: Record<string, string> = {
    business_type: "Business (self-described)",
    confirm_type: "Business type confirmation",
    key_person: "Top correspondent's role",
    hate_most: "Hates doing most (first takeover target)",
    worried: "Current worry",
    hard_rules: "Hard rules",
  };
  for (const [id, answer] of Object.entries(answers)) {
    if (answer?.trim()) lines.push(`- ${labels[id] ?? id}: ${answer.trim()}`);
  }
  lines.push(
    ``,
    `## Standing preferences`,
    `- Autonomy: observe & draft only. Every outbound action goes through the approval queue until trust is earned per-workflow.`,
    `- Tone calibration: professional with third parties; concise and personable with the owner.`,
    ``
  );
  ws.write("PROFILE.md", lines.join("\n"));
  ws.journal("onboarding", `Interview captured: ${Object.keys(answers).join(", ")}`);
}
