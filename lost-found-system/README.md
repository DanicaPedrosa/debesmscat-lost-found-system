# DEBESMSCAT Lost and Found Management System

A web-based School Lost and Found Management System for **Dr. Emilio B. Espinosa Sr. Memorial State College of Agriculture and Technology (DEBESMSCAT)**.

Stack: **Node.js + Express + better-sqlite3 (SQLite) + plain HTML/CSS/JS** (no frontend framework, no CDN dependencies, charts drawn on canvas).

## Features

1. **Login with role-based access** — Admin / Staff / Student (session cookies, scrypt-hashed passwords).
2. **Core transactions** — report lost items and record found items with category, name, description, location, date, and notes/storage.
3. **Status workflow** — Found items: `reported -> matched -> claimed -> verified -> released`, plus `unclaimed -> disposed`. Lost reports mirror the workflow (`open -> matched -> claimed -> verified -> released`, or `closed`). Illegal transitions are rejected server-side.
4. **In-app notifications** — on match, new claim, claim decision, release, and status changes (bell icon, unread badge, 15s polling).
5. **Dashboard & reports** — stat cards, category bar chart, status donut, 6-month trend line, average found-to-released days, CSV export of the found-items register.
6. **Activity log / audit trail** — every login, transaction, status change, and admin action is recorded with user, role, action, entity, details, and timestamp (filterable).

## Quick start (local)

```bash
npm install
node seed.js     # loads demo accounts + sample data
npm start        # http://localhost:3000
```

The SQLite database is created at `data/lostfound.db` automatically.

## Docker

```bash
docker compose up --build
```

The app seeds demo data on first boot and serves at http://localhost:3000. Data persists in the `lostfound-data` volume.

## Demo accounts

| Role    | Username | Password   | Can do |
|---------|----------|------------|--------|
| Admin   | admin    | admin123   | Everything: users, matching, verify/release, unclaimed/disposed, audit log, reports |
| Staff   | staff    | staff123   | Record found items, match, verify claims, release, mark unclaimed, audit log, reports |
| Student | student  | student123 | Report lost items, browse found items, file claims, own notifications |

(Seed also creates two extra students — `jmalan` and `lpadilla`, password `student123` — for multi-user demo scenarios.)

## Role permissions

| Action | Admin | Staff | Student |
|---|---|---|---|
| Report lost item | Yes | Yes | Yes (own) |
| Record found item | Yes | Yes | No |
| Match lost/found | Yes | Yes | No |
| File claim | Yes | Yes | Yes |
| Verify (approve/reject) claim | Yes | Yes | No |
| Release item | Yes | Yes | No |
| Mark unclaimed | Yes | Yes | No |
| Dispose item | Yes | Yes | No |
| Dashboard/reports & CSV | Yes | Yes | Simplified dashboard |
| Activity log | Yes | Yes | No |
| User management | Yes | No | No |

## Project structure

```
server.js               Express entry point
db.js                   SQLite schema + helpers (hashing, notifications, audit)
seed.js                 Demo data seeder (node seed.js)
middleware.js           Session auth + role guards
routes/auth.js          Login/logout/me
routes/items.js         Lost reports & found items CRUD
routes/workflow.js      Matching, claims, status transitions
routes/system.js        Notifications, dashboard, reports, activity, users
public/index.html       Login page
public/app.html         App shell (SPA)
public/js/app.js        Views: dashboard, items, matching, claims, reports, users, audit
public/js/charts.js     Dependency-free canvas charts (bar/donut/line)
public/css/styles.css   Styling
Dockerfile, docker-compose.yml
TEST_RESULTS.md         Manual test-case table
```

## Notes

- Passwords are hashed with Node's `scrypt`; sessions are HttpOnly cookies stored server-side.
- The server was smoke-tested in a sandbox: `npm install`, `node seed.js`, server boot, login for all three roles, and the full workflow via the API. If you deploy in a different environment, run `node seed.js && npm start` and see TEST_RESULTS.md for the manual checklist.
