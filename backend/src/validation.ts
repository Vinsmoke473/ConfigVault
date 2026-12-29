import type { ConfigEntry, Environment, ValidationIssue } from "./types.js";

export const ENVIRONMENTS: Environment[] = ["dev", "test", "prod"];

/** Keys every environment must define. Prod has extra requirements. */
export const REQUIRED_KEYS: Record<Environment, string[]> = {
  dev: ["LOG_LEVEL"],
  test: ["LOG_LEVEL", "FEATURE_FLAGS"],
  prod: ["LOG_LEVEL", "FEATURE_FLAGS", "MAINTENANCE_MODE"],
};

const KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;
const SECRET_PATTERN = /password|secret|token|api[_-]?key|private[_-]?key|credential/i;
const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export function isEnvironment(value: string): value is Environment {
  return (ENVIRONMENTS as string[]).includes(value);
}

export function validateConfigKey(key: string): string | null {
  if (!KEY_PATTERN.test(key)) {
    return "Config key must be UPPER_SNAKE_CASE (letters, digits, underscores, starting with a letter).";
  }
  if (SECRET_PATTERN.test(key)) {
    return "Refusing to store a secret-like key. ConfigVault never stores secrets — use a secret manager (e.g. AWS Secrets Manager, Azure Key Vault) for passwords, tokens and keys.";
  }
  return null;
}

export function isValidSemver(version: string): boolean {
  return SEMVER_PATTERN.test(version);
}

/**
 * Validate the full config set for one application + environment.
 * Returns errors (must fix) and warnings (risky, review before release).
 */
export function validateConfigSet(
  environment: Environment,
  entries: ConfigEntry[],
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const byKey = new Map(entries.map((e) => [e.key, e.value]));

  for (const required of REQUIRED_KEYS[environment]) {
    if (!byKey.has(required)) {
      issues.push({
        level: "error",
        code: "MISSING_REQUIRED_KEY",
        key: required,
        message: `${required} is required in ${environment} but is not set.`,
      });
    }
  }

  if (environment === "prod") {
    if ((byKey.get("DEBUG") ?? "").toLowerCase() === "true") {
      issues.push({
        level: "warning",
        code: "DEBUG_ON_IN_PROD",
        key: "DEBUG",
        message: "DEBUG=true in prod can leak internal details and hurt performance.",
      });
    }
    if ((byKey.get("LOG_LEVEL") ?? "").toLowerCase() === "debug") {
      issues.push({
        level: "warning",
        code: "DEBUG_LOG_LEVEL_IN_PROD",
        key: "LOG_LEVEL",
        message: "LOG_LEVEL=debug in prod creates noisy, potentially sensitive logs.",
      });
    }
    if ((byKey.get("MAINTENANCE_MODE") ?? "").toLowerCase() === "true") {
      issues.push({
        level: "warning",
        code: "MAINTENANCE_MODE_ON",
        key: "MAINTENANCE_MODE",
        message: "MAINTENANCE_MODE=true in prod — users may see a maintenance page.",
      });
    }
  }

  return issues;
}

/** Risky-change check for a single config write. */
export function checkRiskyChange(
  environment: Environment,
  key: string,
  value: string,
  changeNotes?: string,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (environment === "prod" && !changeNotes?.trim()) {
    issues.push({
      level: "warning",
      code: "PROD_CHANGE_WITHOUT_NOTES",
      key,
      message: "Prod config changed without change notes. Document why, so the next release review can follow it.",
    });
  }
  if (environment === "prod" && key === "DEBUG" && value.toLowerCase() === "true") {
    issues.push({
      level: "warning",
      code: "DEBUG_ON_IN_PROD",
      key,
      message: "Enabling DEBUG in prod is risky.",
    });
  }
  return issues;
}
