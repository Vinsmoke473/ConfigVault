import { useCallback, useEffect, useState } from "react";
import {
  api,
  type Application,
  type AuditEntry,
  type ConfigEntry,
  type Environment,
  type Release,
  type ValidationIssue,
} from "./api";

const ENVS: Environment[] = ["dev", "test", "prod"];

export default function App() {
  const [apps, setApps] = useState<Application[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [env, setEnv] = useState<Environment>("prod");
  const [entries, setEntries] = useState<ConfigEntry[]>([]);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);
  const [releases, setReleases] = useState<Release[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [newApp, setNewApp] = useState({ name: "", description: "", owner: "" });
  const [configForm, setConfigForm] = useState({ key: "", value: "", changeNotes: "" });
  const [releaseForm, setReleaseForm] = useState({
    version: "",
    environment: "prod" as Environment,
    status: "planned",
    changeNotes: "",
  });

  const selected = apps.find((a) => a.id === selectedId);

  const refreshApps = useCallback(async () => {
    const list = await api.listApplications();
    setApps(list);
    setSelectedId((current) => current || list[0]?.id || "");
  }, []);

  const refreshDetail = useCallback(async () => {
    if (!selectedId) return;
    const [config, rel, log] = await Promise.all([
      api.getConfigs(selectedId, env),
      api.listReleases(selectedId),
      api.auditLog(selectedId),
    ]);
    setEntries(config.entries);
    setIssues(config.issues);
    setReleases(rel);
    setAudit(log);
  }, [selectedId, env]);

  useEffect(() => {
    refreshApps().catch((e: Error) => setError(e.message));
  }, [refreshApps]);

  useEffect(() => {
    refreshDetail().catch((e: Error) => setError(e.message));
  }, [refreshDetail]);

  async function run(action: () => Promise<string>) {
    setError("");
    setNotice("");
    try {
      setNotice(await action());
      await refreshApps();
      await refreshDetail();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="page">
      <header>
        <h1>ConfigVault</h1>
        <p>Configuration &amp; release management tracker — dev / test / prod configs, validation, releases, rollbacks, audit log.</p>
        <p className="muted">Seed rows are labelled “Sample”. This tool never stores secrets: secret-like keys are rejected.</p>
      </header>

      {error && <div className="banner error">{error}</div>}
      {notice && <div className="banner ok">{notice}</div>}

      <section className="grid">
        <div className="card">
          <h2>Applications</h2>
          <ul className="app-list">
            {apps.map((app) => (
              <li key={app.id}>
                <button
                  className={app.id === selectedId ? "app selected" : "app"}
                  onClick={() => setSelectedId(app.id)}
                >
                  <strong>{app.name}</strong>
                  <span>{app.description}</span>
                  <span className="muted">Owner: {app.owner || "—"}</span>
                </button>
              </li>
            ))}
          </ul>
          <h3>Add application</h3>
          <input placeholder="Name" value={newApp.name} onChange={(e) => setNewApp({ ...newApp, name: e.target.value })} />
          <input placeholder="Description" value={newApp.description} onChange={(e) => setNewApp({ ...newApp, description: e.target.value })} />
          <input placeholder="Owner" value={newApp.owner} onChange={(e) => setNewApp({ ...newApp, owner: e.target.value })} />
          <button
            onClick={() =>
              run(async () => {
                const created = await api.createApplication(newApp.name, newApp.description, newApp.owner);
                setSelectedId(created.id);
                setNewApp({ name: "", description: "", owner: "" });
                return `Application "${created.name}" created.`;
              })
            }
          >
            Create application
          </button>
        </div>

        <div className="card wide">
          <h2>{selected ? `${selected.name} — configuration` : "Configuration"}</h2>
          <div className="tabs">
            {ENVS.map((e) => (
              <button key={e} className={e === env ? "tab active" : "tab"} onClick={() => setEnv(e)}>
                {e}
              </button>
            ))}
          </div>

          <table>
            <thead>
              <tr><th>Key</th><th>Value</th><th>Updated</th><th /></tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.key}>
                  <td><code>{entry.key}</code></td>
                  <td>{entry.value}</td>
                  <td className="muted">{new Date(entry.updatedAt).toLocaleString()}</td>
                  <td>
                    <button
                      className="small danger"
                      onClick={() => run(async () => {
                        await api.deleteConfig(selectedId, env, entry.key);
                        return `${entry.key} deleted from ${env}.`;
                      })}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr><td colSpan={4} className="muted">No config entries for {env} yet.</td></tr>
              )}
            </tbody>
          </table>

          <h3>Validation — {env}</h3>
          {issues.length === 0 ? (
            <p className="ok-text">No validation issues. Required keys are present and nothing risky detected.</p>
          ) : (
            <ul className="issues">
              {issues.map((issue, i) => (
                <li key={i} className={issue.level}>
                  <strong>{issue.level.toUpperCase()}</strong> {issue.message}
                </li>
              ))}
            </ul>
          )}

          <h3>Add / update config</h3>
          <input placeholder="KEY (UPPER_SNAKE_CASE)" value={configForm.key} onChange={(e) => setConfigForm({ ...configForm, key: e.target.value })} />
          <input placeholder="Value" value={configForm.value} onChange={(e) => setConfigForm({ ...configForm, value: e.target.value })} />
          <input placeholder="Change notes (expected for prod)" value={configForm.changeNotes} onChange={(e) => setConfigForm({ ...configForm, changeNotes: e.target.value })} />
          <button
            onClick={() =>
              run(async () => {
                const result = await api.putConfig(selectedId, env, configForm.key, configForm.value, configForm.changeNotes);
                setConfigForm({ key: "", value: "", changeNotes: "" });
                return result.warnings.length
                  ? `Saved with warnings: ${result.warnings.map((w) => w.message).join(" ")}`
                  : "Config saved.";
              })
            }
          >
            Save config
          </button>
        </div>
      </section>

      <section className="grid">
        <div className="card wide">
          <h2>Releases</h2>
          <table>
            <thead>
              <tr><th>Version</th><th>Env</th><th>Status</th><th>Change notes</th><th /></tr>
            </thead>
            <tbody>
              {releases.map((release) => (
                <tr key={release.id}>
                  <td><code>{release.version}</code></td>
                  <td>{release.environment}</td>
                  <td><span className={`status ${release.status}`}>{release.status}</span></td>
                  <td>
                    {release.changeNotes}
                    {release.rollbackReason && <div className="muted">Rollback: {release.rollbackReason}</div>}
                  </td>
                  <td>
                    {release.status !== "rolled-back" && (
                      <button
                        className="small danger"
                        onClick={() => {
                          const reason = window.prompt(`Rollback reason for ${release.version}?`);
                          if (!reason) return;
                          void run(async () => {
                            await api.rollback(release.id, reason);
                            return `Release ${release.version} rolled back.`;
                          });
                        }}
                      >
                        Roll back
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {releases.length === 0 && (
                <tr><td colSpan={5} className="muted">No releases yet.</td></tr>
              )}
            </tbody>
          </table>

          <h3>New release</h3>
          <input placeholder="Version (semver, e.g. 1.4.0)" value={releaseForm.version} onChange={(e) => setReleaseForm({ ...releaseForm, version: e.target.value })} />
          <div className="row">
            <select value={releaseForm.environment} onChange={(e) => setReleaseForm({ ...releaseForm, environment: e.target.value as Environment })}>
              {ENVS.map((e) => <option key={e} value={e}>{e}</option>)}
            </select>
            <select value={releaseForm.status} onChange={(e) => setReleaseForm({ ...releaseForm, status: e.target.value })}>
              <option value="planned">planned</option>
              <option value="released">released</option>
            </select>
          </div>
          <input placeholder="Change notes (required for prod)" value={releaseForm.changeNotes} onChange={(e) => setReleaseForm({ ...releaseForm, changeNotes: e.target.value })} />
          <button
            onClick={() =>
              run(async () => {
                const created = await api.createRelease(
                  selectedId,
                  releaseForm.version,
                  releaseForm.environment,
                  releaseForm.status,
                  releaseForm.changeNotes,
                );
                setReleaseForm({ version: "", environment: "prod", status: "planned", changeNotes: "" });
                return `Release ${created.version} created (${created.environment}, ${created.status}).`;
              })
            }
          >
            Create release
          </button>
        </div>

        <div className="card">
          <h2>Audit log</h2>
          <ul className="audit">
            {audit.slice(0, 15).map((entry) => (
              <li key={entry.id}>
                <div><strong>{entry.action}</strong> <span className="muted">{new Date(entry.timestamp).toLocaleString()}</span></div>
                <div>{entry.detail}</div>
              </li>
            ))}
            {audit.length === 0 && <li className="muted">No audit entries yet.</li>}
          </ul>
        </div>
      </section>
    </main>
  );
}
