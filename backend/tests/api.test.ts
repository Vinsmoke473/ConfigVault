import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.ts";
import { Store } from "../src/store.ts";
import { isValidSemver, validateConfigKey, validateConfigSet } from "../src/validation.ts";

let base = "";
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;

before(async () => {
  server = createApp(new Store(false)).listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function makeApp() {
  const { json } = await call("POST", "/api/applications", { name: "Test App", owner: "tester" });
  return json.id as string;
}

test("health endpoint responds", async () => {
  const { status, json } = await call("GET", "/health");
  assert.equal(status, 200);
  assert.equal(json.status, "ok");
});

test("secret-like config keys are rejected", async () => {
  const id = await makeApp();
  for (const key of ["DB_PASSWORD", "API_TOKEN", "MY_SECRET", "AWS_API_KEY"]) {
    const { status, json } = await call("PUT", `/api/applications/${id}/configs/dev/${key}`, { value: "x" });
    assert.equal(status, 400, key);
    assert.match(json.error, /never stores secrets/);
  }
  assert.match(validateConfigKey("db-password") ?? "", /UPPER_SNAKE_CASE|never stores secrets/);
});

test("invalid key format is rejected, valid key is stored", async () => {
  const id = await makeApp();
  const bad = await call("PUT", `/api/applications/${id}/configs/dev/log-level`, { value: "info" });
  // Path keys are upper-cased, but hyphens still fail the format check.
  assert.equal(bad.status, 400);
  const good = await call("PUT", `/api/applications/${id}/configs/dev/LOG_LEVEL`, { value: "info" });
  assert.equal(good.status, 200);
  assert.equal(good.json.entry.value, "info");
});

test("validation flags missing required keys and debug in prod", async () => {
  const issues = validateConfigSet("prod", [
    { applicationId: "a", environment: "prod", key: "DEBUG", value: "true", updatedAt: "" },
  ]);
  const codes = issues.map((i) => i.code);
  assert.ok(codes.includes("MISSING_REQUIRED_KEY"));
  assert.ok(codes.includes("DEBUG_ON_IN_PROD"));

  const id = await makeApp();
  const { json } = await call("GET", `/api/applications/${id}/configs/prod/validation`);
  assert.equal(json.valid, false);
  assert.ok(json.issues.length >= 3);
});

test("prod config change without notes returns a warning", async () => {
  const id = await makeApp();
  const { status, json } = await call("PUT", `/api/applications/${id}/configs/prod/LOG_LEVEL`, { value: "warn" });
  assert.equal(status, 200);
  assert.ok(json.warnings.some((w: { code: string }) => w.code === "PROD_CHANGE_WITHOUT_NOTES"));
  const withNotes = await call("PUT", `/api/applications/${id}/configs/prod/LOG_LEVEL`, {
    value: "error",
    changeNotes: "Reducing log noise after incident review.",
  });
  assert.equal(withNotes.json.warnings.length, 0);
});

test("semver validation", () => {
  assert.ok(isValidSemver("1.2.3"));
  assert.ok(isValidSemver("0.0.1"));
  assert.ok(!isValidSemver("1.2"));
  assert.ok(!isValidSemver("v1.2.3"));
  assert.ok(!isValidSemver("1.2.3.4"));
});

test("prod release requires change notes and valid version", async () => {
  const id = await makeApp();
  const badVersion = await call("POST", `/api/applications/${id}/releases`, {
    version: "v1",
    environment: "prod",
    changeNotes: "notes",
  });
  assert.equal(badVersion.status, 400);
  const noNotes = await call("POST", `/api/applications/${id}/releases`, {
    version: "1.0.0",
    environment: "prod",
    status: "planned",
  });
  assert.equal(noNotes.status, 400);
  assert.match(noNotes.json.error, /changeNotes are required/);
});

test("prod release is blocked while prod config has errors, then succeeds", async () => {
  const id = await makeApp();
  const blocked = await call("POST", `/api/applications/${id}/releases`, {
    version: "1.0.0",
    environment: "prod",
    status: "released",
    changeNotes: "First prod release.",
  });
  assert.equal(blocked.status, 409);
  for (const [key, value] of [["LOG_LEVEL", "info"], ["FEATURE_FLAGS", "none"], ["MAINTENANCE_MODE", "false"]]) {
    await call("PUT", `/api/applications/${id}/configs/prod/${key}`, { value, changeNotes: "Initial prod config." });
  }
  const ok = await call("POST", `/api/applications/${id}/releases`, {
    version: "1.0.0",
    environment: "prod",
    status: "released",
    changeNotes: "First prod release.",
  });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.status, "released");
});

test("rollback flow records reason and rejects a second rollback", async () => {
  const id = await makeApp();
  const { json: release } = await call("POST", `/api/applications/${id}/releases`, {
    version: "2.0.0",
    environment: "test",
    status: "released",
    changeNotes: "Test release.",
  });
  const noReason = await call("POST", `/api/releases/${release.id}/rollback`, {});
  assert.equal(noReason.status, 400);
  const rolled = await call("POST", `/api/releases/${release.id}/rollback`, {
    reason: "Elevated error rate in testing.",
  });
  assert.equal(rolled.status, 200);
  assert.equal(rolled.json.status, "rolled-back");
  assert.equal(rolled.json.rollbackReason, "Elevated error rate in testing.");
  const again = await call("POST", `/api/releases/${release.id}/rollback`, { reason: "again" });
  assert.equal(again.status, 409);
});

test("audit log records config and release changes", async () => {
  const id = await makeApp();
  await call("PUT", `/api/applications/${id}/configs/dev/LOG_LEVEL`, { value: "info" });
  const { json } = await call("GET", `/api/audit-log?applicationId=${id}`);
  const actions = json.map((e: { action: string }) => e.action);
  assert.ok(actions.includes("application.created"));
  assert.ok(actions.includes("config.updated"));
});
