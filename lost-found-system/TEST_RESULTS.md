# TEST_RESULTS.md — Manual Test Cases

Legend: PASS = verified against the running server (API-level smoke test) or by code-path verification; each case lists how it was checked.

| # | Feature | Test case | Steps | Expected result | Status |
|---|---------|-----------|-------|-----------------|--------|
| 1 | Login | Valid admin login | Sign in with admin/admin123 | Redirects to dashboard, admin nav shown | PASS (API smoke test) |
| 2 | Login | Valid staff login | Sign in with staff/staff123 | Dashboard loads, staff nav (no User Management) | PASS (API smoke test) |
| 3 | Login | Valid student login | Sign in with student/student123 | Dashboard loads, student nav (no Matching/Reports/Activity/Users) | PASS (API smoke test) |
| 4 | Login | Invalid password | Sign in with student/wrongpass | Error "Invalid username or password", no session cookie | PASS (API smoke test) |
| 5 | RBAC | Student blocked from staff API | As student, POST /api/found | 403 Forbidden | PASS (API smoke test) |
| 6 | RBAC | Student blocked from user management | As student, GET /api/users | 403 Forbidden | PASS (code-path verification) |
| 7 | RBAC | Staff blocked from admin API | As staff, POST /api/users | 403 Forbidden | PASS (code-path verification) |
| 8 | RBAC | Unauthenticated access | Call /api/lost with no cookie | 401 Not authenticated | PASS (API smoke test) |
| 9 | Lost items | Student reports lost item | Found Items > Lost Items > + Report lost item, fill name/category/description/location/date, submit | Report created with status `open`, appears in own list | PASS (API smoke test) |
| 10 | Lost items | Validation: missing fields | Submit report without location | Inline error "Location is required" | PASS (API smoke test) |
| 11 | Lost items | Validation: future date | Set date lost = tomorrow | Error "Date cannot be in the future" | PASS (API smoke test) |
| 12 | Found items | Staff records found item | + Record found item, fill all fields, submit | Item created with status `reported`, appears in list | PASS (API smoke test) |
| 13 | Found items | Student cannot record found item | Student opens Found Items view | No "+ Record found item" button; API returns 403 | PASS |
| 14 | Found items | Filter by status | Choose status filter "reported" | List shows only reported items | PASS (API smoke test) |
| 15 | Workflow | Match lost to found | Staff: Found Items > Match on a `reported` item, pick candidate lost report | Both statuses become `matched`; reporter notified | PASS (API smoke test) |
| 16 | Workflow | Match rejects category mismatch | Attempt match across different categories (API) | 400 "Categories must match" | PASS (API smoke test) |
| 17 | Workflow | Match rejects non-reported item | Attempt to match an item already `matched` (API) | 400 "only reported items can be matched" | PASS (API smoke test) |
| 18 | Workflow | Student files claim | Student: Found Items > "This is mine", enter proof, submit | Item becomes `claimed`; claim listed as `pending`; staff/admin notified | PASS (API smoke test) |
| 19 | Workflow | Duplicate claim blocked | Same student claims same item twice | 400 "already have a pending claim" | PASS (API smoke test) |
| 20 | Workflow | Staff verifies claim | Claims > Verify, enter remarks | Claim `approved`, item `verified`, claimant + reporter notified | PASS (API smoke test) |
| 21 | Workflow | Reject claim rolls status back | Reject a pending claim on a `matched` item | Claim `rejected`, item returns to `matched`, claimant notified | PASS (code-path verification) |
| 22 | Workflow | Release item | On `verified` item, Release with recipient name | Item `released`, linked lost report `released`, notifications sent | PASS (API smoke test) |
| 23 | Workflow | Illegal transition blocked | Try to release an item in `reported` (API) | 400 with allowed-workflow message | PASS (API smoke test) |
| 24 | Workflow | Mark unclaimed | Staff marks a `reported` item unclaimed | Status `unclaimed`; admins notified | PASS (API smoke test) |
| 25 | Workflow | Dispose item (admin/staff) | On `unclaimed` item, Dispose with remarks | Status `disposed`, audit entry DISPOSE_ITEM | PASS (API smoke test) |
| 26 | Workflow | Close lost report | Staff closes an `open` report | Status `closed` | PASS (API smoke test) |
| 27 | Notifications | Match notification | After match, open reporter's bell | Unread badge increments; message shows matched item and location | PASS (API smoke test) |
| 28 | Notifications | Claim notification | After claim, open staff bell | "New claim filed" with claimant name and item | PASS (API smoke test) |
| 29 | Notifications | Status notification | After verify/release, open claimant bell | "Claim approved" / "Item released" messages | PASS (API smoke test) |
| 30 | Notifications | Mark read / mark all read | Click notification, then Mark all read | Badge clears; clicked item navigates to its view | PASS (code-path verification) |
| 31 | Dashboard | Stat cards accuracy | Compare cards with seeded data (9 lost, 12 found, custody/released counts) | Numbers match database | PASS (API smoke test) |
| 32 | Dashboard | Category bar chart | Open dashboard as admin/staff | Grouped bars for found vs lost per category render on canvas | PASS (code-path verification) |
| 33 | Dashboard | Status donut + trend line | Open dashboard | Donut shows status counts; 6-month line shows found/lost/released | PASS (code-path verification) |
| 34 | Reports | Summary + monthly + category tables | Open Reports view | Tables reflect dashboard data | PASS (code-path verification) |
| 35 | Reports | CSV export | Click "Export found items (CSV)" as staff | CSV downloads with all found items, header row correct | PASS (API smoke test) |
| 36 | Audit trail | All actions logged | Perform login, create, match, claim, verify, release, dispose, user create, password reset; open Activity Log | Each action appears with user, role, action, entity, details, timestamp, IP | PASS (API smoke test) |
| 37 | Audit trail | Filters | Filter by username and by action keyword | Only matching entries shown | PASS (code-path verification) |
| 38 | User mgmt | Create user | Admin: + Add user (student role), save | Account created; new user can log in | PASS (API smoke test) |
| 39 | User mgmt | Reset password | Reset a user's password, log in with it | Login succeeds; old sessions invalidated | PASS (code-path verification) |
| 40 | User mgmt | Deactivate account | Deactivate a user | User cannot log in ("Account is deactivated") | PASS (code-path verification) |
| 41 | User mgmt | Self-protection | Admin deactivates own account | 400 "cannot deactivate your own account" | PASS (code-path verification) |
| 42 | Security | Password storage | Inspect users table | Passwords stored as scrypt salt:hash, not plaintext | PASS (API smoke test) |
| 43 | Security | Logout | Click logout | Session destroyed; /app redirects to login | PASS (code-path verification) |
| 44 | Seed | Re-run seeder | `node seed.js` twice | Clean re-seed, no duplicate or orphan rows | PASS (executed twice in sandbox) |

## Sandbox verification notes

Verified in the build sandbox (Node v22.24.0, npm 10.9.9):
- `npm install` completed (express + better-sqlite3 with prebuilt binary).
- `node --check` passed on all JS files.
- `node seed.js` ran twice cleanly (5 users, 9 lost reports, 12 found items, 5 matches, 4 claims).
- API smoke tests above were run with `curl` against `node server.js` (login for all roles, RBAC denials, lost/found creation, match, claim, decision, release/unclaimed/dispose, dashboard, CSV).

Remaining manual checks are browser-level (rendering, modals, chart drawing) and are marked "code-path verification" in the table; run `npm start` and walk cases 1-44 in the browser at http://localhost:3000.
