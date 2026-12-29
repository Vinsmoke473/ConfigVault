export type Environment = "dev" | "test" | "prod";

export interface Application {
  id: string;
  name: string;
  description: string;
  owner: string;
  createdAt: string;
}

export interface ConfigEntry {
  applicationId: string;
  environment: Environment;
  key: string;
  value: string;
  updatedAt: string;
}

export interface ValidationIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  key?: string;
}

export interface Release {
  id: string;
  applicationId: string;
  version: string;
  environment: Environment;
  status: "planned" | "released" | "rolled-back";
  changeNotes: string;
  createdAt: string;
  rollbackReason?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  applicationId: string;
  detail: string;
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "content-type": "application/json" },
    ...options,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${res.status})`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  listApplications: () => request<Application[]>("/api/applications"),
  createApplication: (name: string, description: string, owner: string) =>
    request<Application>("/api/applications", {
      method: "POST",
      body: JSON.stringify({ name, description, owner }),
    }),
  getConfigs: (appId: string, env: Environment) =>
    request<{ entries: ConfigEntry[]; issues: ValidationIssue[] }>(
      `/api/applications/${appId}/configs/${env}`,
    ),
  putConfig: (appId: string, env: Environment, key: string, value: string, changeNotes: string) =>
    request<{ entry: ConfigEntry; warnings: ValidationIssue[]; issues: ValidationIssue[] }>(
      `/api/applications/${appId}/configs/${env}/${encodeURIComponent(key)}`,
      { method: "PUT", body: JSON.stringify({ value, changeNotes }) },
    ),
  deleteConfig: (appId: string, env: Environment, key: string) =>
    request<void>(`/api/applications/${appId}/configs/${env}/${encodeURIComponent(key)}`, {
      method: "DELETE",
    }),
  listReleases: (appId: string) => request<Release[]>(`/api/applications/${appId}/releases`),
  createRelease: (
    appId: string,
    version: string,
    environment: Environment,
    status: string,
    changeNotes: string,
  ) =>
    request<Release>(`/api/applications/${appId}/releases`, {
      method: "POST",
      body: JSON.stringify({ version, environment, status, changeNotes }),
    }),
  rollback: (releaseId: string, reason: string) =>
    request<Release>(`/api/releases/${releaseId}/rollback`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  auditLog: (appId: string) => request<AuditEntry[]>(`/api/audit-log?applicationId=${appId}`),
};
