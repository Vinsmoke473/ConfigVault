# ConfigVault — Configuration & Release Management Tracker

A full-stack tool for tracking application configuration across **dev / test / prod**
environments and managing software releases safely: validation rules catch risky
prod changes before they ship, releases require change notes, rollbacks record a
reason, and every change lands in an audit log.

Built to practise configuration & release management, CI/CD awareness, and
version-control discipline. Seed data is clearly labelled **Sample** — there are
no real users or production metrics behind this project.

## Why

Most release incidents are configuration incidents: a debug flag left on in prod,
a missing required setting, a change nobody documented. ConfigVault makes those
mistakes visible *before* a release:

- **Required keys per environment** — prod cannot release while required config is missing.
- **Risky-change detection** — `DEBUG=true` or `LOG_LEVEL=debug` in prod, maintenance
  mode left on, prod changes without notes.
- **No secrets, ever** — keys that look like passwords/tokens/API keys are rejected
  with an error pointing to a real secret manager. This tool stores plain config only.
- **Release discipline** — semantic versions, change notes required for prod,
  rollback with a recorded reason, full audit log.

## Architecture

```
frontend/  React + TypeScript + Vite (plain CSS, no UI kit)
           Dashboard · environment config editor · validation panel
           Release history with rollback · audit log
              │  REST (JSON), Vite dev proxy /api → :4000
backend/   Node.js + Express + TypeScript
           src/validation.ts  pure validation rules (unit-tested)
           src/store.ts       in-memory store + labelled sample seed data
           src/app.ts         REST API
           tests/             node:test API + unit tests
```

## Tech stack

React, TypeScript, Vite · Node.js, Express · node:test + tsx · GitHub Actions CI ·
Docker (backend image)

## Setup & run

Prerequisites: Node.js 20+ (developed on Node 24).

```bash
npm run install:all     # install backend + frontend dependencies

npm run dev:backend     # API on http://localhost:4000
npm run dev:frontend    # UI on http://localhost:5173 (proxies /api to :4000)

npm test                # backend test suite
npm run build           # compile backend + production frontend build
```

Optional: `cp .env.example .env` to change the backend port.
Backend container: `docker build -t configvault . && docker run -p 4000:4000 configvault`

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/health` | Health check |
| GET / POST | `/api/applications` | List / create applications |
| GET / PUT / DELETE | `/api/applications/:id` | Read / update / delete an application |
| GET | `/api/applications/:id/configs/:env` | Config entries + validation issues for dev/test/prod |
| GET | `/api/applications/:id/configs/:env/validation` | Validation report only |
| PUT | `/api/applications/:id/configs/:env/:key` | Create/update a config value (`{ value, changeNotes }`) |
| DELETE | `/api/applications/:id/configs/:env/:key` | Delete a config key |
| GET / POST | `/api/applications/:id/releases` | List / create releases |
| POST | `/api/releases/:releaseId/rollback` | Roll back a release (`{ reason }`, required) |
| GET | `/api/audit-log?applicationId=…` | Audit trail of config/release changes |

## Validation rules

- **Key format:** `UPPER_SNAKE_CASE` only.
- **Secret rejection:** keys matching `password`, `secret`, `token`, `api_key`,
  `private_key`, or `credential` are refused — use a secret manager for those.
- **Required keys:** dev needs `LOG_LEVEL`; test adds `FEATURE_FLAGS`; prod adds
  `MAINTENANCE_MODE`. Missing required keys are **errors**.
- **Prod warnings:** `DEBUG=true`, `LOG_LEVEL=debug`, `MAINTENANCE_MODE=true`,
  and prod config changes made without change notes.
- **Releases:** version must be semver (`1.2.3`); prod releases require change
  notes; a prod release marked `released` is **blocked (HTTP 409)** while prod
  config has validation errors; rollback requires a reason and cannot repeat.

## Screenshots

_To be added after running the UI locally — dashboard, validation panel, and
release history. (Placeholder only; no screenshots are faked.)_

## Honest scope & limitations

- **In-memory store:** all data resets on backend restart. A real version would
  use a database (e.g. PostgreSQL) with migrations.
- **No authentication/authorisation:** anyone who can reach the API can edit
  config. A real version needs login, roles, and per-environment permissions
  (especially prod).
- **Not a secret manager and not a deployment tool:** it tracks and validates
  config/releases; it does not push config to servers or store credentials.
- Sample seed data exists only to demo the UI and is labelled as such.
