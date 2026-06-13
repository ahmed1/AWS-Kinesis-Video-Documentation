import path from "node:path";

export const PRODUCT_NAME = "Otto";
export const COMPANY_NAME = "Otto Labs";

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dataDir: path.resolve(process.env.OTTO_DATA_DIR ?? "./data"),
  demo: process.env.OTTO_DEMO === "1" || !process.env.GOOGLE_CLIENT_ID,
  anthropicApiKey: process.env.ANTHROPIC_API_KEY ?? "",
  modelBrain: process.env.OTTO_MODEL_BRAIN ?? "claude-sonnet-4-6",
  modelCheap: process.env.OTTO_MODEL_CHEAP ?? "claude-haiku-4-5-20251001",
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
    redirectUri: process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/onboarding/google/callback",
  },
  twilio: {
    accountSid: process.env.TWILIO_ACCOUNT_SID ?? "",
    authToken: process.env.TWILIO_AUTH_TOKEN ?? "",
    fromNumber: process.env.TWILIO_FROM_NUMBER ?? "",
  },
};

export const hasLLM = () => config.anthropicApiKey.length > 0;
