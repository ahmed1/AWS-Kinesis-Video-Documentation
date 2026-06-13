export interface Email {
  id: string;
  threadId: string;
  date: string; // ISO
  from: string; // address
  fromName: string;
  to: string;
  subject: string;
  body: string;
  direction: "in" | "out"; // relative to the owner
}

export interface Pass0Stats {
  total: number;
  spanDays: number;
  ownerAddress: string;
  topCorrespondents: { name: string; email: string; count: number; lastSeen: string }[];
  systems: string[]; // detected SaaS/tools from sender domains
  businessType: string; // "property_management" | "ecommerce" | "software" | "services" | "unknown"
  addresses: string[]; // distinct street addresses seen (property signal)
  dollarVolume: number; // sum of distinct amounts mentioned, rough money signal
}

export interface EmailSource {
  /** Cheap pass: everything, headers only (bodies stripped). */
  headers(): Promise<Email[]>;
  /** Deep pass: full bodies for the last `days` days. */
  recent(days: number): Promise<Email[]>;
  ownerAddress(): Promise<string>;
}
