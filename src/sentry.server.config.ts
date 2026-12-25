import * as Sentry from "@sentry/nextjs";
import { createBazaarVercelAiHooks } from "./lib/telemetry/sentry-ai-hooks";

Sentry.init({
  dsn: process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN,
  environment: process.env.NODE_ENV,
  tracesSampleRate:
    process.env.NODE_ENV === "development"
      ? 1.0
      : Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? "1.0"),
  release: process.env.SENTRY_RELEASE ?? "bazaar@2.1.0",
  integrations: (defaults) => [
    // Keep back-to-back identical 429 / PriceParseError events visible instead of collapsing them.
    ...defaults.filter(({ name }) => name !== "Dedupe"),
    Sentry.vercelAIIntegration(createBazaarVercelAiHooks()),
  ],
});
