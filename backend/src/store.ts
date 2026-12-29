import { randomUUID } from "node:crypto";
import type { Application, AuditEntry, ConfigEntry, Release } from "./types.js";

/**
 * In-memory store. Data resets on restart — this is a deliberate scope
 * limit for a demo/learning project, documented in the README.
 * Seed rows are SAMPLE data so the UI has something to show.
 */
export class Store {
  applications = new Map<string, Application>();
  configs: ConfigEntry[] = [];
  releases = new Map<string, Release>();
  auditLog: AuditEntry[] = [];

  constructor(seed = true) {
    if (seed) this.seedSampleData();
  }

  audit(action: string, applicationId: string, detail: string) {
    this.auditLog.unshift({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action,
      applicationId,
      detail,
    });
  }

  private seedSampleData() {
    const now = new Date().toISOString();
    const sampleApps: Application[] = [
      {
        id: "sample-payments-api",
        name: "Sample: Payments API",
        description: "Sample application (seed data) — a payment service used to demo config and releases.",
        owner: "sample-team",
        createdAt: now,
      },
      {
        id: "sample-storefront-web",
        name: "Sample: Storefront Web",
        description: "Sample application (seed data) — a web storefront used to demo environment configs.",
        owner: "sample-team",
        createdAt: now,
      },
    ];
    for (const app of sampleApps) this.applications.set(app.id, app);

    const cfg = (applicationId: string, environment: ConfigEntry["environment"], key: string, value: string) =>
      this.configs.push({ applicationId, environment, key, value, updatedAt: now });

    cfg("sample-payments-api", "dev", "LOG_LEVEL", "debug");
    cfg("sample-payments-api", "dev", "DEBUG", "true");
    cfg("sample-payments-api", "test", "LOG_LEVEL", "info");
    cfg("sample-payments-api", "test", "FEATURE_FLAGS", "new-checkout");
    cfg("sample-payments-api", "prod", "LOG_LEVEL", "info");
    cfg("sample-payments-api", "prod", "FEATURE_FLAGS", "new-checkout");
    cfg("sample-payments-api", "prod", "MAINTENANCE_MODE", "false");
    // Deliberate sample warning: DEBUG left on in prod for the storefront.
    cfg("sample-storefront-web", "prod", "LOG_LEVEL", "debug");
    cfg("sample-storefront-web", "prod", "DEBUG", "true");

    const rel = (r: Omit<Release, "id" | "createdAt">) => {
      const release: Release = { ...r, id: randomUUID(), createdAt: now };
      this.releases.set(release.id, release);
    };
    rel({
      applicationId: "sample-payments-api",
      version: "1.2.0",
      environment: "prod",
      status: "released",
      changeNotes: "Sample release: enabled new-checkout feature flag.",
    });
    rel({
      applicationId: "sample-payments-api",
      version: "1.3.0",
      environment: "test",
      status: "planned",
      changeNotes: "Sample planned release for testing.",
    });

    this.audit("seed", "sample-payments-api", "Sample data seeded on startup.");
  }
}
