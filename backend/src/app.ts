import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type Request, type Response } from "express";
import { Store } from "./store.js";
import type { Environment, ReleaseStatus } from "./types.js";
import {
  checkRiskyChange,
  isEnvironment,
  isValidSemver,
  validateConfigKey,
  validateConfigSet,
} from "./validation.js";

export function createApp(store = new Store()) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const getApp = (req: Request, res: Response) => {
    const application = store.applications.get(req.params.id);
    if (!application) {
      res.status(404).json({ error: "Application not found." });
      return null;
    }
    return application;
  };

  const parseEnv = (req: Request, res: Response): Environment | null => {
    if (!isEnvironment(req.params.env)) {
      res.status(400).json({ error: "Environment must be one of: dev, test, prod." });
      return null;
    }
    return req.params.env;
  };

  app.get("/health", (_req, res) => res.json({ status: "ok", service: "configvault-backend" }));

  // ---- Applications (CRUD) ----
  app.get("/api/applications", (_req, res) => {
    res.json([...store.applications.values()]);
  });

  app.post("/api/applications", (req, res) => {
    const { name, description = "", owner = "" } = req.body ?? {};
    if (!name?.trim()) return res.status(400).json({ error: "name is required." });
    const application = {
      id: randomUUID(),
      name: name.trim(),
      description,
      owner,
      createdAt: new Date().toISOString(),
    };
    store.applications.set(application.id, application);
    store.audit("application.created", application.id, `Created application "${application.name}".`);
    return res.status(201).json(application);
  });

  app.get("/api/applications/:id", (req, res) => {
    const application = getApp(req, res);
    if (application) res.json(application);
  });

  app.put("/api/applications/:id", (req, res) => {
    const application = getApp(req, res);
    if (!application) return;
    const { name, description, owner } = req.body ?? {};
    if (name !== undefined && !name.trim()) {
      return res.status(400).json({ error: "name cannot be empty." });
    }
    Object.assign(application, {
      ...(name !== undefined ? { name: name.trim() } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(owner !== undefined ? { owner } : {}),
    });
    store.audit("application.updated", application.id, `Updated application "${application.name}".`);
    return res.json(application);
  });

  app.delete("/api/applications/:id", (req, res) => {
    const application = getApp(req, res);
    if (!application) return;
    store.applications.delete(application.id);
    store.configs = store.configs.filter((c) => c.applicationId !== application.id);
    for (const [id, release] of store.releases) {
      if (release.applicationId === application.id) store.releases.delete(id);
    }
    store.audit("application.deleted", application.id, `Deleted application "${application.name}".`);
    return res.status(204).send();
  });

  // ---- Configs per application + environment ----
  const configsFor = (applicationId: string, environment: Environment) =>
    store.configs.filter((c) => c.applicationId === applicationId && c.environment === environment);

  app.get("/api/applications/:id/configs/:env", (req, res) => {
    const application = getApp(req, res);
    const environment = application && parseEnv(req, res);
    if (!application || !environment) return;
    return res.json({
      applicationId: application.id,
      environment,
      entries: configsFor(application.id, environment),
      issues: validateConfigSet(environment, configsFor(application.id, environment)),
    });
  });

  app.get("/api/applications/:id/configs/:env/validation", (req, res) => {
    const application = getApp(req, res);
    const environment = application && parseEnv(req, res);
    if (!application || !environment) return;
    const issues = validateConfigSet(environment, configsFor(application.id, environment));
    return res.json({ applicationId: application.id, environment, valid: !issues.some((i) => i.level === "error"), issues });
  });

  app.put("/api/applications/:id/configs/:env/:key", (req, res) => {
    const application = getApp(req, res);
    const environment = application && parseEnv(req, res);
    if (!application || !environment) return;
    const key = req.params.key.toUpperCase();
    const { value, changeNotes } = req.body ?? {};
    const keyError = validateConfigKey(key);
    if (keyError) return res.status(400).json({ error: keyError });
    if (typeof value !== "string") {
      return res.status(400).json({ error: "value is required and must be a string." });
    }
    const warnings = checkRiskyChange(environment, key, value, changeNotes);
    const existing = store.configs.find(
      (c) => c.applicationId === application.id && c.environment === environment && c.key === key,
    );
    if (existing) {
      existing.value = value;
      existing.updatedAt = new Date().toISOString();
    } else {
      store.configs.push({
        applicationId: application.id,
        environment,
        key,
        value,
        updatedAt: new Date().toISOString(),
      });
    }
    store.audit(
      "config.updated",
      application.id,
      `${environment} ${key} set${changeNotes ? ` — ${changeNotes}` : " (no change notes)"}.`,
    );
    return res.json({
      entry: configsFor(application.id, environment).find((c) => c.key === key),
      warnings,
      issues: validateConfigSet(environment, configsFor(application.id, environment)),
    });
  });

  app.delete("/api/applications/:id/configs/:env/:key", (req, res) => {
    const application = getApp(req, res);
    const environment = application && parseEnv(req, res);
    if (!application || !environment) return;
    const key = req.params.key.toUpperCase();
    const before = store.configs.length;
    store.configs = store.configs.filter(
      (c) => !(c.applicationId === application.id && c.environment === environment && c.key === key),
    );
    if (store.configs.length === before) {
      return res.status(404).json({ error: "Config key not found." });
    }
    store.audit("config.deleted", application.id, `${environment} ${key} deleted.`);
    return res.status(204).send();
  });

  // ---- Releases ----
  app.get("/api/applications/:id/releases", (req, res) => {
    const application = getApp(req, res);
    if (!application) return;
    const releases = [...store.releases.values()]
      .filter((r) => r.applicationId === application.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return res.json(releases);
  });

  app.post("/api/applications/:id/releases", (req, res) => {
    const application = getApp(req, res);
    if (!application) return;
    const { version, environment, status = "planned", changeNotes = "" } = req.body ?? {};
    if (!version || !isValidSemver(version)) {
      return res.status(400).json({ error: "version must be semantic versioning, e.g. 1.2.3." });
    }
    if (!environment || !isEnvironment(environment)) {
      return res.status(400).json({ error: "environment must be one of: dev, test, prod." });
    }
    if (!["planned", "released"].includes(status)) {
      return res.status(400).json({ error: "status must be planned or released when creating a release." });
    }
    if (environment === "prod" && !changeNotes.trim()) {
      return res.status(400).json({ error: "changeNotes are required for a prod release." });
    }
    // Block a prod release when the prod config set has validation errors.
    if (environment === "prod" && status === "released") {
      const errors = validateConfigSet("prod", configsFor(application.id, "prod")).filter(
        (i) => i.level === "error",
      );
      if (errors.length > 0) {
        return res.status(409).json({ error: "Prod config has validation errors; fix them before releasing.", issues: errors });
      }
    }
    const release = {
      id: randomUUID(),
      applicationId: application.id,
      version,
      environment,
      status: status as ReleaseStatus,
      changeNotes,
      createdAt: new Date().toISOString(),
    };
    store.releases.set(release.id, release);
    store.audit("release.created", application.id, `Release ${version} (${environment}, ${status}) created.`);
    return res.status(201).json(release);
  });

  app.post("/api/releases/:releaseId/rollback", (req, res) => {
    const release = store.releases.get(req.params.releaseId);
    if (!release) return res.status(404).json({ error: "Release not found." });
    const { reason } = req.body ?? {};
    if (!reason?.trim()) {
      return res.status(400).json({ error: "A rollback reason is required." });
    }
    if (release.status === "rolled-back") {
      return res.status(409).json({ error: "Release is already rolled back." });
    }
    release.status = "rolled-back";
    release.rollbackReason = reason.trim();
    release.rolledBackAt = new Date().toISOString();
    store.audit(
      "release.rolled-back",
      release.applicationId,
      `Release ${release.version} (${release.environment}) rolled back: ${release.rollbackReason}`,
    );
    return res.json(release);
  });

  // ---- Audit log ----
  app.get("/api/audit-log", (req, res) => {
    const { applicationId } = req.query;
    const entries = applicationId
      ? store.auditLog.filter((e) => e.applicationId === applicationId)
      : store.auditLog;
    res.json(entries);
  });

  return app;
}
