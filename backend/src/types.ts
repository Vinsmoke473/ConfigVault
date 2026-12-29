export type Environment = "dev" | "test" | "prod";
export type ReleaseStatus = "planned" | "released" | "rolled-back";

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

export interface Release {
  id: string;
  applicationId: string;
  version: string;
  environment: Environment;
  status: ReleaseStatus;
  changeNotes: string;
  createdAt: string;
  rollbackReason?: string;
  rolledBackAt?: string;
}

export interface AuditEntry {
  id: string;
  timestamp: string;
  action: string;
  applicationId: string;
  detail: string;
}

export interface ValidationIssue {
  level: "error" | "warning";
  code: string;
  message: string;
  key?: string;
}
